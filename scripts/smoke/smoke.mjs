// Teste de fumaça do site publicado (docs/09 §9.8). Uso:
//   BASE_URL=https://... [SMOKE_EMAIL=... SMOKE_PASSWORD=...] node scripts/smoke/smoke.mjs
// Sem credenciais, confere só o que é público. Use uma conta de teste, nunca uma com dados reais.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const base = (process.env.BASE_URL ?? '').replace(/\/$/, '');
if (!/^https?:\/\//.test(base)) {
  console.error('Defina BASE_URL, ex.: BASE_URL=https://contaiapp.online');
  process.exit(2);
}
const email = process.env.SMOKE_EMAIL;
const password = process.env.SMOKE_PASSWORD;

const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FALHOU'}  ${what}`);
  if (!ok) failures.push(what);
};

// Cabeçalhos
const res = await fetch(`${base}/bem-vindo`);
const h = (n) => res.headers.get(n) ?? '';
check(res.ok, `GET /bem-vindo responde ${res.status}`);
check(/script-src 'self'/.test(h('content-security-policy')), 'CSP com script-src próprio');
check(
  !/unsafe-(inline|eval)/.test(h('content-security-policy')),
  'CSP sem unsafe-inline/unsafe-eval',
);
check(/frame-ancestors 'none'/.test(h('content-security-policy')), 'CSP impede embutir o site');
if (base.startsWith('https://')) check(/max-age=\d+/.test(h('strict-transport-security')), 'HSTS');
check(h('x-content-type-options') === 'nosniff', 'X-Content-Type-Options');
check(h('referrer-policy') === 'no-referrer', 'Referrer-Policy');
const robots = await (await fetch(`${base}/robots.txt`)).text();
check(robots.includes('Disallow: /'), 'robots.txt publicado');
const mapRes = await fetch(`${base}/assets/index.js.map`);
check(!(mapRes.headers.get('content-type') ?? '').includes('json'), 'sem source maps publicados');

// Navegador
const browser = await chromium.launch();
const page = await browser.newPage({ locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
const problems = [];
page.on('console', (m) => {
  if (m.type() === 'error') problems.push(m.text());
});
page.on('pageerror', (e) => problems.push(e.message));

for (const [path, heading] of [
  ['/termos', 'Termos de uso'],
  ['/politica', 'Política de privacidade'],
  ['/entrar', 'Entrar'],
]) {
  await page.goto(base + path);
  // As telas públicas carregam sob demanda: espera o título aparecer (isVisible não espera).
  const ok = await page
    .getByRole('heading', { name: heading })
    .first()
    .waitFor({ state: 'visible', timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  check(ok, `${path} abre sem login`);
}

if (email && password) {
  await page.goto(`${base}/entrar`);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page
    .waitForURL((u) => !u.pathname.startsWith('/entrar'), { timeout: 15000 })
    .catch(() => {});
  check(!page.url().includes('/entrar'), 'login com a conta de teste');
  for (const path of ['/', '/lancamentos', '/painel', '/planejamento', '/privacidade']) {
    await page.goto(base + path);
    await page.waitForTimeout(2000);
    const errorScreen = await page.getByRole('heading', { name: 'Algo deu errado' }).count();
    check(errorScreen === 0, `${path} abre sem tela de erro`);
  }
} else {
  console.log('(sem SMOKE_EMAIL/SMOKE_PASSWORD: telas logadas não conferidas)');
}

check(
  problems.length === 0,
  `console sem erros nem bloqueios de CSP${problems.length ? `: ${problems.slice(0, 3).join(' | ')}` : ''}`,
);
await browser.close();

console.log(failures.length ? `\n${failures.length} falha(s).` : '\nTudo certo.');
process.exit(failures.length ? 1 : 0);
