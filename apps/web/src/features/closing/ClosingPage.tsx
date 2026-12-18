import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CalendarCheck2, ChevronLeft, ChevronRight, Repeat } from 'lucide-react';
import type { BudgetProposal } from '@contai/finance-engine';
import {
  addMonths,
  formatBRL,
  formatDateBR,
  formatMonthBR,
  localDateOf,
  type Month,
} from '@contai/shared';
import { AmountInput, Banner, Button, Card, EmptyState, Money } from '../../design-system';
import { useCategories } from '../planning/api';
import { formatPercent } from '../dashboard/model';
import {
  useComputedClosing,
  useConfirmProposal,
  useSaveClosing,
  useStoredClosing,
  type ClosingSnapshot,
} from './api';
import {
  deltaRatio,
  initialEdits,
  lastClosableMonth,
  parseClosingMonth,
  proposalTotals,
  type ProposalEdits,
} from './model';
import styles from './Closing.module.css';

const dateOf = (iso: string) => formatDateBR(localDateOf(new Date(iso)));

function Kpi({
  label,
  cents,
  previous,
  tone,
}: {
  label: string;
  cents: number;
  previous: number | null;
  tone?: 'auto';
}) {
  const d = deltaRatio(cents, previous);
  return (
    <div className={styles.kpi}>
      <span className={styles.kpiLabel}>{label}</span>
      <span className={styles.kpiValue}>
        <Money cents={cents} tone={tone ?? 'neutral'} />
      </span>
      <span className={styles.delta}>
        {previous === null
          ? 'Sem mês anterior para comparar'
          : `${formatBRL(previous)} no mês anterior${d === null ? '' : ` (${d > 0 ? '+' : ''}${formatPercent(d)})`}`}
      </span>
    </div>
  );
}

function Snapshot({ s, name }: { s: ClosingSnapshot; name: (id: string) => string }) {
  return (
    <>
      <div className={styles.kpis}>
        <Kpi
          label="Receitas"
          cents={s.result.incomeCents}
          previous={s.previous?.incomeCents ?? null}
        />
        <Kpi
          label="Despesas"
          cents={s.result.expensesCents}
          previous={s.previous?.expensesCents ?? null}
        />
        <Kpi
          label="Resultado do mês"
          cents={s.result.resultCents}
          previous={s.previous?.resultCents ?? null}
          tone="auto"
        />
      </div>

      <div className={styles.split}>
        <Card className={styles.section}>
          <h2>Acima do orçamento</h2>
          {s.overBudget.length === 0 ? (
            <p className={styles.muted}>Nenhuma categoria passou do orçamento.</p>
          ) : (
            <ul className={styles.rows}>
              {s.overBudget.map((d) => (
                <li key={d.categoryId} className={styles.rowItem}>
                  <span className={styles.rowName}>
                    {name(d.categoryId)}
                    <span className={styles.rowNote}>
                      {formatBRL(d.spentCents)} de {formatBRL(d.limitCents)}
                    </span>
                  </span>
                  <span className={styles.over}>+{formatBRL(d.diffCents)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className={styles.section}>
          <h2>Dentro do orçamento</h2>
          {s.underBudget.length === 0 ? (
            <p className={styles.muted}>Nenhuma categoria ficou abaixo do orçamento.</p>
          ) : (
            <ul className={styles.rows}>
              {s.underBudget.map((d) => (
                <li key={d.categoryId} className={styles.rowItem}>
                  <span className={styles.rowName}>
                    {name(d.categoryId)}
                    <span className={styles.rowNote}>
                      {formatBRL(d.spentCents)} de {formatBRL(d.limitCents)}
                    </span>
                  </span>
                  <span className={styles.under}>{formatBRL(-d.diffCents)} a menos</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className={styles.section}>
        <h2>
          <Repeat size={18} aria-hidden="true" style={{ verticalAlign: '-3px' }} /> Gastos
          recorrentes
        </h2>
        {s.recurrences.length === 0 ? (
          <p className={styles.muted}>
            Nenhum estabelecimento se repetiu com valor parecido em 3 meses ou mais.
          </p>
        ) : (
          <ul className={styles.rows}>
            {s.recurrences.map((r) => (
              <li key={r.merchant} className={styles.rowItem}>
                <span className={styles.rowName}>
                  {r.merchant}
                  <span className={styles.rowNote}>
                    {r.months.length} meses: {r.months.map(formatMonthBR).join(', ')}
                  </span>
                </span>
                <span className="tabular">{formatBRL(r.averageCents)}/mês</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function ProposalEditor({
  month,
  proposal,
  confirmedAt,
  name,
  onConfirm,
  pending,
  failed,
}: {
  month: Month;
  proposal: BudgetProposal;
  confirmedAt: string | null;
  name: (id: string) => string;
  onConfirm: (edits: ProposalEdits) => void;
  pending: boolean;
  failed: boolean;
}) {
  const [edits, setEdits] = useState<ProposalEdits>(() => initialEdits(proposal));
  useEffect(() => setEdits(initialEdits(proposal)), [proposal]);
  const totals = proposalTotals(proposal, edits);
  const next = addMonths(month, 1);
  const monthShort = formatMonthBR(month).split(' de ')[0];

  return (
    <Card className={styles.section}>
      <h2>Orçamento sugerido para {formatMonthBR(next)}</h2>
      <p className={styles.muted}>
        Média dos últimos meses com mais peso para os recentes (3, 2, 1), arredondada para cima em
        R$ 10. Ajuste o que quiser antes de confirmar.
      </p>
      {proposal.scaled ? (
        <Banner tone="warning">
          A média dos gastos passava da renda prevista menos as contas fixas; a sugestão foi
          reduzida proporcionalmente para o mês não começar no vermelho.
        </Banner>
      ) : null}
      {confirmedAt ? (
        <Banner tone="positive">
          Orçamento de {formatMonthBR(next)} confirmado em {dateOf(confirmedAt)}. Você pode ajustar
          e confirmar de novo.
        </Banner>
      ) : null}

      {proposal.lines.length === 0 ? (
        <p className={styles.muted}>
          Ainda não há gastos variáveis nem orçamentos para basear uma sugestão.
        </p>
      ) : (
        <div className={styles.proposalGrid}>
          {proposal.lines.map((l) => (
            <AmountInput
              key={l.categoryId}
              label={name(l.categoryId)}
              value={edits[l.categoryId] ?? l.proposedCents}
              onChange={(v) => setEdits((e) => ({ ...e, [l.categoryId]: v }))}
              hint={`Média ${formatBRL(l.basisCents)} · orçamento de ${monthShort} ${formatBRL(l.currentLimitCents)}`}
            />
          ))}
        </div>
      )}

      <div className={styles.totals}>
        <div>
          <span className={styles.kpiLabel}>Renda prevista</span>
          <Money cents={proposal.plannedIncomeCents} />
        </div>
        <div>
          <span className={styles.kpiLabel}>Contas fixas previstas</span>
          <Money cents={proposal.plannedFixedCents} />
        </div>
        <div>
          <span className={styles.kpiLabel}>Orçamento variável</span>
          <Money cents={totals.totalCents} />
        </div>
        <div>
          <span className={styles.kpiLabel}>Sobra planejada</span>
          <strong>
            <Money cents={totals.plannedBalanceCents} tone="auto" />
          </strong>
        </div>
      </div>
      {totals.plannedBalanceCents < 0 ? (
        <Banner tone="warning">
          Com esses valores, o mês já começa planejado no vermelho em{' '}
          {formatBRL(-totals.plannedBalanceCents)}.
        </Banner>
      ) : null}
      {failed ? (
        <Banner tone="negative">Não foi possível confirmar. Tente novamente.</Banner>
      ) : null}
      <div className={styles.actions}>
        <Button
          loading={pending}
          disabled={proposal.lines.length === 0}
          onClick={() => onConfirm(edits)}
        >
          Confirmar orçamento de {formatMonthBR(next)}
        </Button>
      </div>
    </Card>
  );
}

export function ClosingPage() {
  const [params, setParams] = useSearchParams();
  const month = parseClosingMonth(params.get('mes'));
  const max = lastClosableMonth();
  const categories = useCategories();
  const stored = useStoredClosing(month);
  const computed = useComputedClosing(month);
  const save = useSaveClosing(month);
  const confirm = useConfirmProposal(month);

  const catName = useMemo(() => {
    const m = new Map((categories.data ?? []).map((c) => [c.id, c.name]));
    return (id: string) => m.get(id) ?? 'Categoria';
  }, [categories.data]);

  const row = stored.data;
  const fresh = computed.data;
  const loading = stored.isLoading || computed.isLoading;
  const error = stored.error ?? computed.error;

  async function confirmProposal(edits: ProposalEdits) {
    const proposal = row?.proposal ?? fresh!.closing.proposal;
    if (!row) await save.mutateAsync(fresh!.closing);
    confirm.mutate(
      proposal.lines.map((l) => ({
        categoryId: l.categoryId,
        limitCents: edits[l.categoryId] ?? l.proposedCents,
        suggestedCents: l.proposedCents,
      })),
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        <h1>Fechamento</h1>
        <div className={styles.monthNav}>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Mês anterior"
            onClick={() => setParams({ mes: addMonths(month, -1) })}
          >
            <ChevronLeft size={18} />
          </button>
          <span className={styles.monthLabel} aria-live="polite">
            {formatMonthBR(month)}
          </span>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Próximo mês"
            disabled={month >= max}
            onClick={() => setParams({ mes: addMonths(month, 1) })}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      {error ? (
        <Banner tone="negative">Não foi possível carregar o fechamento. Tente novamente.</Banner>
      ) : null}

      {loading || (!row && !fresh) ? (
        <p className={styles.muted}>Carregando…</p>
      ) : !row && fresh && !fresh.hasData ? (
        <Card>
          <EmptyState icon={<CalendarCheck2 size={28} />} title="Nada para fechar neste mês">
            Não há lançamentos confirmados nem contas previstas em {formatMonthBR(month)}.
          </EmptyState>
        </Card>
      ) : (
        <>
          {row ? (
            <Banner tone="info">
              Fechado em {dateOf(row.updated_at)}
              {row.source === 'job' ? ' automaticamente' : ''}. Os números abaixo são a fotografia
              daquele dia.{' '}
              {fresh ? (
                <button
                  type="button"
                  className={styles.linkButton}
                  onClick={() => save.mutate(fresh.closing)}
                  disabled={save.isPending}
                >
                  Refazer com os dados atuais
                </button>
              ) : null}
            </Banner>
          ) : (
            <Banner tone="info">
              Prévia com os dados de hoje. Fechar o mês guarda esta fotografia.{' '}
              <Link to={`/lancamentos?mes=${month}`}>Conferir lançamentos</Link>
            </Banner>
          )}

          <Snapshot s={row?.snapshot ?? fresh!.closing} name={catName} />

          {!row ? (
            <div className={styles.actions}>
              {save.isError ? (
                <Banner tone="negative">Não foi possível salvar. Tente novamente.</Banner>
              ) : null}
              <Button
                variant="secondary"
                loading={save.isPending}
                onClick={() => save.mutate(fresh!.closing)}
              >
                Fechar {formatMonthBR(month)}
              </Button>
            </div>
          ) : null}

          <ProposalEditor
            month={month}
            proposal={row?.proposal ?? fresh!.closing.proposal}
            confirmedAt={row?.confirmed_at ?? null}
            name={catName}
            onConfirm={(e) => void confirmProposal(e)}
            pending={confirm.isPending || save.isPending}
            failed={confirm.isError}
          />
        </>
      )}
    </div>
  );
}
