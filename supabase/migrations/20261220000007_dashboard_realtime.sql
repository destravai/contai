-- Etapa 4 — Painel: Realtime e instituição na importação.

-- ---------------------------------------------------------------------------
-- Realtime: o PWA escuta mudanças para recalcular o painel. Só é enviado o
-- aviso de mudança (as linhas continuam protegidas por RLS); o cliente
-- refaz as consultas.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['transactions', 'planned_items', 'budgets'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Importação: aceita `institution_id` (banco escolhido pelo usuário ao importar),
-- usado no filtro "Instituição financeira" do painel.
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
      description, category_id, payment_method, person_id, account_id, institution_id, source, external_id,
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
      (r ->> 'institution_id')::uuid,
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

