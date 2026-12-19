-- Etapa 9: metas de economia e sugestões de despesa fixa a partir de gastos recorrentes.
-- Cálculos (quanto falta, quanto guardar por mês, simulação de compra) ficam no finance-engine;
-- aqui só os dados que o usuário registra.

-- ---------------------------------------------------------------------------
-- Metas de economia
-- ---------------------------------------------------------------------------
create table public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  target_cents bigint not null check (target_cents between 1 and 100000000000),
  target_date date,
  started_on date not null default (now() at time zone 'America/Sao_Paulo')::date,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (target_date is null or target_date >= started_on),
  unique (id, household_id)
);
create index savings_goals_household_idx on public.savings_goals (household_id);
create trigger savings_goals_set_updated_at before update on public.savings_goals
  for each row execute function public.set_updated_at();

-- Depósitos (positivos) e retiradas (negativas). A meta precisa ser do mesmo domicílio
-- (chave estrangeira composta).
create table public.goal_contributions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  goal_id uuid not null,
  amount_cents bigint not null check (amount_cents <> 0 and abs(amount_cents) <= 100000000000),
  occurred_on date not null default (now() at time zone 'America/Sao_Paulo')::date,
  note text check (char_length(note) <= 80),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (goal_id, household_id) references public.savings_goals (id, household_id) on delete cascade
);
create index goal_contributions_goal_idx on public.goal_contributions (goal_id, occurred_on);
create index goal_contributions_household_idx on public.goal_contributions (household_id);

-- ---------------------------------------------------------------------------
-- Recorrências que o usuário mandou não sugerir de novo
-- ---------------------------------------------------------------------------
create table public.recurrence_dismissals (
  household_id uuid not null references public.households (id) on delete cascade,
  merchant text not null check (char_length(merchant) between 1 and 120),
  created_at timestamptz not null default now(),
  primary key (household_id, merchant)
);

-- ---------------------------------------------------------------------------
-- RLS: mesma regra das demais tabelas do domicílio
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['savings_goals', 'goal_contributions', 'recurrence_dismissals']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format($f$
      create policy %1$I_household on public.%1$I for all to authenticated
        using (household_id in (select private.current_household_ids()))
        with check (household_id in (select private.current_household_ids()))
    $f$, t);
  end loop;
end;
$$;

grant select, insert, delete on public.savings_goals, public.goal_contributions, public.recurrence_dismissals
  to authenticated;
-- Metas: só nome, alvo, prazo e arquivamento mudam depois de criadas.
grant update (name, target_cents, target_date, archived_at) on public.savings_goals to authenticated;
