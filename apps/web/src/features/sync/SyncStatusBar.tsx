import { Link } from 'react-router';
import { AlertTriangle, RefreshCw, WifiOff } from 'lucide-react';
import { useOnline } from '../../lib/useOnline';
import { useSyncState } from '../../sync/SyncProvider';
import { useDataUpdatedAt } from './hooks';
import { countEntries, statusLine } from './model';
import styles from './SyncCenter.module.css';

const ICON = { offline: WifiOff, sending: RefreshCw, failed: AlertTriangle } as const;

/** Faixa no topo: sem conexão, envios pendentes ou recusados. Some quando está tudo em dia. */
export function SyncStatusBar() {
  const online = useOnline();
  const { entries, flushing } = useSyncState();
  const dataAt = useDataUpdatedAt();
  const line = statusLine({ online, counts: countEntries(entries), flushing, dataAt });
  if (!line) return null;
  const Icon = ICON[line.tone];
  return (
    <div className={`${styles.bar} ${styles[line.tone]}`} role="status">
      <Icon size={14} aria-hidden="true" className={styles.barIcon} />
      <span>{line.text}</span>
      {entries.length > 0 ? (
        <Link to="/sincronizacao" className={styles.barLink}>
          Ver
        </Link>
      ) : null}
    </div>
  );
}
