-- ContAI — Row Level Security
-- Regra única: um usuário só enxerga e altera linhas dos domicílios dos quais é membro.
-- O papel anon não tem acesso a nenhuma tabela de dados.

-- Permissões de tabela: nada para anon; CRUD para authenticated (RLS filtra as linhas).
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from anon;

alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on functions from anon;

grant select, update on public.profiles, public.households to authenticated;
grant select on public.household_members, public.institutions to authenticated;
grant select, insert, update, delete on
  public.people, public.categories, public.subcategories, public.accounts,
  public.income_sources, public.fixed_expenses, public.planned_items,
  public.budgets, public.transactions
to authenticated;

-- Colunas que o cliente não pode alterar diretamente.
revoke update on public.profiles from authenticated;
grant update (display_name, birth_year, theme, onboarding_completed_at) on public.profiles to authenticated;
revoke update on public.households from authenticated;
grant update (name, members_count, earners_count) on public.households to authenticated;

-- Funções internas não devem ser chamadas pelo cliente.
revoke all on function public.handle_new_user() from public, authenticated;
revoke all on function public.assert_same_household() from public, authenticated;

-- ---------------------------------------------------------------------------
-- Habilita RLS em todas as tabelas do schema public
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public'
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end;
$$;

-- profiles: só o próprio perfil
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- households / household_members: só os seus
create policy households_select on public.households for select to authenticated
  using (id in (select public.current_household_ids()));
create policy households_update on public.households for update to authenticated
  using (id in (select public.current_household_ids()))
  with check (id in (select public.current_household_ids()));

create policy household_members_select on public.household_members for select to authenticated
  using (user_id = (select auth.uid()));

-- institutions: catálogo público para usuários autenticados
create policy institutions_select on public.institutions for select to authenticated using (true);

-- categories: padrão do sistema (leitura) + do domicílio (CRUD)
create policy categories_select on public.categories for select to authenticated
  using (household_id is null or household_id in (select public.current_household_ids()));
create policy categories_insert on public.categories for insert to authenticated
  with check (household_id in (select public.current_household_ids()));
create policy categories_update on public.categories for update to authenticated
  using (household_id in (select public.current_household_ids()))
  with check (household_id in (select public.current_household_ids()));
create policy categories_delete on public.categories for delete to authenticated
  using (household_id in (select public.current_household_ids()));

-- Tabelas do domicílio: mesma política para todas as operações
do $$
declare t text;
begin
  foreach t in array array['people', 'subcategories', 'accounts', 'income_sources', 'fixed_expenses',
                           'planned_items', 'budgets', 'transactions']
  loop
    execute format($f$
      create policy %1$I_household on public.%1$I for all to authenticated
        using (household_id in (select public.current_household_ids()))
        with check (household_id in (select public.current_household_ids()))
    $f$, t);
  end loop;
end;
$$;
