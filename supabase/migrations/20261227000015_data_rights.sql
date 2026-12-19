-- Etapa 11 — Direitos do titular (LGPD): exportar os dados, apagar dados da captura e excluir a conta.

-- ---------------------------------------------------------------------------
-- Exportação: tudo o que a pessoa pode ver do domicílio, mais os dados pessoais dela.
-- security invoker: a RLS decide o que entra. Fica de fora o que não é dado do titular ou é
-- segredo técnico (chaves de push, chave embrulhada das observações, hash de convites).
-- ---------------------------------------------------------------------------
create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  hid uuid;
  result jsonb;
begin
  select household_id into hid from public.household_members where user_id = v_user;
  if hid is null then
    raise exception 'Usuário sem domicílio' using errcode = '42501';
  end if;

  result := jsonb_build_object(
    'formato', 'contai-exportacao-v1',
    'gerado_em', now(),
    'perfil', (select to_jsonb(p) from public.profiles p where p.id = v_user),
    'domicilio', (select to_jsonb(h) from public.households h where h.id = hid),
    'pessoas_do_domicilio', coalesce((select jsonb_agg(jsonb_build_object(
        'nome', m.display_name, 'papel', m.role, 'desde', m.joined_at, 'voce', m.is_me))
      from public.household_members_list() m), '[]'::jsonb)
  );

  result := result
    || jsonb_build_object('pessoas', coalesce((select jsonb_agg(to_jsonb(t) order by t.sort_order) from public.people t where t.household_id = hid), '[]'::jsonb))
    -- Categorias padrão entram para que os lançamentos possam ser lidos sem o app.
    || jsonb_build_object('categorias', coalesce((select jsonb_agg(to_jsonb(t) order by t.household_id nulls first, t.name) from public.categories t
         where t.household_id is null or t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('instituicoes', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'codigo', i.code, 'nome', i.name)) from public.institutions i
         where i.id in (select a.institution_id from public.accounts a where a.household_id = hid
                        union select x.institution_id from public.transactions x where x.household_id = hid)), '[]'::jsonb))
    || jsonb_build_object('subcategorias', coalesce((select jsonb_agg(to_jsonb(t)) from public.subcategories t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('contas', coalesce((select jsonb_agg(to_jsonb(t)) from public.accounts t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('receitas', coalesce((select jsonb_agg(to_jsonb(t)) from public.income_sources t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('despesas_fixas', coalesce((select jsonb_agg(to_jsonb(t)) from public.fixed_expenses t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('itens_previstos', coalesce((select jsonb_agg(to_jsonb(t) order by t.due_date) from public.planned_items t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('orcamentos', coalesce((select jsonb_agg(to_jsonb(t) order by t.competence_month) from public.budgets t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('lancamentos', coalesce((select jsonb_agg(to_jsonb(t) order by t.occurred_at) from public.transactions t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('regras_de_categoria', coalesce((select jsonb_agg(to_jsonb(t)) from public.category_rules t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('importacoes', coalesce((select jsonb_agg(to_jsonb(t)) from public.import_batches t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('decisoes_de_duplicidade', coalesce((select jsonb_agg(to_jsonb(t)) from public.duplicate_decisions t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('configuracoes_de_alertas', coalesce((select jsonb_agg(to_jsonb(t)) from public.alert_settings t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('alertas', coalesce((select jsonb_agg(to_jsonb(t)) from public.alerts t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('fechamentos', coalesce((select jsonb_agg(to_jsonb(t)) from public.monthly_closings t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('metas', coalesce((select jsonb_agg(to_jsonb(t)) from public.savings_goals t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('depositos_em_metas', coalesce((select jsonb_agg(to_jsonb(t)) from public.goal_contributions t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('recorrencias_ignoradas', coalesce((select jsonb_agg(to_jsonb(t)) from public.recurrence_dismissals t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('capturas', coalesce((select jsonb_agg(to_jsonb(t)) from public.captures t where t.household_id = hid), '[]'::jsonb))
    || jsonb_build_object('sincronizacoes_da_captura', coalesce((select jsonb_agg(to_jsonb(t)) from public.sync_runs t where t.household_id = hid), '[]'::jsonb))
    -- Dados só da pessoa
    || jsonb_build_object('aparelhos', coalesce((select jsonb_agg(to_jsonb(t)) from public.devices t where t.user_id = v_user), '[]'::jsonb))
    || jsonb_build_object('apps_conectados', coalesce((select jsonb_agg(to_jsonb(t)) from public.connected_apps t
         where t.device_id in (select d.id from public.devices d where d.user_id = v_user)), '[]'::jsonb))
    || jsonb_build_object('consentimentos', coalesce((select jsonb_agg(to_jsonb(t) order by t.at) from public.consents t where t.user_id = v_user), '[]'::jsonb))
    || jsonb_build_object('uso_da_ia', coalesce((select jsonb_agg(to_jsonb(t) order by t.day) from public.ai_usage t where t.user_id = v_user), '[]'::jsonb))
    || jsonb_build_object('notificacoes_push', coalesce((select jsonb_agg(jsonb_build_object(
         'criada_em', t.created_at, 'mostrar_detalhes', t.show_details, 'ultimo_envio', t.last_success_at))
         from public.push_subscriptions t where t.user_id = v_user), '[]'::jsonb));
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Apagar dados da captura: capturas dos aparelhos da própria pessoa (de um app ou de todos) e os
-- lançamentos criados a partir delas. Com p_keep_confirmed, lançamentos já confirmados ficam.
-- ---------------------------------------------------------------------------
create or replace function private.purge_capture_data(p_package text, p_keep_confirmed boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  hid uuid;
  n_tx integer;
  n_cap integer;
  cap_ids uuid[];
  tx_ids uuid[];
begin
  select household_id into hid from public.household_members where user_id = v_user;
  if hid is null then
    raise exception 'Usuário sem domicílio' using errcode = '42501';
  end if;

  select coalesce(array_agg(c.id), '{}'), coalesce(array_agg(c.transaction_id) filter (where c.transaction_id is not null), '{}')
    into cap_ids, tx_ids
    from public.captures c
    join public.devices d on d.id = c.device_id and d.user_id = v_user
   where c.household_id = hid
     and (p_package is null or c.package_name = p_package);

  delete from public.transactions t
   where t.household_id = hid
     and t.source = 'capture'
     and t.id = any (tx_ids)
     and (not coalesce(p_keep_confirmed, true) or t.confirmation_status <> 'confirmed' or t.deleted_at is not null);
  get diagnostics n_tx = row_count;

  delete from public.captures where id = any (cap_ids);
  get diagnostics n_cap = row_count;

  return jsonb_build_object('lancamentos', n_tx, 'capturas', n_cap);
end;
$$;

-- ---------------------------------------------------------------------------
-- Excluir a conta. Quem estava só no domicílio leva o domicílio junto; quem divide, sai e os dados
-- do domicílio ficam com as outras pessoas (lançamentos que registrou perdem o autor).
-- ---------------------------------------------------------------------------
create or replace function private.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  hid uuid;
  my_role text;
  others integer;
  other_owners integer;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  select household_id, role into hid, my_role from public.household_members where user_id = v_user;
  select count(*) filter (where m.user_id <> v_user),
         count(*) filter (where m.user_id <> v_user and m.role = 'owner')
    into others, other_owners
    from public.household_members m where m.household_id = hid;
  if coalesce(others, 0) > 0 and my_role = 'owner' and other_owners = 0 then
    raise exception 'last_owner: torne outra pessoa dona antes de excluir a conta' using errcode = 'P0001';
  end if;
  if hid is not null and coalesce(others, 0) = 0 then
    delete from public.households where id = hid;
  end if;
  -- Perfil, vínculo, aparelhos, consentimentos, push, uso de IA e cópia da chave caem em cascata.
  delete from auth.users where id = v_user;
end;
$$;

revoke all on function private.purge_capture_data(text, boolean) from public, anon;
revoke all on function private.delete_my_account() from public, anon;
grant execute on function private.purge_capture_data(text, boolean) to authenticated;
grant execute on function private.delete_my_account() to authenticated;

create or replace function public.purge_capture_data(p_package text default null, p_keep_confirmed boolean default true)
returns jsonb
language sql security invoker set search_path = ''
as $$ select private.purge_capture_data(p_package, p_keep_confirmed); $$;

create or replace function public.delete_my_account()
returns void
language sql security invoker set search_path = ''
as $$ select private.delete_my_account(); $$;

do $$
declare f text;
begin
  foreach f in array array['export_my_data()', 'purge_capture_data(text, boolean)', 'delete_my_account()']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;
