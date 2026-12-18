import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Tooltip, useWidth, type TooltipRow } from './ChartCard';
import { formatAxisBRL, linear, niceTicks } from './scale';
import styles from './Charts.module.css';

export interface LineSeries {
  key: string;
  label: string;
  color: string;
  /** Um valor por posição do eixo X; `null` = sem dado (ex.: dias futuros). */
  values: (number | null)[];
  dashed?: boolean;
  /** Preenche a área sob a linha com a cor a 10%. */
  area?: boolean;
}

export interface ReferenceLine {
  value: number;
  label: string;
}

const M = { top: 16, right: 14, bottom: 26, left: 64 };

function pathFor(values: (number | null)[], x: (i: number) => number, y: (v: number) => number) {
  let d = '';
  let open = false;
  values.forEach((v, i) => {
    if (v === null) {
      open = false;
      return;
    }
    d += `${open ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    open = true;
  });
  return d;
}

function lastIndex(values: (number | null)[]): number {
  for (let i = values.length - 1; i >= 0; i--) if (values[i] !== null) return i;
  return -1;
}

export function LineChart({
  series,
  count,
  xTicks,
  xLabel,
  tooltipTitle,
  formatValue,
  reference,
  ariaLabel,
  endLabelKey,
  height = 220,
}: {
  series: LineSeries[];
  count: number;
  xTicks: number[];
  xLabel: (i: number) => string;
  tooltipTitle: (i: number) => string;
  formatValue: (v: number) => string;
  reference?: ReferenceLine;
  ariaLabel: string;
  /** Série cujo último valor recebe rótulo direto (rotular com parcimônia). */
  endLabelKey?: string;
  height?: number;
}) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);

  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  if (reference) all.push(reference.value);
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all));
  const plotW = Math.max(10, width - M.left - M.right);
  const plotH = height - M.top - M.bottom;
  const x = (i: number) => M.left + (count <= 1 ? plotW / 2 : (i / (count - 1)) * plotW);
  const y = linear([ticks[0]!, ticks.at(-1)!], [M.top + plotH, M.top]);

  const indexAt = (clientX: number, rect: DOMRect) => {
    const px = clientX - rect.left - M.left;
    return Math.max(0, Math.min(count - 1, Math.round((px / plotW) * (count - 1))));
  };
  const onMove = (e: PointerEvent<SVGRectElement>) =>
    setActive(
      indexAt(
        e.clientX,
        (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect(),
      ),
    );
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setActive((i) => {
      const cur = i ?? 0;
      return Math.max(0, Math.min(count - 1, cur + (e.key === 'ArrowRight' ? 1 : -1)));
    });
  };

  const tipRows: TooltipRow[] =
    active === null
      ? []
      : series
          .filter((s) => s.values[active] !== null && s.values[active] !== undefined)
          .map((s) => ({
            key: s.key,
            label: s.label,
            value: formatValue(s.values[active] as number),
            color: s.color,
            shape: s.dashed ? 'dashed' : 'line',
          }));

  const endSeries = series.find((s) => s.key === endLabelKey);
  const endI = endSeries ? lastIndex(endSeries.values) : -1;
  const zeroY = y(0);

  return (
    <div
      ref={ref}
      className={styles.plot}
      tabIndex={0}
      role="group"
      aria-label={`${ariaLabel}. Use as setas para percorrer os valores.`}
      onKeyDown={onKey}
      onFocus={() => setActive((i) => i ?? Math.max(0, endI))}
      onBlur={() => setActive(null)}
    >
      <svg width={width} height={height} role="img" aria-label={ariaLabel}>
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={M.left}
              x2={M.left + plotW}
              y1={y(t)}
              y2={y(t)}
              className={t === 0 ? styles.baseline : styles.grid}
            />
            <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className={styles.tick}>
              {formatAxisBRL(t)}
            </text>
          </g>
        ))}
        {xTicks.map((i) => (
          <text
            key={i}
            x={x(i)}
            y={height - 6}
            textAnchor={i === 0 ? 'start' : i === count - 1 ? 'end' : 'middle'}
            className={styles.tick}
          >
            {xLabel(i)}
          </text>
        ))}

        {series
          .filter((s) => s.area)
          .map((s) => {
            const li = lastIndex(s.values);
            const line = pathFor(s.values, x, y);
            if (!line || li < 0) return null;
            const firstI = s.values.findIndex((v) => v !== null);
            return (
              <path
                key={`${s.key}-area`}
                d={`${line}L${x(li)},${zeroY}L${x(firstI)},${zeroY}Z`}
                style={{ fill: s.color, opacity: 0.1 }}
              />
            );
          })}

        {reference ? (
          <g>
            <line
              x1={M.left}
              x2={M.left + plotW}
              y1={y(reference.value)}
              y2={y(reference.value)}
              className={styles.reference}
            />
            <text
              x={M.left + plotW}
              y={y(reference.value) - 6}
              textAnchor="end"
              className={styles.refLabel}
            >
              {reference.label}
            </text>
          </g>
        ) : null}

        {series.map((s) => (
          <path
            key={s.key}
            d={pathFor(s.values, x, y)}
            className={styles.line}
            style={{ stroke: s.color, strokeDasharray: s.dashed ? '6 4' : undefined }}
          />
        ))}

        {endSeries && endI >= 0 ? (
          <g>
            <circle
              cx={x(endI)}
              cy={y(endSeries.values[endI]!)}
              r={4}
              className={styles.dot}
              style={{ fill: endSeries.color }}
            />
            <text
              x={x(endI)}
              y={y(endSeries.values[endI]!) - 10}
              textAnchor={endI > count * 0.75 ? 'end' : endI < count * 0.25 ? 'start' : 'middle'}
              className={styles.directLabel}
            >
              {formatValue(endSeries.values[endI]!)}
            </text>
          </g>
        ) : null}

        {active !== null ? (
          <g>
            <line
              x1={x(active)}
              x2={x(active)}
              y1={M.top}
              y2={M.top + plotH}
              className={styles.crosshair}
            />
            {series.map((s) =>
              s.values[active] === null || s.values[active] === undefined ? null : (
                <circle
                  key={s.key}
                  cx={x(active)}
                  cy={y(s.values[active] as number)}
                  r={4}
                  className={styles.dot}
                  style={{ fill: s.color }}
                />
              ),
            )}
          </g>
        ) : null}

        <rect
          x={M.left}
          y={M.top}
          width={plotW}
          height={plotH}
          fill="transparent"
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setActive(null)}
        />
      </svg>
      {active !== null && tipRows.length > 0 ? (
        <Tooltip title={tooltipTitle(active)} rows={tipRows} x={x(active)} width={width} />
      ) : null}
    </div>
  );
}
