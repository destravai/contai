// Gera os ícones e a tela de abertura do Android a partir do logo do PWA (apps/web/public/favicon.svg).
// Rodar com `npm run icons -w @contai/mobile` sempre que o logo mudar.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = dirname(fileURLToPath(import.meta.url));
const res = resolve(here, '../android/app/src/main/res');
const svg = readFileSync(resolve(here, '../../web/public/favicon.svg'), 'utf8');

const BG = '#4B1D6B'; // jabuticaba
const bgRect = /<rect width="512" height="512"[^>]*\/>/;
if (!bgRect.test(svg)) throw new Error('favicon.svg mudou: fundo do logo não encontrado');
// Só o desenho (C, barras e ponto), sem o quadrado de fundo, num quadro de 512.
const glyph = svg.replace(bgRect, '').replace(/^<svg[^>]*>|<\/svg>\s*$/g, '');
const wrap = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${body}</svg>`;

const variants = {
  // Ícone antigo (Android 7 ou anterior): o logo inteiro.
  ic_launcher: svg,
  ic_launcher_round: wrap(`<circle cx="256" cy="256" r="256" fill="${BG}"/>${glyph}`),
  // Ícone adaptável (Android 8+): fundo de cor sólida + desenho em 108 dp, dentro da área segura de 66 dp.
  // O launcher mostra só os 72 dp centrais: reduzir o desenho deixa a proporção igual à do ícone antigo.
  ic_launcher_foreground: wrap(
    `<g transform="translate(256 256) scale(0.66) translate(-256 -256)">${glyph}</g>`,
  ),
};
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

const png = (s, size) =>
  sharp(Buffer.from(s), { density: 72 * (size / 512) * 4 })
    .resize(size, size)
    .png();

for (const [dir, k] of Object.entries(densities)) {
  for (const [name, s] of Object.entries(variants)) {
    const size = Math.round((name === 'ic_launcher_foreground' ? 108 : 48) * k);
    await png(s, size).toFile(`${res}/mipmap-${dir}/${name}.png`);
  }
}

// Telas de abertura: fundo jabuticaba com o desenho no centro.
const splashes = {
  drawable: [480, 320],
  ...Object.fromEntries(
    Object.entries({
      mdpi: [320, 480],
      hdpi: [480, 800],
      xhdpi: [720, 1280],
      xxhdpi: [960, 1600],
      xxxhdpi: [1280, 1920],
    }).flatMap(([d, [w, h]]) => [
      [`drawable-port-${d}`, [w, h]],
      [`drawable-land-${d}`, [h, w]],
    ]),
  ),
};
for (const [dir, [w, h]] of Object.entries(splashes)) {
  const size = Math.round(Math.min(w, h) * 0.45);
  const mark = await png(wrap(glyph), size).toBuffer();
  await sharp({ create: { width: w, height: h, channels: 4, background: BG } })
    .composite([{ input: mark, gravity: 'center' }])
    .png()
    .toFile(`${res}/${dir}/splash.png`);
}
console.log('Ícones e telas de abertura do Android gerados.');
