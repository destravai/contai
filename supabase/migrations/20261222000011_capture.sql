-- Etapa 7: captura de notificações no Android.
-- Dispositivos, catálogo de apps suportados, allowlist por dispositivo, consentimentos (imutáveis),
-- registro minimizado das capturas (sem texto da notificação) e execuções de sincronização.

-- ---------------------------------------------------------------------------
-- Catálogo fechado de apps que podem ser autorizados
-- ---------------------------------------------------------------------------
create table public.supported_apps (
  package_name text primary key check (package_name ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$'),
  display_name text not null,
  institution_id uuid references public.institutions (id),
  -- calibrating: sem padrões validados com notificações reais; toda captura é revisada pelo usuário.
  status text not null default 'calibrating' check (status in ('calibrating', 'active', 'disabled')),
  parser_version integer not null default 0 check (parser_version >= 0),
  created_at timestamptz not null default now()
);
alter table public.supported_apps enable row level security;
-- Privilégios padrão do Supabase dão tudo a anon/authenticated: começa do zero.
revoke all on public.supported_apps from anon, authenticated;
create policy supported_apps_select on public.supported_apps for select to authenticated using (true);
grant select on public.supported_apps to authenticated;

insert into public.supported_apps (package_name, display_name, institution_id)
select v.pkg, v.name, i.id
from (values
  ('com.bradesco', 'Bradesco', 'bradesco'),
  ('com.mercadopago.wallet', 'Mercado Pago', 'mercado-pago'),
  ('com.google.android.apps.walletnfcrel', 'Carteira Google', 'google-wallet')
) as v (pkg, name, code)
left join public.institutions i on i.code = v.code
on conflict (package_name) do nothing;

-- ---------------------------------------------------------------------------
-- Dispositivos (cada instalação do APK)
-- ---------------------------------------------------------------------------
create table public.devices (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Gerado no aparelho na primeira abertura; não é identificador de hardware.
  install_id uuid not null,
  platform text not null default 'android' check (platform in ('android')),
  model text check (char_length(model) <= 80),
  app_version text check (char_length(app_version) <= 20),
  registered_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz,
  unique (user_id, install_id)
);
create index devices_household_idx on public.devices (household_id);
alter table public.devices enable row level security;
revoke all on public.devices from anon, authenticated;
create policy devices_select on public.devices for select to authenticated
  using (household_id in (select private.current_household_ids()));
create policy devices_insert on public.devices for insert to authenticated
  with check (user_id = (select auth.uid()) and household_id in (select private.current_household_ids()));
create policy devices_update on public.devices for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
grant select, insert on public.devices to authenticated;
grant update (model, app_version, last_seen_at, revoked_at) on public.devices to authenticated;

-- ---------------------------------------------------------------------------
-- Allowlist por dispositivo
-- ---------------------------------------------------------------------------
create table public.connected_apps (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  device_id uuid not null references public.devices (id) on delete cascade,
  package_name text not null references public.supported_apps (package_name),
  enabled boolean not null default false,
  consented_at timestamptz,
  revoked_at timestamptz,
  last_capture_at timestamptz,
  unique (device_id, package_name)
);
create index connected_apps_household_idx on public.connected_apps (household_id);
create index connected_apps_package_idx on public.connected_apps (package_name);
alter table public.connected_apps enable row level security;
revoke all on public.connected_apps from anon, authenticated;
create policy connected_apps_select on public.connected_apps for select to authenticated
  using (household_id in (select private.current_household_ids()));
-- Ligar/desligar um app só por set_app_consent (que grava o consentimento junto). O usuário pode
-- atualizar diretamente apenas last_capture_at (feito por ingest_captures).
create policy connected_apps_update on public.connected_apps for update to authenticated
  using (device_id in (select id from public.devices where user_id = (select auth.uid())))
  with check (device_id in (select id from public.devices where user_id = (select auth.uid())));
grant select on public.connected_apps to authenticated;
grant update (last_capture_at) on public.connected_apps to authenticated;

-- ---------------------------------------------------------------------------
-- Consentimentos: trilha imutável (sem update/delete)
-- ---------------------------------------------------------------------------
create table public.consents (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id uuid references public.devices (id) on delete set null,
  scope text not null check (scope ~ '^(notification_capture:[a-z0-9_.]+|ai_processing|terms)$'),
  action text not null check (action in ('granted', 'revoked')),
  version text not null check (char_length(version) between 1 and 20),
  at timestamptz not null default now()
);
create index consents_user_idx on public.consents (user_id, at desc);
create index consents_household_idx on public.consents (household_id);
create index consents_device_idx on public.consents (device_id);
alter table public.consents enable row level security;
revoke all on public.consents from anon, authenticated;
create policy consents_select on public.consents for select to authenticated
  using (user_id = (select auth.uid()));
create policy consents_insert on public.consents for insert to authenticated
  with check (user_id = (select auth.uid()) and household_id in (select private.current_household_ids()));
grant select, insert on public.consents to authenticated;

-- ---------------------------------------------------------------------------
-- Capturas: registro minimizado. Nunca guarda título nem texto da notificação.
-- ---------------------------------------------------------------------------
create table public.captures (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  device_id uuid not null references public.devices (id) on delete cascade,
  package_name text not null references public.supported_apps (package_name),
  posted_at timestamptz not null,
  parse_status text not null check (parse_status in ('parsed', 'partial', 'not_financial', 'unparsed')),
  parser_version integer not null default 0,
  transaction_id uuid references public.transactions (id) on delete set null,
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  unique (household_id, fingerprint)
);
create index captures_device_idx on public.captures (device_id, posted_at desc);
create index captures_package_idx on public.captures (package_name);
create index captures_transaction_idx on public.captures (transaction_id);
alter table public.captures enable row level security;
revoke all on public.captures from anon, authenticated;
create policy captures_select on public.captures for select to authenticated
  using (household_id in (select private.current_household_ids()));
grant select on public.captures to authenticated;

create table public.sync_runs (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  device_id uuid not null references public.devices (id) on delete cascade,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  received integer not null default 0,
  created integer not null default 0,
  duplicates integer not null default 0,
  rejected integer not null default 0,
  error_code text check (char_length(error_code) <= 40)
);
create index sync_runs_device_idx on public.sync_runs (device_id, started_at desc);
create index sync_runs_household_idx on public.sync_runs (household_id);
alter table public.sync_runs enable row level security;
revoke all on public.sync_runs from anon, authenticated;
create policy sync_runs_select on public.sync_runs for select to authenticated
  using (household_id in (select private.current_household_ids()));
grant select on public.sync_runs to authenticated;

-- ---------------------------------------------------------------------------
-- Funções
-- ---------------------------------------------------------------------------

-- Registra (ou reativa os dados de) esta instalação para o usuário atual.
create or replace function public.register_device(p_install_id uuid, p_model text, p_app_version text)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  hid uuid;
  did uuid;
begin
  select household_id into hid from public.household_members where user_id = auth.uid() limit 1;
  if hid is null then
    raise exception 'Usuário sem domicílio' using errcode = '42501';
  end if;
  select id into did from public.devices where user_id = auth.uid() and install_id = p_install_id;
  if did is null then
    insert into public.devices (household_id, install_id, model, app_version, last_seen_at)
    values (hid, p_install_id, left(p_model, 80), left(p_app_version, 20), now())
    returning id into did;
  else
    update public.devices
       set model = left(p_model, 80), app_version = left(p_app_version, 20), last_seen_at = now()
     where id = did;
  end if;
  return did;
end;
$$;

-- Autoriza ou revoga um app neste dispositivo e grava o consentimento correspondente.
-- A escrita em connected_apps fica numa função privada (definer), para que nenhum app seja ligado
-- sem o registro de consentimento; a função pública é invoker e só repassa.
create or replace function private.set_app_consent(
  p_device uuid, p_package text, p_enabled boolean, p_version text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.devices;
begin
  select * into d from public.devices where id = p_device and user_id = auth.uid();
  if not found then
    raise exception 'Dispositivo não encontrado' using errcode = 'P0002';
  end if;
  if d.revoked_at is not null and p_enabled then
    raise exception 'Dispositivo revogado' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.supported_apps
    where package_name = p_package and (status <> 'disabled' or not p_enabled)
  ) then
    raise exception 'Aplicativo fora do catálogo' using errcode = 'P0001';
  end if;
  if p_version is null or char_length(p_version) not between 1 and 20 then
    raise exception 'Versão do termo inválida' using errcode = '22023';
  end if;

  insert into public.connected_apps (household_id, device_id, package_name, enabled, consented_at, revoked_at)
  values (d.household_id, d.id, p_package, p_enabled,
          case when p_enabled then now() end, case when not p_enabled then now() end)
  on conflict (device_id, package_name) do update
    set enabled = excluded.enabled,
        consented_at = case when excluded.enabled then now() else public.connected_apps.consented_at end,
        revoked_at = case when excluded.enabled then null else now() end;

  insert into public.consents (household_id, user_id, device_id, scope, action, version)
  values (d.household_id, d.user_id, d.id, 'notification_capture:' || p_package,
          case when p_enabled then 'granted' else 'revoked' end, p_version);
end;
$$;
revoke all on function private.set_app_consent(uuid, text, boolean, text) from public, anon;
grant execute on function private.set_app_consent(uuid, text, boolean, text) to authenticated;

create or replace function public.set_app_consent(
  p_device uuid, p_package text, p_enabled boolean, p_version text
)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.set_app_consent(p_device, p_package, p_enabled, p_version);
$$;

-- Revoga o dispositivo: desliga todos os apps (com registro de consentimento) e bloqueia envios.
create or replace function public.revoke_device(p_device uuid, p_version text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  pkg text;
begin
  for pkg in
    select c.package_name from public.connected_apps c
    join public.devices d on d.id = c.device_id
    where c.device_id = p_device and d.user_id = auth.uid() and c.enabled
  loop
    perform public.set_app_consent(p_device, pkg, false, p_version);
  end loop;
  update public.devices set revoked_at = now() where id = p_device and user_id = auth.uid();
  if not found then
    raise exception 'Dispositivo não encontrado' using errcode = 'P0002';
  end if;
end;
$$;

-- Recebe capturas já revisadas no aparelho. Valida dispositivo e allowlist no servidor,
-- é idempotente por `external_id` e devolve o resultado de cada item.
-- Item: { external_id, package_name, posted_at, type, amount_cents, merchant_raw?, merchant_normalized?,
--         payment_method?, category_id?, parse_status, parser_version? }
create or replace function public.ingest_captures(p_device uuid, p_items jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  d public.devices;
  it jsonb;
  results jsonb := '[]'::jsonb;
  run_id uuid;
  n_created int := 0;
  n_dup int := 0;
  n_rej int := 0;
  ext text;
  pkg text;
  posted timestamptz;
  amount bigint;
  ttype text;
  cat uuid;
  inst uuid;
  tx_id uuid;
  existing uuid;
  pstatus text;
begin
  select * into d from public.devices where id = p_device and user_id = auth.uid();
  if not found then
    raise exception 'Dispositivo não encontrado' using errcode = 'P0002';
  end if;
  if d.revoked_at is not null then
    raise exception 'Dispositivo revogado' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 50 then
    raise exception 'Envie de 1 a 50 capturas por vez' using errcode = '22023';
  end if;

  insert into public.sync_runs (household_id, device_id, received)
  values (d.household_id, d.id, jsonb_array_length(p_items))
  returning id into run_id;

  for it in select * from jsonb_array_elements(p_items) loop
    ext := it ->> 'external_id';
    pkg := it ->> 'package_name';
    ttype := it ->> 'type';
    pstatus := coalesce(it ->> 'parse_status', 'unparsed');
    begin
      posted := (it ->> 'posted_at')::timestamptz;
      amount := (it ->> 'amount_cents')::bigint;
      cat := nullif(it ->> 'category_id', '')::uuid;
    exception when others then
      posted := null;
    end;

    -- Allowlist no servidor: só apps autorizados neste dispositivo.
    if not exists (
      select 1 from public.connected_apps c
      join public.supported_apps s on s.package_name = c.package_name
      where c.device_id = d.id and c.package_name = pkg and c.enabled and s.status <> 'disabled'
    ) then
      n_rej := n_rej + 1;
      results := results || jsonb_build_object('external_id', ext, 'status', 'rejected', 'reason', 'not_allowed');
      continue;
    end if;

    if ext is null or ext !~ '^[0-9a-f]{64}$' or posted is null or posted > now() + interval '5 minutes'
       or ttype not in ('expense', 'income') or amount is null or amount <= 0
       or pstatus not in ('parsed', 'partial', 'unparsed') then
      n_rej := n_rej + 1;
      results := results || jsonb_build_object('external_id', ext, 'status', 'rejected', 'reason', 'invalid');
      continue;
    end if;

    select transaction_id into existing from public.captures
    where household_id = d.household_id and fingerprint = ext;
    if found then
      n_dup := n_dup + 1;
      results := results || jsonb_build_object('external_id', ext, 'status', 'duplicate', 'transaction_id', existing);
      continue;
    end if;

    select institution_id into inst from public.supported_apps where package_name = pkg;

    insert into public.transactions (
      household_id, occurred_at, occurred_at_precision, type, amount_cents, merchant_raw, merchant_normalized,
      category_id, payment_method, institution_id, source, source_app, external_id,
      categorization_status, categorization_confidence, confirmation_status
    ) values (
      d.household_id, posted, 'capture_time', ttype, amount,
      nullif(left(it ->> 'merchant_raw', 120), ''), nullif(left(it ->> 'merchant_normalized', 120), ''),
      cat, nullif(it ->> 'payment_method', ''), inst, 'capture', pkg, ext,
      case when cat is null then 'uncategorized' else 'user_confirmed' end,
      case when cat is null then null else 1 end,
      case when cat is null then 'pending_review' else 'confirmed' end
    )
    on conflict (household_id, source, external_id) where external_id is not null do nothing
    returning id into tx_id;

    if tx_id is null then
      select id into tx_id from public.transactions
      where household_id = d.household_id and source = 'capture' and external_id = ext;
    end if;

    insert into public.captures (household_id, device_id, package_name, posted_at, parse_status, parser_version,
                                 transaction_id, fingerprint)
    values (d.household_id, d.id, pkg, posted, pstatus, coalesce((it ->> 'parser_version')::int, 0), tx_id, ext);

    update public.connected_apps set last_capture_at = greatest(coalesce(last_capture_at, posted), posted)
    where device_id = d.id and package_name = pkg;

    n_created := n_created + 1;
    results := results || jsonb_build_object('external_id', ext, 'status', 'created', 'transaction_id', tx_id);
  end loop;

  update public.sync_runs
     set finished_at = now(), created = n_created, duplicates = n_dup, rejected = n_rej
   where id = run_id;
  update public.devices set last_seen_at = now() where id = d.id;

  return results;
end;
$$;

-- Captures e sync_runs só são escritos por ingest_captures (security invoker): precisam de
-- políticas de escrita restritas ao dispositivo do próprio usuário.
create policy captures_insert on public.captures for insert to authenticated
  with check (device_id in (select id from public.devices where user_id = (select auth.uid()) and revoked_at is null));
grant insert (household_id, device_id, package_name, posted_at, parse_status, parser_version, transaction_id, fingerprint)
  on public.captures to authenticated;
create policy sync_runs_insert on public.sync_runs for insert to authenticated
  with check (device_id in (select id from public.devices where user_id = (select auth.uid())));
create policy sync_runs_update on public.sync_runs for update to authenticated
  using (device_id in (select id from public.devices where user_id = (select auth.uid())))
  with check (device_id in (select id from public.devices where user_id = (select auth.uid())));
grant insert (household_id, device_id, received) on public.sync_runs to authenticated;
grant update (finished_at, created, duplicates, rejected, error_code) on public.sync_runs to authenticated;

revoke all on function public.register_device(uuid, text, text) from public, anon;
revoke all on function public.set_app_consent(uuid, text, boolean, text) from public, anon;
revoke all on function public.revoke_device(uuid, text) from public, anon;
revoke all on function public.ingest_captures(uuid, jsonb) from public, anon;
grant execute on function public.register_device(uuid, text, text) to authenticated;
grant execute on function public.set_app_consent(uuid, text, boolean, text) to authenticated;
grant execute on function public.revoke_device(uuid, text) to authenticated;
grant execute on function public.ingest_captures(uuid, jsonb) to authenticated;
