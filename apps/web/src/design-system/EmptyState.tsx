import type { ReactNode } from 'react';

export function EmptyState({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div
      style={{
        display: 'grid',
        justifyItems: 'center',
        gap: 8,
        padding: '32px 16px',
        textAlign: 'center',
      }}
    >
      {icon ? <div style={{ color: 'var(--c-brand-500)' }}>{icon}</div> : null}
      <h2>{title}</h2>
      {children ? (
        <div style={{ color: 'var(--c-text-2)', maxWidth: '36ch' }}>{children}</div>
      ) : null}
    </div>
  );
}
