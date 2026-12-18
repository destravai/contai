# 2. Arquitetura técnica

## 2.1 Visão geral

```
┌──────────────────────────────────────────────────────────────────────────┐
│  Cliente                                                                 │
│  ┌───────────────────────────────┐   ┌────────────────────────────────┐  │
│  │ PWA (React + TS + Vite)       │   │ Android (Capacitor shell)      │  │
│  │  UI · TanStack Query · SW     │   │  mesmo bundle web do PWA       │  │
│  │  IndexedDB (cache + fila)     │◄──┤  + plugin Kotlin:              │  │
│  │  finance-engine (no cliente)  │   │    NotificationListenerService │  │
│  └──────────────┬────────────────┘   │    parser local + fila Room    │  │
│                 │                    └───────────────┬────────────────┘  │
└─────────────────┼────────────────────────────────────┼───────────────────┘
                  │ HTTPS (JWT do usuário)              │ HTTPS (JWT do usuário)
┌─────────────────▼────────────────────────────────────▼───────────────────┐
│  Supabase                                                                │
│  Auth · PostgREST (CRUD com RLS) · Realtime (mudanças em transactions)   │
│  Edge Functions (Deno):                                                  │
│    ingest-captures   → valida allowlist, deduplica, categoriza, grava    │
│    import-statement  → CSV/OFX → transações (dedup)                      │
│    categorize        → regras → histórico → (opcional) Claude            │
│    insights          → finance-engine → mensagens priorizadas            │
│    agent-chat        → Claude com tools sobre dados agregados            │
│    monthly-close     → relatório + projeção (cron)                       │
│  PostgreSQL: tabelas com RLS, funções SQL para agregações                │
└───────────────────────────────────┬──────────────────────────────────────┘
                                    │ somente dados estruturados/agregados
                            ┌───────▼────────┐
                            │  Claude API    │
                            └────────────────┘
```

### Separação de responsabilidades

| Camada                    | Onde vive                                                         | Responsabilidade                                                  |
| ------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------- |
| Frontend PWA              | `apps/web`                                                        | UI, estado de tela, cache, fila offline                           |
| Backend                   | `supabase/functions`                                              | Ingestão, importação, orquestração de IA, jobs                    |
| Banco de dados            | `supabase/migrations`                                             | Esquema, RLS, funções de agregação                                |
| Motor de cálculos         | `packages/finance-engine`                                         | Fórmulas puras, sem I/O; roda no cliente **e** nas Edge Functions |
| Motor de categorização    | `packages/categorization`                                         | Normalização de estabelecimento, regras, pontuação de confiança   |
| Deduplicação              | `packages/dedup`                                                  | Fingerprints e detecção de candidatas a duplicidade               |
| Agente de IA              | `supabase/functions/agent-chat`, `insights`                       | Prompt, tools, limites; nunca calcula                             |
| Módulo Android            | `apps/mobile/android` + `packages/capacitor-notification-capture` | Captura, filtro por allowlist, parsing local, fila                |
| Sincronização             | `apps/web/src/sync` + `ingest-captures`                           | Fila offline, idempotência, reconciliação                         |
| Segurança e consentimento | `consents`, `connected_apps`, RLS, `packages/shared/privacy`      | Registro de consentimento, revogação, minimização                 |

Os pacotes `finance-engine`, `categorization` e `dedup` são TypeScript puro, sem dependências de
React/Supabase, para serem importados tanto pelo PWA (Vite) quanto pelas Edge Functions (Deno, via
`npm:`/import map) — **a mesma fórmula roda nos dois lados**, evitando divergência.

## 2.2 Stack

| Item                    | Escolha                                                                               | Motivo                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Linguagem               | TypeScript 6 estrito                                                                  | Tipos para dinheiro/datas (TS 7 ainda incompatível com typescript-eslint) |
| Build                   | Vite                                                                                  | Pedido no briefing; rápido                                                |
| UI                      | React 19 + React Router                                                               | SPA com rotas aninhadas                                                   |
| Estado de servidor      | TanStack Query (+ persistência em IndexedDB)                                          | Cache, revalidação, offline                                               |
| Estado local            | Zustand (mínimo)                                                                      | Preferências, UI efêmera                                                  |
| Formulários / validação | React Hook Form + Zod                                                                 | Schemas compartilhados com Edge Functions                                 |
| Estilo                  | CSS Modules + tokens em CSS custom properties                                         | CSS3 nativo, tema claro/escuro por variável                               |
| Gráficos                | Componentes SVG próprios (`apps/web/src/charts`)                                      | Controle total das marcas, sem dependência extra, testáveis em jsdom      |
| Datas                   | date-fns + @date-fns/tz                                                               | Fuso America/Sao_Paulo explícito                                          |
| PWA                     | vite-plugin-pwa (Workbox, `injectManifest`)                                           | Controle do SW e do cache                                                 |
| Offline                 | IndexedDB via Dexie                                                                   | Fila de mutações e cache de leitura                                       |
| Backend                 | Supabase (Auth, Postgres, RLS, Realtime, Edge Functions, Cron)                        | Pedido no briefing                                                        |
| IA                      | Claude API (Messages + tool use), chamada só de Edge Functions                        | Chave nunca no cliente                                                    |
| Android                 | Capacitor 7 + plugin Kotlin próprio                                                   | Reaproveita o bundle web; ver doc 06                                      |
| Testes                  | Vitest (unit), Testing Library (componentes), Playwright (e2e), JUnit (Kotlin parser) |                                                                           |
| CI                      | GitHub Actions: lint, typecheck, testes, build                                        |                                                                           |
| Monorepo                | npm workspaces                                                                        | Sem ferramenta extra                                                      |

Modelos de IA (ajustáveis por variável de ambiente): conversa e fechamento mensal com
`claude-sonnet-5-5`; desempate de categorização com `claude-haiku-5-5` (barato, baixa latência).

## 2.3 Estrutura de pastas

```
contai/
├─ apps/
│  ├─ web/                         # PWA
│  │  ├─ public/                   # ícones, manifest assets
│  │  ├─ src/
│  │  │  ├─ app/                   # bootstrap, providers, router, layout responsivo
│  │  │  ├─ design-system/         # tokens.css, componentes base (Button, Card, Sheet, ProgressBar…)
│  │  │  ├─ features/
│  │  │  │  ├─ auth/
│  │  │  │  ├─ onboarding/
│  │  │  │  ├─ dashboard/
│  │  │  │  ├─ transactions/
│  │  │  │  ├─ categorization/
│  │  │  │  ├─ budgets/
│  │  │  │  ├─ incomes/
│  │  │  │  ├─ fixed-expenses/
│  │  │  │  ├─ alerts/
│  │  │  │  ├─ closing/
│  │  │  │  ├─ agent-chat/
│  │  │  │  ├─ connected-apps/
│  │  │  │  ├─ sync-center/
│  │  │  │  └─ settings/
│  │  │  ├─ lib/                   # supabase client, formatadores, hooks genéricos
│  │  │  ├─ sync/                  # fila offline (Dexie), reconciliação
│  │  │  ├─ native/                # ponte Capacitor (detecção de plataforma, plugin wrapper)
│  │  │  └─ sw.ts                  # service worker (Workbox injectManifest)
│  │  ├─ index.html
│  │  └─ vite.config.ts
│  └─ mobile/                      # projeto Capacitor (webDir → ../web/dist)
│     ├─ capacitor.config.ts
│     └─ android/                  # gerado + customizações mínimas
├─ packages/
│  ├─ shared/                      # tipos de domínio, schemas Zod, money, datas, privacidade
│  ├─ finance-engine/              # fórmulas determinísticas + testes
│  ├─ categorization/              # normalização, regras, confiança + testes
│  ├─ dedup/                       # fingerprints, janelas de duplicidade + testes
│  └─ capacitor-notification-capture/  # plugin: definição TS + implementação Kotlin + testes JUnit
├─ supabase/
│  ├─ config.toml
│  ├─ migrations/                  # SQL versionado
│  ├─ seed.sql                     # só catálogos (categorias padrão, apps suportados) — nunca dados de usuário
│  ├─ tests/                       # testes de RLS (pgTAP)
│  └─ functions/
│     ├─ _shared/
│     ├─ ingest-captures/
│     ├─ import-statement/
│     ├─ categorize/
│     ├─ insights/
│     ├─ agent-chat/
│     └─ monthly-close/
├─ docs/
└─ .github/workflows/
```

## 2.4 Como o PWA será implementado

- **Manifest** (`manifest.webmanifest`): `name: ContAI`, `display: standalone`, `start_url: /`,
  `lang: pt-BR`, `theme_color`, ícones 192/512 + maskable, `shortcuts` ("Lançar gasto", "Quanto posso gastar hoje?").
- **Service Worker** (Workbox, estratégia `injectManifest`):
  - _precache_ do app shell (HTML, JS, CSS, fontes, ícones) → abre offline;
  - `NetworkOnly` para Auth e Edge Functions (nunca cachear respostas com dados de IA/tokens);
  - dados do usuário **não** ficam no Cache Storage; ficam em IndexedDB pela camada de query.
- **Atualização sem loja:** SW com `registerType: 'prompt'` — ao detectar nova versão, mostra
  "Nova versão disponível · Atualizar". No Android via Capacitor, o bundle web é servido de dentro do APK;
  para atualizar a UI sem novo APK, o shell carrega a URL de produção do PWA (`server.url`) com fallback
  para o bundle embarcado offline (detalhes no doc 06).
- **Offline parcial:**
  - Leitura: TanStack Query persistido em IndexedDB (últimos 3 meses) → dashboard abre com dados do último sync
    e um selo "Atualizado às HH:MM".
  - Escrita: lançamentos manuais, edição de categoria e marcação "paga" entram numa **fila de mutações**
    (Dexie) com `client_id` UUID gerado no cliente. Ao reconectar (`online` event + Background Sync onde
    existir), a fila é enviada em ordem; o servidor faz upsert por `(user_id, client_id)` — idempotente.
  - Conflito: _last-write-wins_ por campo com `updated_at`; exclusão vence edição. Conflitos raros são
    listados na Central de sincronização.
  - Exigem conexão: login, chat com agente, insights por IA, importação, captura Android → envio.
- **Implementado na Etapa 6** (`apps/web/src/sync`):
  - Cópia local: `PersistQueryClientProvider` com um persister próprio sobre IndexedDB (sem Dexie),
    chave `query-cache:<usuário>`, validade de 7 dias, invalidada a cada versão do app. Um `QueryClient`
    novo por login; sair da conta desliga o persister e apaga a cópia.
  - Fila (`outbox`, store `outbox` do banco `contai` no IndexedDB): `tx.create`, `tx.update`, `tx.delete`,
    `tx.confirm` e `planned.settle`. Cada gravação tenta direto; sem conexão (ou se a rede cai no meio)
    entra na fila. Envio em ordem ao abrir o app, no evento `online`, ao voltar para a aba e a cada 30 s
    enquanto houver pendência. Background Sync não é usado: não existe no iOS/Firefox e exigiria a sessão
    dentro do Service Worker.
  - Idempotência: lançamento novo por `(household_id, client_id)` (repetido = sucesso); edição envia só os
    campos alterados (última escrita vence por campo); exclusão e "paga" são estados, não incrementos.
  - Conflitos: edição de lançamento excluído não é aplicada (exclusão vence) e vira "não aceita" na
    Central; edição sobre alteração feita em outro aparelho é aplicada e gera um aviso.
  - Erros: rede/servidor fora → para e tenta depois; sessão expirada → espera novo login; recusa do banco →
    marca a entrada como "não aceita" e segue com as demais.
  - Itens na fila não entram nos totais até serem enviados (os números do painel são sempre do servidor).
- **Instalação:** prompt customizado (`beforeinstallprompt`) no Android/desktop; no iOS, instrução
  "Compartilhar → Adicionar à Tela de Início".

## 2.5 Fluxo de dados de uma transação

```
origem (manual | importação | captura)
  → normalização (shared)          valor em centavos, data em America/Sao_Paulo, estabelecimento normalizado
  → deduplicação (dedup)           fingerprint exato → descarta; candidata → marca possible_duplicate
  → categorização (categorization) regra do usuário → histórico → padrões → (opcional) Claude
  → política de confirmação        auto-confirma se confiança ≥ limiar do usuário e origem permitida
  → grava em transactions          status: pending_review | confirmed
  → Realtime → PWA invalida queries → dashboard recalcula (finance-engine)
  → insights/alertas reavaliados (debounced)
```

## 2.6 Camada de IA

- Chamadas só a partir de Edge Functions, com chave em secret do Supabase.
- **O que vai para a IA:** agregados e campos estruturados mínimos (categoria, valor, data, estabelecimento
  normalizado, orçamento, resultados do finance-engine). **Nunca:** texto bruto de notificação, nome completo,
  CPF, número de conta/cartão, e-mail.
- **Agente de conversa** usa _tool use_: ferramentas como `get_month_summary`, `get_category_spend`,
  `list_upcoming_bills`, `simulate_purchase(amount)`, `list_transactions(filters)`. Todas executam SQL/
  finance-engine e devolvem números prontos; o modelo só redige. Prompt de sistema obriga: "se a ferramenta
  não retornou o dado, diga que não há informação".
- **Insights** são gerados por regras determinísticas (doc 04 §6) que produzem fatos priorizados; a IA
  (opcional) só reescreve o texto em linguagem natural. Sem IA disponível, o texto-modelo é exibido — o
  produto funciona sem Claude.
- **Categorização por IA** é último recurso, só com o estabelecimento normalizado + lista de categorias
  do usuário, e o resultado nunca passa de "sugestão" sem confirmação, a menos que o usuário habilite.
