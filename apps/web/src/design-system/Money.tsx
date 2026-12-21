import { formatBRL, type Cents } from '@contai/shared';

interface MoneyProps {
  cents: Cents;
  size?: 'display' | 'inline';
  tone?: 'auto' | 'neutral';
  withCents?: boolean;
}

/** Valor em R$ com números tabulares; em `tone="auto"`, negativos ficam em vermelho. */
export function Money({ cents, size = 'inline', tone = 'neutral', withCents = true }: MoneyProps) {
  const color = tone === 'auto' && cents < 0 ? 'var(--c-negative)' : undefined;
  return (
    <span
      className="tabular"
      style={{
        color,
        fontSize: size === 'display' ? 'var(--fs-display)' : undefined,
        fontFamily: size === 'display' ? 'var(--font-display)' : undefined,
        fontWeight: size === 'display' ? 800 : undefined,
        letterSpacing: size === 'display' ? '-0.02em' : undefined,
        whiteSpace: 'nowrap',
      }}
    >
      {formatBRL(cents, { withCents })}
    </span>
  );
}
