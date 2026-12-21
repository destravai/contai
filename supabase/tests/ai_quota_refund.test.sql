-- Devolução do pedido quando a IA falha.
begin;
select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'ana@example.test'),
  ('00000000-0000-0000-0000-0000000000f2', 'bia@example.test');
insert into public.ai_usage (user_id, day, requests) values
  ('00000000-0000-0000-0000-0000000000f1', (now() at time zone 'America/Sao_Paulo')::date, 3),
  ('00000000-0000-0000-0000-0000000000f2', (now() at time zone 'America/Sao_Paulo')::date, 2),
  ('00000000-0000-0000-0000-0000000000f1', (now() at time zone 'America/Sao_Paulo')::date - 1, 5);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1"}', true);
select throws_ok($$ select public.refund_ai_quota('00000000-0000-0000-0000-0000000000f1') $$,
                 '42501', null, 'a pessoa não devolve o próprio pedido');
reset role;

set local role service_role;
select lives_ok($$ select public.refund_ai_quota('00000000-0000-0000-0000-0000000000f1') $$,
                'a chave de serviço devolve');
reset role;

select is((select requests from public.ai_usage
            where user_id = '00000000-0000-0000-0000-0000000000f1'
              and day = (now() at time zone 'America/Sao_Paulo')::date), 2, 'hoje: um pedido a menos');
select is((select requests from public.ai_usage
            where user_id = '00000000-0000-0000-0000-0000000000f1'
              and day < (now() at time zone 'America/Sao_Paulo')::date), 5, 'dias anteriores intactos');
select is((select requests from public.ai_usage
            where user_id = '00000000-0000-0000-0000-0000000000f2'), 2, 'outra pessoa intacta');

update public.ai_usage set requests = 0
 where user_id = '00000000-0000-0000-0000-0000000000f2';
set local role service_role;
select public.refund_ai_quota('00000000-0000-0000-0000-0000000000f2');
reset role;
select is((select requests from public.ai_usage
            where user_id = '00000000-0000-0000-0000-0000000000f2'), 0, 'nunca fica negativo');

select * from finish();
rollback;
