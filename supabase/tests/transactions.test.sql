-- Lançamentos: deduplicação, vínculo com previstos, importação, revisão e aprendizado.
begin;
select plan(47);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e5', 'e@example.test'),
  ('00000000-0000-0000-0000-0000000000f6', 'f@example.test');

create temp table ctx as
select
  (select household_id from public.household_members where user_id = '00000000-0000-0000-0000-0000000000e5') as he,
  (select household_id from public.household_members where user_id = '00000000-0000-0000-0000-0000000000f6') as hf,
  (select id from public.categories where slug = 'alimentacao-fora') as fora,
  (select id from public.categories where slug = 'mercado') as mercado,
  (select id from public.categories where slug = 'habitacao') as habitacao;
grant select on ctx to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e5"}', true);

-- ===== Deduplicação entre origens =====
insert into public.transactions (id, household_id, occurred_at, type, amount_cents, merchant_normalized, source, category_id,
                                 categorization_status)
select '10000000-0000-0000-0000-000000000001', he, '2026-12-10 15:00-03', 'expense', 5290, 'IFOOD', 'manual', fora,
       'user_confirmed' from ctx;

insert into public.transactions (id, household_id, occurred_at, type, amount_cents, merchant_normalized, source)
select '10000000-0000-0000-0000-000000000003', he, '2026-12-10 15:05-03', 'expense', 5290, 'IFOOD', 'manual' from ctx;
select is((select possible_duplicate_of from public.transactions where id = '10000000-0000-0000-0000-000000000003'),
          null, 'mesma origem (dois pedidos iguais) não é sinalizada');

insert into public.transactions (id, household_id, occurred_at, occurred_at_precision, type, amount_cents, merchant_normalized,
                                 source, external_id)
select '10000000-0000-0000-0000-000000000002', he, '2026-12-10 12:00-03', 'date_only', 'expense', 5290, 'IFOOD RESTAURANTE',
       'import', 'x1' from ctx;
select is((select possible_duplicate_of from public.transactions where id = '10000000-0000-0000-0000-000000000002'),
          '10000000-0000-0000-0000-000000000001'::uuid, 'extrato + lançamento manual iguais → possível duplicidade');
select is((select confirmation_status from public.transactions where id = '10000000-0000-0000-0000-000000000002'),
          'pending_review', 'duplicata não conta até o usuário decidir');

insert into public.transactions (id, household_id, occurred_at, type, amount_cents, merchant_normalized, source, external_id)
select '10000000-0000-0000-0000-000000000004', he, '2026-12-13 15:01-03', 'expense', 5290, 'IFOOD', 'import', 'x2' from ctx;
select is((select possible_duplicate_of from public.transactions where id = '10000000-0000-0000-0000-000000000004'),
          null, 'fora da janela de 48 h não é sinalizada');

insert into public.transactions (id, household_id, occurred_at, type, amount_cents, merchant_normalized, source, external_id)
select '10000000-0000-0000-0000-000000000005', he, '2026-12-10 16:00-03', 'expense', 5290, 'RAPPI', 'import', 'x3' from ctx;
select is((select possible_duplicate_of from public.transactions where id = '10000000-0000-0000-0000-000000000005'),
          null, 'estabelecimento diferente não é sinalizado');

insert into public.transactions (id, household_id, occurred_at, type, amount_cents, merchant_normalized, source, external_id)
select '10000000-0000-0000-0000-000000000006', he, '2026-12-10 16:00-03', 'expense', 5290, null, 'import', 'x4' from ctx;
select isnt((select possible_duplicate_of from public.transactions where id = '10000000-0000-0000-0000-000000000006'),
            null, 'estabelecimento vazio é compatível');

select is(private.merchants_compatible('MERCADO LIVRE', 'MERCADOLIVRE'), true, 'similaridade ≥ 0,6');
select is(private.merchants_compatible('CARREFOUR', 'EXTRA'), false, 'nomes diferentes');

-- ===== Resolver duplicidade =====
select throws_ok($$ select public.confirm_transaction('10000000-0000-0000-0000-000000000002', (select fora from ctx)) $$,
                 'P0001', 'Resolva a possível duplicidade antes de confirmar', 'não confirma duplicata pendente');

update public.transactions set description = 'Pedido do sábado' where id = '10000000-0000-0000-0000-000000000002';
select is(public.resolve_duplicate('10000000-0000-0000-0000-000000000002', true),
          '10000000-0000-0000-0000-000000000001'::uuid, '"São a mesma" mantém a mais antiga');
select isnt((select deleted_at from public.transactions where id = '10000000-0000-0000-0000-000000000002'), null,
            'a outra é excluída (logicamente)');
select is((select description from public.transactions where id = '10000000-0000-0000-0000-000000000001'),
          'Pedido do sábado', 'dados que faltavam são completados');
select is((select amount_cents from public.transactions where id = '10000000-0000-0000-0000-000000000001'), 5290::bigint,
          'valor original preservado');

select is(public.resolve_duplicate('10000000-0000-0000-0000-000000000006', false),
          '10000000-0000-0000-0000-000000000006'::uuid, '"São diferentes"');
select is((select possible_duplicate_of from public.transactions where id = '10000000-0000-0000-0000-000000000006'), null,
          'sinal removido');
select is((select confirmation_status from public.transactions where id = '10000000-0000-0000-0000-000000000006'),
          'pending_review', 'sem categoria continua aguardando revisão');
select is((select count(*)::int from public.duplicate_decisions), 1, 'decisão registrada');

-- ===== Importação =====
select is(public.import_transactions(jsonb_build_object('format', 'csv', 'rows', jsonb_build_array(
  jsonb_build_object('external_id', 'csv:a', 'occurred_on', '2026-12-02', 'type', 'expense', 'amount_cents', 12345,
                     'merchant_raw', 'SUPERMERCADO BOM', 'merchant_normalized', 'SUPERMERCADO BOM',
                     'category_id', (select mercado from ctx), 'categorization_status', 'auto',
                     'categorization_confidence', 0.99, 'confirmation_status', 'confirmed'),
  jsonb_build_object('external_id', 'csv:b', 'occurred_on', '2026-12-03', 'type', 'expense', 'amount_cents', 3000,
                     'merchant_raw', 'PADARIA ZE', 'merchant_normalized', 'PADARIA ZE',
                     'confirmation_status', 'pending_review'),
  jsonb_build_object('external_id', 'csv:c', 'occurred_on', '2026-12-04', 'type', 'expense', 'amount_cents', 3000,
                     'merchant_raw', 'PADARIA ZE', 'merchant_normalized', 'PADARIA ZE',
                     'confirmation_status', 'pending_review'))))
  - 'batch_id',
  '{"inserted": 3, "duplicates": 0, "flagged": 0, "pending_review": 2}'::jsonb, 'importa lote');

select is(public.import_transactions(jsonb_build_object('format', 'csv', 'rows', jsonb_build_array(
  jsonb_build_object('external_id', 'csv:a', 'occurred_on', '2026-12-02', 'type', 'expense', 'amount_cents', 12345),
  jsonb_build_object('external_id', 'csv:d', 'occurred_on', '2026-12-05', 'type', 'income', 'amount_cents', 100000,
                     'institution_id', (select id from public.institutions where code = 'bradesco')))))
  - 'batch_id',
  '{"inserted": 1, "duplicates": 1, "flagged": 0, "pending_review": 1}'::jsonb, 'reimportar não duplica (idempotente)');

select is((select occurred_on from public.transactions where external_id = 'csv:a'), '2026-12-02'::date,
          'data do extrato preservada no fuso de São Paulo');
select is((select occurred_at_precision from public.transactions where external_id = 'csv:a'), 'date_only',
          'extrato não inventa horário');
select is((select count(*)::int from public.import_batches), 2, 'lotes registrados');
select is((select i.code from public.transactions t join public.institutions i on i.id = t.institution_id
           where t.external_id = 'csv:d'), 'bradesco', 'importação grava a instituição escolhida');
select is((select array_agg(tablename::text order by tablename) from pg_publication_tables
           where pubname = 'supabase_realtime' and schemaname = 'public'),
          array['budgets', 'planned_items', 'transactions'], 'painel recebe avisos do Realtime');

select throws_ok($$ select public.import_transactions('{"format":"csv","rows":[]}'::jsonb) $$, '22023', null,
                 'lote vazio recusado');

-- ===== Revisão e aprendizado =====
select is(public.confirm_transaction((select id from public.transactions where external_id = 'csv:b'),
                                     (select fora from ctx), true) ->> 'similar_pending', '1',
          'confirma e avisa que há 1 semelhante pendente');
select is((select pattern from public.category_rules where match_type = 'merchant_exact'), 'PADARIA ZE',
          'regra aprendida pelo estabelecimento');
select is((select confirmation_status || '/' || categorization_status from public.transactions where external_id = 'csv:b'),
          'confirmed/user_confirmed', 'lançamento confirmado pelo usuário');
select is(public.apply_category_to_similar((select id from public.transactions where external_id = 'csv:b')), 1,
          'aplica aos semelhantes com aceite');
select is((select category_id from public.transactions where external_id = 'csv:c'), (select fora from ctx),
          'semelhante recebe a mesma categoria');
select is((select confirmations from public.categorization_history() where merchant_normalized = 'PADARIA ZE'), 2,
          'histórico conta confirmações do usuário');

select is(public.confirm_transaction((select id from public.transactions where external_id = 'csv:b'),
                                     (select mercado from ctx), true) ->> 'rule_id' is not null, true,
          'corrigir de novo atualiza a regra');
select is((select category_id from public.category_rules where pattern = 'PADARIA ZE'), (select mercado from ctx),
          'regra passa a apontar para a nova categoria');
select is((select count(*)::int from public.category_rules), 1, 'sem regras repetidas');

select throws_ok($$ select public.confirm_transaction((select id from public.transactions where external_id = 'csv:d'), null) $$,
                 'P0001', 'Escolha uma categoria', 'receita/despesa exige categoria');

-- ===== Desfazer importação =====
select is(public.undo_import((select id from public.import_batches order by created_at, id limit 1 offset 0)) >= 0, true,
          'desfaz importação');
select is((select count(*)::int from public.transactions where source = 'import' and deleted_at is null
           and import_batch_id = (select id from public.import_batches where undone_at is not null)), 0,
          'lançamentos do lote excluídos');

-- ===== Vínculo com item previsto =====
insert into public.fixed_expenses (household_id, name, amount_cents, due_day, category_id)
select he, 'Aluguel', 250000, 10, habitacao from ctx;
select public.ensure_month('2026-12-01');

insert into public.transactions (id, household_id, occurred_at, type, amount_cents, source, category_id,
                                 categorization_status, planned_item_id)
select '10000000-0000-0000-0000-000000000010', he, '2026-12-10 09:00-03', 'expense', 249000, 'manual', habitacao,
       'user_confirmed', (select id from public.planned_items limit 1) from ctx;
select is((select status from public.planned_items), 'paid', 'lançamento vinculado marca a conta como paga');

update public.transactions set deleted_at = now() where id = '10000000-0000-0000-0000-000000000010';
select is((select status from public.planned_items), 'pending', 'excluir o lançamento volta a conta para pendente');

update public.transactions set deleted_at = null where id = '10000000-0000-0000-0000-000000000010';
select is((select status from public.planned_items), 'paid', 'desfazer a exclusão marca como paga de novo');

update public.transactions set planned_item_id = null where id = '10000000-0000-0000-0000-000000000010';
select is((select status from public.planned_items), 'pending', 'desvincular volta para pendente');

update public.transactions set planned_item_id = (select id from public.planned_items limit 1)
where id = '10000000-0000-0000-0000-000000000010';
select lives_ok($$ select public.settle_planned_item((select id from public.planned_items limit 1), false) $$,
                'desmarcar como paga');
select is((select planned_item_id from public.transactions where id = '10000000-0000-0000-0000-000000000010'), null,
          'desmarcar também desvincula o lançamento manual');
select is((select status from public.planned_items), 'pending', 'conta pendente');

-- ===== Isolamento =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f6"}', true);
select is((select count(*)::int from public.category_rules), 0, 'F não vê regras de E');
select is((select count(*)::int from public.import_batches), 0, 'F não vê importações de E');
select throws_ok($$ select public.resolve_duplicate('10000000-0000-0000-0000-000000000006', true) $$, 'P0001', null,
                 'F não resolve duplicidade de E');

select * from finish();
rollback;
