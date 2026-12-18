// Edge Function daily-check: verificação diária de alertas, push e fechamento.
// verify_jwt = false: a autenticação é o cabeçalho x-cron-secret (segredo no Vault).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleDailyCheck } from './bundle.js';

Deno.serve((req) => handleDailyCheck(req, { createClient, env: Deno.env.toObject() }));
