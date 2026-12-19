-- Etapa 12 — Preparação para lançamento: aceite dos Termos e da Política e registro de erros do app.

-- ---------------------------------------------------------------------------
-- Aceite dos Termos de uso e da Política de privacidade (trilha imutável em `consents`, scope 'terms').
-- A versão é a do texto mostrado; quando ela muda, o app pede um novo aceite.
-- ---------------------------------------------------------------------------
create or replace function public.terms_accepted_version()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select c.version
  from public.consents c
  where c.user_id = (select auth.uid()) and c.scope = 'terms' and c.action = 'granted'
  order by c.at desc, c.id desc
  limit 1;
$$;

create or replace function public.accept_terms(p_version text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  hid uuid;
begin
  if p_version is null or char_length(p_version) not between 1 and 20 then
    raise exception 'Versão do termo inválida' using errcode = '22023';
  end if;
  select household_id into hid from public.household_members where user_id = (select auth.uid()) limit 1;
  if hid is null then
    raise exception 'Usuário sem domicílio' using errcode = '42501';
  end if;
  insert into public.consents (household_id, user_id, scope, action, version, at)
  values (hid, (select auth.uid()), 'terms', 'granted', p_version, clock_timestamp());
end;
$$;

-- ---------------------------------------------------------------------------
-- Registro de erros do app. Sem serviço de terceiros: fica no próprio banco, sem leitura pela API
-- (só no painel do Supabase), com texto saneado e retenção de 30 dias.
-- ---------------------------------------------------------------------------
create table public.client_errors (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete cascade,
  kind text not null check (kind in ('error', 'unhandledrejection', 'render')),
  message text not null check (char_length(message) between 1 and 300),
  route text check (char_length(route) <= 100),
  app_version text check (char_length(app_version) <= 20),
  browser text check (char_length(browser) <= 60),
  created_at timestamptz not null default now()
);
create index client_errors_created_idx on public.client_errors (created_at);
create index client_errors_user_idx on public.client_errors (user_id, created_at);
alter table public.client_errors enable row level security;
revoke all on public.client_errors from anon, authenticated;

-- Tira do texto o que poderia ser dado pessoal ou financeiro: e-mails, números e trechos entre aspas
-- (onde costuma aparecer o que a pessoa digitou).
create or replace function private.scrub_error_text(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(
    btrim(regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(coalesce(p, ''), '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+', '[e-mail]', 'g'),
          '"[^"]*"|''[^'']*''|“[^”]*”', '"…"', 'g'),
        '[0-9]+', '#', 'g'),
      '\s+', ' ', 'g')),
    300);
$$;

create or replace function private.report_client_error(
  p_kind text, p_message text, p_route text, p_app_version text, p_browser text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_message text := private.scrub_error_text(p_message);
  v_route text := left(regexp_replace(split_part(split_part(coalesce(p_route, ''), '?', 1), '#', 1), '[0-9]+', '#', 'g'), 100);
begin
  if v_user is null or p_kind not in ('error', 'unhandledrejection', 'render') or v_message = '' then
    return false;
  end if;
  -- Limite por pessoa: um erro em laço não enche a tabela.
  if (select count(*) from public.client_errors e
       where e.user_id = v_user and e.created_at > now() - interval '1 hour') >= 30 then
    return false;
  end if;
  insert into public.client_errors (user_id, kind, message, route, app_version, browser)
  values (
    v_user, p_kind, v_message,
    case when v_route ~ '^/[A-Za-z0-9/_#-]*$' then v_route end,
    case when p_app_version ~ '^[A-Za-z0-9.+-]{1,20}$' then p_app_version end,
    case when p_browser ~ '^[A-Za-z0-9 ./-]{1,60}$' then p_browser end
  );
  return true;
end;
$$;
revoke all on function private.report_client_error(text, text, text, text, text) from public, anon;
grant execute on function private.report_client_error(text, text, text, text, text) to authenticated;

create or replace function public.report_client_error(
  p_kind text, p_message text, p_route text default null, p_app_version text default null,
  p_browser text default null)
returns boolean
language sql security invoker set search_path = ''
as $$ select private.report_client_error(p_kind, p_message, p_route, p_app_version, p_browser); $$;

create or replace function private.purge_client_errors()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
begin
  delete from public.client_errors where created_at < now() - interval '30 days';
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function private.purge_client_errors() from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array['terms_accepted_version()', 'accept_terms(text)',
                           'report_client_error(text, text, text, text, text)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;

-- Retenção: todo dia às 03:30 UTC, onde houver pg_cron.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select cron.schedule('contai-client-errors-retention', '30 3 * * *', 'select private.purge_client_errors()')$q$;
  else
    raise notice 'pg_cron indisponível: retenção de client_errors não agendada';
  end if;
end;
$$;
