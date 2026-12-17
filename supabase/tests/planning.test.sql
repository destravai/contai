-- Geração do mês, onboarding e liquidação de previstos.
begin;
select plan(30);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c3', 'c@example.test'),
  ('00000000-0000-0000-0000-0000000000d4', 'd@example.test');

create temp table cats as
select
  (select id from public.categories where slug = 'salario') as salario,
  (select id from public.categories where slug = 'renda-extra') as extra,
  (select id from public.categories where slug = 'habitacao') as habitacao,
  (select id from public.categories where slug = 'educacao') as educacao,
  (select id from public.categories where slug = 'mercado') as mercado,
  (select id from public.categories where slug = 'lazer') as lazer;
grant select on cats to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3"}', true);

-- ===== Onboarding =====
select lives_ok(format($$
  select public.complete_onboarding(%L::jsonb)
$$, jsonb_build_object(
  'month', '2027-02-01',
  'display_name', '  Carla  ',
  'age', 34,
  'members_count', 3,
  'earners_count', 2,
  'people', jsonb_build_array(
    jsonb_build_object('key', 'p1', 'name', 'Carla', 'is_earner', true, 'sort_order', 0),
    jsonb_build_object('key', 'p2', 'name', 'Diego', 'is_earner', true, 'sort_order', 1)),
  'incomes', jsonb_build_array(
    jsonb_build_object('person_key', 'p1', 'name', 'Salário Carla', 'amount_cents', 600000, 'recurrence', 'monthly',
                       'expected_day', 5, 'category_id', (select salario from cats)),
    jsonb_build_object('person_key', 'p2', 'name', 'Salário Diego', 'amount_cents', 450000, 'recurrence', 'monthly',
                       'expected_day', 31, 'category_id', (select salario from cats)),
    jsonb_build_object('name', 'Bônus', 'amount_cents', 100000, 'recurrence', 'none', 'date', '2027-03-15',
                       'category_id', (select extra from cats))),
  'fixed', jsonb_build_array(
    jsonb_build_object('name', 'Aluguel', 'amount_cents', 250000, 'due_day', 10, 'category_id', (select habitacao from cats),
                       'payment_method', 'boleto'),
    jsonb_build_object('name', 'Escola', 'amount_cents', 120000, 'due_day', 31, 'category_id', (select educacao from cats)),
    jsonb_build_object('name', 'Notebook', 'amount_cents', 30000, 'due_day', 15, 'recurrence', 'installments',
                       'installments_total', 2, 'category_id', (select habitacao from cats)),
    jsonb_build_object('name', 'IPVA', 'amount_cents', 90000, 'due_day', 20, 'recurrence', 'yearly',
                       'category_id', (select habitacao from cats))),
  'budgets', jsonb_build_array(
    jsonb_build_object('category_id', (select mercado from cats), 'limit_cents', 150000, 'suggested_cents', 140000),
    jsonb_build_object('category_id', (select lazer from cats), 'limit_cents', 50000))
)), 'onboarding grava tudo de uma vez');

select is((select display_name from public.profiles), 'Carla', 'nome sem espaços extras');
select ok((select birth_year from public.profiles) between 1990 and 2000, 'ano de nascimento derivado da idade');
select is((select members_count from public.households), 3::smallint, 'composição familiar');
select is((select count(*)::int from public.people), 2, 'pessoas criadas');
select is((select p.name from public.income_sources s join public.people p on p.id = s.person_id
           where s.name = 'Salário Diego'), 'Diego', 'receita vinculada à pessoa certa');
select isnt((select onboarding_completed_at from public.profiles), null, 'onboarding marcado como concluído');

-- Previsto de fevereiro/2027
select is((select count(*)::int from public.planned_items where competence_month = '2027-02-01' and source_type = 'income'),
          2, 'fevereiro: só as duas receitas mensais (bônus é de março)');
select is((select due_date from public.planned_items p join public.income_sources s on s.id = p.income_source_id
           where s.name = 'Salário Diego' and p.competence_month = '2027-02-01'),
          '2027-02-28'::date, 'dia 31 vira último dia de fevereiro');
select is((select count(*)::int from public.planned_items where competence_month = '2027-02-01' and source_type = 'fixed_expense'),
          4, 'fevereiro: aluguel, escola, 1ª parcela e IPVA (mês de início)');
select is((select count(*)::int from public.budgets where competence_month = '2027-02-01'), 2, 'orçamentos do mês');

select throws_ok($$ select public.complete_onboarding('{}'::jsonb) $$, 'P0001', null,
                 'onboarding não pode ser refeito');

-- ===== ensure_month =====
select lives_ok($$ select public.ensure_month('2027-03-10') $$, 'gera março');
select is((select count(*)::int from public.planned_items where competence_month = '2027-03-01' and source_type = 'income'),
          3, 'março: duas mensais + bônus eventual');
select is((select count(*)::int from public.planned_items where competence_month = '2027-03-01' and source_type = 'fixed_expense'),
          3, 'março: aluguel, escola e 2ª parcela (IPVA é anual)');
select is((select count(*)::int from public.budgets where competence_month = '2027-03-01'), 2,
          'orçamento herdado do mês anterior');

select public.ensure_month('2027-04-01');
select is((select count(*)::int from public.planned_items p join public.fixed_expenses f on f.id = p.fixed_expense_id
           where f.name = 'Notebook' and p.competence_month = '2027-04-01'), 0, 'parcelamento termina na 2ª parcela');

select public.ensure_month('2027-03-01');
select is((select count(*)::int from public.planned_items where competence_month = '2027-03-01'), 6, 'idempotente');

-- Valor alterado atualiza previsto pendente
update public.fixed_expenses set amount_cents = 260000 where name = 'Aluguel';
select public.ensure_month('2027-03-01');
select is((select p.amount_cents from public.planned_items p join public.fixed_expenses f on f.id = p.fixed_expense_id
           where f.name = 'Aluguel' and p.competence_month = '2027-03-01'), 260000::bigint, 'novo valor no previsto pendente');

-- Desativar remove previsto pendente
update public.fixed_expenses set active = false where name = 'Escola';
select public.ensure_month('2027-03-01');
select is((select count(*)::int from public.planned_items p join public.fixed_expenses f on f.id = p.fixed_expense_id
           where f.name = 'Escola' and p.competence_month = '2027-03-01'), 0, 'despesa desativada sai do previsto');

-- ===== settle_planned_item =====
create temp table item as
select p.id from public.planned_items p join public.fixed_expenses f on f.id = p.fixed_expense_id
where f.name = 'Aluguel' and p.competence_month = '2027-02-01';

select lives_ok($$ select public.settle_planned_item((select id from item), true) $$, 'marca aluguel como pago');
select is((select status from public.planned_items where id = (select id from item)), 'paid', 'status pago');
select is((select count(*)::int from public.transactions where planned_item_id = (select id from item)), 1,
          'cria uma transação vinculada');
select is((select competence_month from public.transactions where planned_item_id = (select id from item)),
          '2027-02-01'::date, 'transação cai no mês do item');
select is((select payment_method from public.transactions where planned_item_id = (select id from item)), 'boleto',
          'herda forma de pagamento');

select public.settle_planned_item((select id from item), true);
select is((select count(*)::int from public.transactions where planned_item_id = (select id from item)), 1,
          'pagar de novo não duplica');

select public.settle_planned_item((select id from item), false);
select is((select status from public.planned_items where id = (select id from item)), 'pending', 'desfazer volta a pendente');
select is((select count(*)::int from public.transactions where planned_item_id = (select id from item)), 0,
          'desfazer remove a transação gerada');

-- ===== Outro usuário não enxerga nem liquida =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d4"}', true);
select throws_ok($$ select public.settle_planned_item((select id from item), true) $$, 'P0002', null,
                 'usuário D não liquida item de C');
select public.ensure_month('2027-02-01');
select is((select count(*)::int from public.planned_items), 0, 'ensure_month de D não gera nada com dados de C');

select * from finish();
rollback;
