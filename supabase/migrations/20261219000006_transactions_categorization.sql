-- ContAI — Etapa 3: lançamentos, categorização, importação e deduplicação.
-- Regras de negócio: doc 04 §4.4 (deduplicação) e §4.5 (categorização).

-- ---------------------------------------------------------------------------
-- Política de confirmação do domicílio
-- ---------------------------------------------------------------------------
alter table public.households
  add column auto_confirm_min_confidence numeric(3, 2) not null default 0.85
    check (auto_confirm_min_confidence between 0.5 and 1),
  add column review_all boolean not null default false,
  add column review_above_cents bigint check (review_above_cents >= 0);

grant update (auto_confirm_min_confidence, review_all, review_above_cents) on public.households to authenticated;

-- ---------------------------------------------------------------------------
-- Regras de categorização aprendidas/criadas pelo usuário
-- ---------------------------------------------------------------------------
create table public.category_rules (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  match_type text not null check (match_type in ('merchant_exact', 'merchant_contains', 'description_contains')),
  pattern text not null check (char_length(pattern) between 1 and 120),
  source_app text check (char_length(source_app) <= 120),
  category_id uuid not null references public.categories (id) on delete cascade,
  subcategory_id uuid references public.subcategories (id) on delete set null,
  hits integer not null default 0 check (hits >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index category_rules_unique_key
  on public.category_rules (household_id, match_type, pattern, coalesce(source_app, ''));
create index category_rules_category_idx on public.category_rules (category_id);
create index category_rules_subcategory_idx on public.category_rules (subcategory_id);

-- ---------------------------------------------------------------------------
-- Lotes de importação (CSV/OFX). O arquivo nunca é enviado: só as linhas interpretadas.
-- ---------------------------------------------------------------------------
create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  format text not null check (format in ('csv', 'ofx')),
  rows_total integer not null default 0,
  inserted integer not null default 0,
  duplicates integer not null default 0,
  flagged integer not null default 0,
  pending_review integer not null default 0,
  period_start date,
  period_end date,
  undone_at timestamptz,
  created_at timestamptz not null default now()
);
create index import_batches_household_idx on public.import_batches (household_id, created_at desc);
create index import_batches_created_by_idx on public.import_batches (created_by);

-- Decisões "São diferentes": o par não é sinalizado de novo.
create table public.duplicate_decisions (
  household_id uuid not null references public.households (id) on delete cascade,
  transaction_id uuid not null references public.transactions (id) on delete cascade,
  other_id uuid not null references public.transactions (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (transaction_id, other_id)
);
create index duplicate_decisions_household_idx on public.duplicate_decisions (household_id);
create index duplicate_decisions_other_idx on public.duplicate_decisions (other_id);

alter table public.transactions
  add column categorization_rule_id uuid references public.category_rules (id) on delete set null,
  add column import_batch_id uuid references public.import_batches (id) on delete set null;
create index transactions_rule_idx on public.transactions (categorization_rule_id);
create index transactions_import_batch_idx on public.transactions (import_batch_id);
create index transactions_pending_idx on public.transactions (household_id, confirmation_status)
  where confirmation_status = 'pending_review' and deleted_at is null;

create trigger category_rules_set_updated_at before update on public.category_rules
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Integridade entre domicílios (inclui as novas referências)
-- ---------------------------------------------------------------------------
create or replace function public.assert_same_household()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  ref record;
begin
  for ref in
    select * from (values
      ('people', to_jsonb(new) ->> 'person_id'),
      ('accounts', to_jsonb(new) ->> 'account_id'),
      ('subcategories', to_jsonb(new) ->> 'subcategory_id'),
      ('planned_items', to_jsonb(new) ->> 'planned_item_id'),
      ('income_sources', to_jsonb(new) ->> 'income_source_id'),
      ('fixed_expenses', to_jsonb(new) ->> 'fixed_expense_id'),
      ('transactions', to_jsonb(new) ->> 'possible_duplicate_of'),
      ('transactions', to_jsonb(new) ->> 'transaction_id'),
      ('transactions', to_jsonb(new) ->> 'other_id'),
      ('category_rules', to_jsonb(new) ->> 'categorization_rule_id'),
      ('import_batches', to_jsonb(new) ->> 'import_batch_id')
    ) as v(tbl, ref_id)
    where ref_id is not null
  loop
    if not exists (
      select 1 from (
        select household_id from public.people where ref.tbl = 'people' and id = ref.ref_id::uuid
        union all select household_id from public.accounts where ref.tbl = 'accounts' and id = ref.ref_id::uuid
        union all select household_id from public.subcategories where ref.tbl = 'subcategories' and id = ref.ref_id::uuid
        union all select household_id from public.planned_items where ref.tbl = 'planned_items' and id = ref.ref_id::uuid
        union all select household_id from public.income_sources where ref.tbl = 'income_sources' and id = ref.ref_id::uuid
        union all select household_id from public.fixed_expenses where ref.tbl = 'fixed_expenses' and id = ref.ref_id::uuid
        union all select household_id from public.transactions where ref.tbl = 'transactions' and id = ref.ref_id::uuid
        union all select household_id from public.category_rules where ref.tbl = 'category_rules' and id = ref.ref_id::uuid
        union all select household_id from public.import_batches where ref.tbl = 'import_batches' and id = ref.ref_id::uuid
      ) h where h.household_id = new.household_id
    ) then
      raise exception 'Referência % inválida para este domicílio', ref.tbl using errcode = '23503';
    end if;
  end loop;

  if (to_jsonb(new) ->> 'category_id') is not null and not exists (
    select 1 from public.categories c
    where c.id = (to_jsonb(new) ->> 'category_id')::uuid
      and (c.household_id is null or c.household_id = new.household_id)
  ) then
    raise exception 'Categoria inválida para este domicílio' using errcode = '23503';
  end if;

  return new;
end;
$$;
revoke all on function public.assert_same_household() from public, anon, authenticated;

create trigger category_rules_same_household before insert or update on public.category_rules
  for each row execute function public.assert_same_household();
create trigger duplicate_decisions_same_household before insert or update on public.duplicate_decisions
  for each row execute function public.assert_same_household();

-- ---------------------------------------------------------------------------
-- RLS das novas tabelas
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on public.category_rules to authenticated;
grant select, insert, update on public.import_batches to authenticated;
grant select, insert on public.duplicate_decisions to authenticated;

do $$
declare t text;
begin
  foreach t in array array['category_rules', 'import_batches', 'duplicate_decisions']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format($f$
      create policy %1$I_household on public.%1$I for all to authenticated
        using (household_id in (select private.current_household_ids()))
        with check (household_id in (select private.current_household_ids()))
    $f$, t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Deduplicação entre origens (mesma regra de packages/dedup)
-- ---------------------------------------------------------------------------
create or replace function private.merchants_compatible(a text, b text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select a is null or b is null or a = '' or b = '' or a = b
    or string_to_array(a, ' ') <@ string_to_array(b, ' ')
    or string_to_array(b, ' ') <@ string_to_array(a, ' ')
    or extensions.similarity(a, b) >= 0.6;
$$;

create or replace function public.flag_possible_duplicate()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_on date;
  candidate uuid;
begin
  if new.amount_cents is null or new.deleted_at is not null or new.possible_duplicate_of is not null
     or new.confirmation_status = 'ignored' then
    return new;
  end if;
  new_on := (new.occurred_at at time zone 'America/Sao_Paulo')::date;

  select t.id into candidate
  from public.transactions t
  where t.household_id = new.household_id
    and t.id <> new.id
    and t.deleted_at is null
    and t.confirmation_status <> 'ignored'
    and t.source <> new.source
    and t.type = new.type
    and t.amount_cents = new.amount_cents
    and (
      case
        when t.occurred_at_precision = 'date_only' or new.occurred_at_precision = 'date_only'
          then t.occurred_on = new_on
        else abs(extract(epoch from (t.occurred_at - new.occurred_at))) <= 48 * 3600
      end
    )
    and private.merchants_compatible(t.merchant_normalized, new.merchant_normalized)
    and not exists (
      select 1 from public.duplicate_decisions d
      where (d.transaction_id = new.id and d.other_id = t.id) or (d.transaction_id = t.id and d.other_id = new.id)
    )
  order by abs(extract(epoch from (t.occurred_at - new.occurred_at))), t.created_at
  limit 1;

  if candidate is not null then
    new.possible_duplicate_of := candidate;
    -- Só conta depois que o usuário decidir (doc 04 §4.2).
    new.confirmation_status := 'pending_review';
  end if;
  return new;
end;
$$;
revoke all on function public.flag_possible_duplicate() from public, anon, authenticated;

create trigger transactions_flag_duplicate before insert on public.transactions
  for each row execute function public.flag_possible_duplicate();

-- ---------------------------------------------------------------------------
-- Transação vinculada a um item previsto liquida esse item (e desfaz ao desvincular/excluir)
-- ---------------------------------------------------------------------------
create or replace function private.refresh_planned_status(p_item uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  settled boolean;
begin
  if p_item is null then
    return;
  end if;
  select exists (
    select 1 from public.transactions t
    where t.planned_item_id = p_item and t.deleted_at is null and t.confirmation_status = 'confirmed'
  ) into settled;

  update public.planned_items p
  set status = case
    when settled then case when p.source_type = 'income' then 'received' else 'paid' end
    else 'pending'
  end
  where p.id = p_item
    and p.status <> 'skipped'
    and p.status <> case
      when settled then case when p.source_type = 'income' then 'received' else 'paid' end
      else 'pending'
    end;
end;
$$;
revoke all on function private.refresh_planned_status(uuid) from public, anon;
grant execute on function private.refresh_planned_status(uuid) to authenticated;

create or replace function public.sync_planned_from_transaction()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.refresh_planned_status(new.planned_item_id);
  elsif tg_op = 'DELETE' then
    perform private.refresh_planned_status(old.planned_item_id);
  else
    perform private.refresh_planned_status(old.planned_item_id);
    if new.planned_item_id is distinct from old.planned_item_id then
      perform private.refresh_planned_status(new.planned_item_id);
    end if;
  end if;
  return null;
end;
$$;
revoke all on function public.sync_planned_from_transaction() from public, anon, authenticated;

create trigger transactions_sync_planned
  after insert or delete or update of planned_item_id, confirmation_status, deleted_at on public.transactions
  for each row execute function public.sync_planned_from_transaction();

-- Desfazer "paga/recebida" também desvincula lançamentos manuais/importados.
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
    update public.transactions set planned_item_id = null where planned_item_id = p.id;
    update public.planned_items set status = 'pending' where id = p.id and status <> 'pending';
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

  -- O gatilho já marca como paga; se o lançamento caiu como possível duplicidade,
  -- a conta ainda foi paga (o usuário acabou de dizer isso).
  update public.planned_items
  set status = case when p.source_type = 'income' then 'received' else 'paid' end
  where id = p.id and status = 'pending';
end;
$$;

-- ---------------------------------------------------------------------------
-- Domicílio do usuário (cada usuário tem um; membros múltiplos ficam para depois)
-- ---------------------------------------------------------------------------
create or replace function private.my_household()
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select household_id from public.household_members where user_id = (select auth.uid())
  order by created_at limit 1;
$$;
revoke all on function private.my_household() from public, anon;
grant execute on function private.my_household() to authenticated;

-- ---------------------------------------------------------------------------
-- Importação: insere as linhas já interpretadas e categorizadas no aparelho.
-- Idempotente por (household, 'import', external_id).
-- ---------------------------------------------------------------------------
create or replace function public.import_transactions(p_batch jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  hid uuid := private.my_household();
  batch_id uuid;
  r jsonb;
  total int;
  v_ins int := 0;
  v_dup int := 0;
  v_flagged int := 0;
  v_pending int := 0;
  new_id uuid;
  new_status text;
  new_dup uuid;
begin
  if hid is null then
    raise exception 'Domicílio não encontrado' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_batch -> 'rows') <> 'array' then
    raise exception 'Lote inválido' using errcode = '22023';
  end if;
  total := jsonb_array_length(p_batch -> 'rows');
  if total = 0 or total > 5000 then
    raise exception 'O arquivo deve ter entre 1 e 5000 lançamentos' using errcode = '22023';
  end if;

  insert into public.import_batches (household_id, format, rows_total, period_start, period_end)
  select hid, p_batch ->> 'format', total, min((x ->> 'occurred_on')::date), max((x ->> 'occurred_on')::date)
  from jsonb_array_elements(p_batch -> 'rows') x
  returning id into batch_id;

  for r in select * from jsonb_array_elements(p_batch -> 'rows')
  loop
    if coalesce(r ->> 'external_id', '') = '' then
      raise exception 'Linha sem identificador' using errcode = '22023';
    end if;
    insert into public.transactions (
      household_id, occurred_at, occurred_at_precision, type, amount_cents, merchant_raw, merchant_normalized,
      description, category_id, payment_method, person_id, account_id, source, external_id,
      categorization_status, categorization_confidence, categorization_rule_id, confirmation_status, import_batch_id
    ) values (
      hid,
      ((r ->> 'occurred_on')::date + time '12:00') at time zone 'America/Sao_Paulo',
      'date_only',
      r ->> 'type',
      (r ->> 'amount_cents')::bigint,
      nullif(left(r ->> 'merchant_raw', 120), ''),
      nullif(left(r ->> 'merchant_normalized', 120), ''),
      nullif(left(r ->> 'description', 200), ''),
      (r ->> 'category_id')::uuid,
      r ->> 'payment_method',
      (r ->> 'person_id')::uuid,
      (r ->> 'account_id')::uuid,
      'import',
      r ->> 'external_id',
      coalesce(r ->> 'categorization_status', 'uncategorized'),
      (r ->> 'categorization_confidence')::numeric,
      (r ->> 'categorization_rule_id')::uuid,
      coalesce(r ->> 'confirmation_status', 'pending_review'),
      batch_id
    )
    on conflict (household_id, source, external_id) where external_id is not null do nothing
    returning id, confirmation_status, possible_duplicate_of into new_id, new_status, new_dup;

    if new_id is null then
      v_dup := v_dup + 1;
    else
      v_ins := v_ins + 1;
      if new_dup is not null then v_flagged := v_flagged + 1; end if;
      if new_status = 'pending_review' then v_pending := v_pending + 1; end if;
    end if;
    new_id := null;
    new_dup := null;
  end loop;

  update public.category_rules cr
  set hits = cr.hits + u.n
  from (
    select (x ->> 'categorization_rule_id')::uuid as rule_id, count(*)::int as n
    from jsonb_array_elements(p_batch -> 'rows') x
    where x ->> 'categorization_rule_id' is not null
    group by 1
  ) u
  where cr.id = u.rule_id;

  update public.import_batches
  set inserted = v_ins, duplicates = v_dup, flagged = v_flagged, pending_review = v_pending
  where id = batch_id;

  return jsonb_build_object('batch_id', batch_id, 'inserted', v_ins, 'duplicates', v_dup, 'flagged', v_flagged,
                            'pending_review', v_pending);
end;
$$;

-- Desfazer importação: exclusão lógica de tudo que veio do lote.
create or replace function public.undo_import(p_batch uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  n int;
begin
  update public.import_batches set undone_at = now() where id = p_batch and undone_at is null;
  if not found then
    raise exception 'Importação não encontrada ou já desfeita' using errcode = 'P0002';
  end if;
  update public.transactions set deleted_at = now()
  where import_batch_id = p_batch and deleted_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Revisão: confirmar categoria (e aprender), aplicar a semelhantes, resolver duplicidade
-- ---------------------------------------------------------------------------
create or replace function public.confirm_transaction(p_tx uuid, p_category uuid, p_learn boolean default true)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  t public.transactions;
  v_rule uuid;
  v_similar int := 0;
begin
  select * into t from public.transactions where id = p_tx and deleted_at is null for update;
  if not found then
    raise exception 'Lançamento não encontrado' using errcode = 'P0002';
  end if;
  if t.possible_duplicate_of is not null then
    raise exception 'Resolva a possível duplicidade antes de confirmar' using errcode = 'P0001';
  end if;
  if t.amount_cents is null then
    raise exception 'Informe o valor antes de confirmar' using errcode = 'P0001';
  end if;
  if p_category is null and t.type <> 'transfer' then
    raise exception 'Escolha uma categoria' using errcode = 'P0001';
  end if;

  if p_learn and p_category is not null and t.merchant_normalized is not null then
    insert into public.category_rules (household_id, match_type, pattern, category_id, hits)
    values (t.household_id, 'merchant_exact', t.merchant_normalized, p_category, 1)
    on conflict (household_id, match_type, pattern, coalesce(source_app, ''))
    do update set category_id = excluded.category_id, active = true, hits = public.category_rules.hits + 1
    returning id into v_rule;
  end if;

  update public.transactions
  set category_id = case when type = 'transfer' then null else p_category end,
      categorization_status = case when type = 'transfer' then 'uncategorized' else 'user_confirmed' end,
      categorization_confidence = case when type = 'transfer' then null else 1 end,
      categorization_rule_id = coalesce(v_rule, categorization_rule_id),
      confirmation_status = 'confirmed'
  where id = p_tx;

  if t.merchant_normalized is not null then
    select count(*) into v_similar from public.transactions
    where household_id = t.household_id and id <> t.id and deleted_at is null
      and confirmation_status = 'pending_review' and possible_duplicate_of is null
      and type = t.type and merchant_normalized = t.merchant_normalized and amount_cents is not null;
  end if;

  return jsonb_build_object('rule_id', v_rule, 'similar_pending', v_similar);
end;
$$;

-- Aplica a categoria confirmada aos lançamentos pendentes do mesmo estabelecimento (com aceite do usuário).
create or replace function public.apply_category_to_similar(p_tx uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  t public.transactions;
  n int;
begin
  select * into t from public.transactions where id = p_tx and deleted_at is null;
  if not found or t.merchant_normalized is null or t.confirmation_status <> 'confirmed' then
    raise exception 'Lançamento de referência inválido' using errcode = 'P0001';
  end if;
  update public.transactions
  set category_id = t.category_id,
      categorization_status = case when type = 'transfer' then 'uncategorized' else 'user_confirmed' end,
      categorization_confidence = case when type = 'transfer' then null else 1 end,
      categorization_rule_id = t.categorization_rule_id,
      confirmation_status = 'confirmed'
  where household_id = t.household_id and id <> t.id and deleted_at is null
    and confirmation_status = 'pending_review' and possible_duplicate_of is null
    and type = t.type and merchant_normalized = t.merchant_normalized and amount_cents is not null;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- "São a mesma" (mescla, mantendo a mais antiga e completando dados) ou "São diferentes".
create or replace function public.resolve_duplicate(p_tx uuid, p_same boolean)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  t public.transactions;
  k public.transactions;
begin
  select * into t from public.transactions where id = p_tx and deleted_at is null for update;
  if not found or t.possible_duplicate_of is null then
    raise exception 'Nenhuma duplicidade pendente para este lançamento' using errcode = 'P0001';
  end if;
  select * into k from public.transactions where id = t.possible_duplicate_of for update;

  if p_same and k.deleted_at is null then
    update public.transactions
    set merchant_raw = coalesce(merchant_raw, t.merchant_raw),
        merchant_normalized = coalesce(merchant_normalized, t.merchant_normalized),
        description = coalesce(description, t.description),
        category_id = coalesce(category_id, t.category_id),
        categorization_status = case when category_id is null and t.category_id is not null
                                     then t.categorization_status else categorization_status end,
        payment_method = coalesce(payment_method, t.payment_method),
        account_id = coalesce(account_id, t.account_id),
        institution_id = coalesce(institution_id, t.institution_id),
        person_id = coalesce(person_id, t.person_id),
        planned_item_id = coalesce(planned_item_id, t.planned_item_id),
        notes = coalesce(notes, t.notes)
    where id = k.id;
    update public.transactions set deleted_at = now(), planned_item_id = null where id = t.id;
    return k.id;
  end if;

  insert into public.duplicate_decisions (household_id, transaction_id, other_id)
  values (t.household_id, t.id, t.possible_duplicate_of)
  on conflict do nothing;
  update public.transactions
  set possible_duplicate_of = null,
      confirmation_status = case
        when type = 'transfer' or categorization_status in ('auto', 'user_confirmed') then 'confirmed'
        else 'pending_review'
      end
  where id = t.id;
  return t.id;
end;
$$;

-- Histórico de confirmações por estabelecimento (passo 3 da categorização).
create or replace function public.categorization_history()
returns table (merchant_normalized text, category_id uuid, confirmations integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select t.merchant_normalized, t.category_id, count(*)::int
  from public.transactions t
  where t.household_id = private.my_household()
    and t.deleted_at is null
    and t.confirmation_status = 'confirmed'
    and t.categorization_status = 'user_confirmed'
    and t.merchant_normalized is not null
    and t.category_id is not null
  group by 1, 2;
$$;

do $$
declare f text;
begin
  foreach f in array array['import_transactions(jsonb)', 'undo_import(uuid)', 'confirm_transaction(uuid, uuid, boolean)',
                           'apply_category_to_similar(uuid)', 'resolve_duplicate(uuid, boolean)',
                           'categorization_history()']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;
