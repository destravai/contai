import { useEffect } from 'react';
import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { Button, buttonClass } from '../design-system';
import { reportError } from '../lib/errorReporting';

/** Tela de erro inesperado (substitui a página padrão do roteador, em inglês). */
export function RouteErrorPage() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;

  useEffect(() => {
    if (!notFound) void reportError('render', error);
  }, [error, notFound]);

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
      <div style={{ display: 'grid', gap: 16, justifyItems: 'center', maxWidth: 420 }}>
        <h1>{notFound ? 'Página não encontrada' : 'Algo deu errado'}</h1>
        <p style={{ color: 'var(--c-text-2)' }}>
          {notFound
            ? 'O endereço que você abriu não existe no ContAI.'
            : 'Esta tela teve um problema inesperado. Seus dados estão guardados; recarregar costuma resolver. O erro foi registrado, sem os seus dados, para ser corrigido.'}
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
          {notFound ? null : <Button onClick={() => window.location.reload()}>Recarregar</Button>}
          <Link to="/" className={buttonClass({ variant: notFound ? 'primary' : 'secondary' })}>
            Voltar ao início
          </Link>
        </div>
      </div>
    </main>
  );
}
