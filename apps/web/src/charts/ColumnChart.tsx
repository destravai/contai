import { useState, type KeyboardEvent } from 'react';
import { Tooltip, useWidth, type TooltipRow } from './ChartCard';
import { barPath, formatAxisBRL, linear, niceTicks } from './scale';
import styles from './Charts.module.css';

export interface ColumnSeries {
  key: string;
  label: string;
  color: string;
  /** Valores com sinal: positivos sobem da linha de base, negativos descem. */
  values: number[];
}

const M = { top: 14, right: 10, bottom: 26, left: 64 };
const MAX_BAR = 24;
const GAP = 2;

/**
 * Colunas agrupadas (lado a lado) ou divergentes (entradas para cima, saídas para
 * baixo na mesma posição). O alvo de toque é a faixa inteira de cada posição.
 */
export function ColumnChart({
  series,
  count,
  layout,
  xTicks,
  xLabel,
  tooltipTitle,
  formatValue,
  ariaLabel,
  height = 220,
}: {
  series: ColumnSeries[];
  count: number;
  layout: 'grouped' | 'diverging';
  xTicks?: number[];
  xLabel: (i: number) => string;
  tooltipTitle: (i: number) => string;
  formatValue: (v: number) => string;
  ariaLabel: string;
  height?: number;
}) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);

  const all = series.flatMap((s) => s.values);
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all));
  const plotW = Math.max(10, width - M.left - M.right);
  const plotH = height - M.top - M.bottom;
  const band = plotW / Math.max(1, count);
  const y = linear([ticks[0]!, ticks.at(-1)!], [M.top + plotH, M.top]);
  const base = y(0);
  const n = layout === 'grouped' ? series.length : 1;
  const barW = Math.max(1, Math.min(MAX_BAR, (band - GAP * (n + 1)) / n));
  const labelled = xTicks ?? Array.from({ length: count }, (_, i) => i);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setActive((i) =>
      Math.max(0, Math.min(count - 1, (i ?? 0) + (e.key === 'ArrowRight' ? 1 : -1))),
    );
  };

  const tipRows: TooltipRow[] =
    active === null
      ? []
      : series.map((s) => ({
          key: s.key,
          label: s.label,
          value: formatValue(Math.abs(s.values[active] ?? 0)),
          color: s.color,
          shape: 'rect',
        }));

  return (
    <div
      ref={ref}
      className={styles.plot}
      tabIndex={0}
      role="group"
      aria-label={`${ariaLabel}. Use as setas para percorrer os valores.`}
      onKeyDown={onKey}
      onFocus={() => setActive((i) => i ?? count - 1)}
      onBlur={() => setActive(null)}
    >
      <svg width={width} height={height} role="img" aria-label={ariaLabel}>
        {ticks.map((t) => (
          <g key={t}>
            {t !== 0 ? (
              <line x1={M.left} x2={M.left + plotW} y1={y(t)} y2={y(t)} className={styles.grid} />
            ) : null}
            <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className={styles.tick}>
              {formatAxisBRL(t)}
            </text>
          </g>
        ))}
        {labelled.map((i) => (
          <text
            key={i}
            x={M.left + band * (i + 0.5)}
            y={height - 6}
            textAnchor="middle"
            className={styles.tick}
          >
            {xLabel(i)}
          </text>
        ))}

        {Array.from({ length: count }, (_, i) => {
          const center = M.left + band * (i + 0.5);
          const groupW = n * barW + (n - 1) * GAP;
          return (
            <g key={i} className={active === i ? styles.activeBand : undefined}>
              {series.map((s, si) => {
                const v = s.values[i] ?? 0;
                if (v === 0) return null;
                const left =
                  layout === 'grouped'
                    ? center - groupW / 2 + si * (barW + GAP)
                    : center - barW / 2;
                // Divergente: afasta 1px da base para o respiro de 2px entre entrada e saída.
                const offset = layout === 'diverging' ? (v > 0 ? -GAP / 2 : GAP / 2) : 0;
                return (
                  <path
                    key={s.key}
                    d={barPath(left, base + offset, y(v), barW)}
                    style={{ fill: s.color }}
                  />
                );
              })}
              <rect
                x={M.left + band * i}
                y={M.top}
                width={band}
                height={plotH}
                fill="transparent"
                onPointerEnter={() => setActive(i)}
                onPointerDown={() => setActive(i)}
                onPointerLeave={() => setActive((cur) => (cur === i ? null : cur))}
              />
            </g>
          );
        })}
        <line x1={M.left} x2={M.left + plotW} y1={base} y2={base} className={styles.baseline} />
      </svg>
      {active !== null ? (
        <Tooltip
          title={tooltipTitle(active)}
          rows={tipRows}
          x={M.left + band * (active + 0.5)}
          width={width}
        />
      ) : null}
    </div>
  );
}
