-- Agenda a verificação diária (Edge Function daily-check) às 08:00 em Brasília (11:00 UTC).
-- A URL da função e o segredo do cron ficam no Vault (contai_daily_check_url,
-- contai_cron_secret): a migração não carrega nada específico do projeto.
-- Em bancos sem pg_cron/pg_net (testes locais), a migração só cria a função.

create or replace function private.invoke_daily_check()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
  v_id bigint;
begin
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v_url
    using 'contai_daily_check_url';
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v_secret
    using 'contai_cron_secret';
  if v_url is null or v_secret is null then
    raise notice 'daily-check: URL ou segredo ausente no Vault; nada a fazer';
    return null;
  end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3, timeout_milliseconds := 120000)'
    into v_id
    using v_url,
          jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
          '{}'::jsonb;
  return v_id;
end;
$$;
revoke all on function private.invoke_daily_check() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
    create extension if not exists pg_cron;
    execute $q$select cron.schedule('contai-daily-check', '0 11 * * *', 'select private.invoke_daily_check()')$q$;
  else
    raise notice 'pg_cron/pg_net indisponíveis: verificação diária não agendada';
  end if;
end;
$$;
