/** `onDark`: versão para fundos na cor da marca (fundo mais claro + contorno). */
export function LogoMark({ size = 40, onDark = false }: { size?: number; onDark?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <rect
        x="8"
        y="8"
        width="496"
        height="496"
        rx="108"
        fill={onDark ? '#5E2A84' : '#4B1D6B'}
        stroke={onDark ? 'rgba(246,245,241,0.25)' : 'none'}
        strokeWidth="16"
      />
      <path
        d="M352 170a120 120 0 1 0 0 172"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="44"
        strokeLinecap="round"
      />
      <rect x="226" y="262" width="28" height="56" rx="10" fill="#C9F27A" />
      <rect x="270" y="226" width="28" height="92" rx="10" fill="#C9F27A" />
      <circle cx="368" cy="256" r="22" fill="#FFC83D" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 10,
        fontWeight: 700,
        fontSize: 20,
        letterSpacing: '-0.02em',
      }}
    >
      <LogoMark size={32} />
      <span>
        Cont<span style={{ color: 'var(--c-brand-500)' }}>AI</span>
      </span>
    </span>
  );
}
