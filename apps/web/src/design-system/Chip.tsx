import type { ReactNode } from 'react';
import styles from './Chip.module.css';

export function Chip({
  selected,
  onToggle,
  children,
  icon,
}: {
  selected: boolean;
  onToggle: () => void;
  children: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <button type="button" className={styles.chip} aria-pressed={selected} onClick={onToggle}>
      {icon}
      {children}
    </button>
  );
}

export function ChipGroup({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className={styles.group} role="group" aria-label={label}>
      {children}
    </div>
  );
}
