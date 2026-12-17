-- ContAI — esquema central (Etapa 1)
-- Convenções: dinheiro em centavos (bigint), mês de competência no fuso America/Sao_Paulo,
-- isolamento por domicílio (household) via RLS.

create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------------
-- Utilitários
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Identidade e domicílio
-- ---------------------------------------------------------------------------
create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Minha casa' check (char_length(name) between 1 and 80),
  members_count smallint check (members_count between 1 and 30),
  earners_count smallint check (earners_count between 0 and 30),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index household_members_user_idx on public.household_members (user_id);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  birth_year smallint check (birth_year between 1900 and 2100),
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  timezone text not null default 'America/Sao_Paulo',
  onboarding_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Domicílios do usuário autenticado. SECURITY DEFINER evita recursão de RLS
-- em household_members e permite que o planner trate o resultado como estável.
create or replace function public.current_household_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select household_id from public.household_members where user_id = (select auth.uid());
$$;
revoke all on function public.current_household_ids() from public, anon;
grant execute on function public.current_household_ids() to authenticated;

-- Pessoas do domicílio (Pessoa 1, Pessoa 2…) — não precisam ter login.
create table public.people (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  is_earner boolean not null default false,
  sort_order smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index people_household_idx on public.people (household_id);

-- ---------------------------------------------------------------------------
-- Catálogos
-- ---------------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  -- null = categoria padrão do sistema (somente leitura para usuários)
  household_id uuid references public.households (id) on delete cascade,
  slug text,
  name text not null check (char_length(name) between 1 and 40),
  kind text not null check (kind in ('income', 'fixed', 'variable')),
  icon text not null default 'tag',
  color text not null default '#168A8B' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort_order smallint not null default 100,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint categories_system_slug check (household_id is not null or slug is not null)
);
create unique index categories_system_slug_key on public.categories (slug) where household_id is null;
create unique index categories_household_name_key
  on public.categories (household_id, lower(name), kind) where household_id is not null and archived_at is null;

create table public.subcategories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now()
);
create index subcategories_category_idx on public.subcategories (category_id);
create index subcategories_household_idx on public.subcategories (household_id);

create table public.institutions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  created_at timestamptz not null default now()
);

-- Contas/carteiras. Nunca armazenamos número completo de conta ou cartão.
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  institution_id uuid references public.institutions (id),
  person_id uuid references public.people (id) on delete set null,
  nickname text not null check (char_length(nickname) between 1 and 40),
  kind text not null check (kind in ('checking', 'savings', 'credit_card', 'wallet', 'cash')),
  last4 text check (last4 ~ '^[0-9]{4}$'),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index accounts_household_idx on public.accounts (household_id);

-- ---------------------------------------------------------------------------
-- Planejamento
-- ---------------------------------------------------------------------------
create table public.income_sources (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  person_id uuid references public.people (id) on delete set null,
  category_id uuid references public.categories (id),
  name text not null check (char_length(name) between 1 and 60),
  origin text check (char_length(origin) <= 60),
  amount_cents bigint not null check (amount_cents >= 0),
  recurrence text not null default 'monthly' check (recurrence in ('monthly', 'none')),
  expected_day smallint check (expected_day between 1 and 31),
  starts_on date not null default current_date,
  ends_on date,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);
create index income_sources_household_idx on public.income_sources (household_id);

create table public.fixed_expenses (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  category_id uuid not null references public.categories (id),
  person_id uuid references public.people (id) on delete set null,
  account_id uuid references public.accounts (id) on delete set null,
  name text not null check (char_length(name) between 1 and 60),
  amount_cents bigint not null check (amount_cents >= 0),
  due_day smallint not null check (due_day between 1 and 31),
  recurrence text not null default 'monthly' check (recurrence in ('monthly', 'yearly', 'installments')),
  installments_total smallint check (installments_total between 1 and 600),
  payment_method text check (payment_method in ('pix', 'debit', 'credit', 'boleto', 'ted', 'cash', 'other')),
  starts_on date not null default current_date,
  ends_on date,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (recurrence <> 'installments' or installments_total is not null),
  check (ends_on is null or ends_on >= starts_on)
);
create index fixed_expenses_household_idx on public.fixed_expenses (household_id);

-- Ocorrências mensais (previsto) de receitas e despesas fixas.
create table public.planned_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  source_type text not null check (source_type in ('income', 'fixed_expense')),
  income_source_id uuid references public.income_sources (id) on delete cascade,
  fixed_expense_id uuid references public.fixed_expenses (id) on delete cascade,
  competence_month date not null check (extract(day from competence_month) = 1),
  due_date date not null,
  amount_cents bigint not null check (amount_cents >= 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'received', 'skipped')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (source_type = 'income' and income_source_id is not null and fixed_expense_id is null and status <> 'paid')
    or (source_type = 'fixed_expense' and fixed_expense_id is not null and income_source_id is null and status <> 'received')
  )
);
create unique index planned_items_income_month_key
  on public.planned_items (income_source_id, competence_month) where income_source_id is not null;
create unique index planned_items_fixed_month_key
  on public.planned_items (fixed_expense_id, competence_month) where fixed_expense_id is not null;
create index planned_items_household_month_idx on public.planned_items (household_id, competence_month);

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  category_id uuid not null references public.categories (id),
  competence_month date not null check (extract(day from competence_month) = 1),
  limit_cents bigint not null check (limit_cents >= 0),
  suggested_cents bigint check (suggested_cents >= 0),
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, category_id, competence_month)
);

-- ---------------------------------------------------------------------------
-- Movimentações
-- ---------------------------------------------------------------------------
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  client_id uuid,
  occurred_at timestamptz not null,
  occurred_at_precision text not null default 'exact'
    check (occurred_at_precision in ('exact', 'date_only', 'capture_time')),
  occurred_on date generated always as ((occurred_at at time zone 'America/Sao_Paulo')::date) stored,
  competence_month date generated always as
    (date_trunc('month', occurred_at at time zone 'America/Sao_Paulo')::date) stored,
  type text not null check (type in ('income', 'expense', 'transfer')),
  amount_cents bigint check (amount_cents >= 0),
  merchant_raw text check (char_length(merchant_raw) <= 120),
  merchant_normalized text check (char_length(merchant_normalized) <= 120),
  description text check (char_length(description) <= 200),
  category_id uuid references public.categories (id),
  subcategory_id uuid references public.subcategories (id) on delete set null,
  payment_method text check (payment_method in ('pix', 'debit', 'credit', 'boleto', 'ted', 'cash', 'other')),
  account_id uuid references public.accounts (id) on delete set null,
  institution_id uuid references public.institutions (id),
  person_id uuid references public.people (id) on delete set null,
  source text not null default 'manual' check (source in ('manual', 'import', 'capture', 'planned')),
  source_app text check (char_length(source_app) <= 120),
  external_id text check (char_length(external_id) <= 200),
  fingerprint text,
  categorization_status text not null default 'uncategorized'
    check (categorization_status in ('uncategorized', 'auto', 'suggested', 'user_confirmed')),
  categorization_confidence numeric(4, 3) check (categorization_confidence between 0 and 1),
  confirmation_status text not null default 'confirmed'
    check (confirmation_status in ('pending_review', 'confirmed', 'ignored')),
  possible_duplicate_of uuid references public.transactions (id) on delete set null,
  is_recurring boolean not null default false,
  planned_item_id uuid references public.planned_items (id) on delete set null,
  notes text check (char_length(notes) <= 500),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Sem valor só é permitido enquanto a transação aguarda revisão.
  check (amount_cents is not null or confirmation_status = 'pending_review')
);
create unique index transactions_client_id_key on public.transactions (household_id, client_id) where client_id is not null;
create unique index transactions_external_id_key
  on public.transactions (household_id, source, external_id) where external_id is not null;
create index transactions_household_month_idx on public.transactions (household_id, competence_month);
create index transactions_household_occurred_idx on public.transactions (household_id, occurred_at desc);
create index transactions_household_category_idx on public.transactions (household_id, category_id, competence_month);
create index transactions_fingerprint_idx on public.transactions (household_id, fingerprint) where fingerprint is not null;
create index transactions_merchant_trgm_idx on public.transactions using gin (merchant_normalized extensions.gin_trgm_ops);
create index transactions_planned_item_idx on public.transactions (planned_item_id) where planned_item_id is not null;

-- ---------------------------------------------------------------------------
-- Gatilhos de updated_at
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['households', 'profiles', 'people', 'categories', 'accounts', 'income_sources',
                           'fixed_expenses', 'planned_items', 'budgets', 'transactions']
  loop
    execute format('create trigger %I_set_updated_at before update on public.%I
                    for each row execute function public.set_updated_at()', t, t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Integridade entre domicílios: referências precisam ser do mesmo household
-- (RLS protege leitura; isto impede apontar para linhas de outro domicílio).
-- ---------------------------------------------------------------------------
create or replace function public.assert_same_household()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  ref record;
begin
  for ref in
    select * from (values
      ('people', to_jsonb(new) ->> 'person_id'),
      ('accounts', to_jsonb(new) ->> 'account_id'),
      ('subcategories', to_jsonb(new) ->> 'subcategory_id'),
      ('planned_items', to_jsonb(new) ->> 'planned_item_id'),
      ('income_sources', to_jsonb(new) ->> 'income_source_id'),
      ('fixed_expenses', to_jsonb(new) ->> 'fixed_expense_id'),
      ('transactions', to_jsonb(new) ->> 'possible_duplicate_of')
    ) as v(tbl, ref_id)
    where ref_id is not null
  loop
    if not exists (
      select 1 from (
        select household_id from public.people where ref.tbl = 'people' and id = ref.ref_id::uuid
        union all select household_id from public.accounts where ref.tbl = 'accounts' and id = ref.ref_id::uuid
        union all select household_id from public.subcategories where ref.tbl = 'subcategories' and id = ref.ref_id::uuid
        union all select household_id from public.planned_items where ref.tbl = 'planned_items' and id = ref.ref_id::uuid
        union all select household_id from public.income_sources where ref.tbl = 'income_sources' and id = ref.ref_id::uuid
        union all select household_id from public.fixed_expenses where ref.tbl = 'fixed_expenses' and id = ref.ref_id::uuid
        union all select household_id from public.transactions where ref.tbl = 'transactions' and id = ref.ref_id::uuid
      ) h where h.household_id = new.household_id
    ) then
      raise exception 'Referência % inválida para este domicílio', ref.tbl using errcode = '23503';
    end if;
  end loop;

  -- Categoria: do sistema (household_id null) ou do próprio domicílio.
  if (to_jsonb(new) ->> 'category_id') is not null and not exists (
    select 1 from public.categories c
    where c.id = (to_jsonb(new) ->> 'category_id')::uuid
      and (c.household_id is null or c.household_id = new.household_id)
  ) then
    raise exception 'Categoria inválida para este domicílio' using errcode = '23503';
  end if;

  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['subcategories', 'accounts', 'income_sources', 'fixed_expenses', 'planned_items',
                           'budgets', 'transactions']
  loop
    execute format('create trigger %I_same_household before insert or update on public.%I
                    for each row execute function public.assert_same_household()', t, t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Novo usuário → perfil + domicílio próprio
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hid uuid;
begin
  insert into public.profiles (id, display_name)
  values (new.id, nullif(left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 80), ''));

  insert into public.households default values returning id into hid;
  insert into public.household_members (household_id, user_id, role) values (hid, new.id, 'owner');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
