import { Link } from 'react-router';
import { BellRing, PieChart, ShieldCheck } from 'lucide-react';
import { LogoMark, buttonClass } from '../../design-system';
import styles from './Welcome.module.css';

export function WelcomePage() {
  return (
    <main className={styles.page}>
      <div className={styles.hero}>
        <div className={styles.brand}>
          <LogoMark size={40} onDark />
          <span>
            Cont<em>AI</em>
          </span>
        </div>
        <h1 className={styles.headline}>Seu dinheiro, entendido.</h1>
        <p className={styles.lead}>
          Um agente financeiro que acompanha seu mês, organiza seus gastos e avisa antes que o
          orçamento aperte.
        </p>
        <ul className={styles.points}>
          <li>
            <PieChart size={20} aria-hidden="true" />
            Orçamento por categoria e quanto você pode gastar hoje.
          </li>
          <li>
            <BellRing size={20} aria-hidden="true" />
            Alertas e projeções calculados com os seus números reais.
          </li>
          <li>
            <ShieldCheck size={20} aria-hidden="true" />
            Sem senha de banco. Seus dados são só seus.
          </li>
        </ul>
      </div>
      <div className={styles.actions}>
        <Link to="/cadastro" className={`${buttonClass({ block: true })} ${styles.ctaPrimary}`}>
          Criar conta
        </Link>
        <Link
          to="/entrar"
          className={`${buttonClass({ variant: 'secondary', block: true })} ${styles.ctaSecondary}`}
        >
          Já tenho conta
        </Link>
      </div>
    </main>
  );
}
