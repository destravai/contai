import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '../design-system';
import styles from './UpdatePrompt.module.css';

/** Aviso de nova versão: atualiza a interface sem passar por loja de aplicativos. */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // Verifica novas versões a cada hora enquanto o app estiver aberto.
      if (registration) setInterval(() => void registration.update(), 60 * 60 * 1000);
    },
  });

  if (!needRefresh) return null;
  return (
    <div className={styles.toast} role="status">
      <span>Nova versão do ContAI disponível.</span>
      <div className={styles.actions}>
        <Button size="small" variant="ghost" onClick={() => setNeedRefresh(false)}>
          Depois
        </Button>
        <Button size="small" onClick={() => void updateServiceWorker(true)}>
          Atualizar
        </Button>
      </div>
    </div>
  );
}
