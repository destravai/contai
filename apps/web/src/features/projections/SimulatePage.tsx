import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  MAX_INSTALLMENTS,
  simulatePurchase,
  type PurchaseSimulation,
  type PurchaseVerdict,
} from '@contai/finance-engine';
import { formatBRL } from '@contai/shared';
import { monthShort } from '../dashboard/model';
import { AmountInput, Banner, Card, SelectField } from '../../design-system';
import { useCategories } from '../planning/api';
import { useCurrentMonthInput } from './api';
import styles from './Projections.module.css';

const VERDICT: Record<
  PurchaseVerdict,
  { tone: 'positive' | 'warning' | 'negative'; text: string }
> = {
  fits: { tone: 'positive', text: 'Cabe no seu planejamento.' },
  tight: {
    tone: 'warning',
    text: 'Cabe, mas aperta: em algum mês a sobra fica abaixo de 10% da renda prevista.',
  },
  does_not_fit: {
    tone: 'negative',
    text: 'Não cabe: em algum mês o saldo ficaria negativo.',
  },
};

const INSTALLMENT_OPTIONS = Array.from({ length: MAX_INSTALLMENTS }, (_, i) => ({
  value: String(i + 1),
  label: i === 0 ? 'À vista' : `${i + 1}x`,
}));

const BUDGET_STATUS: Record<string, string> = {
  ok: 'dentro do orçamento',
  warning: '75% ou mais do orçamento',
  danger: '90% ou mais do orçamento',
  over: 'acima do orçamento',
  no_budget: 'sem orçamento',
};

function Value({ cents }: { cents: number }) {
  return <span className={`tabular ${cents < 0 ? styles.negative : ''}`}>{formatBRL(cents)}</span>;
}

export function SimulatePage() {
  const { input, error } = useCurrentMonthInput();
  const categories = useCategories();
  const [amount, setAmount] = useState(0);
  const [installments, setInstallments] = useState(1);
  const [categoryId, setCategoryId] = useState('');
  const [nextMonth, setNextMonth] = useState(false);

  const expenseCats = (categories.data ?? []).filter((c) => c.kind !== 'income');
  const nameOf = (id: string) => expenseCats.find((c) => c.id === id)?.name ?? '';

  const result: PurchaseSimulation | null = useMemo(() => {
    if (!input || amount <= 0) return null;
    return simulatePurchase(input, {
      amountCents: amount,
      installments,
      categoryId: categoryId || null,
      firstInNextMonth: nextMonth,
    });
  }, [input, amount, installments, categoryId, nextMonth]);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1>Simular compra</h1>
      </header>
      <p className={styles.muted}>
        Veja o efeito de uma compra antes de fazer. Nada é registrado: a simulação usa as mesmas
        contas do painel com a compra incluída.
      </p>

      <Card className={styles.section}>
        <div className={styles.grid2}>
          <AmountInput label="Valor total" value={amount} onChange={setAmount} autoFocus />
          <SelectField
            label="Parcelas"
            options={INSTALLMENT_OPTIONS}
            value={String(installments)}
            onChange={(e) => setInstallments(Number(e.target.value))}
          />
        </div>
        <SelectField
          label="Categoria"
          options={[
            { value: '', label: 'Sem categoria' },
            ...expenseCats.map((c) => ({ value: c.id, label: c.name })),
          ]}
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
        />
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={nextMonth}
            onChange={(e) => setNextMonth(e.target.checked)}
          />
          Primeira parcela só no mês que vem (ex.: fatura do cartão já fechada)
        </label>
      </Card>

      {error ? <Banner tone="negative">Não foi possível carregar os dados do mês.</Banner> : null}
      {!input && !error ? <p aria-busy="true">Carregando…</p> : null}

      {result ? (
        <>
          <Banner tone={VERDICT[result.verdict].tone}>{VERDICT[result.verdict].text}</Banner>

          <Card className={styles.section} aria-label="Efeito neste mês">
            <h2>Neste mês</h2>
            <dl className={styles.compare}>
              <dt />
              <dd className={styles.muted}>Antes</dd>
              <dd className={styles.muted}>Depois</dd>
              <dt>Disponível no mês</dt>
              <dd>
                <Value cents={result.current.availableBeforeCents} />
              </dd>
              <dd>
                <Value cents={result.current.availableAfterCents} />
              </dd>
              <dt>Limite diário sugerido</dt>
              <dd>
                <Value cents={result.current.dailyLimitBeforeCents} />
              </dd>
              <dd>
                <Value cents={result.current.dailyLimitAfterCents} />
              </dd>
              {result.current.category ? (
                <>
                  <dt>Gasto em {nameOf(result.current.category.categoryId)}</dt>
                  <dd>
                    <Value cents={result.current.category.spentBeforeCents} />
                  </dd>
                  <dd>
                    <Value cents={result.current.category.spentAfterCents} />
                  </dd>
                </>
              ) : null}
            </dl>
            {result.current.category && result.current.category.limitCents > 0 ? (
              <p className={styles.muted}>
                Orçamento de {nameOf(result.current.category.categoryId)}:{' '}
                {formatBRL(result.current.category.limitCents)} — ficaria{' '}
                {BUDGET_STATUS[result.current.category.statusAfter]} (
                {result.current.category.remainingAfterCents >= 0
                  ? `sobram ${formatBRL(result.current.category.remainingAfterCents)}`
                  : `passa ${formatBRL(-result.current.category.remainingAfterCents)}`}
                ).
              </p>
            ) : null}
            {nextMonth ? <p className={styles.muted}>A compra não afeta este mês.</p> : null}
          </Card>

          {result.months.length > 1 ? (
            <Card className={styles.section} aria-label="Meses com parcelas">
              <h2>Meses com parcelas</h2>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Mês</th>
                    <th scope="col">Parcela</th>
                    <th scope="col">Sobra antes</th>
                    <th scope="col">Sobra depois</th>
                  </tr>
                </thead>
                <tbody>
                  {result.months.map((m, i) => (
                    <tr key={m.month}>
                      <td>
                        {monthShort(m.month)}
                        {i === 0 ? '*' : ''}
                      </td>
                      <td className="tabular">
                        {m.installmentCents ? formatBRL(m.installmentCents) : '—'}
                      </td>
                      <td>
                        <Value cents={m.beforeCents} />
                      </td>
                      <td>
                        <Value cents={m.afterCents} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className={styles.muted}>
                * No mês atual, a base é o disponível do mês. Nos meses seguintes, a base é a sobra
                planejada deste mês (renda prevista − fixas − orçamento variável), supondo que o
                plano se repete. Ajuste o plano em <Link to="/planejamento">Planejamento</Link>.
              </p>
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
