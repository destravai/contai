// Edge Function agent: "Converse com seu dinheiro" e sugestão de categoria por IA.
// verify_jwt = false: o handler valida o token com auth.getUser e usa o JWT do usuário em todas
// as consultas (RLS). Sem o segredo ANTHROPIC_API_KEY, responde "not_configured".
import { createClient } from 'npm:@supabase/supabase-js@2';
import Anthropic from 'npm:@anthropic-ai/sdk@1.23.0';
import { handleAgent } from './bundle.js';

const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
const anthropic = apiKey ? new Anthropic({ apiKey, timeout: 120_000, maxRetries: 1 }) : null;

Deno.serve((req) => handleAgent(req, { createClient, env: Deno.env.toObject(), anthropic }));
