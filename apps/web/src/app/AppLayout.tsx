import { NavLink, Outlet } from 'react-router';
import { WifiOff } from 'lucide-react';
import { LogoMark } from '../design-system';
import { useOnline } from '../lib/useOnline';
import { useRealtimeSync } from '../lib/realtime';
import { NAV_ITEMS } from './navigation';
import styles from './AppLayout.module.css';

const cls =
  (base: string) =>
  ({ isActive }: { isActive: boolean }) =>
    isActive ? `${base} ${styles.active}` : base;

export function AppLayout() {
  const online = useOnline();
  useRealtimeSync();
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
      </nav>

      <div>
        {!online ? (
          <div className={styles.offline} role="status">
            <WifiOff
              size={14}
              aria-hidden="true"
              style={{ verticalAlign: '-2px', marginRight: 6 }}
            />
            Você está offline. Algumas informações podem estar desatualizadas.
          </div>
        ) : null}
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
            aria-label={shortLabel ? label : undefined}
          >
            <Icon size={22} aria-hidden="true" />
            {shortLabel ?? label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
