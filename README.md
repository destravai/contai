# ContAI — Agente Financeiro Pessoal Inteligente

PWA de gestão financeira pessoal e familiar com inteligência artificial: receitas, despesas fixas,
orçamento variável, categorização inteligente, alertas, fechamento mensal e conversa com o agente.
Captura autorizada de notificações financeiras via módulo nativo Android mínimo (Capacitor + Kotlin).

> Estado atual: **Etapa 12 — Preparação para lançamento** com código pronto (cabeçalhos de segurança, termos e
> aceite, e-mails em pt-BR, registro de erros, acessibilidade AA); falta publicar (doc 07 §7.6).
> **Etapa 11 — Direitos do titular (LGPD)** concluída (exportar dados em JSON/CSV, excluir a
> conta e apagar dados da captura pelo app). **Etapa 10 — Domicílio compartilhado e cifragem** concluída (convite por link, papéis, saída do
> domicílio e observações cifradas no aparelho). **Etapa 9 — Projeções** concluída (sugestões de despesa fixa a partir de gastos recorrentes,
> metas de economia e simulação de compra, também no assistente). **Etapa 8 — Agente com IA** com código pronto ("Converse com seu dinheiro" com ferramentas que
> calculam pelo motor financeiro, conferência automática dos valores, sugestão de categoria confirmada pelo
> usuário, consentimento e limite diário); falta cadastrar a chave da Claude API nos secrets do Supabase.
> **Etapa 7 — Captura de notificações no Android** com código pronto; falta testar e calibrar num aparelho real.
> Fase A (MVP PWA) completa. Histórico em [CHANGELOG](CHANGELOG.md).
> Ver [backlog](docs/08-backlog.md).

## Desenvolvimento

Pré-requisitos: Node 22+ e npm.

```bash
npm install
cp apps/web/.env.example apps/web/.env.local   # URL e chave publicável do Supabase
npm run dev        # PWA em http://localhost:5173
npm test           # testes (shared, finance-engine, web)
npm run lint && npm run typecheck
npm run build      # build de produção + service worker
```

App Android (captura de notificações): requer Node 24+ (CLI do Capacitor 9), JDK 21 e Android SDK (platform 37, build-tools 36) com
`sdk.dir` em `apps/mobile/android/local.properties`.

```bash
npm run build -w @contai/web          # o APK embarca o build do PWA
npm run build:debug -w @contai/mobile # copia regras, cap sync e gera app-debug.apk
npm run test:android -w @contai/mobile
```

Banco de dados: as migrações ficam em `supabase/migrations` e os testes de RLS em `supabase/tests` (pgTAP).
Para rodá-los num PostgreSQL local com pgTAP:

```bash
PGHOST=/tmp PGPORT=5432 PGUSER=postgres scripts/db/test-local.sh
```

### Estrutura

```
apps/web                  PWA (React + Vite + Supabase)
packages/shared           dinheiro (centavos), datas no fuso de São Paulo, tipos de domínio
packages/finance-engine   fórmulas financeiras determinísticas, alertas e fechamento + testes
packages/categorization   categorização por regras e histórico
packages/dedup            deduplicação entre origens
packages/statement-import leitura de extratos CSV/OFX no aparelho
packages/jobs             verificação diária (alertas, fechamento) e Web Push
supabase/functions        Edge Functions (daily-check)
supabase/migrations       esquema, RLS e catálogos
supabase/tests            testes de isolamento entre usuários
docs/                     produto, arquitetura, regras, backlog
```

## Documentação

| #   | Documento                                                                      | Conteúdo                                                               |
| --- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| 1   | [Produto e navegação](docs/01-produto-e-navegacao.md)                          | Visão, personas, escopo PWA × Android, mapa de telas                   |
| 2   | [Arquitetura técnica](docs/02-arquitetura.md)                                  | Camadas, stack, estrutura de pastas, PWA/offline, IA                   |
| 3   | [Banco de dados](docs/03-banco-de-dados.md)                                    | Modelo relacional, RLS, índices, retenção                              |
| 4   | [Regras de negócio](docs/04-regras-de-negocio.md)                              | Fórmulas determinísticas, saldos, deduplicação, categorização, alertas |
| 5   | [Design system](docs/05-design-system.md)                                      | Tokens, tipografia, componentes, padrões de layout                     |
| 6   | [Integração Android](docs/06-integracao-android.md)                            | Capacitor, NotificationListenerService, parsing, sincronização         |
| 7   | [Privacidade, consentimento e riscos](docs/07-privacidade-seguranca-riscos.md) | LGPD, consentimento, ameaças, limitações                               |
| 8   | [Backlog por etapas](docs/08-backlog.md)                                       | Fases do MVP e critérios de aceite                                     |

## Convenções

- Idioma da interface: pt-BR. Moeda: R$ (`Intl.NumberFormat('pt-BR', { currency: 'BRL' })`).
- Datas exibidas em DD/MM/AAAA; fuso `America/Sao_Paulo`.
- Valores monetários sempre em **centavos inteiros** (`bigint` no banco, `number` inteiro no TS). Nunca `float`.
- Cálculos financeiros são determinísticos e testados; a IA só interpreta resultados.
