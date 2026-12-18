// Empacota o corpo da Edge Function daily-check (motor + jobs) num único módulo ESM
// para o Deno. O supabase-js não entra: o index.ts do Deno cria o cliente.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
await build({
  entryPoints: [`${root}packages/jobs/src/edge.ts`],
  outfile: `${root}supabase/functions/daily-check/bundle.js`,
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  legalComments: 'none',
  minify: true,
  banner: {
    js: '// Gerado por packages/jobs/scripts/bundle.mjs: não edite. npm run bundle -w @contai/jobs',
  },
  logLevel: 'warning',
});
