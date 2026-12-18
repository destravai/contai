-- Alertas, fechamento mensal, proposta do mês seguinte e inscrições de Web Push.
begin;
select plan(31);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a7', 'g@example.test'),
  ('00000000-0000-0000-0000-0000000000b8', 'h@example.test');

create temp table ctx as
select
  (select household_id from public.household_members where user_id = '00000000-0000-0000-0000-0000000000a7') as hg,
  (select household_id from public.household_members where user_id = '00000000-0000-0000-0000-0000000000b8') as hh,
  (select id from public.categories where slug = 'mercado') as mercado,
  (select id from public.categories where slug = 'lazer') as lazer,
  (select id from public.categories where slug = 'habitacao') as habitacao;
grant select on ctx to authenticated, service_role;

-- Orçamento de dezembro e uma despesa fixa para o job materializar janeiro.
insert into public.budgets (household_id, category_id, competence_month, limit_cents)
select hg, mercado, date '2026-12-01', 100000 from ctx
union all select hg, lazer, date '2026-12-01', 30000 from ctx;
insert into public.fixed_expenses (household_id, name, amount_cents, due_day, category_id, starts_on)
select hg, 'Aluguel', 200000, 10, habitacao, '2026-01-01' from ctx;

-- ===== Job (service role) =====
set local role service_role;
select lives_ok($$ select public.job_ensure_month((select hg from ctx), '2027-01-15') $$,
                'service role materializa o mês de um domicílio');
select is((select count(*)::int from public.planned_items p, ctx
           where p.household_id = ctx.hg and p.competence_month = '2027-01-01'), 1, 'previsto de janeiro criado');
select is((select count(*)::int from public.budgets b, ctx
           where b.household_id = ctx.hg and b.competence_month = '2027-01-01'), 2, 'orçamento herdado de dezembro');
select is((select count(*)::int from public.planned_items p, ctx
           where p.household_id = ctx.hh and p.competence_month = '2027-01-01'), 0, 'outro domicílio intocado');
delete from public.budgets b using ctx where b.household_id = ctx.hg and b.competence_month = '2027-01-01';

insert into public.alerts (household_id, kind, dedupe_key, severity, competence_month, impact_cents, notified_at)
select hh, 'bill_due', 'due:x', 'warning', '2026-12-01', 1000, now() from ctx;

-- ===== Usuário G =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a7"}', true);

select throws_ok($$ select public.job_ensure_month((select hg from ctx), '2027-01-01') $$, '42501', null,
                 'app não chama a função do job');
select throws_ok($$ select public.job_secret('contai_cron_secret') $$, '42501', null,
                 'app não lê segredos do job');

-- Configuração
insert into public.alert_settings (household_id, budget_thresholds) select hg, '{60,90}' from ctx;
select is((select pace_margin_pp from public.alert_settings), 15::smallint, 'padrões preenchidos');
select throws_ok($$ update public.alert_settings set disabled_kinds = '{sync_stale}' $$, '23514', null,
                 'tipo de alerta desconhecido é recusado');
select throws_ok($$ update public.alert_settings set budget_thresholds = '{0}' $$, '23514', null,
                 'limiar fora da faixa é recusado');

-- Alertas: deduplicação e RLS
insert into public.alerts (household_id, kind, dedupe_key, severity, competence_month, impact_cents, payload)
select hg, 'budget_threshold', 'budget:75:m:2026-12', 'warning', '2026-12-01', 25000, '{"threshold":75}' from ctx;
select lives_ok($$
  insert into public.alerts (household_id, kind, dedupe_key, severity, competence_month)
  select hg, 'budget_threshold', 'budget:75:m:2026-12', 'warning', '2026-12-01' from ctx
  on conflict (household_id, dedupe_key) do nothing
$$, 'mesmo fato não duplica');
select is((select count(*)::int from public.alerts), 1, 'só os alertas do próprio domicílio são visíveis');
select throws_ok($$
  insert into public.alerts (household_id, kind, dedupe_key, severity, competence_month)
  select hh, 'pace', 'pace:x', 'info', '2026-12-01' from ctx
$$, '42501', null, 'não grava alerta em outro domicílio');
select throws_ok($$
  insert into public.alerts (household_id, kind, dedupe_key, severity, competence_month, notified_at)
  select hg, 'pace', 'pace:y', 'info', '2026-12-01', now() from ctx
$$, '42501', null, 'app não marca alerta como notificado');
select throws_ok($$
  insert into public.alerts (household_id, kind, dedupe_key, severity, competence_month)
  select hg, 'pace', 'pace:z', 'info', '2026-12-15' from ctx
$$, '23514', null, 'mês de competência precisa ser o dia 1');

update public.alerts set read_at = now(), dismissed_at = now();
select isnt((select dismissed_at from public.alerts), null, 'marca lido e dispensado');
select throws_ok($$ update public.alerts set severity = 'info' $$, '42501', null, 'conteúdo do alerta é imutável');
select throws_ok($$ delete from public.alerts $$, '42501', null, 'histórico de alertas não é apagado pelo app');

-- Fechamento
insert into public.monthly_closings (household_id, competence_month, snapshot, proposal, source)
select hg, '2026-12-01', '{"result":{"resultCents":1}}', '{"lines":[]}', 'user' from ctx;
select lives_ok($$
  insert into public.monthly_closings (household_id, competence_month, snapshot, proposal, source)
  select hg, '2026-12-01', '{"result":{"resultCents":2}}', '{"lines":[]}', 'user' from ctx
  on conflict (household_id, competence_month) do update
    set snapshot = excluded.snapshot, proposal = excluded.proposal, source = excluded.source
$$, 'refazer o fechamento atualiza a fotografia');
select throws_ok($$ update public.monthly_closings set confirmed_at = now() $$, '42501', null,
                 'confirmação só pela função');

select throws_ok(format($$ select public.confirm_closing_proposal('2026-12-01', %L) $$,
  jsonb_build_array(jsonb_build_object('category_id', (select habitacao from ctx), 'limit_cents', 1000))),
  '22023', null, 'categoria fixa não recebe orçamento');
select throws_ok($$ select public.confirm_closing_proposal('2026-11-01', '[]') $$, 'P0002', null,
                 'mês sem fechamento');
select is(public.confirm_closing_proposal('2026-12-01', jsonb_build_array(
            jsonb_build_object('category_id', (select mercado from ctx), 'limit_cents', 104000, 'suggested_cents', 104000),
            jsonb_build_object('category_id', (select lazer from ctx), 'limit_cents', 0))),
          1, 'proposta confirmada');
select is((select limit_cents from public.budgets b, ctx
           where b.category_id = ctx.mercado and b.competence_month = '2027-01-01'), 104000::bigint,
          'orçamento de janeiro gravado');
select is((select count(*)::int from public.budgets b, ctx
           where b.category_id = ctx.lazer and b.competence_month = '2027-01-01'), 0,
          'limite zero remove a categoria (e a herança não a recria)');
select isnt((select confirmed_at from public.monthly_closings), null, 'fechamento marcado como confirmado');

-- Push
select ok(public.save_push_subscription('https://push.example.test/abc', repeat('k', 87), repeat('a', 22)) is not null,
          'inscreve o aparelho');
select is((select show_details from public.push_subscriptions), false, 'conteúdo discreto por padrão');
update public.push_subscriptions set show_details = true;
select throws_ok($$ update public.push_subscriptions set failure_count = 0 $$, '42501', null,
                 'contadores de entrega são do job');

-- ===== Usuário H reaproveita o navegador =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b8"}', true);
select is((select count(*)::int from public.push_subscriptions), 0, 'não vê inscrições de outra conta');
select lives_ok($$ select public.save_push_subscription('https://push.example.test/abc', repeat('k', 87), repeat('a', 22)) $$,
                'mesmo endpoint passa para a nova conta');
select is((select household_id from public.push_subscriptions), (select hh from ctx), 'inscrição agora é do domicílio H');

select * from finish();
rollback;
