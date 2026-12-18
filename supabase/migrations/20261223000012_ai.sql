-- Etapa 8: assistente com IA ("Converse com seu dinheiro") e sugestão de categoria por IA.
-- O consentimento de IA é opcional e fica na trilha imutável `consents` (scope 'ai_processing').
-- O uso diário é contado por usuário para limitar custo e abuso; nenhuma pergunta, resposta ou
-- dado enviado à IA é guardado aqui (só contagens).

-- ---------------------------------------------------------------------------
-- Consentimento
-- ---------------------------------------------------------------------------

-- Último registro de consentimento de IA do usuário atual (vazio = nunca respondeu).
create or replace function public.ai_consent_status()
returns table (granted boolean, version text, decided_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.action = 'granted', c.version, c.at
  from public.consents c
  where c.user_id = auth.uid() and c.scope = 'ai_processing'
  order by c.at desc, c.id desc
  limit 1;
$$;

create or replace function public.set_ai_consent(p_enabled boolean, p_version text)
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
  select household_id into hid from public.household_members where user_id = auth.uid() limit 1;
  if hid is null then
    raise exception 'Usuário sem domicílio' using errcode = '42501';
  end if;
  -- clock_timestamp: duas decisões na mesma transação ficam em ordem.
  insert into public.consents (household_id, user_id, scope, action, version, at)
  values (hid, auth.uid(), 'ai_processing', case when p_enabled then 'granted' else 'revoked' end, p_version,
          clock_timestamp());
end;
$$;

-- ---------------------------------------------------------------------------
-- Uso diário (dia no fuso de São Paulo)
-- ---------------------------------------------------------------------------
create table public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  requests integer not null default 0 check (requests >= 0),
  input_tokens bigint not null default 0 check (input_tokens >= 0),
  output_tokens bigint not null default 0 check (output_tokens >= 0),
  primary key (user_id, day)
);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
create policy ai_usage_select on public.ai_usage for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.ai_usage to authenticated;

-- Limite de pedidos à IA por usuário e por dia (chat + sugestões de categoria).
create or replace function public.ai_daily_limit()
returns integer
language sql
immutable
set search_path = ''
as $$ select 50 $$;

-- Reserva um pedido: exige consentimento vigente e respeita o limite diário.
-- Escrita em ai_usage só por aqui (definer); a função pública é invoker e só repassa.
create or replace function private.consume_ai_quota()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  ok boolean;
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  used integer;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado' using errcode = '42501';
  end if;
  select c.action = 'granted' into ok
  from public.consents c
  where c.user_id = auth.uid() and c.scope = 'ai_processing'
  order by c.at desc, c.id desc
  limit 1;
  if not coalesce(ok, false) then
    raise exception 'ai_consent_required' using errcode = '42501';
  end if;

  insert into public.ai_usage (user_id, day, requests)
  values (auth.uid(), today, 1)
  on conflict (user_id, day) do update
    set requests = public.ai_usage.requests + 1
    where public.ai_usage.requests < public.ai_daily_limit()
  returning requests into used;

  if used is null then
    raise exception 'ai_quota_exceeded' using errcode = 'P0001';
  end if;
  return public.ai_daily_limit() - used;
end;
$$;
revoke all on function private.consume_ai_quota() from public, anon;
grant execute on function private.consume_ai_quota() to authenticated;

create or replace function public.consume_ai_quota()
returns integer
language sql
security invoker
set search_path = ''
as $$ select private.consume_ai_quota() $$;

-- Soma os tokens gastos no dia (para acompanhar custo). Só valores não negativos e limitados.
create or replace function private.record_ai_tokens(p_input integer, p_output integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Não autenticado' using errcode = '42501';
  end if;
  update public.ai_usage
     set input_tokens = input_tokens + least(greatest(coalesce(p_input, 0), 0), 2000000),
         output_tokens = output_tokens + least(greatest(coalesce(p_output, 0), 0), 200000)
   where user_id = auth.uid() and day = (now() at time zone 'America/Sao_Paulo')::date;
end;
$$;
revoke all on function private.record_ai_tokens(integer, integer) from public, anon;
grant execute on function private.record_ai_tokens(integer, integer) to authenticated;

create or replace function public.record_ai_tokens(p_input integer, p_output integer)
returns void
language sql
security invoker
set search_path = ''
as $$ select private.record_ai_tokens(p_input, p_output) $$;

revoke all on function public.ai_consent_status() from public, anon;
revoke all on function public.set_ai_consent(boolean, text) from public, anon;
revoke all on function public.consume_ai_quota() from public, anon;
revoke all on function public.record_ai_tokens(integer, integer) from public, anon;
revoke all on function public.ai_daily_limit() from public, anon;
grant execute on function public.ai_consent_status() to authenticated;
grant execute on function public.set_ai_consent(boolean, text) to authenticated;
grant execute on function public.consume_ai_quota() to authenticated;
grant execute on function public.record_ai_tokens(integer, integer) to authenticated;
grant execute on function public.ai_daily_limit() to authenticated;
