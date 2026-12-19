import { useEffect, useState, type FormEvent } from 'react';
import {
  BellRing,
  ChevronRight,
  Download,
  Lock,
  MessageCircleQuestion,
  PiggyBank,
  Calculator,
  LogOut,
  Monitor,
  Moon,
  RefreshCw,
  Sun,
  Users,
  Wand2,
} from 'lucide-react';
import { Link } from 'react-router';
import { Banner, Button, Card, TextField } from '../../design-system';
import { useAuth } from '../auth/AuthProvider';
import { applyTheme, storedTheme, type ThemePreference } from '../../lib/theme';
import { promptInstall, useInstallState } from '../../pwa/install';
import { AlertSettingsCard, PushCard } from '../alerts/AlertSettings';
import { useProfile, useUpdateProfile } from './profile';
import { useSyncState } from '../../sync/SyncProvider';
import { plural } from '../sync/model';
import styles from './SettingsPage.module.css';

const THEMES: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Escuro', icon: Moon },
  { value: 'system', label: 'Automático', icon: Monitor },
];

export function SettingsPage() {
  const { user, signOut } = useAuth();
  const unsent = useSyncState().entries.length;
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const { data: profile } = useProfile();
  const update = useUpdateProfile();
  const install = useInstallState();

  const [name, setName] = useState('');
  const [saved, setSaved] = useState(false);
  const [theme, setTheme] = useState<ThemePreference>(storedTheme);

  useEffect(() => {
    if (profile) setName(profile.display_name ?? '');
  }, [profile]);

  async function saveName(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    await update.mutateAsync({ display_name: name.trim() || null });
    setSaved(true);
  }

  function changeTheme(next: ThemePreference) {
    setTheme(next);
    applyTheme(next);
    update.mutate({ theme: next });
  }

  return (
    <div className={styles.page}>
      <h1>Ajustes</h1>

      <Card className={styles.section}>
        <h2 className={styles.sectionTitle}>Perfil</h2>
        <form className={styles.section} onSubmit={saveName}>
          <TextField
            label="Como podemos te chamar?"
            value={name}
            maxLength={80}
            autoComplete="given-name"
            onChange={(e) => {
              setName(e.target.value);
              setSaved(false);
            }}
          />
          {update.isError ? (
            <Banner tone="negative">Não foi possível salvar. Tente novamente.</Banner>
          ) : null}
          {saved ? <Banner tone="positive">Nome atualizado.</Banner> : null}
          <div className={styles.row}>
            <span className={styles.muted}>{user?.email}</span>
            <Button type="submit" size="small" loading={update.isPending}>
              Salvar
            </Button>
          </div>
        </form>
      </Card>

      <Card className={styles.section}>
        <h2 className={styles.sectionTitle}>Aparência</h2>
        <fieldset className={styles.segmented}>
          <legend className="visually-hidden">Tema</legend>
          {THEMES.map(({ value, label, icon: Icon }) => (
            <label key={value} className={styles.segment}>
              <input
                type="radio"
                name="theme"
                value={value}
                checked={theme === value}
                onChange={() => changeTheme(value)}
              />
              <span>
                <Icon size={16} aria-hidden="true" />
                {label}
              </span>
            </label>
          ))}
        </fieldset>
      </Card>

      <AlertSettingsCard />
      <PushCard />

      <Card className={styles.section}>
        <h2 className={styles.sectionTitle}>Aplicativo</h2>
        {install === 'installed' ? (
          <p className={styles.muted}>O ContAI está instalado neste aparelho.</p>
        ) : install === 'available' ? (
          <div className={styles.row}>
            <p className={styles.muted}>
              Instale o ContAI na tela inicial para abrir como um aplicativo.
            </p>
            <Button
              size="small"
              variant="secondary"
              icon={<Download size={16} />}
              onClick={() => void promptInstall()}
            >
              Instalar
            </Button>
          </div>
        ) : install === 'ios' ? (
          <p className={styles.muted}>
            Para instalar no iPhone: toque em <strong>Compartilhar</strong> e depois em{' '}
            <strong>Adicionar à Tela de Início</strong>.
          </p>
        ) : (
          <p className={styles.muted}>
            Use o menu do navegador e escolha <strong>Instalar aplicativo</strong> ou{' '}
            <strong>Adicionar à tela inicial</strong>.
          </p>
        )}
        <p className={styles.muted}>
          Versão {__APP_VERSION__} ({__APP_COMMIT__})
        </p>
      </Card>

      <Link to="/domicilio" className={styles.linkRow}>
        <Users size={18} aria-hidden="true" />
        <span>Domicílio, pessoas e proteção das observações</span>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>

      <Link to="/configuracoes/regras" className={styles.linkRow}>
        <Wand2 size={18} aria-hidden="true" />
        <span>Categorização automática e regras</span>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>

      <Link to="/privacidade" className={styles.linkRow}>
        <Lock size={18} aria-hidden="true" />
        <span>Privacidade e permissões</span>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>

      <Link to="/metas" className={styles.linkRow}>
        <PiggyBank size={18} aria-hidden="true" />
        <span>Metas de economia</span>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>

      <Link to="/simular" className={styles.linkRow}>
        <Calculator size={18} aria-hidden="true" />
        <span>Simular compra</span>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>

      <Link to="/assistente" className={styles.linkRow}>
        <MessageCircleQuestion size={18} aria-hidden="true" />
        <span>Assistente com IA (Converse com seu dinheiro)</span>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>

      <Link to="/captura" className={styles.linkRow}>
        <BellRing size={18} aria-hidden="true" />
        <span>Captura de notificações (Android)</span>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>

      <Link to="/sincronizacao" className={styles.linkRow}>
        <RefreshCw size={18} aria-hidden="true" />
        <span>Central de sincronização</span>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>

      {confirmingSignOut ? (
        <Banner tone="warning">
          {plural(
            unsent,
            'alteração feita sem conexão ainda não foi enviada',
            'alterações feitas sem conexão ainda não foram enviadas',
          )}{' '}
          e {unsent === 1 ? 'será perdida' : 'serão perdidas'} ao sair.{' '}
          <Link to="/sincronizacao">Ver pendências</Link>
        </Banner>
      ) : null}
      <Button
        variant="danger"
        block
        icon={<LogOut size={18} />}
        onClick={() => {
          if (unsent > 0 && !confirmingSignOut) setConfirmingSignOut(true);
          else void signOut();
        }}
      >
        {confirmingSignOut ? 'Sair e descartar' : 'Sair da conta'}
      </Button>
    </div>
  );
}
