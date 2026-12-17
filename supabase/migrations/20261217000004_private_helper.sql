-- Move a função auxiliar de RLS para um schema não exposto pela API REST.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.current_household_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select household_id from public.household_members where user_id = (select auth.uid());
$$;
revoke all on function private.current_household_ids() from public, anon;
grant execute on function private.current_household_ids() to authenticated;

-- Recria as políticas apontando para private.current_household_ids()
drop policy households_select on public.households;
drop policy households_update on public.households;
drop policy categories_select on public.categories;
drop policy categories_insert on public.categories;
drop policy categories_update on public.categories;
drop policy categories_delete on public.categories;

create policy households_select on public.households for select to authenticated
  using (id in (select private.current_household_ids()));
create policy households_update on public.households for update to authenticated
  using (id in (select private.current_household_ids()))
  with check (id in (select private.current_household_ids()));

create policy categories_select on public.categories for select to authenticated
  using (household_id is null or household_id in (select private.current_household_ids()));
create policy categories_insert on public.categories for insert to authenticated
  with check (household_id in (select private.current_household_ids()));
create policy categories_update on public.categories for update to authenticated
  using (household_id in (select private.current_household_ids()))
  with check (household_id in (select private.current_household_ids()));
create policy categories_delete on public.categories for delete to authenticated
  using (household_id in (select private.current_household_ids()));

do $$
declare t text;
begin
  foreach t in array array['people', 'subcategories', 'accounts', 'income_sources', 'fixed_expenses',
                           'planned_items', 'budgets', 'transactions']
  loop
    execute format('drop policy %1$I_household on public.%1$I', t);
    execute format($f$
      create policy %1$I_household on public.%1$I for all to authenticated
        using (household_id in (select private.current_household_ids()))
        with check (household_id in (select private.current_household_ids()))
    $f$, t);
  end loop;
end;
$$;

drop function public.current_household_ids();
