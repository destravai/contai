import type { ReactNode } from 'react';
import styles from './Charts.module.css';

export interface BarRow {
  key: string;
  label: string;
  icon?: ReactNode;
  value: number;
  /** Texto do valor (um só número na ponta da barra). */
  valueLabel: string;
  /** Linha de referência (ex.: orçamento). Valor acima dela é destacado. */
  marker?: number;
  /** Linha de apoio abaixo da barra: contexto, status com ícone. */
  note?: ReactNode;
  /** Cor da barra (padrão: a do gráfico). */
  color?: string;
  /** `false` quando passar da referência não é problema (ex.: receita acima do previsto). */
  flagOver?: boolean;
}

/**
 * Barras horizontais em HTML: rótulos longos (nomes de categoria) quebram linha
 * sem cortar, e a escala é comum a todas as linhas.
 */
export function BarRows({
  rows,
  color,
  ariaLabel,
}: {
  rows: BarRow[];
  color: string;
  ariaLabel: string;
}) {
  const scale = Math.max(1, ...rows.map((r) => Math.max(r.value, r.marker ?? 0)));
  const pct = (v: number) => `${Math.min(100, (v / scale) * 100)}%`;

  return (
    <ul className={styles.rows} aria-label={ariaLabel}>
      {rows.map((r) => {
        const over = r.flagOver !== false && r.marker !== undefined && r.value > r.marker;
        const within = over ? r.marker! : r.value;
        return (
          <li key={r.key} className={styles.row}>
            <div className={styles.rowHead}>
              <span className={styles.rowLabel}>
                {r.icon}
                <span>{r.label}</span>
              </span>
              <strong className="tabular">{r.valueLabel}</strong>
            </div>
            <div className={styles.track}>
              {within > 0 ? (
                <span
                  className={`${styles.bar} ${over ? styles.barFlat : ''}`}
                  style={{ width: pct(within), background: r.color ?? color }}
                />
              ) : null}
              {over ? (
                <span
                  className={styles.barOver}
                  style={{
                    left: `calc(${pct(r.marker!)} + 2px)`,
                    width: `calc(${pct(r.value - r.marker!)} - 2px)`,
                  }}
                />
              ) : null}
              {r.marker !== undefined && r.marker > 0 ? (
                <span className={styles.marker} style={{ left: pct(r.marker) }} aria-hidden />
              ) : null}
            </div>
            {r.note ? <div className={styles.rowNote}>{r.note}</div> : null}
          </li>
        );
      })}
    </ul>
  );
}
