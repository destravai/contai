import { useState } from 'react';
import { Link } from 'react-router';
import { Download, FileJson, FileSpreadsheet, UserX } from 'lucide-react';
import { Banner, Button, Card, TextField, useToast } from '../../design-system';
import { useSyncState } from '../../sync/SyncProvider';
import { plural } from '../sync/model';
import { useMembers } from '../household/api';
import { deleteAccountErrorMessage, useDeleteAccount, useExportData } from './api';
import { DELETE_CONFIRMATION, deleteConfirmationMatches } from './export';

export function ExportCard() {
  const toast = useToast();
  const exporter = useExportData();
  const [format, setFormat] = useState<'json' | 'csv' | null>(null);

  function run(f: 'json' | 'csv') {
    setFormat(f);
    exporter.mutate(f, {
      onSuccess: (r) =>
        toast({
          message: r.notasProtegidas
            ? `Arquivo gerado com ${plural(r.lancamentos, 'lançamento', 'lançamentos')}. Observações protegidas saíram cifradas: desbloqueie neste aparelho para exportá-las abertas.`
            : `Arquivo gerado com ${plural(r.lancamentos, 'lançamento', 'lançamentos')}.`,
        }),
      onError: () =>
        toast({
          message: 'Não foi possível gerar o arquivo. Verifique a conexão e tente de novo.',
        }),
    });
  }

  return (
    <Card as="section">
      <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 'var(--sp-2)' }}>
        <Download size={20} aria-hidden="true" /> Exportar seus dados
      </h2>
      <p style={{ color: 'var(--c-text-2)', marginBottom: 'var(--sp-3)' }}>
        O arquivo completo traz tudo do domicílio que você pode ver — lançamentos, planejamento,
        metas, alertas, capturas — e os seus dados pessoais: perfil, aparelhos, consentimentos e uso
        da IA. A planilha traz só os lançamentos, pronta para abrir no Excel ou no Google Planilhas.
        O arquivo é gerado neste aparelho e não é enviado a ninguém.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--sp-2)' }}>
        <Button
          icon={<FileJson size={16} />}
          loading={exporter.isPending && format === 'json'}
          disabled={exporter.isPending}
          onClick={() => run('json')}
        >
          Baixar tudo (JSON)
        </Button>
        <Button
          variant="secondary"
          icon={<FileSpreadsheet size={16} />}
          loading={exporter.isPending && format === 'csv'}
          disabled={exporter.isPending}
          onClick={() => run('csv')}
        >
          Baixar lançamentos (CSV)
        </Button>
      </div>
    </Card>
  );
}

export function DeleteAccountCard() {
  const members = useMembers();
  const unsent = useSyncState().entries.length;
  const remove = useDeleteAccount();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');

  const me = members.data?.find((m) => m.is_me);
  const others = (members.data ?? []).filter((m) => !m.is_me);
  const otherOwners = others.filter((m) => m.role === 'owner').length;
  const blockedAsLastOwner = me?.role === 'owner' && others.length > 0 && otherOwners === 0;

  return (
    <Card as="section">
      <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 'var(--sp-2)' }}>
        <UserX size={20} aria-hidden="true" /> Excluir minha conta
      </h2>
      <ul
        style={{
          margin: 0,
          paddingLeft: '1.2em',
          color: 'var(--c-text-2)',
          display: 'grid',
          gap: 'var(--sp-1)',
        }}
      >
        <li>
          Apaga seu acesso, perfil, aparelhos, consentimentos, notificações e histórico de uso da
          IA.
        </li>
        {others.length > 0 ? (
          <li>
            Os dados do domicílio continuam com as outras pessoas; os lançamentos que você registrou
            ficam lá sem o seu nome.
          </li>
        ) : (
          <li>
            Como você está só no domicílio, todos os dados financeiros dele também são apagados.
          </li>
        )}
        <li>Não dá para desfazer. Se quiser guardar uma cópia, exporte seus dados antes.</li>
      </ul>

      {members.isPending ? null : members.isError ? (
        <div style={{ marginTop: 'var(--sp-3)' }}>
          <Banner tone="negative">
            Não foi possível carregar as pessoas do domicílio. Tente de novo.
          </Banner>
        </div>
      ) : blockedAsLastOwner ? (
        <div style={{ marginTop: 'var(--sp-3)' }}>
          <Banner tone="warning">
            Você é a única pessoa dona deste domicílio.{' '}
            <Link to="/domicilio">Torne outra pessoa dona</Link> antes de excluir a conta.
          </Banner>
        </div>
      ) : open ? (
        <div style={{ display: 'grid', gap: 'var(--sp-3)', marginTop: 'var(--sp-3)' }}>
          {unsent > 0 ? (
            <Banner tone="warning">
              {plural(
                unsent,
                'alteração ainda não enviada será perdida',
                'alterações ainda não enviadas serão perdidas',
              )}
              .
            </Banner>
          ) : null}
          {remove.error ? (
            <Banner tone="negative">{deleteAccountErrorMessage(remove.error)}</Banner>
          ) : null}
          <TextField
            label={`Para confirmar, digite ${DELETE_CONFIRMATION}`}
            value={typed}
            autoComplete="off"
            onChange={(e) => setTyped(e.target.value)}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--sp-2)' }}>
            <Button
              variant="danger"
              disabled={!deleteConfirmationMatches(typed)}
              loading={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Excluir conta para sempre
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setOpen(false);
                setTyped('');
              }}
            >
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <div style={{ marginTop: 'var(--sp-3)' }}>
          <Button variant="secondary" onClick={() => setOpen(true)}>
            Quero excluir minha conta
          </Button>
        </div>
      )}
    </Card>
  );
}
