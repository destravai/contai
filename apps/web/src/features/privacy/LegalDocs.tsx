import { Link } from 'react-router';
import { Banner, Card } from '../../design-system';
import { AuthLayout } from '../auth/AuthLayout';
import { POLICY_SECTIONS, POLICY_VERSION } from './policy';
import { TERMS_SECTIONS } from './terms';

export function LegalSections({ sections }: { sections: { title: string; items: string[] }[] }) {
  return (
    <>
      {sections.map((s) => (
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
    </>
  );
}

export function DraftNotice() {
  return (
    <Banner tone="info">Versão preliminar ({POLICY_VERSION}), ainda em revisão jurídica.</Banner>
  );
}

function PublicDoc({
  title,
  sections,
  other,
}: {
  title: string;
  sections: { title: string; items: string[] }[];
  other: { to: string; label: string };
}) {
  return (
    <AuthLayout title={title}>
      <div style={{ display: 'grid', gap: 'var(--sp-4)' }}>
        <DraftNotice />
        <LegalSections sections={sections} />
        <p style={{ color: 'var(--c-text-2)' }}>
          Veja também: <Link to={other.to}>{other.label}</Link>.
        </p>
      </div>
    </AuthLayout>
  );
}

/** /termos — aberto sem login. */
export function TermsPage() {
  return (
    <PublicDoc
      title="Termos de uso"
      sections={TERMS_SECTIONS}
      other={{ to: '/politica', label: 'Política de privacidade' }}
    />
  );
}

/** /politica — aberto sem login. */
export function PolicyPage() {
  return (
    <PublicDoc
      title="Política de privacidade"
      sections={POLICY_SECTIONS}
      other={{ to: '/termos', label: 'Termos de uso' }}
    />
  );
}
