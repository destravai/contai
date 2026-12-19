import { Lock } from 'lucide-react';
import { Banner, Card } from '../../design-system';
import { POLICY_SECTIONS, POLICY_VERSION } from './policy';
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
      <Banner tone="info">
        Versão preliminar da política ({POLICY_VERSION}), ainda em revisão jurídica.
      </Banner>
      {POLICY_SECTIONS.map((s) => (
        <Card key={s.title} as="section">
          <h2 style={{ marginBottom: 'var(--sp-3)' }}>{s.title}</h2>
          <ul
            style={{
              margin: 0,
              paddingLeft: '1.2em',
              display: 'grid',
              gap: 'var(--sp-2)',
              color: 'var(--c-text-2)',
            }}
          >
            {s.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </Card>
      ))}
      <h2 id="seus-dados" style={{ marginTop: 'var(--sp-3)' }}>
        Seus dados
      </h2>
      <ExportCard />
      <DeleteAccountCard />
    </div>
  );
}
