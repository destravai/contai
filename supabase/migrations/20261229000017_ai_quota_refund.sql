-- Erro da IA não conta no limite diário. A função `agent` reserva o pedido antes de chamar a IA
-- (consume_ai_quota) e, se a chamada falhar, devolve a reserva por aqui. Só a chave de serviço
-- executa: a própria pessoa não consegue zerar o próprio contador.
create or replace function public.refund_ai_quota(p_user uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.ai_usage
     set requests = greatest(requests - 1, 0)
   where user_id = p_user
     and day = (now() at time zone 'America/Sao_Paulo')::date;
$$;
revoke all on function public.refund_ai_quota(uuid) from public, anon, authenticated;
grant execute on function public.refund_ai_quota(uuid) to service_role;
