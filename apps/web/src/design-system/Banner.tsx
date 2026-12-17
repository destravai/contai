import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import styles from './Banner.module.css';

type Tone = 'info' | 'positive' | 'warning' | 'negative';

const ICONS = {
  info: Info,
  positive: CheckCircle2,
  warning: AlertTriangle,
  negative: XCircle,
} as const;

export function Banner({ tone = 'info', children }: { tone?: Tone; children: ReactNode }) {
  const Icon = ICONS[tone];
  return (
    <div
      className={`${styles.banner} ${styles[tone]}`}
      role={tone === 'negative' ? 'alert' : 'status'}
    >
      <Icon size={18} aria-hidden="true" />
      <div className={styles.body}>{children}</div>
    </div>
  );
}
