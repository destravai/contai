-- Lançamento: aceite dos termos e registro de erros do app.
begin;
select plan(16);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'ana@example.test'),
  ('00000000-0000-0000-0000-0000000000e2', 'bia@example.test');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1"}', true);

-- ---------------------------------------------------------------- termos
select is(public.terms_accepted_version(), null, 'sem aceite ainda');
select lives_ok($$ select public.accept_terms('2026-12-r5') $$, 'aceita a versão atual');
select is(public.terms_accepted_version(), '2026-12-r5', 'versão aceita fica registrada');
select lives_ok($$ select public.accept_terms('2027-01-r6') $$, 'aceita versão nova');
select is(public.terms_accepted_version(), '2027-01-r6', 'vale a última versão aceita');
select throws_ok($$ select public.accept_terms('') $$, '22023', null, 'versão vazia é recusada');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e2"}', true);
select is(public.terms_accepted_version(), null, 'aceite de uma pessoa não vale para outra');

-- ---------------------------------------------------------------- erros
select is(public.report_client_error('error', 'Falha ao salvar R$ 1.234,56 para ana@example.test: "Padaria do Zé"',
                                     '/lancamentos/123?q=x#y', '0.12.0', 'Chrome 131 Android'),
          true, 'erro registrado');
select throws_ok($$ select count(*) from public.client_errors $$, '42501', null, 'erros não são legíveis pela API');
select is(public.report_client_error('outro', 'x'), false, 'tipo desconhecido é ignorado');
select is(public.report_client_error('error', '   '), false, 'mensagem vazia é ignorada');

reset role;
select is((select message from public.client_errors), 'Falha ao salvar R$ #.#,# para [e-mail]: "…"',
          'mensagem sem números, e-mail nem texto digitado');
select is((select route from public.client_errors), '/lancamentos/#', 'rota sem identificadores nem consulta');
select is((select browser from public.client_errors), 'Chrome 131 Android', 'navegador só com família e versão');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e2"}', true);
-- Bia já registrou 1 erro acima: das 40 tentativas, só 29 entram.
select is((select count(*)::int from generate_series(1, 40) g
            where public.report_client_error('error', 'erro em laço')), 29,
          'limite de 30 erros por hora por pessoa');

set local role anon;
select throws_ok($$ select public.report_client_error('error', 'x') $$, '42501', null, 'anônimo não registra');

select * from finish();
rollback;
