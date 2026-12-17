import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { Wordmark } from '../../design-system';
import styles from './Auth.module.css';

export function AuthLayout({
  title,
  subtitle,
  backTo = '/bem-vindo',
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  backTo?: string;
  children: ReactNode;
}) {
  return (
    <main className={styles.page}>
      <div className={styles.top}>
        <Link to={backTo} className={styles.back} aria-label="Voltar">
          <ArrowLeft size={22} />
        </Link>
        <Wordmark />
        <span style={{ width: 40 }} />
      </div>
      <div className={styles.body}>
        <div className={styles.title}>
          <h1>{title}</h1>
          {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}
        </div>
        {children}
      </div>
    </main>
  );
}
