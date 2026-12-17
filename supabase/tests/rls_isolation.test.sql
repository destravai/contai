-- Isolamento entre usuários (RLS). Roda com `supabase test db` ou scripts/db/test-local.sh.
begin;
select plan(26);

-- Dois usuários → cada um ganha perfil + domicílio pelo gatilho
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.test', '{"display_name":"Ana"}'),
  ('00000000-0000-0000-0000-0000000000b2', 'b@example.test', '{}');

select is((select count(*)::int from public.profiles), 2, 'gatilho cria um perfil por usuário');
select is((select count(*)::int from public.households), 2, 'gatilho cria um domicílio por usuário');
select is((select display_name from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'),
          'Ana', 'nome vem dos metadados do cadastro');

create temp table ids as
select
  (select household_id from public.household_members where user_id = '00000000-0000-0000-0000-0000000000a1') as ha,
  (select household_id from public.household_members where user_id = '00000000-0000-0000-0000-0000000000b2') as hb,
  (select id from public.categories where slug = 'mercado') as cat_mercado;
grant select on ids to authenticated, anon;

-- Dados do usuário B (criados como superusuário)
insert into public.transactions (household_id, occurred_at, type, amount_cents, category_id)
select hb, '2026-12-10 12:00-03', 'expense', 5000, cat_mercado from ids;
insert into public.people (household_id, name) select hb, 'Pessoa B' from ids;

-- ===== Como usuário A =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', true);

select is((select count(*)::int from public.profiles), 1, 'A vê só o próprio perfil');
select is((select count(*)::int from public.households), 1, 'A vê só o próprio domicílio');
select is((select count(*)::int from public.household_members), 1, 'A vê só a própria associação');
select is((select count(*)::int from public.transactions), 0, 'A não vê transações de B');
select is((select count(*)::int from public.people), 0, 'A não vê pessoas de B');
select ok((select count(*) from public.categories where household_id is null) >= 20, 'A vê categorias padrão');
select ok((select count(*) from public.institutions) >= 3, 'A vê o catálogo de instituições');

select lives_ok(
  $$ insert into public.transactions (household_id, occurred_at, type, amount_cents, category_id)
     select ha, '2026-12-11 09:30-03', 'expense', 1234, cat_mercado from ids $$,
  'A lança transação no próprio domicílio');
select is((select created_by from public.transactions limit 1),
          '00000000-0000-0000-0000-0000000000a1'::uuid, 'created_by preenchido com auth.uid()');

select throws_ok(
  $$ insert into public.transactions (household_id, occurred_at, type, amount_cents)
     select hb, now(), 'expense', 1 from ids $$,
  '42501', null, 'A não insere no domicílio de B');

select throws_ok(
  $$ insert into public.categories (household_id, name, kind) values (null, 'Hack', 'variable') $$,
  '42501', null, 'A não cria categoria do sistema');

update public.categories set name = 'X' where slug = 'mercado';
select is((select name from public.categories where slug = 'mercado'), 'Mercado', 'categoria padrão intacta');

-- Update/delete em linhas de B afetam zero linhas
update public.people set name = 'invadido';
delete from public.transactions where amount_cents = 5000;

select throws_ok(
  $$ update public.households set id = gen_random_uuid() $$,
  '42501', null, 'A não altera o id do domicílio');

select throws_ok(
  $$ insert into public.household_members (household_id, user_id)
     select hb, '00000000-0000-0000-0000-0000000000a1' from ids $$,
  '42501', null, 'A não se adiciona ao domicílio de B');

-- ===== Como anon =====
reset role;
set local role anon;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select count(*) from public.transactions $$, '42501', null, 'anon não lê transações');
select throws_ok($$ select count(*) from public.categories $$, '42501', null, 'anon não lê categorias');

-- ===== De volta como superusuário: verificações =====
reset role;
select is((select name from public.people where household_id = (select hb from ids)), 'Pessoa B',
          'update de A não alterou dados de B');
select is((select count(*)::int from public.transactions where household_id = (select hb from ids)), 1,
          'delete de A não apagou dados de B');

-- Referência cruzada entre domicílios é bloqueada pelo gatilho
select throws_ok(
  $$ insert into public.transactions (household_id, occurred_at, type, amount_cents, person_id)
     select ha, now(), 'expense', 100, (select id from public.people where household_id = ids.hb) from ids $$,
  '23503', null, 'não referencia pessoa de outro domicílio');

-- Regras de integridade das transações
select throws_ok(
  $$ insert into public.transactions (household_id, occurred_at, type, amount_cents)
     select ha, now(), 'expense', -1 from ids $$,
  '23514', null, 'valor negativo é rejeitado');
select throws_ok(
  $$ insert into public.transactions (household_id, occurred_at, type, amount_cents, confirmation_status)
     select ha, now(), 'expense', null, 'confirmed' from ids $$,
  '23514', null, 'transação confirmada exige valor');
select lives_ok(
  $$ insert into public.transactions (household_id, occurred_at, type, amount_cents, confirmation_status)
     select ha, now(), 'expense', null, 'pending_review' from ids $$,
  'transação em revisão pode não ter valor');

-- Competência no fuso de São Paulo: 31/12 22:30 local = 01/01 01:30 UTC
insert into public.transactions (household_id, occurred_at, type, amount_cents, description)
select ha, '2027-01-01 01:30:00+00', 'expense', 10, 'virada' from ids;
select is((select competence_month from public.transactions where description = 'virada'), '2026-12-01'::date,
          'competência calculada no fuso America/Sao_Paulo');

select * from finish();
rollback;
