-- Direitos do titular: exportação, apagar dados da captura e excluir a conta.
begin;
select plan(26);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'sozinha@example.test'),
  ('00000000-0000-0000-0000-0000000000d2', 'dona@example.test'),
  ('00000000-0000-0000-0000-0000000000d3', 'membro@example.test'),
  ('00000000-0000-0000-0000-0000000000d4', 'outra@example.test');

select set_config('test.h1', (select household_id::text from public.household_members
                               where user_id = '00000000-0000-0000-0000-0000000000d1'), true);
select set_config('test.h2', (select household_id::text from public.household_members
                               where user_id = '00000000-0000-0000-0000-0000000000d2'), true);
select set_config('test.h3', (select household_id::text from public.household_members
                               where user_id = '00000000-0000-0000-0000-0000000000d3'), true);

-- d3 entra no domicílio de d2 como membro.
delete from public.households where id = current_setting('test.h3')::uuid;
insert into public.household_members (household_id, user_id, role)
values (current_setting('test.h2')::uuid, '00000000-0000-0000-0000-0000000000d3', 'member');

-- Aparelhos: um de d1, um de d2 e um de d3.
insert into public.devices (id, household_id, user_id, install_id) values
  ('00000000-0000-0000-0000-00000000de01', current_setting('test.h1')::uuid, '00000000-0000-0000-0000-0000000000d1', gen_random_uuid()),
  ('00000000-0000-0000-0000-00000000de02', current_setting('test.h2')::uuid, '00000000-0000-0000-0000-0000000000d2', gen_random_uuid()),
  ('00000000-0000-0000-0000-00000000de03', current_setting('test.h2')::uuid, '00000000-0000-0000-0000-0000000000d3', gen_random_uuid());

-- Lançamentos de d1 vindos da captura: um confirmado, um pendente (Bradesco) e um de outro app.
insert into public.transactions (id, household_id, created_by, occurred_at, type, amount_cents, source, confirmation_status) values
  ('00000000-0000-0000-0000-0000000007a1', current_setting('test.h1')::uuid, '00000000-0000-0000-0000-0000000000d1', now(), 'expense', 1000, 'capture', 'confirmed'),
  ('00000000-0000-0000-0000-0000000007a2', current_setting('test.h1')::uuid, '00000000-0000-0000-0000-0000000000d1', now(), 'expense', 2000, 'capture', 'pending_review'),
  ('00000000-0000-0000-0000-0000000007a3', current_setting('test.h1')::uuid, '00000000-0000-0000-0000-0000000000d1', now(), 'expense', 3000, 'capture', 'confirmed'),
  ('00000000-0000-0000-0000-0000000007a4', current_setting('test.h1')::uuid, '00000000-0000-0000-0000-0000000000d1', now(), 'income', 9000, 'manual', 'confirmed'),
  ('00000000-0000-0000-0000-0000000007b1', current_setting('test.h2')::uuid, '00000000-0000-0000-0000-0000000000d2', now(), 'expense', 4000, 'capture', 'pending_review'),
  ('00000000-0000-0000-0000-0000000007b2', current_setting('test.h2')::uuid, '00000000-0000-0000-0000-0000000000d3', now(), 'expense', 5000, 'manual', 'confirmed');

insert into public.captures (household_id, device_id, package_name, posted_at, parse_status, transaction_id, fingerprint) values
  (current_setting('test.h1')::uuid, '00000000-0000-0000-0000-00000000de01', 'com.bradesco', now(), 'parsed', '00000000-0000-0000-0000-0000000007a1', repeat('1', 64)),
  (current_setting('test.h1')::uuid, '00000000-0000-0000-0000-00000000de01', 'com.bradesco', now(), 'parsed', '00000000-0000-0000-0000-0000000007a2', repeat('2', 64)),
  (current_setting('test.h1')::uuid, '00000000-0000-0000-0000-00000000de01', 'com.bradesco', now(), 'not_financial', null, repeat('3', 64)),
  (current_setting('test.h1')::uuid, '00000000-0000-0000-0000-00000000de01', 'com.mercadopago.wallet', now(), 'parsed', '00000000-0000-0000-0000-0000000007a3', repeat('4', 64)),
  (current_setting('test.h2')::uuid, '00000000-0000-0000-0000-00000000de02', 'com.bradesco', now(), 'parsed', '00000000-0000-0000-0000-0000000007b1', repeat('5', 64));

insert into public.push_subscriptions (user_id, household_id, endpoint, p256dh, auth)
values ('00000000-0000-0000-0000-0000000000d1', current_setting('test.h1')::uuid,
        'https://push.example.test/abc', repeat('p', 60), repeat('a', 20));

set local role authenticated;

-- ---------------------------------------------------------------- exportação
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1"}', true);
select set_config('test.export', public.export_my_data()::text, true);
select is(current_setting('test.export')::jsonb ->> 'formato', 'contai-exportacao-v1', 'exportação tem formato versionado');
select is(jsonb_array_length(current_setting('test.export')::jsonb -> 'lancamentos'), 4, 'exporta os lançamentos do domicílio');
select is(jsonb_array_length(current_setting('test.export')::jsonb -> 'capturas'), 4, 'exporta o registro das capturas');
select is(jsonb_array_length(current_setting('test.export')::jsonb -> 'aparelhos'), 1, 'exporta os aparelhos da pessoa');
select ok(jsonb_array_length(current_setting('test.export')::jsonb -> 'categorias') > 0, 'categorias padrão vão junto');
select is(jsonb_array_length(current_setting('test.export')::jsonb -> 'notificacoes_push'), 1, 'exporta a inscrição de push');
select ok(position('push.example.test' in current_setting('test.export')) = 0, 'chaves e endereço do push ficam de fora');
select is(current_setting('test.export')::jsonb -> 'perfil' ->> 'id', '00000000-0000-0000-0000-0000000000d1', 'exporta o próprio perfil');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d3"}', true);
select is(jsonb_array_length(public.export_my_data() -> 'lancamentos'), 2, 'membro exporta os dados do domicílio compartilhado');
select is(jsonb_array_length(public.export_my_data() -> 'aparelhos'), 1, 'mas só os próprios aparelhos');
select is(jsonb_array_length(public.export_my_data() -> 'pessoas_do_domicilio'), 2, 'e a lista de pessoas do domicílio');

-- ---------------------------------------------------------------- apagar dados da captura
select is(public.purge_capture_data(), '{"capturas": 0, "lancamentos": 0}'::jsonb,
          'membro não apaga capturas de aparelho de outra pessoa');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1"}', true);
select is(public.purge_capture_data('com.bradesco', true), '{"capturas": 3, "lancamentos": 1}'::jsonb,
          'apaga as capturas de um app e os pendentes vindos delas');
select is((select count(*)::int from public.transactions where id = '00000000-0000-0000-0000-0000000007a1'), 1,
          'lançamento confirmado fica quando pedido');
select is((select count(*)::int from public.transactions where id = '00000000-0000-0000-0000-0000000007a2'), 0,
          'lançamento pendente sai');
select is((select count(*)::int from public.captures), 1, 'capturas do outro app ficam');
select is(public.purge_capture_data(null, false), '{"capturas": 1, "lancamentos": 1}'::jsonb,
          'apaga tudo da captura, inclusive confirmados');
select is((select count(*)::int from public.transactions), 2, 'lançamentos manuais e já desvinculados ficam');

-- ---------------------------------------------------------------- excluir a conta
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d2"}', true);
select throws_ok($$ select public.delete_my_account() $$, 'P0001',
                 'last_owner: torne outra pessoa dona antes de excluir a conta',
                 'última dona com outras pessoas não exclui a conta');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d3"}', true);
select lives_ok($$ select public.delete_my_account() $$, 'membro exclui a própria conta');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1"}', true);
select lives_ok($$ select public.delete_my_account() $$, 'pessoa sozinha exclui a conta');

reset role;
select is((select count(*)::int from auth.users where id in ('00000000-0000-0000-0000-0000000000d1',
                                                             '00000000-0000-0000-0000-0000000000d3')), 0,
          'contas excluídas');
select is((select count(*)::int from public.households where id = current_setting('test.h1')::uuid), 0,
          'domicílio de quem estava sozinha foi junto');
select is((select count(*)::int from public.household_members where household_id = current_setting('test.h2')::uuid), 1,
          'domicílio compartilhado continua com a dona');
select is((select created_by from public.transactions where id = '00000000-0000-0000-0000-0000000007b2'), null,
          'lançamento do membro fica no domicílio, sem autor');

set local role anon;
select throws_ok($$ select public.delete_my_account() $$, '42501', null, 'anônimo não chama a exclusão');

select * from finish();
rollback;
