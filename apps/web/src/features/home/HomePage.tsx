import { CalendarClock, PiggyBank, Wallet } from 'lucide-react';
import { formatMonthBR, monthOf, today } from '@contai/shared';
import { Card } from '../../design-system';
import { useProfile } from '../settings/profile';
import styles from './HomePage.module.css';

function greeting(hour: number): string {
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

function hourInSaoPaulo(): number {
  return Number(
    new Intl.DateTimeFormat('pt-BR', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: 'America/Sao_Paulo',
    }).format(new Date()),
  );
}

export function HomePage() {
  const { data: profile } = useProfile();
  const name = profile?.display_name?.split(' ')[0];

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <span className={styles.eyebrow}>{formatMonthBR(monthOf(today()))}</span>
        <h1>
          {greeting(hourInSaoPaulo())}
          {name ? `, ${name}` : ''}
        </h1>
      </header>

      <Card className={styles.next}>
        <h2>Sua conta está pronta</h2>
        <p>
          O próximo passo é montar sua fotografia financeira. Na próxima atualização, o ContAI vai
          conversar com você para cadastrar:
        </p>
        <ul className={styles.steps}>
          <li>
            <Wallet size={18} aria-hidden="true" /> Suas receitas e quando elas caem
          </li>
          <li>
            <CalendarClock size={18} aria-hidden="true" /> Despesas fixas e vencimentos
          </li>
          <li>
            <PiggyBank size={18} aria-hidden="true" /> Orçamento por categoria
          </li>
        </ul>
      </Card>
    </div>
  );
}
