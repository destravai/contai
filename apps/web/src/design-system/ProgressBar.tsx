import styles from './ProgressBar.module.css';

/** Barra de consumo de orçamento. `marker` indica o ritmo ideal até hoje (0–1). */
export function ProgressBar({
  ratio,
  tone = 'ok',
  marker,
  label,
}: {
  ratio: number;
  tone?: 'ok' | 'warning' | 'danger' | 'over' | 'no_budget';
  marker?: number;
  label: string;
}) {
  const pct = Math.max(0, Math.min(1, ratio)) * 100;
  return (
    <div
      className={`${styles.track} ${styles[tone] ?? ''}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(ratio * 100)}
    >
      <div className={styles.fill} style={{ width: `${pct}%` }} />
      {marker !== undefined ? (
        <span
          className={styles.marker}
          style={{ left: `${Math.min(1, marker) * 100}%` }}
          aria-hidden="true"
        />
      ) : null}
    </div>
  );
}
