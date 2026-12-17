import { useId } from 'react';
import { centsFromDigits, formatBRL, type Cents } from '@contai/shared';
import styles from './TextField.module.css';

interface AmountInputProps {
  label: string;
  value: Cents;
  onChange: (cents: Cents) => void;
  hint?: string;
  error?: string | null;
  autoFocus?: boolean;
  id?: string;
}

/** Campo de valor em R$ que digita da direita para a esquerda (centavos), como em apps de banco. */
export function AmountInput({
  label,
  value,
  onChange,
  hint,
  error,
  autoFocus,
  id,
}: AmountInputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <div className={styles.field}>
      <label htmlFor={inputId} className={styles.label}>
        {label}
      </label>
      <input
        id={inputId}
        className={`${styles.input} tabular`}
        inputMode="numeric"
        autoComplete="off"
        autoFocus={autoFocus}
        value={formatBRL(value)}
        aria-invalid={error ? true : undefined}
        onChange={(e) => {
          const cents = centsFromDigits(e.target.value);
          // Limite de segurança: R$ 100 milhões.
          onChange(Math.min(cents, 10_000_000_000));
        }}
        onFocus={(e) => {
          const el = e.currentTarget;
          requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length));
        }}
      />
      {error ? (
        <span className={styles.error} role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className={styles.hint}>{hint}</span>
      ) : null}
    </div>
  );
}
