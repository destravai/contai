import { Link } from 'react-router';
import { buttonClass } from '../design-system';

export function NotFoundPage() {
  return (
    <main
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
        textAlign: 'center',
      }}
    >
      <div style={{ display: 'grid', gap: 16, justifyItems: 'center' }}>
        <h1>Página não encontrada</h1>
        <p style={{ color: 'var(--c-text-2)' }}>O endereço que você abriu não existe no ContAI.</p>
        <Link to="/" className={buttonClass()}>
          Voltar ao início
        </Link>
      </div>
    </main>
  );
}
