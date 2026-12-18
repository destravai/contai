import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BarChart3, Table2 } from 'lucide-react';
import { Card } from '../design-system';
import styles from './Charts.module.css';

export interface LegendItem {
  label: string;
  color: string;
  /** Espelha a marca: linha (cheia ou tracejada) ou retângulo (barras). */
  shape: 'line' | 'dashed' | 'rect';
}

export interface ChartTable {
  caption: string;
  columns: string[];
  rows: { key: string; cells: ReactNode[] }[];
}

/**
 * Moldura comum: título, legenda, alternância gráfico/tabela e estado vazio.
 * A tabela garante que nenhum valor dependa só de cor ou de passar o mouse.
 */
export function ChartCard({
  title,
  subtitle,
  legend,
  table,
  empty,
  children,
  className,
}: {
  title: string;
  subtitle?: ReactNode;
  legend?: LegendItem[];
  table: ChartTable;
  /** Mensagem quando não há dados: nunca desenhamos um gráfico de zeros. */
  empty?: string | null;
  children: ReactNode;
  className?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <Card className={`${styles.card} ${className ?? ''}`}>
      <div className={styles.cardHeader}>
        <div className={styles.titles}>
          <h2>{title}</h2>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {empty ? null : (
          <button
            type="button"
            className={styles.toggle}
            aria-pressed={asTable}
            onClick={() => setAsTable((v) => !v)}
          >
            {asTable ? <BarChart3 size={16} aria-hidden /> : <Table2 size={16} aria-hidden />}
            {asTable ? 'Ver gráfico' : 'Ver tabela'}
          </button>
        )}
      </div>
      {empty ? (
        <p className={styles.empty}>{empty}</p>
      ) : (
        <>
          {legend && legend.length > 1 && !asTable ? (
            <ul className={styles.legend}>
              {legend.map((l) => (
                <li key={l.label}>
                  <span
                    aria-hidden
                    className={`${styles.key} ${styles[`key_${l.shape}`]}`}
                    style={{ color: l.color }}
                  />
                  {l.label}
                </li>
              ))}
            </ul>
          ) : null}
          {asTable ? <DataTable table={table} /> : children}
        </>
      )}
    </Card>
  );
}

function DataTable({ table }: { table: ChartTable }) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption className="visually-hidden">{table.caption}</caption>
        <thead>
          <tr>
            {table.columns.map((c, i) => (
              <th key={c} scope="col" className={i > 0 ? styles.num : undefined}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r) => (
            <tr key={r.key}>
              {r.cells.map((c, i) =>
                i === 0 ? (
                  <th key={i} scope="row">
                    {c}
                  </th>
                ) : (
                  <td key={i} className={`${styles.num} tabular`}>
                    {c}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Largura disponível do contêiner (o SVG é desenhado em pixels reais, sem esticar texto). */
export function useWidth<T extends HTMLElement>(fallback = 320) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setWidth(Math.floor(w));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

export interface TooltipRow {
  key: string;
  label: string;
  value: string;
  color: string;
  shape?: 'line' | 'dashed' | 'rect';
}

export function Tooltip({
  title,
  rows,
  x,
  width,
}: {
  title: string;
  rows: TooltipRow[];
  x: number;
  width: number;
}) {
  // Mantém a caixa dentro do gráfico.
  const left = Math.max(80, Math.min(width - 80, x));
  return (
    <div className={styles.tooltip} style={{ left }} role="status" aria-live="polite">
      <span className={styles.tooltipTitle}>{title}</span>
      {rows.map((r) => (
        <span key={r.key} className={styles.tooltipRow}>
          <span
            aria-hidden
            className={`${styles.tipKey} ${r.shape === 'dashed' ? styles.tipKeyDashed : ''}`}
            style={{ color: r.color }}
          />
          <strong className="tabular">{r.value}</strong>
          <span>{r.label}</span>
        </span>
      ))}
    </div>
  );
}
