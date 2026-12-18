-- O advisor recomenda não expor funções SECURITY DEFINER na API: a lógica privilegiada
-- (liberar um endpoint usado por outra conta) vai para o schema private, e a função
-- pública passa a SECURITY INVOKER.
create or replace function private.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text,
                                                          p_show_details boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_household uuid := private.my_household();
  v_id uuid;
begin
  if v_user is null or v_household is null then
    raise exception 'Sessão inválida' using errcode = '42501';
  end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id <> v_user;
  insert into public.push_subscriptions (user_id, household_id, endpoint, p256dh, auth, show_details)
  values (v_user, v_household, p_endpoint, p_p256dh, p_auth, coalesce(p_show_details, false))
  on conflict (endpoint) do update
    set p256dh = excluded.p256dh, auth = excluded.auth, show_details = excluded.show_details,
        household_id = excluded.household_id, failure_count = 0
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function private.save_push_subscription(text, text, text, boolean) from public, anon;
grant execute on function private.save_push_subscription(text, text, text, boolean) to authenticated;

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text,
                                                         p_show_details boolean default false)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.save_push_subscription(p_endpoint, p_p256dh, p_auth, p_show_details);
$$;
