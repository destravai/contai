-- Metas de economia, depósitos e recorrências ignoradas: isolamento por domicílio.
begin;
select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a9', 'goal-a@example.test'),
  ('00000000-0000-0000-0000-0000000000b9', 'goal-b@example.test');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a9"}', true);

select lives_ok($$
  insert into public.savings_goals (id, household_id, name, target_cents, target_date)
  values ('00000000-0000-0000-0000-00000000a901', (select household_id from public.household_members where user_id = auth.uid() limit 1),
          'Reserva', 1000000, current_date + 180)
$$, 'cria meta no próprio domicílio');

select throws_ok($$
  insert into public.savings_goals (household_id, name, target_cents)
  values ((select household_id from public.household_members where user_id = auth.uid() limit 1), 'Zero', 0)
$$, '23514', null, 'valor-alvo precisa ser positivo');

select throws_ok($$
  insert into public.savings_goals (household_id, name, target_cents, target_date)
  values ((select household_id from public.household_members where user_id = auth.uid() limit 1), 'Passado', 100, current_date - 400)
$$, '23514', null, 'prazo não pode ser antes do início');

select lives_ok($$
  insert into public.goal_contributions (household_id, goal_id, amount_cents)
  values ((select household_id from public.household_members where user_id = auth.uid() limit 1), '00000000-0000-0000-0000-00000000a901', 50000),
         ((select household_id from public.household_members where user_id = auth.uid() limit 1), '00000000-0000-0000-0000-00000000a901', -10000)
$$, 'registra depósito e retirada');

select throws_ok($$
  insert into public.goal_contributions (household_id, goal_id, amount_cents)
  values ((select household_id from public.household_members where user_id = auth.uid() limit 1), '00000000-0000-0000-0000-00000000a901', 0)
$$, '23514', null, 'depósito zerado é recusado');

select lives_ok($$ update public.savings_goals set name = 'Reserva de emergência', target_date = null $$,
                'edita nome e prazo');
select throws_ok($$ update public.savings_goals set started_on = current_date - 10 $$, '42501', null,
                 'início da meta não é alterado');

select lives_ok($$
  insert into public.recurrence_dismissals (household_id, merchant)
  values ((select household_id from public.household_members where user_id = auth.uid() limit 1), 'NETFLIX')
$$, 'ignora uma recorrência');

-- Guarda o domicílio de A para tentar escrever nele como B.
select set_config('test.hid_a', (select household_id::text from public.household_members where user_id = auth.uid() limit 1), true);

-- Outro usuário
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b9"}', true);
select is((select count(*)::int from public.savings_goals) + (select count(*)::int from public.goal_contributions)
          + (select count(*)::int from public.recurrence_dismissals), 0, 'outro domicílio não vê nada');

select throws_ok($$
  insert into public.goal_contributions (household_id, goal_id, amount_cents)
  values ((select household_id from public.household_members where user_id = auth.uid() limit 1), '00000000-0000-0000-0000-00000000a901', 100)
$$, '23503', null, 'não deposita em meta de outro domicílio');

select throws_ok($$
  insert into public.savings_goals (household_id, name, target_cents)
  values (current_setting('test.hid_a')::uuid, 'Invasão', 100)
$$, '42501', null, 'não cria meta em outro domicílio');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a9"}', true);
select lives_ok($$ delete from public.savings_goals $$, 'apaga a meta');
select is((select count(*)::int from public.goal_contributions), 0, 'depósitos vão junto');

select * from finish();
rollback;
