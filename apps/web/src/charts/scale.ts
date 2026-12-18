/** Escalas e formatação dos eixos. Funções puras, testadas em `scale.test.ts`. */

/** Passo "redondo" (1, 2, 2,5 ou 5 × 10^k) que divide `range` em ~`count` partes. */
export function niceStep(range: number, count: number): number {
  if (!(range > 0) || count < 1) return 1;
  const raw = range / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return nice * mag;
}

/**
 * Marcas do eixo cobrindo [min, max], sempre incluindo o zero quando o domínio
 * o atravessa (a linha de base dos gráficos financeiros).
 */
export function niceTicks(min: number, max: number, count = 4): number[] {
  let lo = Math.min(min, 0);
  let hi = Math.max(max, 0);
  if (lo === hi) hi = lo + 100;
  const step = niceStep(hi - lo, count);
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v / step) * step);
  return ticks;
}

export function linear(
  domain: readonly [number, number],
  range: readonly [number, number],
): (v: number) => number {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
  return (v) => r0 + (v - d0) * k;
}

const compact = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  notation: 'compact',
  maximumFractionDigits: 1,
});
const whole = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  maximumFractionDigits: 0,
});

/** Valor em centavos para rótulo curto de eixo: "R$ 800", "R$ 1,5 mil", "R$ 2 mi". */
export function formatAxisBRL(cents: number): string {
  const reais = cents / 100;
  const text = Math.abs(reais) < 1000 ? whole.format(reais) : compact.format(reais);
  return text.replace(/\u00a0/g, ' ');
}

/** Índices a rotular no eixo X de um mês: 1, 8, 15, 22, 29 (e o último se couber). */
export function dayTicks(days: number, every = 7): number[] {
  const out: number[] = [];
  for (let i = 0; i < days; i += every) out.push(i);
  if (days - 1 - out[out.length - 1]! >= every / 2) out.push(days - 1);
  return out;
}

/** Caminho SVG de uma barra com a ponta de dados arredondada e a base reta. */
export function barPath(x: number, base: number, end: number, width: number, radius = 4): string {
  const h = Math.abs(end - base);
  if (h === 0 || width <= 0) return '';
  const r = Math.min(radius, width / 2, h);
  const up = end < base; // SVG: y cresce para baixo
  const x1 = x + width;
  if (up) {
    return `M${x},${base}V${end + r}Q${x},${end} ${x + r},${end}H${x1 - r}Q${x1},${end} ${x1},${end + r}V${base}Z`;
  }
  return `M${x},${base}V${end - r}Q${x},${end} ${x + r},${end}H${x1 - r}Q${x1},${end} ${x1},${end - r}V${base}Z`;
}
