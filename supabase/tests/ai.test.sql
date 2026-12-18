-- IA: consentimento opcional na trilha imutável e limite diário de uso por usuário.
begin;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'e@example.test'),
  ('00000000-0000-0000-0000-0000000000f2', 'f@example.test');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1"}', true);

select is((select count(*)::int from public.ai_consent_status()), 0, 'sem decisão, sem consentimento');
select throws_ok($$ select public.consume_ai_quota() $$, '42501', 'ai_consent_required',
                 'sem consentimento a IA não é usada');
select throws_ok($$ select public.set_ai_consent(true, '') $$, '22023', null, 'versão do termo obrigatória');

select lives_ok($$ select public.set_ai_consent(true, 'ia-v1') $$, 'concede o consentimento');
select is((select granted from public.ai_consent_status()), true, 'consentimento vigente');
select is(public.consume_ai_quota(), public.ai_daily_limit() - 1, 'primeiro pedido do dia');
select lives_ok($$ select public.record_ai_tokens(1200, 300) $$, 'registra tokens');
select is((select requests || '/' || input_tokens || '/' || output_tokens from public.ai_usage),
          '1/1200/300', 'só contagens são guardadas');

select throws_ok($$ insert into public.ai_usage (user_id, day) values (auth.uid(), current_date + 1) $$,
                 '42501', null, 'uso não é gravado diretamente');
select throws_ok($$ update public.ai_usage set requests = 0 $$, '42501', null, 'uso não é zerado pelo usuário');

-- Esgota o limite.
reset role;
update public.ai_usage set requests = public.ai_daily_limit();
set local role authenticated;
select throws_ok($$ select public.consume_ai_quota() $$, 'P0001', 'ai_quota_exceeded', 'limite diário respeitado');

select lives_ok($$ select public.set_ai_consent(false, 'ia-v1') $$, 'revoga');
select throws_ok($$ select public.consume_ai_quota() $$, '42501', 'ai_consent_required',
                 'revogado, a IA para na hora');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f2"}', true);
select is((select count(*)::int from public.ai_usage) + (select count(*)::int from public.ai_consent_status()),
          0, 'outro usuário não vê uso nem consentimento');

select * from finish();
rollback;
