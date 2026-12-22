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
      {size === 'display' ? (
        <DisplayValue text={formatBRL(cents, { withCents })} />
      ) : (
        formatBRL(cents, { withCents })
      )}
    </span>
  );
}

/** No tamanho grande, os centavos ficam menores (",90"), como num preço de feira. */
function DisplayValue({ text }: { text: string }) {
  const i = text.lastIndexOf(',');
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <span style={{ fontSize: '0.55em', letterSpacing: 0 }}>{text.slice(i)}</span>
    </>
  );
}
