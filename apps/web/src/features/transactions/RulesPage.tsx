import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ChevronLeft, Plus, Trash2, Wand2 } from 'lucide-react';
import { normalizeMerchant, normalizeText } from '@contai/categorization';
import { formatBRL } from '@contai/shared';
import {
  AmountInput,
  Banner,
  Button,
  Card,
  EmptyState,
  SelectField,
  Sheet,
  TextField,
  useToast,
} from '../../design-system';
import type { CategoryRuleRow } from '../../lib/db-types';
import { useCategories } from '../planning/api';
import { useDeleteRule, usePolicy, useRules, useSavePolicy, useSaveRule } from './api';
import styles from './Transactions.module.css';

const MATCH_LABEL: Record<CategoryRuleRow['match_type'], string> = {
  merchant_exact: 'Estabelecimento igual a',
  merchant_contains: 'Estabelecimento contém',
  description_contains: 'Descrição contém',
};

const CONFIDENCE_OPTIONS = [
  { value: '0.85', label: 'Regras suas e histórico de confirmações (recomendado)' },
  { value: '0.95', label: 'Somente regras suas' },
];

export function RulesPage() {
  return (
    <div className={styles.page}>
      <Link to="/configuracoes" className={styles.suggestion}>
        <ChevronLeft size={16} aria-hidden="true" /> Ajustes
      </Link>
      <h1>Categorização automática</h1>
      <PolicyCard />
      <RulesCard />
    </div>
  );
}

function PolicyCard() {
  const policy = usePolicy();
  const save = useSavePolicy();
  const toast = useToast();
  const [limit, setLimit] = useState(0);

  useEffect(() => {
    setLimit(policy.data?.review_above_cents ?? 0);
  }, [policy.data?.review_above_cents]);

  if (!policy.data) return policy.isLoading ? <p aria-busy="true">Carregando…</p> : null;
  const p = policy.data;

  const update = async (patch: Parameters<typeof save.mutateAsync>[0]) => {
    await save.mutateAsync(patch);
    toast({ message: 'Preferência salva.' });
  };

  return (
    <Card>
      <div className={styles.form}>
        <h2>Quando confirmar sozinho</h2>
        <p className={styles.hint}>
          Vale para lançamentos importados (e, futuramente, capturados). O que você lança à mão já
          entra confirmado. Sugestões vindas só do dicionário padrão sempre passam pela sua revisão.
        </p>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            checked={p.review_all}
            onChange={(e) => update({ review_all: e.target.checked })}
          />
          Quero revisar todos os lançamentos importados
        </label>
        {!p.review_all ? (
          <SelectField
            label="Confirmar automaticamente quando a categoria vier de"
            value={Number(p.auto_confirm_min_confidence) >= 0.95 ? '0.95' : '0.85'}
            options={CONFIDENCE_OPTIONS}
            onChange={(e) => update({ auto_confirm_min_confidence: Number(e.target.value) })}
          />
        ) : null}
        <AmountInput
          label="Sempre pedir revisão acima de"
          value={limit}
          onChange={setLimit}
          hint={
            limit > 0
              ? `Lançamentos acima de ${formatBRL(limit)} vão para a revisão.`
              : 'R$ 0,00 = sem limite.'
          }
        />
        {limit !== (p.review_above_cents ?? 0) ? (
          <Button
            variant="secondary"
            loading={save.isPending}
            onClick={() => update({ review_above_cents: limit > 0 ? limit : null })}
          >
            Salvar limite
          </Button>
        ) : null}
        {save.isError ? <Banner tone="negative">Não foi possível salvar.</Banner> : null}
      </div>
    </Card>
  );
}

function RulesCard() {
  const rules = useRules();
  const categories = useCategories();
  const save = useSaveRule();
  const remove = useDeleteRule();
  const toast = useToast();
  const [editing, setEditing] = useState<CategoryRuleRow | null>(null);
  const [creating, setCreating] = useState(false);
  const catName = new Map((categories.data ?? []).map((c) => [c.id, c.name]));

  return (
    <Card>
      <div className={styles.headerRow}>
        <h2>Suas regras</h2>
        <Button
          size="small"
          variant="secondary"
          icon={<Plus size={16} />}
          onClick={() => setCreating(true)}
        >
          Regra
        </Button>
      </div>
      {rules.error ? <Banner tone="negative">Não foi possível carregar as regras.</Banner> : null}
      {rules.data && rules.data.length === 0 ? (
        <EmptyState icon={<Wand2 size={28} />} title="Nenhuma regra ainda">
          Ao confirmar um lançamento na Revisão com “Lembrar”, a regra aparece aqui. Você também
          pode criar uma.
        </EmptyState>
      ) : null}
      <div>
        {(rules.data ?? []).map((r) => (
          <div key={r.id} className={`${styles.ruleRow} ${r.active ? '' : styles.ruleInactive}`}>
            <button
              type="button"
              className={styles.txItem}
              style={{ padding: 0 }}
              onClick={() => setEditing(r)}
            >
              <span className={styles.ruleMain}>
                <small>{MATCH_LABEL[r.match_type]}</small>
                <strong>{r.pattern}</strong>
                <small>
                  → {catName.get(r.category_id) ?? 'Categoria'} · usada {r.hits}{' '}
                  {r.hits === 1 ? 'vez' : 'vezes'}
                  {r.active ? '' : ' · pausada'}
                </small>
              </span>
            </button>
            <label className={styles.checkbox} title={r.active ? 'Pausar regra' : 'Ativar regra'}>
              <input
                type="checkbox"
                checked={r.active}
                aria-label={r.active ? `Pausar regra ${r.pattern}` : `Ativar regra ${r.pattern}`}
                onChange={(e) => save.mutate({ id: r.id, patch: { active: e.target.checked } })}
              />
            </label>
            <button
              type="button"
              className={styles.iconButton}
              aria-label={`Excluir regra ${r.pattern}`}
              onClick={async () => {
                await remove.mutateAsync(r.id);
                toast({ message: 'Regra excluída. Os lançamentos já classificados não mudam.' });
              }}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
      </div>
      <RuleSheet
        open={creating || Boolean(editing)}
        rule={editing}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
      />
    </Card>
  );
}

function RuleSheet({
  open,
  rule,
  onClose,
}: {
  open: boolean;
  rule: CategoryRuleRow | null;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={rule ? 'Editar regra' : 'Nova regra'}>
      {open ? <RuleForm key={rule?.id ?? 'new'} rule={rule} onDone={onClose} /> : null}
    </Sheet>
  );
}

function RuleForm({ rule, onDone }: { rule: CategoryRuleRow | null; onDone: () => void }) {
  const categories = useCategories();
  const save = useSaveRule();
  const [matchType, setMatchType] = useState<CategoryRuleRow['match_type']>(
    rule?.match_type ?? 'merchant_contains',
  );
  const [text, setText] = useState(rule?.pattern ?? '');
  const [categoryId, setCategoryId] = useState(rule?.category_id ?? '');
  const [submitted, setSubmitted] = useState(false);

  const pattern =
    matchType === 'description_contains' ? normalizeText(text) : (normalizeMerchant(text) ?? '');
  const options = (categories.data ?? []).map((c) => ({ value: c.id, label: c.name }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (!categoryId || (!rule && !pattern)) return;
    try {
      if (rule) await save.mutateAsync({ id: rule.id, patch: { category_id: categoryId } });
      else await save.mutateAsync({ match_type: matchType, pattern, category_id: categoryId });
      onDone();
    } catch {
      // mensagem abaixo
    }
  }

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      {rule ? (
        <p style={{ margin: 0 }}>
          {MATCH_LABEL[rule.match_type]} <strong>{rule.pattern}</strong>
        </p>
      ) : (
        <>
          <SelectField
            label="Quando"
            value={matchType}
            options={(Object.entries(MATCH_LABEL) as [CategoryRuleRow['match_type'], string][]).map(
              ([value, label]) => ({
                value,
                label,
              }),
            )}
            onChange={(e) => setMatchType(e.target.value as CategoryRuleRow['match_type'])}
          />
          <TextField
            label="Texto"
            value={text}
            maxLength={120}
            placeholder="Ex.: PADARIA"
            hint={
              pattern ? `Será comparado como: ${pattern}` : 'Maiúsculas e acentos não importam.'
            }
            error={submitted && !pattern ? 'Informe o texto.' : null}
            onChange={(e) => setText(e.target.value)}
          />
        </>
      )}
      <SelectField
        label="Categoria"
        value={categoryId}
        options={[{ value: '', label: 'Escolha…' }, ...options]}
        onChange={(e) => setCategoryId(e.target.value)}
      />
      {submitted && !categoryId ? <span className={styles.hint}>Escolha a categoria.</span> : null}
      {save.isError ? (
        <Banner tone="negative">Não foi possível salvar. Talvez já exista uma regra igual.</Banner>
      ) : null}
      <Button type="submit" loading={save.isPending}>
        Salvar
      </Button>
    </form>
  );
}
