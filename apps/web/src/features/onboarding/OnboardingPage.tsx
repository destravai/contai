import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Minus, Plus, Trash2 } from 'lucide-react';
import { computeMonthSummary, planningInsights, suggestBudgets } from '@contai/finance-engine';
import {
  formatBRL,
  monthOf,
  PAYMENT_METHOD_LABELS,
  today,
  type PaymentMethod,
} from '@contai/shared';
import {
  AmountInput,
  Banner,
  Button,
  Chip,
  ChipGroup,
  LogoMark,
  Money,
  SelectField,
  TextField,
} from '../../design-system';
import { supabase } from '../../lib/supabase';
import type { CategoryRow, FixedRecurrence } from '../../lib/db-types';
import { useAuth } from '../auth/AuthProvider';
import { useProfile } from '../settings/profile';
import { CategoryIcon } from '../planning/CategoryIcon';
import { useCategories } from '../planning/api';
import {
  emptyDraft,
  enabledBudgetTotal,
  monthlyFixed,
  monthlyIncome,
  newKey,
  personName,
  setEarnersCount,
  stepError,
  STEPS,
  toEngineInput,
  toPayload,
  type Draft,
  type DraftFixed,
  type DraftIncome,
} from './draft';
import styles from './Onboarding.module.css';

const DAY_OPTIONS = Array.from({ length: 31 }, (_, i) => ({
  value: String(i + 1),
  label: `Dia ${i + 1}`,
}));
const PAYMENT_OPTIONS = [
  { value: '', label: 'Não sei / varia' },
  ...(Object.entries(PAYMENT_METHOD_LABELS) as [PaymentMethod, string][]).map(([value, label]) => ({
    value,
    label,
  })),
];
const RECURRENCE_OPTIONS: { value: FixedRecurrence; label: string }[] = [
  { value: 'monthly', label: 'Todo mês' },
  { value: 'yearly', label: 'Uma vez por ano' },
  { value: 'installments', label: 'Parcelado' },
];

const storageKey = (userId: string) => `contai.onboarding.${userId}`;
/** Marca, nesta sessão do navegador, que o usuário preferiu configurar depois. */
export const SKIP_KEY = 'contai.onboarding.skip';

function loadDraft(userId: string): Draft {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw) as Draft;
      if (parsed.version === 1) return parsed;
    }
  } catch {
    // rascunho corrompido: recomeça
  }
  return emptyDraft();
}

function Bubble({ children }: { children: ReactNode }) {
  return (
    <div className={styles.bubble}>
      <LogoMark size={36} />
      <p className={styles.bubbleText}>{children}</p>
    </div>
  );
}

function Stepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className={styles.stepper}>
      <span>{label}</span>
      <div className={styles.stepperControls}>
        <button
          type="button"
          aria-label={`Diminuir: ${label}`}
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
        >
          <Minus size={18} />
        </button>
        <output aria-live="polite">{value}</output>
        <button
          type="button"
          aria-label={`Aumentar: ${label}`}
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
        >
          <Plus size={18} />
        </button>
      </div>
    </div>
  );
}

export function OnboardingPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: profile } = useProfile();
  const { data: categories, error: categoriesError } = useCategories();
  const month = monthOf(today());

  const [draft, setDraft] = useState<Draft>(() => loadDraft(user!.id));
  const [showError, setShowError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Nome do cadastro como ponto de partida.
  useEffect(() => {
    if (profile?.display_name && !draft.displayName) {
      setDraft((d) => ({ ...d, displayName: profile.display_name ?? '' }));
    }
  }, [profile, draft.displayName]);

  useEffect(() => {
    localStorage.setItem(storageKey(user!.id), JSON.stringify(draft));
  }, [draft, user]);

  // Quem já concluiu não refaz o onboarding.
  useEffect(() => {
    if (profile?.onboarding_completed_at) navigate('/', { replace: true });
  }, [profile, navigate]);

  const fixedCats = useMemo(
    () => (categories ?? []).filter((c) => c.kind === 'fixed'),
    [categories],
  );
  const variableCats = useMemo(
    () => (categories ?? []).filter((c) => c.kind === 'variable'),
    [categories],
  );

  const update = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const updateIncome = (key: string, patch: Partial<DraftIncome>) =>
    setDraft((d) => ({
      ...d,
      incomes: d.incomes.map((i) => (i.key === key ? { ...i, ...patch } : i)),
    }));
  const updateFixed = (key: string, patch: Partial<DraftFixed>) =>
    setDraft((d) => ({
      ...d,
      fixed: d.fixed.map((f) => (f.key === key ? { ...f, ...patch } : f)),
    }));

  function applySuggestion(d: Draft): Draft {
    const s = suggestBudgets({
      incomeCents: monthlyIncome(d),
      fixedCents: monthlyFixed(d),
      categories: variableCats.map((c) => ({ id: c.id, slug: c.slug })),
    });
    const budgets: Draft['budgets'] = {};
    for (const { categoryId, suggestedCents } of s.suggestions) {
      budgets[categoryId] = {
        enabled: suggestedCents > 0,
        limitCents: suggestedCents,
        suggestedCents,
      };
    }
    return { ...d, budgets, budgetsEdited: false };
  }

  const error = stepError(draft);

  function next() {
    if (error) {
      setShowError(true);
      return;
    }
    setShowError(false);
    setDraft((d) => {
      const nextStep = d.step + 1;
      // Ao chegar no orçamento, sugere limites (se o usuário ainda não editou).
      const withBudgets = nextStep === 4 && !d.budgetsEdited ? applySuggestion(d) : d;
      return { ...withBudgets, step: nextStep };
    });
    window.scrollTo({ top: 0 });
  }

  function back() {
    setShowError(false);
    if (draft.step === 0) {
      sessionStorage.setItem(SKIP_KEY, '1');
      navigate('/');
    } else update({ step: draft.step - 1 });
  }

  async function finish() {
    if (!categories) return;
    setSaving(true);
    setSaveError(null);
    const { error: rpcError } = await supabase.rpc('complete_onboarding', {
      payload: toPayload(draft, month, categories),
    });
    setSaving(false);
    if (rpcError) {
      setSaveError('Não foi possível salvar agora. Seus dados continuam aqui — tente novamente.');
      return;
    }
    localStorage.removeItem(storageKey(user!.id));
    await qc.invalidateQueries();
    navigate('/fotografia', { replace: true });
  }

  if (categoriesError) {
    return (
      <main className={styles.page}>
        <Banner tone="negative">
          Não foi possível carregar as categorias. Verifique sua conexão.
        </Banner>
      </main>
    );
  }

  const name = draft.displayName.trim().split(' ')[0] || '';

  return (
    <main className={styles.page}>
      <div className={styles.top}>
        <button type="button" className={styles.iconButton} onClick={back} aria-label="Voltar">
          <ArrowLeft size={22} />
        </button>
        <div className={styles.progress} aria-hidden="true">
          {STEPS.map((s, i) => (
            <span key={s} data-done={i <= draft.step} />
          ))}
        </div>
        <span className={styles.stepLabel}>
          {draft.step + 1} de {STEPS.length}
        </span>
      </div>

      <div className={styles.content}>
        <h1 className="visually-hidden">Configurar vida financeira — {STEPS[draft.step]}</h1>

        {draft.step === 0 ? (
          <>
            <Bubble>
              Oi! Eu sou o ContAI. Vou montar com você a <strong>fotografia financeira</strong> do
              seu mês. Leva uns 5 minutos. Para começar: como posso te chamar?
            </Bubble>
            <div className={styles.stack}>
              <TextField
                label="Seu nome"
                value={draft.displayName}
                maxLength={80}
                autoComplete="given-name"
                onChange={(e) => update({ displayName: e.target.value })}
              />
              <TextField
                label="Sua idade (opcional)"
                inputMode="numeric"
                value={draft.age ?? ''}
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, '').slice(0, 3);
                  update({ age: v ? Number(v) : null });
                }}
              />
            </div>
          </>
        ) : null}

        {draft.step === 1 ? (
          <>
            <Bubble>
              Prazer, <strong>{name}</strong>! Me conta um pouco da sua casa: quantas pessoas moram
              com você e quantas ajudam a pagar as contas?
            </Bubble>
            <div className={styles.stack}>
              <Stepper
                label="Pessoas na casa (contando você)"
                value={draft.membersCount}
                min={1}
                max={15}
                onChange={(n) =>
                  setDraft((d) =>
                    setEarnersCount({ ...d, membersCount: n }, Math.min(d.earnersCount, n)),
                  )
                }
              />
              <Stepper
                label="Pessoas que têm renda"
                value={draft.earnersCount}
                min={1}
                max={Math.min(6, draft.membersCount)}
                onChange={(n) => setDraft((d) => setEarnersCount(d, n))}
              />
              {draft.earners.slice(1).map((e, i) => (
                <TextField
                  key={e.key}
                  label={`Nome da pessoa ${i + 2}`}
                  placeholder={`Pessoa ${i + 2}`}
                  value={e.name}
                  maxLength={60}
                  onChange={(ev) =>
                    setDraft((d) => ({
                      ...d,
                      earners: d.earners.map((p) =>
                        p.key === e.key ? { ...p, name: ev.target.value } : p,
                      ),
                    }))
                  }
                />
              ))}
            </div>
          </>
        ) : null}

        {draft.step === 2 ? (
          <>
            <Bubble>
              Agora as <strong>receitas</strong>. Quanto entra por mês, já descontado (o valor que
              cai na conta)? Se houver outras entradas, como aluguel recebido ou um 13º, pode
              incluir também.
            </Bubble>
            <div className={styles.stack}>
              {draft.incomes
                .filter((i) => i.kind === 'salary')
                .map((inc) => (
                  <div key={inc.key} className={styles.item}>
                    <span className={styles.itemHeader}>
                      Renda de {personName(draft, inc.personKey)}
                    </span>
                    <div className={styles.grid3}>
                      <AmountInput
                        label="Valor mensal"
                        value={inc.amountCents}
                        onChange={(v) => updateIncome(inc.key, { amountCents: v })}
                      />
                      <SelectField
                        label="Cai no"
                        options={DAY_OPTIONS}
                        value={String(inc.expectedDay ?? 5)}
                        onChange={(e) =>
                          updateIncome(inc.key, { expectedDay: Number(e.target.value) })
                        }
                      />
                    </div>
                  </div>
                ))}

              {draft.incomes
                .filter((i) => i.kind !== 'salary')
                .map((inc) => (
                  <div key={inc.key} className={styles.item}>
                    <div className={styles.itemHeader}>
                      <span>
                        {inc.kind === 'eventual' ? 'Receita eventual' : 'Outra receita mensal'}
                      </span>
                      <button
                        type="button"
                        className={styles.iconButton}
                        aria-label="Remover receita"
                        onClick={() =>
                          setDraft((d) => ({
                            ...d,
                            incomes: d.incomes.filter((i) => i.key !== inc.key),
                          }))
                        }
                      >
                        <Trash2 size={18} />
                      </button>
                    </div>
                    <TextField
                      label="Origem"
                      placeholder={
                        inc.kind === 'eventual'
                          ? 'Ex.: 13º salário, restituição'
                          : 'Ex.: aluguel recebido, pensão'
                      }
                      value={inc.name}
                      maxLength={60}
                      onChange={(e) => updateIncome(inc.key, { name: e.target.value })}
                    />
                    <div className={styles.grid3}>
                      <AmountInput
                        label="Valor"
                        value={inc.amountCents}
                        onChange={(v) => updateIncome(inc.key, { amountCents: v })}
                      />
                      {inc.kind === 'eventual' ? (
                        <TextField
                          label="Data prevista"
                          type="date"
                          value={inc.date ?? ''}
                          onChange={(e) => updateIncome(inc.key, { date: e.target.value || null })}
                        />
                      ) : (
                        <SelectField
                          label="Cai no"
                          options={DAY_OPTIONS}
                          value={String(inc.expectedDay ?? 10)}
                          onChange={(e) =>
                            updateIncome(inc.key, { expectedDay: Number(e.target.value) })
                          }
                        />
                      )}
                    </div>
                  </div>
                ))}

              <div className={styles.addRow}>
                <Button
                  variant="secondary"
                  size="small"
                  icon={<Plus size={16} />}
                  onClick={() =>
                    setDraft((d) => ({
                      ...d,
                      incomes: [
                        ...d.incomes,
                        {
                          key: newKey('inc'),
                          personKey: null,
                          kind: 'recurring',
                          name: '',
                          amountCents: 0,
                          expectedDay: 10,
                          date: null,
                        },
                      ],
                    }))
                  }
                >
                  Outra receita mensal
                </Button>
                <Button
                  variant="secondary"
                  size="small"
                  icon={<Plus size={16} />}
                  onClick={() =>
                    setDraft((d) => ({
                      ...d,
                      incomes: [
                        ...d.incomes,
                        {
                          key: newKey('inc'),
                          personKey: null,
                          kind: 'eventual',
                          name: '',
                          amountCents: 0,
                          expectedDay: null,
                          date: null,
                        },
                      ],
                    }))
                  }
                >
                  Receita eventual
                </Button>
              </div>

              <div className={styles.total}>
                <span>Renda familiar mensal</span>
                <strong>
                  <Money cents={monthlyIncome(draft)} />
                </strong>
              </div>
            </div>
          </>
        ) : null}

        {draft.step === 3 ? (
          <>
            <Bubble>
              Quais <strong>compromissos fixos</strong> você tem todo mês? Escolha os grupos e
              adicione cada conta — pode ter várias no mesmo grupo.
            </Bubble>
            <ChipGroup label="Grupos de despesas fixas">
              {fixedCats.map((c) => (
                <Chip
                  key={c.id}
                  selected={draft.segments.includes(c.id)}
                  onToggle={() =>
                    setDraft((d) => {
                      const on = d.segments.includes(c.id);
                      return on
                        ? {
                            ...d,
                            segments: d.segments.filter((s) => s !== c.id),
                            fixed: d.fixed.filter((f) => f.categoryId !== c.id),
                          }
                        : {
                            ...d,
                            segments: [...d.segments, c.id],
                            fixed: [...d.fixed, blankFixed(c.id)],
                          };
                    })
                  }
                >
                  {c.name}
                </Chip>
              ))}
            </ChipGroup>

            {fixedCats
              .filter((c) => draft.segments.includes(c.id))
              .map((c) => (
                <section key={c.id} className={styles.stack} aria-label={c.name}>
                  <h2 className={styles.sectionTitle}>
                    <CategoryIcon icon={c.icon} color={c.color} />
                    {c.name}
                  </h2>
                  {draft.fixed
                    .filter((f) => f.categoryId === c.id)
                    .map((f) => (
                      <FixedItemEditor
                        key={f.key}
                        item={f}
                        category={c}
                        onChange={(patch) => updateFixed(f.key, patch)}
                        onRemove={() =>
                          setDraft((d) => ({ ...d, fixed: d.fixed.filter((x) => x.key !== f.key) }))
                        }
                      />
                    ))}
                  <div className={styles.addRow}>
                    <Button
                      variant="secondary"
                      size="small"
                      icon={<Plus size={16} />}
                      onClick={() =>
                        setDraft((d) => ({ ...d, fixed: [...d.fixed, blankFixed(c.id)] }))
                      }
                    >
                      Adicionar em {c.name}
                    </Button>
                  </div>
                </section>
              ))}

            <div className={styles.total}>
              <span>Despesas fixas por mês</span>
              <strong>
                <Money cents={monthlyFixed(draft)} />
              </strong>
            </div>
          </>
        ) : null}

        {draft.step === 4 ? (
          <BudgetStep
            draft={draft}
            variableCats={variableCats}
            setDraft={setDraft}
            onResuggest={() => setDraft((d) => applySuggestion(d))}
          />
        ) : null}

        {draft.step === 5 && categories ? (
          <ReviewStep draft={draft} categories={categories} month={month} />
        ) : null}

        {showError && error ? <Banner tone="warning">{error}</Banner> : null}
        {saveError ? <Banner tone="negative">{saveError}</Banner> : null}
      </div>

      <div className={styles.footer}>
        <Button variant="secondary" onClick={back}>
          {draft.step === 0 ? 'Fazer depois' : 'Voltar'}
        </Button>
        {draft.step < STEPS.length - 1 ? (
          <Button onClick={next} disabled={!categories}>
            Continuar
          </Button>
        ) : (
          <Button onClick={() => void finish()} loading={saving}>
            Concluir e ver minha fotografia
          </Button>
        )}
      </div>
    </main>
  );
}

function blankFixed(categoryId: string): DraftFixed {
  return {
    key: newKey('fx'),
    categoryId,
    name: '',
    amountCents: 0,
    dueDay: 10,
    recurrence: 'monthly',
    installmentsTotal: null,
    paymentMethod: null,
  };
}

function FixedItemEditor({
  item,
  category,
  onChange,
  onRemove,
}: {
  item: DraftFixed;
  category: CategoryRow;
  onChange: (patch: Partial<DraftFixed>) => void;
  onRemove: () => void;
}) {
  const placeholders: Record<string, string> = {
    habitacao: 'Ex.: aluguel, condomínio, luz',
    educacao: 'Ex.: escola, faculdade, curso',
    transporte: 'Ex.: financiamento do carro, seguro',
    saude: 'Ex.: plano de saúde, academia',
    'dividas-bancarias': 'Ex.: empréstimo, consignado',
    'outros-fixos': 'Ex.: internet, celular',
  };
  return (
    <div className={styles.item}>
      <div className={styles.itemHeader}>
        <span>{item.name.trim() || `Nova conta de ${category.name}`}</span>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Remover despesa"
          onClick={onRemove}
        >
          <Trash2 size={18} />
        </button>
      </div>
      <TextField
        label="Nome"
        placeholder={placeholders[category.slug ?? ''] ?? 'Nome da conta'}
        value={item.name}
        maxLength={60}
        onChange={(e) => onChange({ name: e.target.value })}
      />
      <div className={styles.grid3}>
        <AmountInput
          label="Valor"
          value={item.amountCents}
          onChange={(v) => onChange({ amountCents: v })}
        />
        <SelectField
          label="Vence no"
          options={DAY_OPTIONS}
          value={String(item.dueDay)}
          onChange={(e) => onChange({ dueDay: Number(e.target.value) })}
        />
      </div>
      <div className={styles.grid2}>
        <SelectField
          label="Recorrência"
          options={RECURRENCE_OPTIONS}
          value={item.recurrence}
          onChange={(e) => {
            const recurrence = e.target.value as FixedRecurrence;
            onChange({
              recurrence,
              installmentsTotal:
                recurrence === 'installments' ? (item.installmentsTotal ?? 12) : null,
            });
          }}
        />
        <SelectField
          label="Forma de pagamento"
          options={PAYMENT_OPTIONS}
          value={item.paymentMethod ?? ''}
          onChange={(e) =>
            onChange({ paymentMethod: (e.target.value || null) as PaymentMethod | null })
          }
        />
      </div>
      {item.recurrence === 'installments' ? (
        <TextField
          label="Parcelas restantes (contando a deste mês)"
          inputMode="numeric"
          value={item.installmentsTotal ?? ''}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '').slice(0, 3);
            onChange({ installmentsTotal: v ? Math.min(600, Math.max(1, Number(v))) : null });
          }}
        />
      ) : null}
    </div>
  );
}

function BudgetStep({
  draft,
  variableCats,
  setDraft,
  onResuggest,
}: {
  draft: Draft;
  variableCats: CategoryRow[];
  setDraft: (fn: (d: Draft) => Draft) => void;
  onResuggest: () => void;
}) {
  const income = monthlyIncome(draft);
  const fixed = monthlyFixed(draft);
  const budget = enabledBudgetTotal(draft);
  const free = income - fixed;
  const left = free - budget;

  return (
    <>
      <Bubble>
        Por último, o <strong>orçamento do dia a dia</strong>. Depois das contas fixas, sobram{' '}
        <strong>{formatBRL(free)}</strong>. Sugeri limites por categoria guardando uma parte para
        você poupar — ajuste como preferir.
      </Bubble>
      {free <= 0 ? (
        <Banner tone="negative">
          Suas despesas fixas já consomem toda a renda informada. Revise os passos anteriores ou
          defina limites mesmo assim — o ContAI vai te ajudar a acompanhar.
        </Banner>
      ) : null}
      <div className={styles.item}>
        {variableCats.map((c) => {
          const b = draft.budgets[c.id] ?? { enabled: false, limitCents: 0, suggestedCents: null };
          const setB = (patch: Partial<typeof b>) =>
            setDraft((d) => ({
              ...d,
              budgetsEdited: true,
              budgets: { ...d.budgets, [c.id]: { ...b, ...patch } },
            }));
          return (
            <div key={c.id} className={styles.budgetRow}>
              <input
                type="checkbox"
                checked={b.enabled}
                aria-label={`Incluir ${c.name} no orçamento`}
                onChange={(e) => setB({ enabled: e.target.checked })}
              />
              <span className={styles.budgetName}>
                <CategoryIcon icon={c.icon} color={c.color} size={16} />
                <span>
                  {c.name}
                  {b.suggestedCents !== null && b.suggestedCents !== b.limitCents ? (
                    <small>Sugestão: {formatBRL(b.suggestedCents)}</small>
                  ) : null}
                </span>
              </span>
              <div className={styles.compactAmount}>
                <AmountInput
                  label={`Limite para ${c.name}`}
                  value={b.limitCents}
                  onChange={(v) => setB({ limitCents: v, enabled: v > 0 ? true : b.enabled })}
                />
              </div>
            </div>
          );
        })}
      </div>
      <div className={styles.addRow}>
        <Button variant="ghost" size="small" onClick={onResuggest}>
          Restaurar sugestão
        </Button>
      </div>
      <dl className={`${styles.item} ${styles.summaryList}`}>
        <div>
          <dt>Renda mensal</dt>
          <dd>
            <Money cents={income} />
          </dd>
        </div>
        <div>
          <dt>Despesas fixas</dt>
          <dd>
            <Money cents={-fixed} />
          </dd>
        </div>
        <div>
          <dt>Orçamento do dia a dia</dt>
          <dd>
            <Money cents={-budget} />
          </dd>
        </div>
        <div className={styles.strong}>
          <dt>{left >= 0 ? 'Sobra para guardar' : 'Falta no mês'}</dt>
          <dd>
            <Money cents={left} tone="auto" />
          </dd>
        </div>
      </dl>
    </>
  );
}

function ReviewStep({
  draft,
  categories,
  month,
}: {
  draft: Draft;
  categories: CategoryRow[];
  month: string;
}) {
  const summary = computeMonthSummary(toEngineInput(draft, month, today(), categories));
  const insights = planningInsights(summary);
  return (
    <>
      <Bubble>
        Pronto, <strong>{draft.displayName.trim().split(' ')[0]}</strong>! Confira o resumo. Você
        pode mudar tudo depois, em Planejamento.
      </Bubble>
      <dl className={`${styles.item} ${styles.summaryList}`}>
        <div>
          <dt>Renda prevista no mês</dt>
          <dd>
            <Money cents={summary.income.plannedCents} />
          </dd>
        </div>
        <div>
          <dt>Despesas fixas ({draft.fixed.length})</dt>
          <dd>
            <Money cents={-summary.fixed.plannedCents} />
          </dd>
        </div>
        <div>
          <dt>
            Orçamento variável ({Object.values(draft.budgets).filter((b) => b.enabled).length}{' '}
            categorias)
          </dt>
          <dd>
            <Money cents={-summary.variable.budgetCents} />
          </dd>
        </div>
        <div className={styles.strong}>
          <dt>Saldo planejado</dt>
          <dd>
            <Money cents={summary.balances.plannedCents} tone="auto" />
          </dd>
        </div>
      </dl>
      {insights.map((i) => (
        <Banner key={i.kind} tone={i.tone}>
          {i.message}
        </Banner>
      ))}
    </>
  );
}
