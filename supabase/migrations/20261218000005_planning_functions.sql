-- ContAI — Etapa 2: geração do mês, onboarding atômico e liquidação de itens previstos.
-- Todas as funções públicas são SECURITY INVOKER: o RLS do usuário continua valendo.

-- ---------------------------------------------------------------------------
-- Regras de recorrência (puras)
-- ---------------------------------------------------------------------------
create or replace function private.months_between(a date, b date)
returns int
language sql
immutable
set search_path = ''
as $$
  select ((extract(year from b) - extract(year from a)) * 12 + (extract(month from b) - extract(month from a)))::int
$$;

create or replace function private.income_applies(s public.income_sources, m date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select s.active and case s.recurrence
    when 'monthly' then s.starts_on < (m + interval '1 month')::date and (s.ends_on is null or s.ends_on >= m)
    when 'none' then date_trunc('month', s.starts_on)::date = m
    else false
  end
$$;

create or replace function private.fixed_applies(f public.fixed_expenses, m date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select f.active
    and f.starts_on < (m + interval '1 month')::date
    and (f.ends_on is null or f.ends_on >= m)
    and case f.recurrence
      when 'monthly' then true
      when 'yearly' then extract(month from f.starts_on) = extract(month from m)
      when 'installments' then private.months_between(date_trunc('month', f.starts_on)::date, m)
                               between 0 and coalesce(f.installments_total, 1) - 1
      else false
    end
$$;

-- Dia do mês limitado ao último dia (ex.: vencimento 31 em fevereiro → 28/29).
create or replace function private.day_in_month(m date, d int)
returns date
language sql
immutable
set search_path = ''
as $$
  select make_date(extract(year from m)::int, extract(month from m)::int,
                   least(greatest(coalesce(d, 1), 1),
                         extract(day from (m + interval '1 month - 1 day'))::int))
$$;

grant usage on schema private to authenticated;
grant execute on function private.months_between(date, date) to authenticated;
grant execute on function private.income_applies(public.income_sources, date) to authenticated;
grant execute on function private.fixed_applies(public.fixed_expenses, date) to authenticated;
grant execute on function private.day_in_month(date, int) to authenticated;

-- ---------------------------------------------------------------------------
-- ensure_month: materializa o previsto do mês (idempotente)
-- ---------------------------------------------------------------------------
create or replace function public.ensure_month(p_month date)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  m date := date_trunc('month', p_month)::date;
  h uuid;
  src_month date;
begin
  -- Receitas previstas
  insert into public.planned_items (household_id, source_type, income_source_id, competence_month, due_date, amount_cents)
  select s.household_id, 'income', s.id, m,
         case when s.recurrence = 'none' then s.starts_on else private.day_in_month(m, s.expected_day) end,
         s.amount_cents
  from public.income_sources s
  where s.household_id in (select private.current_household_ids())
    and private.income_applies(s, m)
  on conflict (income_source_id, competence_month) where income_source_id is not null
  do update set amount_cents = excluded.amount_cents, due_date = excluded.due_date
  where public.planned_items.status = 'pending';

  -- Despesas fixas previstas
  insert into public.planned_items (household_id, source_type, fixed_expense_id, competence_month, due_date, amount_cents)
  select f.household_id, 'fixed_expense', f.id, m, private.day_in_month(m, f.due_day), f.amount_cents
  from public.fixed_expenses f
  where f.household_id in (select private.current_household_ids())
    and private.fixed_applies(f, m)
  on conflict (fixed_expense_id, competence_month) where fixed_expense_id is not null
  do update set amount_cents = excluded.amount_cents, due_date = excluded.due_date
  where public.planned_items.status = 'pending';

  -- Remove previstos pendentes cuja origem deixou de valer neste mês (desativada, encerrada…).
  delete from public.planned_items p
  where p.household_id in (select private.current_household_ids())
    and p.competence_month = m
    and p.status = 'pending'
    and (
      (p.income_source_id is not null and not exists (
        select 1 from public.income_sources s where s.id = p.income_source_id and private.income_applies(s, m)))
      or (p.fixed_expense_id is not null and not exists (
        select 1 from public.fixed_expenses f where f.id = p.fixed_expense_id and private.fixed_applies(f, m)))
    );

  -- Orçamento: se o mês ainda não tem, herda do último mês anterior que tiver.
  for h in select private.current_household_ids() loop
    if not exists (select 1 from public.budgets where household_id = h and competence_month = m) then
      select max(competence_month) into src_month
      from public.budgets where household_id = h and competence_month < m;
      if src_month is not null then
        insert into public.budgets (household_id, category_id, competence_month, limit_cents, suggested_cents)
        select household_id, category_id, m, limit_cents, suggested_cents
        from public.budgets b
        where b.household_id = h and b.competence_month = src_month
          and exists (select 1 from public.categories c where c.id = b.category_id and c.archived_at is null);
      end if;
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- complete_onboarding: grava todo o onboarding numa única transação
-- ---------------------------------------------------------------------------
create or replace function public.complete_onboarding(payload jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  h uuid;
  m date := date_trunc('month', coalesce((payload ->> 'month')::date, (now() at time zone 'America/Sao_Paulo')::date))::date;
  person jsonb;
  item jsonb;
  person_ids jsonb := '{}'::jsonb;
  new_id uuid;
  age int := nullif(payload ->> 'age', '')::int;
begin
  if uid is null then
    raise exception 'Não autenticado' using errcode = '42501';
  end if;

  select household_id into h from public.household_members where user_id = uid order by created_at limit 1;
  if h is null then
    raise exception 'Domicílio não encontrado' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.profiles where id = uid and onboarding_completed_at is not null) then
    raise exception 'Onboarding já concluído' using errcode = 'P0001';
  end if;

  if age is not null and (age < 14 or age > 120) then
    raise exception 'Idade inválida' using errcode = '22023';
  end if;

  update public.profiles
  set display_name = nullif(left(trim(payload ->> 'display_name'), 80), ''),
      birth_year = case when age is null then null
                        else extract(year from now() at time zone 'America/Sao_Paulo')::int - age end
  where id = uid;

  update public.households
  set members_count = nullif(payload ->> 'members_count', '')::smallint,
      earners_count = nullif(payload ->> 'earners_count', '')::smallint
  where id = h;

  for person in select * from jsonb_array_elements(coalesce(payload -> 'people', '[]'::jsonb)) loop
    insert into public.people (household_id, name, is_earner, sort_order)
    values (h, trim(person ->> 'name'), coalesce((person ->> 'is_earner')::boolean, false),
            coalesce((person ->> 'sort_order')::smallint, 0))
    returning id into new_id;
    person_ids := person_ids || jsonb_build_object(person ->> 'key', new_id);
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload -> 'incomes', '[]'::jsonb)) loop
    insert into public.income_sources
      (household_id, person_id, category_id, name, origin, amount_cents, recurrence, expected_day, starts_on)
    values (
      h,
      (person_ids ->> (item ->> 'person_key'))::uuid,
      (item ->> 'category_id')::uuid,
      trim(item ->> 'name'),
      nullif(trim(item ->> 'origin'), ''),
      (item ->> 'amount_cents')::bigint,
      coalesce(item ->> 'recurrence', 'monthly'),
      nullif(item ->> 'expected_day', '')::smallint,
      coalesce(nullif(item ->> 'date', '')::date, m)
    );
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload -> 'fixed', '[]'::jsonb)) loop
    insert into public.fixed_expenses
      (household_id, category_id, name, amount_cents, due_day, recurrence, installments_total, payment_method, starts_on)
    values (
      h,
      (item ->> 'category_id')::uuid,
      trim(item ->> 'name'),
      (item ->> 'amount_cents')::bigint,
      (item ->> 'due_day')::smallint,
      coalesce(item ->> 'recurrence', 'monthly'),
      nullif(item ->> 'installments_total', '')::smallint,
      nullif(item ->> 'payment_method', ''),
      m
    );
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload -> 'budgets', '[]'::jsonb)) loop
    insert into public.budgets (household_id, category_id, competence_month, limit_cents, suggested_cents, confirmed_at)
    values (h, (item ->> 'category_id')::uuid, m, (item ->> 'limit_cents')::bigint,
            nullif(item ->> 'suggested_cents', '')::bigint, now())
    on conflict (household_id, category_id, competence_month)
    do update set limit_cents = excluded.limit_cents, suggested_cents = excluded.suggested_cents,
                  confirmed_at = excluded.confirmed_at;
  end loop;

  perform public.ensure_month(m);

  update public.profiles set onboarding_completed_at = now() where id = uid;
end;
$$;

-- ---------------------------------------------------------------------------
-- settle_planned_item: marca conta como paga / receita como recebida (ou desfaz)
-- Cria (ou remove) a transação vinculada, para que previsto e realizado nunca
-- sejam contados duas vezes.
-- ---------------------------------------------------------------------------
create or replace function public.settle_planned_item(p_item uuid, p_settled boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  p public.planned_items;
  src_name text;
  src_category uuid;
  src_person uuid;
  src_payment text;
  src_account uuid;
  when_at timestamptz;
  today_local date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into p from public.planned_items where id = p_item for update;
  if not found then
    raise exception 'Item previsto não encontrado' using errcode = 'P0002';
  end if;
  if p.status = 'skipped' then
    raise exception 'Item marcado como pulado' using errcode = 'P0001';
  end if;

  if not p_settled then
    delete from public.transactions where planned_item_id = p.id and source = 'planned';
    update public.planned_items set status = 'pending' where id = p.id;
    return;
  end if;

  if p.status in ('paid', 'received') then
    return; -- idempotente
  end if;

  if p.source_type = 'income' then
    select name, category_id, person_id, null, null into src_name, src_category, src_person, src_payment, src_account
    from public.income_sources where id = p.income_source_id;
  else
    select name, category_id, person_id, payment_method, account_id
      into src_name, src_category, src_person, src_payment, src_account
    from public.fixed_expenses where id = p.fixed_expense_id;
  end if;

  -- A transação cai no mês do item: hoje se hoje estiver nesse mês; senão, na data prevista.
  when_at := case
    when date_trunc('month', today_local)::date = p.competence_month then now()
    else (p.due_date + time '12:00') at time zone 'America/Sao_Paulo'
  end;

  insert into public.transactions (
    household_id, occurred_at, occurred_at_precision, type, amount_cents, description, category_id,
    payment_method, account_id, person_id, source, categorization_status, categorization_confidence,
    confirmation_status, is_recurring, planned_item_id
  ) values (
    p.household_id, when_at,
    case when date_trunc('month', today_local)::date = p.competence_month then 'exact' else 'date_only' end,
    case when p.source_type = 'income' then 'income' else 'expense' end,
    p.amount_cents, src_name, src_category, src_payment, src_account, src_person, 'planned',
    'user_confirmed', 1, 'confirmed', true, p.id
  );

  update public.planned_items
  set status = case when p.source_type = 'income' then 'received' else 'paid' end
  where id = p.id;
end;
$$;

revoke all on function public.ensure_month(date) from public, anon;
revoke all on function public.complete_onboarding(jsonb) from public, anon;
revoke all on function public.settle_planned_item(uuid, boolean) from public, anon;
grant execute on function public.ensure_month(date) to authenticated;
grant execute on function public.complete_onboarding(jsonb) to authenticated;
grant execute on function public.settle_planned_item(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Índices de chaves estrangeiras (recomendação do advisor de desempenho)
-- ---------------------------------------------------------------------------
create index if not exists accounts_institution_idx on public.accounts (institution_id);
create index if not exists accounts_person_idx on public.accounts (person_id);
create index if not exists budgets_category_idx on public.budgets (category_id);
create index if not exists fixed_expenses_account_idx on public.fixed_expenses (account_id);
create index if not exists fixed_expenses_category_idx on public.fixed_expenses (category_id);
create index if not exists fixed_expenses_person_idx on public.fixed_expenses (person_id);
create index if not exists income_sources_category_idx on public.income_sources (category_id);
create index if not exists income_sources_person_idx on public.income_sources (person_id);
create index if not exists transactions_account_idx on public.transactions (account_id);
create index if not exists transactions_category_idx on public.transactions (category_id);
create index if not exists transactions_created_by_idx on public.transactions (created_by);
create index if not exists transactions_institution_idx on public.transactions (institution_id);
create index if not exists transactions_person_idx on public.transactions (person_id);
create index if not exists transactions_duplicate_idx on public.transactions (possible_duplicate_of);
create index if not exists transactions_subcategory_idx on public.transactions (subcategory_id);
