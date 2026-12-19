import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button, Card, SelectField, useToast } from '../../design-system';
import { plural } from '../sync/model';
import { usePurgeCaptureData, type PurgeResult, type SupportedAppRow } from './api';
import styles from './Capture.module.css';

const ALL = '__todos__';

export function purgeSummary(r: PurgeResult): string {
  const parts = [plural(r.capturas, 'registro de captura', 'registros de captura')];
  if (r.lancamentos > 0) parts.push(plural(r.lancamentos, 'lançamento', 'lançamentos'));
  if (r.noAparelho > 0)
    parts.push(plural(r.noAparelho, 'captura no aparelho', 'capturas no aparelho'));
  return `Apagados: ${parts.join(', ')}.`;
}

/** Apagar os dados da captura por app (ou de todos), nos aparelhos da própria pessoa. */
export function PurgeCaptureCard({ apps }: { apps: SupportedAppRow[] }) {
  const toast = useToast();
  const purge = usePurgeCaptureData();
  const [pkg, setPkg] = useState(ALL);
  const [keepConfirmed, setKeepConfirmed] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const label =
    pkg === ALL ? 'todos os apps' : (apps.find((a) => a.package_name === pkg)?.display_name ?? pkg);

  return (
    <Card className={styles.section}>
      <h2 className={styles.cardTitle}>
        <Trash2 size={18} aria-hidden="true" /> Apagar dados da captura
      </h2>
      <p className={styles.muted}>
        Apaga o registro das capturas feitas nos seus aparelhos e os lançamentos criados a partir
        delas. Capturas de outras pessoas do domicílio não são afetadas.
      </p>
      <SelectField
        label="Origem"
        value={pkg}
        onChange={(e) => {
          setPkg(e.target.value);
          setConfirming(false);
        }}
        options={[
          { value: ALL, label: 'Todos os apps' },
          ...apps.map((a) => ({ value: a.package_name, label: a.display_name })),
        ]}
      />
      <label className={styles.toggle}>
        <input
          type="checkbox"
          checked={keepConfirmed}
          onChange={(e) => {
            setKeepConfirmed(e.target.checked);
            setConfirming(false);
          }}
        />
        Manter os lançamentos que já confirmei
      </label>
      <div className={styles.actions}>
        {confirming ? (
          <>
            <Button
              variant="danger"
              loading={purge.isPending}
              onClick={() =>
                purge.mutate(
                  { packageName: pkg === ALL ? null : pkg, keepConfirmed },
                  {
                    onSuccess: (r) => {
                      setConfirming(false);
                      toast({ message: purgeSummary(r) });
                    },
                    onError: () =>
                      toast({
                        message:
                          'Não foi possível apagar agora. Verifique a conexão e tente de novo.',
                      }),
                  },
                )
              }
            >
              Apagar de {label}
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Cancelar
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={() => setConfirming(true)}>
            Apagar…
          </Button>
        )}
      </div>
      {confirming ? (
        <p className={styles.muted} role="status">
          {keepConfirmed
            ? 'Lançamentos confirmados ficam; os que estavam para revisar saem.'
            : 'Todos os lançamentos vindos dessas capturas saem, inclusive os confirmados.'}{' '}
          Não dá para desfazer.
        </p>
      ) : null}
    </Card>
  );
}
