import { NavLink, Outlet } from 'react-router';
import { Bell } from 'lucide-react';
import { LogoMark } from '../design-system';
import { useRealtimeSync } from '../lib/realtime';
import { useAlertsState } from '../features/alerts/api';
import { SyncStatusBar } from '../features/sync/SyncStatusBar';
import { NAV_ITEMS } from './navigation';
import styles from './AppLayout.module.css';

const cls =
  (base: string) =>
  ({ isActive }: { isActive: boolean }) =>
    isActive ? `${base} ${styles.active}` : base;

function Badge({ count }: { count: number }) {
  return count > 0 ? (
    <span className={styles.badge} aria-hidden="true">
      {count > 9 ? '9+' : count}
    </span>
  ) : null;
}

const alertsLabel = (n: number) =>
  n > 0 ? `Alertas: ${n} ${n === 1 ? 'novo' : 'novos'}` : 'Alertas';

export function AppLayout() {
  useRealtimeSync();
  // Avalia os alertas em todo o app: o selo aparece e o que foi visto fica registrado.
  const { unread } = useAlertsState();
  return (
    <div className={styles.shell}>
      <nav className={styles.sideNav} aria-label="Navegação principal">
        <div className={styles.brand}>
          <LogoMark size={36} />
          <span className={styles.brandText}>
            Cont<span style={{ color: 'var(--c-brand-500)' }}>AI</span>
          </span>
        </div>
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === '/'} className={cls(styles.sideLink!)}>
            <Icon size={22} aria-hidden="true" />
            {label}
          </NavLink>
        ))}
        <NavLink to="/alertas" className={cls(styles.sideLink!)} aria-label={alertsLabel(unread)}>
          <span className={styles.sideIcon}>
            <Bell size={22} aria-hidden="true" />
            <Badge count={unread} />
          </span>
          Alertas
        </NavLink>
      </nav>

      {/* Dentro de um marco (banner) para leitores de tela; display: contents mantém o posicionamento. */}
      <header style={{ display: 'contents' }}>
        <NavLink to="/alertas" className={cls(styles.bell!)} aria-label={alertsLabel(unread)}>
          <Bell size={20} aria-hidden="true" />
          <Badge count={unread} />
        </NavLink>
      </header>

      <div>
        <SyncStatusBar />
        <main className={styles.main}>
          <Outlet />
        </main>
      </div>

      <nav className={styles.bottomNav} aria-label="Navegação principal">
        {NAV_ITEMS.map(({ to, label, shortLabel, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={cls(styles.bottomLink!)}
            // O nome acessível precisa conter o texto visível (WCAG 2.5.3): o rótulo longo vai no title.
            title={shortLabel ? label : undefined}
          >
            <Icon size={22} aria-hidden="true" />
            {shortLabel ?? label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
