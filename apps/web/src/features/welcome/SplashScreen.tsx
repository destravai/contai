import { LogoMark } from '../../design-system';
import styles from './Welcome.module.css';

export function SplashScreen() {
  return (
    <div className={styles.splash} role="status" aria-label="Carregando o ContAI">
      <div className={styles.splashMark}>
        <LogoMark size={72} onDark />
      </div>
    </div>
  );
}
