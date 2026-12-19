-- Domicílio compartilhado: convites, papéis, saída e observações cifradas.
begin;
select plan(32);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'dono@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'convidada@example.test'),
  ('00000000-0000-0000-0000-0000000000c3', 'terceira@example.test');
update public.profiles set display_name = 'Ana', onboarding_completed_at = now()
 where id = '00000000-0000-0000-0000-0000000000c1';
update public.profiles set display_name = 'Bia' where id = '00000000-0000-0000-0000-0000000000c2';

select set_config('test.hid_a', (select household_id::text from public.household_members
                                  where user_id = '00000000-0000-0000-0000-0000000000c1'), true);
select set_config('test.hid_b', (select household_id::text from public.household_members
                                  where user_id = '00000000-0000-0000-0000-0000000000c2'), true);

-- B tem um lançamento próprio, que será descartado ao aceitar.
insert into public.transactions (household_id, occurred_at, type, amount_cents)
values (current_setting('test.hid_b')::uuid, now(), 'expense', 1000);

set local role authenticated;

-- ---------------------------------------------------------------- dono cria convite
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1"}', true);
select set_config('test.token', (select token from public.create_invite()), true);
select is(length(current_setting('test.token')), 43, 'token tem 32 bytes em base64url');
select is((select count(*)::int from public.household_invites), 1, 'dono vê o convite');
select throws_ok($$ select token_hash from public.household_invites $$, '42501', null,
                 'hash do token não é legível pela API');
select throws_ok($$ select * from public.create_invite('00000000-0000-0000-0000-00000000000f', 'v1.aaaaaaaaaaaaaaaaaaaaaaaa') $$,
                 'P0001', null, 'sem proteção ligada, convite não leva chave');

-- ---------------------------------------------------------------- convidada
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2"}', true);
select is((select count(*)::int from public.household_invites), 0, 'quem não é dono não lista convites');
select is(public.invite_preview('token-errado') ->> 'status', 'not_found', 'token errado não é encontrado');
select is(public.invite_preview(current_setting('test.token')) ->> 'status', 'valid', 'prévia do convite válido');
select is(public.invite_preview(current_setting('test.token')) ->> 'household_name', 'Minha casa', 'prévia mostra o nome');
select is(public.invite_preview(current_setting('test.token')) -> 'own' ->> 'transactions', '1',
          'prévia avisa quantos lançamentos serão descartados');
select throws_ok(format('select public.accept_invite(%L)', current_setting('test.token')), 'P0001',
                 'discard_required: aceitar apaga os dados do seu domicílio atual',
                 'aceitar exige confirmar o descarte');
select is(public.accept_invite(current_setting('test.token'), true), current_setting('test.hid_a')::uuid,
          'aceite leva ao domicílio de A');
select is((select count(*)::int from public.transactions), 0, 'B não vê mais o próprio lançamento (domicílio de A vazio)');
select is((select role from public.household_members where user_id = auth.uid()), 'member', 'B entra como membro');
select isnt((select onboarding_completed_at from public.profiles where id = auth.uid()), null,
            'B pula a configuração inicial');
select throws_ok(format('select public.accept_invite(%L, true)', current_setting('test.token')), 'P0001', null,
                 'convite é de uso único');
select is((select count(*)::int from public.household_members_list()), 2, 'B vê as duas pessoas');
select is((select display_name from public.household_members_list() where not is_me), 'Ana', 'com o nome de A');

reset role;
select is((select count(*)::int from public.households where id = current_setting('test.hid_b')::uuid), 0,
          'domicílio antigo de B foi apagado');
set local role authenticated;

-- ---------------------------------------------------------------- papéis
select throws_ok($$ select * from public.create_invite() $$, '42501', null, 'membro não convida pessoas');
select throws_ok($$ select public.remove_member('00000000-0000-0000-0000-0000000000c1') $$, '42501', null,
                 'membro não remove pessoas');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1"}', true);
select throws_ok($$ select public.leave_household() $$, 'P0001', null, 'último dono não pode sair');
select throws_ok($$ select public.set_member_role('00000000-0000-0000-0000-0000000000c1', 'member') $$, 'P0001', null,
                 'domicílio não fica sem dono');

-- ---------------------------------------------------------------- proteção das observações
select lives_ok($$ select public.enable_notes_encryption('00000000-0000-0000-0000-00000000000e',
                    'v1.cccccccccccccccccccccccc', 'v1.wwwwwwwwwwwwwwwwwwwwwwww', 'ssssssssssssssssssssss', 600000) $$,
                'dono liga a proteção');
select throws_ok($$ insert into public.transactions (household_id, occurred_at, type, amount_cents, notes)
                    values (current_setting('test.hid_a')::uuid, now(), 'expense', 500, 'texto claro') $$,
                 'P0001', null, 'observação em texto claro é recusada');
select lives_ok($$ insert into public.transactions (household_id, occurred_at, type, amount_cents, notes_enc)
                   values (current_setting('test.hid_a')::uuid, now(), 'expense', 500, 'v1.nnnnnnnnnnnnnnnnnnnnnnnn') $$,
                'observação cifrada é aceita');
select throws_ok($$ select * from public.create_invite() $$, 'P0001', null, 'convite precisa levar a chave');
select set_config('test.token2', (select token from public.create_invite('00000000-0000-0000-0000-00000000000e',
                                                                          'v1.kkkkkkkkkkkkkkkkkkkkkkkk')), true);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2"}', true);
select is((select count(*)::int from public.member_keys), 0, 'B não vê a chave embrulhada de A');
select throws_ok($$ insert into public.member_keys (household_id, user_id, key_id, wrapped_key, salt, iterations)
                    values (current_setting('test.hid_a')::uuid, auth.uid(), '00000000-0000-0000-0000-00000000000d',
                            'v1.wwwwwwwwwwwwwwwwwwwwwwww', 'ssssssssssssssssssssss', 600000) $$,
                 '42501', null, 'cópia da chave precisa ser da chave atual');
select is(public.invite_preview(current_setting('test.token2')) ->> 'status', 'already_member',
          'membro pode usar link para recuperar a chave');
select lives_ok($$ insert into public.member_keys (household_id, user_id, key_id, wrapped_key, salt, iterations)
                   values (current_setting('test.hid_a')::uuid, auth.uid(), '00000000-0000-0000-0000-00000000000e',
                           'v1.wwwwwwwwwwwwwwwwwwwwwwww', 'ssssssssssssssssssssss', 600000) $$,
                'B grava a própria cópia da chave');

-- ---------------------------------------------------------------- remover
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1"}', true);
select lives_ok($$ select public.remove_member('00000000-0000-0000-0000-0000000000c2') $$, 'dono remove B');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2"}', true);
select isnt((select household_id from public.household_members where user_id = auth.uid()),
            current_setting('test.hid_a')::uuid, 'B ganha um domicílio novo e vazio');

select * from finish();
rollback;
