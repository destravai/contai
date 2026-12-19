-- Etapa 10 — Domicílio compartilhado e observações cifradas no aparelho.
--
-- * Cada usuário pertence a exatamente um domicílio. Papéis: owner (gerencia pessoas e a proteção
--   das observações) e member (usa todos os dados do domicílio).
-- * Convite por link de uso único, válido por 7 dias. O link tem duas partes no fragmento (#):
--   o token, que o servidor guarda só como hash, e um segredo que nunca sai do aparelho e serve
--   para entregar a chave das observações a quem aceita.
-- * Observações (transactions.notes) podem ser cifradas no aparelho com a chave do domicílio.
--   O servidor guarda só texto cifrado (notes_enc) e a chave embrulhada pela frase de cada pessoa.

-- ---------------------------------------------------------------------------
-- Um domicílio por usuário
-- ---------------------------------------------------------------------------
create unique index household_members_one_per_user on public.household_members (user_id);

-- ---------------------------------------------------------------------------
-- Proteção das observações
-- ---------------------------------------------------------------------------
create table public.household_crypto (
  household_id uuid primary key references public.households (id) on delete cascade,
  key_id uuid not null,
  -- Um texto fixo cifrado com a chave: permite conferir se a chave desbloqueada é a certa.
  check_value text not null check (check_value ~ '^v1\.[A-Za-z0-9_-]{20,200}$'),
  enabled_by uuid references auth.users (id) on delete set null,
  enabled_at timestamptz not null default now()
);

create table public.member_keys (
  household_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  key_id uuid not null,
  -- Chave do domicílio cifrada com uma chave derivada da frase da pessoa (PBKDF2-SHA256).
  wrapped_key text not null check (wrapped_key ~ '^v1\.[A-Za-z0-9_-]{20,200}$'),
  salt text not null check (salt ~ '^[A-Za-z0-9_-]{16,64}$'),
  iterations integer not null check (iterations between 100000 and 10000000),
  updated_at timestamptz not null default now(),
  primary key (household_id, user_id),
  foreign key (household_id, user_id) references public.household_members (household_id, user_id) on delete cascade
);

alter table public.household_crypto enable row level security;
alter table public.household_crypto force row level security;
alter table public.member_keys enable row level security;
alter table public.member_keys force row level security;
revoke all on public.household_crypto, public.member_keys from anon, authenticated;

create policy household_crypto_select on public.household_crypto for select to authenticated
  using (household_id in (select private.current_household_ids()));
grant select on public.household_crypto to authenticated;

-- Cada pessoa só vê e grava a própria cópia, sempre da chave atual do domicílio.
create policy member_keys_own on public.member_keys for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and household_id in (select private.current_household_ids())
    and key_id = (select c.key_id from public.household_crypto c where c.household_id = member_keys.household_id)
  );
grant select, insert, update, delete on public.member_keys to authenticated;

alter table public.transactions
  add column notes_enc text check (char_length(notes_enc) between 23 and 1400 and notes_enc ~ '^v1\.[A-Za-z0-9_-]+$');

-- Com a proteção ligada, observação em texto claro não entra mais; sem ela, texto cifrado não
-- faz sentido (não haveria chave para ler).
create or replace function private.guard_transaction_notes()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  protected boolean;
begin
  if new.notes is null and new.notes_enc is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.notes is not distinct from old.notes
     and new.notes_enc is not distinct from old.notes_enc then
    return new;
  end if;
  select exists (select 1 from public.household_crypto c where c.household_id = new.household_id)
    into protected;
  if protected and new.notes is not null and (tg_op = 'INSERT' or new.notes is distinct from old.notes) then
    raise exception 'notes_protected: as observações deste domicílio são cifradas no aparelho'
      using errcode = 'P0001';
  end if;
  if not protected and new.notes_enc is not null then
    raise exception 'notes_not_protected: este domicílio não usa observações cifradas'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger transactions_guard_notes
  before insert or update of notes, notes_enc on public.transactions
  for each row execute function private.guard_transaction_notes();

-- Mesclar duplicatas também preserva a observação cifrada.
create or replace function public.resolve_duplicate(p_tx uuid, p_same boolean)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  t public.transactions;
  k public.transactions;
begin
  select * into t from public.transactions where id = p_tx and deleted_at is null for update;
  if not found or t.possible_duplicate_of is null then
    raise exception 'Nenhuma duplicidade pendente para este lançamento' using errcode = 'P0001';
  end if;
  select * into k from public.transactions where id = t.possible_duplicate_of for update;

  if p_same and k.deleted_at is null then
    update public.transactions
    set merchant_raw = coalesce(merchant_raw, t.merchant_raw),
        merchant_normalized = coalesce(merchant_normalized, t.merchant_normalized),
        description = coalesce(description, t.description),
        category_id = coalesce(category_id, t.category_id),
        categorization_status = case when category_id is null and t.category_id is not null
                                     then t.categorization_status else categorization_status end,
        payment_method = coalesce(payment_method, t.payment_method),
        account_id = coalesce(account_id, t.account_id),
        institution_id = coalesce(institution_id, t.institution_id),
        person_id = coalesce(person_id, t.person_id),
        planned_item_id = coalesce(planned_item_id, t.planned_item_id),
        notes = case when notes is null and notes_enc is null then t.notes else notes end,
        notes_enc = case when notes is null and notes_enc is null then t.notes_enc else notes_enc end
    where id = k.id;
    update public.transactions set deleted_at = now(), planned_item_id = null where id = t.id;
    return k.id;
  end if;

  insert into public.duplicate_decisions (household_id, transaction_id, other_id)
  values (t.household_id, t.id, t.possible_duplicate_of)
  on conflict do nothing;
  update public.transactions
  set possible_duplicate_of = null,
      confirmation_status = case
        when type = 'transfer' or categorization_status in ('auto', 'user_confirmed') then 'confirmed'
        else 'pending_review'
      end
  where id = t.id;
  return t.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Convites
-- ---------------------------------------------------------------------------
create table public.household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  key_id uuid,
  -- Chave do domicílio cifrada com o segredo do link (que o servidor não conhece).
  wrapped_key text check (wrapped_key ~ '^v1\.[A-Za-z0-9_-]{20,200}$'),
  with_key boolean generated always as (wrapped_key is not null) stored,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_by uuid references auth.users (id) on delete set null,
  used_at timestamptz,
  revoked_at timestamptz,
  check ((key_id is null) = (wrapped_key is null))
);
create index household_invites_household_idx on public.household_invites (household_id, created_at desc);

alter table public.household_invites enable row level security;
alter table public.household_invites force row level security;
revoke all on public.household_invites from anon, authenticated;
-- Donos listam os convites do domicílio; token e chave embrulhada não são legíveis pela API.
create policy household_invites_owner_select on public.household_invites for select to authenticated
  using (household_id in (
    select m.household_id from public.household_members m
    where m.user_id = (select auth.uid()) and m.role = 'owner'
  ));
grant select (id, household_id, with_key, created_by, created_at, expires_at, used_by, used_at, revoked_at)
  on public.household_invites to authenticated;

-- ---------------------------------------------------------------------------
-- Funções internas (definer): só aqui se mexe em household_members e em convites.
-- ---------------------------------------------------------------------------
create or replace function private.my_membership(out hid uuid, out my_role text)
language sql
stable
security definer
set search_path = ''
as $$
  select household_id, role from public.household_members where user_id = (select auth.uid());
$$;

-- Tira a pessoa do domicílio atual: aparelhos de captura deixam de valer (registravam no domicílio
-- antigo) e as inscrições de push passam para o novo domicílio.
create or replace function private.move_user(p_user uuid, p_from uuid, p_to uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.devices where user_id = p_user;
  delete from public.household_members where household_id = p_from and user_id = p_user;
  insert into public.household_members (household_id, user_id, role) values (p_to, p_user, p_role);
  update public.push_subscriptions set household_id = p_to where user_id = p_user;
end;
$$;

create or replace function private.new_household_for(p_user uuid, p_from uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  hid uuid;
begin
  insert into public.households default values returning id into hid;
  perform private.move_user(p_user, p_from, hid, 'owner');
  -- O novo domicílio começa vazio: a pessoa refaz a configuração inicial.
  update public.profiles set onboarding_completed_at = null where id = p_user;
  return hid;
end;
$$;

create or replace function private.token_hash(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
$$;

create or replace function private.household_members_list()
returns table (user_id uuid, display_name text, role text, joined_at timestamptz, is_me boolean, has_key boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, p.display_name, m.role, m.created_at, m.user_id = (select auth.uid()),
         exists (select 1 from public.member_keys k
                 join public.household_crypto c on c.household_id = k.household_id and c.key_id = k.key_id
                 where k.household_id = m.household_id and k.user_id = m.user_id)
  from public.household_members m
  left join public.profiles p on p.id = m.user_id
  where m.household_id = (select hid from private.my_membership())
  order by m.created_at, m.user_id;
$$;

create or replace function private.create_invite(p_key_id uuid, p_wrapped_key text)
returns table (id uuid, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me record;
  current_key uuid;
  v_token text;
  v_id uuid;
  v_expires timestamptz := now() + interval '7 days';
begin
  select * into me from private.my_membership();
  if me.hid is null or me.my_role <> 'owner' then
    raise exception 'not_owner: só quem é dono do domicílio convida pessoas' using errcode = '42501';
  end if;
  if (select count(*) from public.household_invites i
      where i.household_id = me.hid and i.used_at is null and i.revoked_at is null and i.expires_at > now()) >= 5 then
    raise exception 'too_many_invites: já há 5 convites em aberto' using errcode = 'P0001';
  end if;
  select c.key_id into current_key from public.household_crypto c where c.household_id = me.hid;
  if current_key is not null and (p_key_id is distinct from current_key or p_wrapped_key is null) then
    raise exception 'key_required: o convite precisa levar a chave atual das observações' using errcode = 'P0001';
  end if;
  if current_key is null and (p_key_id is not null or p_wrapped_key is not null) then
    raise exception 'key_not_expected: as observações não estão protegidas' using errcode = 'P0001';
  end if;

  v_token := rtrim(translate(encode(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()), 'base64'),
                             '+/', '-_'), '=');
  insert into public.household_invites (household_id, token_hash, key_id, wrapped_key, created_by, expires_at)
  values (me.hid, private.token_hash(v_token), p_key_id, p_wrapped_key, (select auth.uid()), v_expires)
  returning household_invites.id into v_id;
  return query select v_id, v_token, v_expires;
end;
$$;

create or replace function private.invite_preview(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  inv public.household_invites;
  me record;
  others integer;
  other_owners integer;
  status text;
begin
  select * into inv from public.household_invites where token_hash = private.token_hash(p_token);
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  select * into me from private.my_membership();
  status := case
    when inv.revoked_at is not null then 'revoked'
    when inv.used_at is not null then 'used'
    when inv.expires_at <= now() then 'expired'
    when me.hid = inv.household_id then 'already_member'
    else 'valid'
  end;
  if status not in ('valid', 'already_member') then
    return jsonb_build_object('status', status);
  end if;
  select count(*) filter (where m.user_id <> (select auth.uid())),
         count(*) filter (where m.user_id <> (select auth.uid()) and m.role = 'owner')
    into others, other_owners
    from public.household_members m where m.household_id = me.hid;
  return jsonb_build_object(
    'status', status,
    'household_name', (select h.name from public.households h where h.id = inv.household_id),
    'invited_by', (select p.display_name from public.profiles p where p.id = inv.created_by),
    'members', (select count(*) from public.household_members m where m.household_id = inv.household_id),
    'expires_at', inv.expires_at,
    'key', case when inv.wrapped_key is null then null
                else jsonb_build_object('key_id', inv.key_id, 'wrapped_key', inv.wrapped_key) end,
    'own', jsonb_build_object(
      'alone', others = 0,
      'transactions', case when others = 0
        then (select count(*) from public.transactions t where t.household_id = me.hid and t.deleted_at is null)
        else null end,
      'last_owner', me.my_role = 'owner' and others > 0 and other_owners = 0
    )
  );
end;
$$;

create or replace function private.accept_invite(p_token text, p_discard_own boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.household_invites;
  me record;
  others integer;
  other_owners integer;
  v_user uuid := (select auth.uid());
begin
  select * into inv from public.household_invites where token_hash = private.token_hash(p_token) for update;
  if not found or inv.revoked_at is not null or inv.used_at is not null or inv.expires_at <= now() then
    raise exception 'invite_invalid: convite inválido, usado, cancelado ou vencido' using errcode = 'P0001';
  end if;
  select * into me from private.my_membership();
  if me.hid is null then
    raise exception 'Usuário sem domicílio' using errcode = '42501';
  end if;

  if me.hid <> inv.household_id then
    select count(*) filter (where m.user_id <> v_user),
           count(*) filter (where m.user_id <> v_user and m.role = 'owner')
      into others, other_owners
      from public.household_members m where m.household_id = me.hid;
    if others = 0 then
      if not coalesce(p_discard_own, false) then
        raise exception 'discard_required: aceitar apaga os dados do seu domicílio atual' using errcode = 'P0001';
      end if;
      perform private.move_user(v_user, me.hid, inv.household_id, 'member');
      delete from public.households where id = me.hid;
    else
      if me.my_role = 'owner' and other_owners = 0 then
        raise exception 'last_owner: torne outra pessoa dona antes de sair' using errcode = 'P0001';
      end if;
      perform private.move_user(v_user, me.hid, inv.household_id, 'member');
    end if;
    update public.profiles set onboarding_completed_at = coalesce(onboarding_completed_at, now()) where id = v_user;
  end if;

  update public.household_invites set used_by = v_user, used_at = now() where id = inv.id;
  return inv.household_id;
end;
$$;

create or replace function private.revoke_invite(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me record;
begin
  select * into me from private.my_membership();
  if me.my_role is distinct from 'owner' then
    raise exception 'not_owner: só quem é dono do domicílio cancela convites' using errcode = '42501';
  end if;
  update public.household_invites set revoked_at = now()
   where id = p_id and household_id = me.hid and used_at is null and revoked_at is null;
end;
$$;

create or replace function private.leave_household()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me record;
  others integer;
  other_owners integer;
  v_user uuid := (select auth.uid());
begin
  select * into me from private.my_membership();
  select count(*) filter (where m.user_id <> v_user),
         count(*) filter (where m.user_id <> v_user and m.role = 'owner')
    into others, other_owners
    from public.household_members m where m.household_id = me.hid;
  if others = 0 then
    raise exception 'alone: você é a única pessoa deste domicílio' using errcode = 'P0001';
  end if;
  if me.my_role = 'owner' and other_owners = 0 then
    raise exception 'last_owner: torne outra pessoa dona antes de sair' using errcode = 'P0001';
  end if;
  return private.new_household_for(v_user, me.hid);
end;
$$;

create or replace function private.remove_member(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me record;
begin
  select * into me from private.my_membership();
  if me.my_role is distinct from 'owner' then
    raise exception 'not_owner: só quem é dono do domicílio remove pessoas' using errcode = '42501';
  end if;
  if p_user = (select auth.uid()) then
    raise exception 'use_leave: para sair, use "Sair do domicílio"' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.household_members where household_id = me.hid and user_id = p_user) then
    raise exception 'not_member: pessoa não encontrada neste domicílio' using errcode = 'P0001';
  end if;
  perform private.new_household_for(p_user, me.hid);
end;
$$;

create or replace function private.set_member_role(p_user uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me record;
begin
  if p_role not in ('owner', 'member') then
    raise exception 'invalid_role' using errcode = '22023';
  end if;
  select * into me from private.my_membership();
  if me.my_role is distinct from 'owner' then
    raise exception 'not_owner: só quem é dono do domicílio muda papéis' using errcode = '42501';
  end if;
  if not exists (select 1 from public.household_members where household_id = me.hid and user_id = p_user) then
    raise exception 'not_member: pessoa não encontrada neste domicílio' using errcode = 'P0001';
  end if;
  if p_role = 'member' and not exists (
    select 1 from public.household_members
    where household_id = me.hid and role = 'owner' and user_id <> p_user
  ) then
    raise exception 'last_owner: o domicílio precisa de ao menos uma pessoa dona' using errcode = 'P0001';
  end if;
  update public.household_members set role = p_role where household_id = me.hid and user_id = p_user;
end;
$$;

create or replace function private.enable_notes_encryption(
  p_key_id uuid, p_check text, p_wrapped_key text, p_salt text, p_iterations integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me record;
begin
  select * into me from private.my_membership();
  if me.my_role is distinct from 'owner' then
    raise exception 'not_owner: só quem é dono do domicílio liga a proteção' using errcode = '42501';
  end if;
  if exists (select 1 from public.household_crypto where household_id = me.hid) then
    raise exception 'already_enabled: a proteção das observações já está ligada' using errcode = 'P0001';
  end if;
  insert into public.household_crypto (household_id, key_id, check_value, enabled_by)
  values (me.hid, p_key_id, p_check, (select auth.uid()));
  insert into public.member_keys (household_id, user_id, key_id, wrapped_key, salt, iterations)
  values (me.hid, (select auth.uid()), p_key_id, p_wrapped_key, p_salt, p_iterations);
end;
$$;

-- Último recurso quando ninguém mais tem a chave: apaga as observações cifradas e desliga a proteção.
create or replace function private.reset_notes_encryption()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  me record;
  n integer;
begin
  select * into me from private.my_membership();
  if me.my_role is distinct from 'owner' then
    raise exception 'not_owner: só quem é dono do domicílio redefine a proteção' using errcode = '42501';
  end if;
  update public.transactions set notes_enc = null where household_id = me.hid and notes_enc is not null;
  get diagnostics n = row_count;
  delete from public.member_keys where household_id = me.hid;
  delete from public.household_invites where household_id = me.hid and wrapped_key is not null and used_at is null;
  delete from public.household_crypto where household_id = me.hid;
  return n;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['my_membership()', 'move_user(uuid, uuid, uuid, text)', 'new_household_for(uuid, uuid)',
                           'token_hash(text)']
  loop
    execute format('revoke all on function private.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['household_members_list()', 'create_invite(uuid, text)', 'invite_preview(text)',
                           'accept_invite(text, boolean)', 'revoke_invite(uuid)', 'leave_household()',
                           'remove_member(uuid)', 'set_member_role(uuid, text)',
                           'enable_notes_encryption(uuid, text, text, text, integer)', 'reset_notes_encryption()']
  loop
    execute format('revoke all on function private.%s from public, anon', f);
    execute format('grant execute on function private.%s to authenticated', f);
  end loop;
end;
$$;
revoke all on function private.guard_transaction_notes() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Funções públicas (invoker) que só repassam: o cliente não chama o schema private.
-- ---------------------------------------------------------------------------
create or replace function public.household_members_list()
returns table (user_id uuid, display_name text, role text, joined_at timestamptz, is_me boolean, has_key boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.household_members_list(); $$;

create or replace function public.create_invite(p_key_id uuid default null, p_wrapped_key text default null)
returns table (id uuid, token text, expires_at timestamptz)
language sql security invoker set search_path = ''
as $$ select * from private.create_invite(p_key_id, p_wrapped_key); $$;

create or replace function public.invite_preview(p_token text)
returns jsonb
language sql stable security invoker set search_path = ''
as $$ select private.invite_preview(p_token); $$;

create or replace function public.accept_invite(p_token text, p_discard_own boolean default false)
returns uuid
language sql security invoker set search_path = ''
as $$ select private.accept_invite(p_token, p_discard_own); $$;

create or replace function public.revoke_invite(p_id uuid)
returns void
language sql security invoker set search_path = ''
as $$ select private.revoke_invite(p_id); $$;

create or replace function public.leave_household()
returns uuid
language sql security invoker set search_path = ''
as $$ select private.leave_household(); $$;

create or replace function public.remove_member(p_user uuid)
returns void
language sql security invoker set search_path = ''
as $$ select private.remove_member(p_user); $$;

create or replace function public.set_member_role(p_user uuid, p_role text)
returns void
language sql security invoker set search_path = ''
as $$ select private.set_member_role(p_user, p_role); $$;

create or replace function public.enable_notes_encryption(
  p_key_id uuid, p_check text, p_wrapped_key text, p_salt text, p_iterations integer
)
returns void
language sql security invoker set search_path = ''
as $$ select private.enable_notes_encryption(p_key_id, p_check, p_wrapped_key, p_salt, p_iterations); $$;

create or replace function public.reset_notes_encryption()
returns integer
language sql security invoker set search_path = ''
as $$ select private.reset_notes_encryption(); $$;

do $$
declare f text;
begin
  foreach f in array array['household_members_list()', 'create_invite(uuid, text)', 'invite_preview(text)',
                           'accept_invite(text, boolean)', 'revoke_invite(uuid)', 'leave_household()',
                           'remove_member(uuid)', 'set_member_role(uuid, text)',
                           'enable_notes_encryption(uuid, text, text, text, integer)', 'reset_notes_encryption()']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;
