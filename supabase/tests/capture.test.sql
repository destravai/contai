-- Captura Android: dispositivos, consentimento por app, allowlist no servidor e idempotência.
begin;
select plan(26);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'c@example.test'),
  ('00000000-0000-0000-0000-0000000000d2', 'd@example.test');

create temp table ctx as
select
  (select household_id from public.household_members where user_id = '00000000-0000-0000-0000-0000000000c1') as hc,
  (select id from public.categories where slug = 'mercado') as mercado;
grant select on ctx to authenticated;

create temp table ids (name text primary key, id uuid);
grant select, insert, update on ids to authenticated;

-- Item de captura válido (external_id = 64 hex).
create function pg_temp.item(ext text, pkg text, amount bigint, cat uuid default null) returns jsonb
language sql as $$
  select jsonb_build_object(
    'external_id', repeat(ext, 64 / length(ext)), 'package_name', pkg, 'posted_at', '2026-12-18T15:00:00Z',
    'type', 'expense', 'amount_cents', amount, 'merchant_raw', 'Padaria', 'merchant_normalized', 'PADARIA',
    'payment_method', 'pix', 'category_id', cat, 'parse_status', 'partial')
$$;

-- ===== Usuário C =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1"}', true);

select is((select count(*)::int from public.supported_apps where status = 'calibrating'), 3,
          'catálogo com os 3 apps, todos em calibração');

insert into ids select 'dev', public.register_device('11111111-1111-1111-1111-111111111111', 'Pixel 8', '0.7.0');
select ok((select id from ids where name = 'dev') is not null, 'registra o dispositivo');
select is(public.register_device('11111111-1111-1111-1111-111111111111', 'Pixel 8a', '0.7.1'),
          (select id from ids where name = 'dev'), 'mesma instalação devolve o mesmo dispositivo');
select is((select model from public.devices), 'Pixel 8a', 'atualiza modelo e versão');

select throws_ok($$ insert into public.connected_apps (household_id, device_id, package_name, enabled)
                    select hc, (select id from ids where name = 'dev'), 'com.bradesco', true from ctx $$,
                 '42501', null, 'não liga app direto na tabela (sem consentimento)');
select throws_ok($$ update public.connected_apps set enabled = true $$, '42501', null,
                 'não muda "enabled" direto na tabela');
select throws_ok($$ select public.set_app_consent((select id from ids where name = 'dev'), 'com.whatsapp', true, 'v1') $$,
                 'P0001', null, 'app fora do catálogo não pode ser autorizado');

select lives_ok($$ select public.set_app_consent((select id from ids where name = 'dev'), 'com.mercadopago.wallet', true, 'v1') $$,
                'autoriza o Mercado Pago');
select is((select enabled from public.connected_apps where package_name = 'com.mercadopago.wallet'), true, 'app ligado');
select is((select scope || ':' || action from public.consents),
          'notification_capture:com.mercadopago.wallet:granted', 'consentimento registrado');
select throws_ok($$ update public.consents set action = 'revoked' $$, '42501', null, 'consentimento é imutável');
select throws_ok($$ delete from public.consents $$, '42501', null, 'consentimento não pode ser apagado');

-- Envio
select is(
  (select jsonb_agg(r ->> 'status') from jsonb_array_elements(
     public.ingest_captures((select id from ids where name = 'dev'),
       jsonb_build_array(pg_temp.item('a', 'com.mercadopago.wallet', 1250),
                         pg_temp.item('b', 'com.bradesco', 900),
                         pg_temp.item('c', 'com.mercadopago.wallet', 0),
                         pg_temp.item('e', 'com.mercadopago.wallet', 4500, (select mercado from ctx))))) r),
  '["created", "rejected", "rejected", "created"]'::jsonb,
  'cria o autorizado, recusa app não autorizado e valor inválido');

select is((select count(*)::int from public.transactions where source = 'capture'), 2, 'duas transações de captura');
select is((select confirmation_status || '/' || occurred_at_precision || '/' || source_app from public.transactions
           where amount_cents = 1250),
          'pending_review/capture_time/com.mercadopago.wallet', 'sem categoria vai para revisão, hora da captura');
select is((select confirmation_status || '/' || categorization_status from public.transactions where amount_cents = 4500),
          'confirmed/user_confirmed', 'com categoria escolhida pelo usuário já entra confirmada');
select is((select i.code from public.transactions t join public.institutions i on i.id = t.institution_id
           where t.amount_cents = 1250), 'mercado-pago', 'instituição vem do catálogo');
select is((select count(*)::int from public.captures), 2, 'registro minimizado das capturas');
select is((select received || '/' || created || '/' || rejected from public.sync_runs), '4/2/2', 'execução registrada');

select is(
  (select r ->> 'status' from jsonb_array_elements(
     public.ingest_captures((select id from ids where name = 'dev'),
       jsonb_build_array(pg_temp.item('a', 'com.mercadopago.wallet', 1250)))) r),
  'duplicate', 'reenviar a mesma captura não duplica');

-- Revogar app e depois o dispositivo.
select lives_ok($$ select public.set_app_consent((select id from ids where name = 'dev'), 'com.mercadopago.wallet', false, 'v1') $$,
                'revoga o app');
select is(
  (select r ->> 'reason' from jsonb_array_elements(
     public.ingest_captures((select id from ids where name = 'dev'),
       jsonb_build_array(pg_temp.item('f', 'com.mercadopago.wallet', 700)))) r),
  'not_allowed', 'servidor recusa a partir da revogação');

do $$ begin perform public.set_app_consent((select id from ids where name = 'dev'), 'com.bradesco', true, 'v1'); end $$;
select lives_ok($$ select public.revoke_device((select id from ids where name = 'dev'), 'v1') $$, 'revoga o dispositivo');
select is((select count(*)::int from public.connected_apps where enabled), 0, 'revogar dispositivo desliga todos os apps');
select throws_ok($$ select public.ingest_captures((select id from ids where name = 'dev'), '[]'::jsonb) $$,
                 'P0001', null, 'dispositivo revogado não envia');

-- ===== Usuário D (outro domicílio) =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d2"}', true);
select is((select count(*)::int from public.devices) + (select count(*)::int from public.captures)
          + (select count(*)::int from public.consents) + (select count(*)::int from public.connected_apps),
          0, 'outro domicílio não vê dispositivos, capturas, consentimentos nem apps');

select * from finish();
rollback;
