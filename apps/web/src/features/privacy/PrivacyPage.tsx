import { Lock } from 'lucide-react';
import { Link } from 'react-router';
import { POLICY_SECTIONS } from './policy';
import { DraftNotice, LegalSections } from './LegalDocs';
import { DeleteAccountCard, ExportCard } from './DataRightsCards';

export function PrivacyPage() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--sp-5)', maxWidth: 760 }}>
      <header style={{ display: 'flex', flexDirection: 'column', gap: 'var(--sp-2)' }}>
        <h1 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Lock size={22} aria-hidden="true" /> Privacidade e permissões
        </h1>
        <p style={{ color: 'var(--c-text-2)' }}>
          Seus dados financeiros são seus. Veja o que o ContAI faz — e o que não faz.
        </p>
      </header>
      <DraftNotice />
      <LegalSections sections={POLICY_SECTIONS} />
      <p style={{ color: 'var(--c-text-2)' }}>
        Leia também os <Link to="/termos">Termos de uso</Link>.
      </p>
      <h2 id="seus-dados" style={{ marginTop: 'var(--sp-3)' }}>
        Seus dados
      </h2>
      <ExportCard />
      <DeleteAccountCard />
    </div>
  );
}
