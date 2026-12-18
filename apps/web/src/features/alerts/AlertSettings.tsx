import { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { ALERT_KINDS, DEFAULT_ALERT_SETTINGS, type AlertKind } from '@contai/finance-engine';
import type { AlertSettingsRow } from '@contai/jobs';
import { Banner, Button, Card, Chip, ChipGroup, SelectField } from '../../design-system';
import { setPushDetails, subscribePush, unsubscribePush, usePushState } from '../../lib/push';
import { useAlertSettings, useSaveAlertSettings } from './api';
import { KIND_LABEL, THRESHOLD_OPTIONS } from './model';
import styles from './Alerts.module.css';

const DEFAULT_ROW: AlertSettingsRow = {
  budget_thresholds: DEFAULT_ALERT_SETTINGS.budgetThresholds,
  pace_margin_pp: DEFAULT_ALERT_SETTINGS.paceMarginPp,
  due_soon_days: DEFAULT_ALERT_SETTINGS.dueSoonDays,
  income_late_days: DEFAULT_ALERT_SETTINGS.incomeLateDays,
  disabled_kinds: [],
};

const options = (values: number[], label: (v: number) => string) =>
  values.map((v) => ({ value: String(v), label: label(v) }));

export function AlertSettingsCard() {
  const { data, isLoading } = useAlertSettings();
  const save = useSaveAlertSettings();
  const [row, setRow] = useState<AlertSettingsRow>(DEFAULT_ROW);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (data !== undefined) setRow(data ?? DEFAULT_ROW);
  }, [data]);

  const update = (patch: Partial<AlertSettingsRow>) => {
    setRow((r) => ({ ...r, ...patch }));
    setSaved(false);
  };

  const toggleThreshold = (t: number) => {
    const has = row.budget_thresholds.includes(t);
    const next = has
      ? row.budget_thresholds.filter((x) => x !== t)
      : [...row.budget_thresholds, t].sort((a, b) => a - b);
    if (next.length) update({ budget_thresholds: next });
  };

  const toggleKind = (k: AlertKind, enabled: boolean) =>
    update({
      disabled_kinds: enabled
        ? row.disabled_kinds.filter((x) => x !== k)
        : [...row.disabled_kinds, k],
    });

  return (
    <Card className={styles.settings}>
      <h2 className={styles.settingsTitle} id="alertas">
        Alertas
      </h2>
      <p className={styles.hint}>
        Os alertas são calculados por regras fixas sobre os seus números — nenhuma IA decide
        valores. Ajuste quando avisar:
      </p>

      <ChipGroup label="Avisar quando o orçamento de uma categoria chegar a">
        {THRESHOLD_OPTIONS.map((t) => (
          <Chip
            key={t}
            selected={row.budget_thresholds.includes(t)}
            onToggle={() => toggleThreshold(t)}
          >
            {t}%
          </Chip>
        ))}
      </ChipGroup>
      <p className={styles.hint}>Orçamento: avisar ao chegar a estes percentuais.</p>

      <div className={styles.grid3}>
        <SelectField
          label="Ritmo: avisar acima do esperado em"
          value={String(row.pace_margin_pp)}
          options={options([10, 15, 20, 30], (v) => `${v} pontos`)}
          onChange={(e) => update({ pace_margin_pp: Number(e.target.value) })}
        />
        <SelectField
          label="Contas: avisar antes do vencimento"
          value={String(row.due_soon_days)}
          options={options([1, 2, 3, 5, 7], (v) => (v === 1 ? '1 dia' : `${v} dias`))}
          onChange={(e) => update({ due_soon_days: Number(e.target.value) })}
        />
        <SelectField
          label="Receita: avisar após atraso de"
          value={String(row.income_late_days)}
          options={options([1, 2, 3, 5, 7], (v) => (v === 1 ? '1 dia' : `${v} dias`))}
          onChange={(e) => update({ income_late_days: Number(e.target.value) })}
        />
      </div>

      <fieldset className={styles.fieldset}>
        <legend>Tipos de alerta</legend>
        {ALERT_KINDS.map((k) => (
          <label key={k} className={styles.checkbox}>
            <input
              type="checkbox"
              checked={!row.disabled_kinds.includes(k)}
              onChange={(e) => toggleKind(k, e.target.checked)}
            />
            {KIND_LABEL[k]}
          </label>
        ))}
      </fieldset>

      {save.isError ? (
        <Banner tone="negative">Não foi possível salvar. Tente novamente.</Banner>
      ) : null}
      {saved ? <Banner tone="positive">Preferências de alerta salvas.</Banner> : null}
      <div className={styles.actions}>
        <Button
          size="small"
          loading={save.isPending}
          disabled={isLoading}
          onClick={() => save.mutate(row, { onSuccess: () => setSaved(true) })}
        >
          Salvar alertas
        </Button>
      </div>
    </Card>
  );
}

export function PushCard() {
  const { state, refresh } = usePushState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(
        e instanceof Error && e.message === 'permission-denied'
          ? 'As notificações foram bloqueadas. Libere nas configurações do navegador para este site.'
          : 'Não foi possível concluir. Tente novamente.',
      );
    } finally {
      await refresh();
      setBusy(false);
    }
  }

  return (
    <Card className={styles.settings}>
      <h2 className={styles.settingsTitle}>Notificações neste aparelho</h2>
      {!state ? (
        <p className={styles.hint}>Verificando…</p>
      ) : state.support === 'needs-install' ? (
        <p className={styles.hint}>
          No iPhone e no iPad, as notificações só funcionam com o ContAI instalado: toque em{' '}
          <strong>Compartilhar</strong> → <strong>Adicionar à Tela de Início</strong> e abra por lá.
        </p>
      ) : state.support === 'unsupported' ? (
        <p className={styles.hint}>Este navegador não oferece notificações push.</p>
      ) : (
        <>
          <p className={styles.hint}>
            Uma vez por dia, de manhã, o ContAI avisa se surgiu algo urgente ou que merece atenção.
            Os avisos informativos ficam só aqui no app.
          </p>
          {state.permission === 'denied' ? (
            <Banner tone="warning">
              As notificações estão bloqueadas para este site. Libere nas configurações do
              navegador.
            </Banner>
          ) : null}
          {state.subscribed ? (
            <>
              <label className={styles.checkbox}>
                <input
                  type="checkbox"
                  checked={state.showDetails}
                  disabled={busy}
                  onChange={(e) => void run(() => setPushDetails(e.target.checked))}
                />
                Mostrar valores e nomes na notificação (aparecem na tela bloqueada)
              </label>
              <div className={styles.actions}>
                <span className={styles.hint} style={{ marginRight: 'auto' }}>
                  Ativadas neste aparelho.
                </span>
                <Button
                  size="small"
                  variant="secondary"
                  loading={busy}
                  onClick={() => void run(unsubscribePush)}
                >
                  Desativar
                </Button>
              </div>
            </>
          ) : (
            <div className={styles.actions}>
              <Button
                size="small"
                icon={<BellRing size={16} />}
                loading={busy}
                disabled={state.permission === 'denied'}
                onClick={() => void run(() => subscribePush(false))}
              >
                Ativar notificações
              </Button>
            </div>
          )}
        </>
      )}
      {error ? <Banner tone="negative">{error}</Banner> : null}
    </Card>
  );
}
