// Empacota o corpo da Edge Function agent (motor + ferramentas + loop) num único módulo ESM
// para o Deno. supabase-js e o SDK da Anthropic não entram: o index.ts do Deno cria os clientes.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
await build({
  entryPoints: [`${root}packages/agent/src/edge.ts`],
  outfile: `${root}supabase/functions/agent/bundle.js`,
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  legalComments: 'none',
  minify: true,
  banner: {
    js: '// Gerado por packages/agent/scripts/bundle.mjs: não edite. npm run bundle -w @contai/agent',
  },
  logLevel: 'warning',
});
