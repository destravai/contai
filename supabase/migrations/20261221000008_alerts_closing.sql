-- ContAI — Etapa 5: alertas, fechamento mensal, proposta do mês seguinte e Web Push.
-- As regras (quando alertar, o que fechar, quanto propor) ficam no finance-engine (TypeScript,
-- testado). O banco guarda o resultado, deduplica e isola por domicílio.

-- ---------------------------------------------------------------------------
-- ensure_month por domicílio: a mesma materialização usada pelo app, agora também
-- chamável pelo job diário (service role), que não tem auth.uid().
-- ---------------------------------------------------------------------------
create or replace function private.ensure_month_for(p_household uuid, p_month date)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  m date := date_trunc('month', p_month)::date;
  src_month date;
begin
  insert into public.planned_items (household_id, source_type, income_source_id, competence_month, due_date, amount_cents)
  select s.household_id, 'income', s.id, m,
         case when s.recurrence = 'none' then s.starts_on else private.day_in_month(m, s.expected_day) end,
         s.amount_cents
  from public.income_sources s
  where s.household_id = p_household
    and private.income_applies(s, m)
  on conflict (income_source_id, competence_month) where income_source_id is not null
  do update set amount_cents = excluded.amount_cents, due_date = excluded.due_date
  where public.planned_items.status = 'pending';

  insert into public.planned_items (household_id, source_type, fixed_expense_id, competence_month, due_date, amount_cents)
  select f.household_id, 'fixed_expense', f.id, m, private.day_in_month(m, f.due_day), f.amount_cents
  from public.fixed_expenses f
  where f.household_id = p_household
    and private.fixed_applies(f, m)
  on conflict (fixed_expense_id, competence_month) where fixed_expense_id is not null
  do update set amount_cents = excluded.amount_cents, due_date = excluded.due_date
  where public.planned_items.status = 'pending';

  delete from public.planned_items p
  where p.household_id = p_household
    and p.competence_month = m
    and p.status = 'pending'
    and (
      (p.income_source_id is not null and not exists (
        select 1 from public.income_sources s where s.id = p.income_source_id and private.income_applies(s, m)))
      or (p.fixed_expense_id is not null and not exists (
        select 1 from public.fixed_expenses f where f.id = p.fixed_expense_id and private.fixed_applies(f, m)))
    );

  if not exists (select 1 from public.budgets where household_id = p_household and competence_month = m) then
    select max(competence_month) into src_month
    from public.budgets where household_id = p_household and competence_month < m;
    if src_month is not null then
      insert into public.budgets (household_id, category_id, competence_month, limit_cents, suggested_cents)
      select household_id, category_id, m, limit_cents, suggested_cents
      from public.budgets b
      where b.household_id = p_household and b.competence_month = src_month
        and exists (select 1 from public.categories c where c.id = b.category_id and c.archived_at is null);
    end if;
  end if;
end;
$$;
revoke all on function private.ensure_month_for(uuid, date) from public, anon;
grant execute on function private.ensure_month_for(uuid, date) to authenticated;

create or replace function public.ensure_month(p_month date)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  h uuid;
begin
  for h in select private.current_household_ids() loop
    perform private.ensure_month_for(h, p_month);
  end loop;
end;
$$;

-- O job diário materializa o mês de cada domicílio pela API (service role apenas;
-- definer para não abrir o schema private ao service role).
create or replace function public.job_ensure_month(p_household uuid, p_month date)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.ensure_month_for(p_household, p_month);
$$;
revoke all on function public.job_ensure_month(uuid, date) from public, anon, authenticated;
grant execute on function public.job_ensure_month(uuid, date) to service_role;

-- ---------------------------------------------------------------------------
-- Configuração de alertas (uma linha por domicílio; ausência = padrões do motor)
-- ---------------------------------------------------------------------------
create table public.alert_settings (
  household_id uuid primary key references public.households (id) on delete cascade,
  budget_thresholds smallint[] not null default '{50,75,90,100}'
    check (cardinality(budget_thresholds) between 1 and 6 and 1 <= all (budget_thresholds)
           and 200 >= all (budget_thresholds)),
  pace_margin_pp smallint not null default 15 check (pace_margin_pp between 5 and 50),
  due_soon_days smallint not null default 3 check (due_soon_days between 1 and 10),
  income_late_days smallint not null default 2 check (income_late_days between 1 and 15),
  disabled_kinds text[] not null default '{}'
    check (disabled_kinds <@ array['budget_threshold', 'pace', 'closing_negative', 'bill_due', 'bill_overdue',
                                   'income_late', 'outlier', 'category_increase', 'cash_risk', 'review_pending',
                                   'possible_duplicate']),
  updated_at timestamptz not null default now()
);
create trigger alert_settings_updated_at before update on public.alert_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Alertas emitidos. dedupe_key vem do motor: o mesmo fato nunca vira dois alertas,
-- e um alerta dispensado não volta.
-- ---------------------------------------------------------------------------
create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  kind text not null check (kind in ('budget_threshold', 'pace', 'closing_negative', 'bill_due', 'bill_overdue',
                                     'income_late', 'outlier', 'category_increase', 'cash_risk', 'review_pending',
                                     'possible_duplicate')),
  dedupe_key text not null check (char_length(dedupe_key) between 1 and 200),
  severity text not null check (severity in ('info', 'warning', 'critical')),
  competence_month date not null check (extract(day from competence_month) = 1),
  impact_cents bigint not null default 0 check (impact_cents >= 0),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  dismissed_at timestamptz,
  notified_at timestamptz,
  unique (household_id, dedupe_key)
);
create index alerts_household_created_idx on public.alerts (household_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Fechamento mensal: fotografia congelada do resumo + proposta do mês seguinte.
-- ---------------------------------------------------------------------------
create table public.monthly_closings (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  competence_month date not null check (extract(day from competence_month) = 1),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  proposal jsonb not null check (jsonb_typeof(proposal) = 'object'),
  source text not null check (source in ('user', 'job')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_at timestamptz,
  unique (household_id, competence_month)
);
create trigger monthly_closings_updated_at before update on public.monthly_closings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Inscrições de Web Push (por aparelho). Conteúdo discreto por padrão.
-- ---------------------------------------------------------------------------
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  household_id uuid not null references public.households (id) on delete cascade,
  endpoint text not null unique check (endpoint like 'https://%' and char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) between 40 and 200),
  auth text not null check (char_length(auth) between 10 and 100),
  show_details boolean not null default false,
  failure_count smallint not null default 0,
  last_success_at timestamptz,
  created_at timestamptz not null default now()
);
create index push_subscriptions_household_idx on public.push_subscriptions (household_id);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.alert_settings enable row level security;
alter table public.alerts enable row level security;
alter table public.monthly_closings enable row level security;
alter table public.push_subscriptions enable row level security;

create policy alert_settings_household on public.alert_settings for all to authenticated
  using (household_id in (select private.current_household_ids()))
  with check (household_id in (select private.current_household_ids()));

create policy alerts_select on public.alerts for select to authenticated
  using (household_id in (select private.current_household_ids()));
create policy alerts_insert on public.alerts for insert to authenticated
  with check (household_id in (select private.current_household_ids()) and notified_at is null);
create policy alerts_update on public.alerts for update to authenticated
  using (household_id in (select private.current_household_ids()))
  with check (household_id in (select private.current_household_ids()));
-- O app só marca como lido/dispensado; o resto do alerta é do motor.
revoke update on public.alerts from authenticated;
grant update (read_at, dismissed_at) on public.alerts to authenticated;
revoke delete on public.alerts from authenticated;

create policy monthly_closings_household on public.monthly_closings for all to authenticated
  using (household_id in (select private.current_household_ids()))
  with check (household_id in (select private.current_household_ids()));
-- confirmed_at só muda pela confirmação da proposta.
revoke update on public.monthly_closings from authenticated;
grant update (household_id, competence_month, snapshot, proposal, source) on public.monthly_closings to authenticated;

create policy push_subscriptions_own on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and household_id in (select private.current_household_ids()));
-- O app só troca a preferência de conteúdo; contadores de entrega são do job.
revoke update on public.push_subscriptions from authenticated;
grant update (show_details) on public.push_subscriptions to authenticated;

-- ---------------------------------------------------------------------------
-- Inscreve este aparelho. Um endpoint pertence a um navegador: se outra conta
-- usou o mesmo navegador antes, a inscrição antiga é substituída.
-- ---------------------------------------------------------------------------
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text,
                                                         p_show_details boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_household uuid := private.my_household();
  v_id uuid;
begin
  if v_user is null or v_household is null then
    raise exception 'Sessão inválida' using errcode = '42501';
  end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id <> v_user;
  insert into public.push_subscriptions (user_id, household_id, endpoint, p256dh, auth, show_details)
  values (v_user, v_household, p_endpoint, p_p256dh, p_auth, coalesce(p_show_details, false))
  on conflict (endpoint) do update
    set p256dh = excluded.p256dh, auth = excluded.auth, show_details = excluded.show_details,
        household_id = excluded.household_id, failure_count = 0
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.save_push_subscription(text, text, text, boolean) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Confirma a proposta de orçamento do mês seguinte ao fechamento.
-- p_lines: [{ "category_id": uuid, "limit_cents": int, "suggested_cents": int|null }]
-- Limite 0 remove o orçamento da categoria no mês seguinte.
-- ---------------------------------------------------------------------------
-- confirmed_at não é gravável pelo app diretamente: só a confirmação abaixo o marca.
create or replace function private.mark_closing_confirmed(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.monthly_closings set confirmed_at = now()
  where id = p_id and household_id in (select private.current_household_ids());
$$;
revoke all on function private.mark_closing_confirmed(uuid) from public, anon;
grant execute on function private.mark_closing_confirmed(uuid) to authenticated;

create or replace function public.confirm_closing_proposal(p_month date, p_lines jsonb)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  m date := date_trunc('month', p_month)::date;
  nxt date := (date_trunc('month', p_month) + interval '1 month')::date;
  h uuid := private.my_household();
  v_closing uuid;
  line jsonb;
  v_cat uuid;
  v_limit bigint;
  n int := 0;
begin
  select id into v_closing from public.monthly_closings where household_id = h and competence_month = m;
  if v_closing is null then
    raise exception 'Fechamento de % não encontrado', to_char(m, 'MM/YYYY') using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'Linhas inválidas' using errcode = '22023';
  end if;

  perform private.ensure_month_for(h, nxt);

  for line in select * from jsonb_array_elements(p_lines) loop
    v_cat := (line ->> 'category_id')::uuid;
    v_limit := (line ->> 'limit_cents')::bigint;
    if v_limit is null or v_limit < 0 then
      raise exception 'Valor inválido' using errcode = '22023';
    end if;
    if not exists (select 1 from public.categories where id = v_cat and kind = 'variable' and archived_at is null) then
      raise exception 'Categoria inválida para orçamento' using errcode = '22023';
    end if;
    if v_limit = 0 then
      delete from public.budgets where household_id = h and category_id = v_cat and competence_month = nxt;
    else
      insert into public.budgets (household_id, category_id, competence_month, limit_cents, suggested_cents, confirmed_at)
      values (h, v_cat, nxt, v_limit, nullif(line ->> 'suggested_cents', '')::bigint, now())
      on conflict (household_id, category_id, competence_month) do update
        set limit_cents = excluded.limit_cents, suggested_cents = excluded.suggested_cents,
            confirmed_at = excluded.confirmed_at;
      n := n + 1;
    end if;
  end loop;

  perform private.mark_closing_confirmed(v_closing);
  return n;
end;
$$;
revoke all on function public.confirm_closing_proposal(date, jsonb) from public, anon;
grant execute on function public.confirm_closing_proposal(date, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Segredos do job diário (chave VAPID privada e segredo do cron) ficam no Vault.
-- Só o service role lê.
-- ---------------------------------------------------------------------------
create or replace function public.job_secret(p_name text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v text;
begin
  if p_name not in ('contai_vapid_private_jwk', 'contai_cron_secret') then
    raise exception 'Segredo desconhecido' using errcode = '22023';
  end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v using p_name;
  return v;
end;
$$;
revoke all on function public.job_secret(text) from public, anon, authenticated;
grant execute on function public.job_secret(text) to service_role;
