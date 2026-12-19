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
│    agent             → Claude com tools sobre dados agregados            │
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
| Agente de IA              | `packages/agent` + `supabase/functions/agent`                     | Prompt, tools, conferência de valores, limites; nunca calcula     |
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
│  │  │  │  ├─ assistant/
│  │  │  │  ├─ connected-apps/
│  │  │  │  ├─ sync-center/
│  │  │  │  ├─ household/         # pessoas, convites, proteção das observações (Etapa 10)
│  │  │  │  ├─ privacy/           # política, exportação JSON/CSV e exclusão da conta (Etapa 11)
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
│  ├─ agent/                       # ferramentas da IA, conferência de valores, laço do chat + testes
│  ├─ crypto/                      # cifragem das observações no aparelho (WebCrypto) + testes
│  └─ capacitor-notification-capture/  # plugin: definição TS + implementação Kotlin + testes JUnit
├─ supabase/
│  ├─ config.toml
│  ├─ migrations/                  # SQL versionado
│  ├─ seed.sql                     # só catálogos (categorias padrão, apps suportados) — nunca dados de usuário
│  ├─ tests/                       # testes de RLS (pgTAP)
│  ├─ templates/                   # modelos de e-mail do Auth em pt-BR (Etapa 12)
│  └─ functions/
│     ├─ daily-check/              # alertas, fechamento automático e push (Etapa 5)
│     └─ agent/                    # chat e categorização com IA (Etapa 8)
├─ scripts/
│  ├─ db/                          # testes pgTAP locais
│  └─ smoke/                       # teste de fumaça do site publicado (Etapa 12)
├─ docs/
├─ vercel.json                     # publicação na Vercel: build, cabeçalhos de segurança (CSP) e cache
├─ CHANGELOG.md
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

Implementada na Etapa 8 (`packages/agent`, empacotado em `supabase/functions/agent/bundle.js`).

- **Onde roda:** Edge Function `agent`, com a chave `ANTHROPIC_API_KEY` em secret do Supabase. Sem a chave, a
  função responde `configured: false` e o app mostra "integração pendente"; o resto do produto funciona igual.
- **API:** Messages API com laço de ferramentas próprio, e não Managed Agents. Motivos: (1) as ferramentas leem o
  banco com o JWT do próprio usuário, então a RLS vale também para a IA; (2) a conversa não é guardada em
  nenhum lugar (Managed Agents mantém histórico de sessão); (3) cada resposta é conferida antes de ser exibida,
  o que exige controlar o laço.
- **Modelo:** Claude Opus 5.5 (`claude-opus-5-5`), esforço `medium` no chat e `low` na categorização, com
  _fallback_ automático do servidor (beta `server-side-fallback-2026-07-01`, `fallbacks: "default"`) quando o
  modelo recusa por classificador de segurança.
- **Ações da função:** `status` (chave configurada?), `chat` e `categorize`. Antes de chamar a IA:
  autenticação, validação da entrada e `consume_ai_quota()` (exige consentimento de IA e aplica o limite diário).
  Depois: `record_ai_tokens()` guarda só as contagens de tokens.
- **Chat "Converse com seu dinheiro":** 6 ferramentas estritas — `resumo_do_mes`, `gastos_por_categoria`,
  `buscar_lancamentos`, `contas_previstas`, `comparar_meses` e `simular_compra` (Etapa 9). Todas calculam com o `finance-engine` e devolvem
  cada valor como `{centavos, texto}` já formatado; o modelo só redige e é instruído a copiar o `texto`.
  No máximo 8 rodadas de ferramentas; histórico enviado: as últimas 10 mensagens que o próprio app mantém em
  memória.
- **Conferência de valores (`verify.ts`):** todo `R$` da resposta precisa existir, em centavos, nos dados
  devolvidos pelas ferramentas naquela pergunta; abreviações ("R$ 2 mil") são recusadas. Se falhar, o app pede
  uma correção uma vez; se falhar de novo, mostra uma mensagem neutra em vez da resposta.
- **O que vai para a IA:** a pergunta, as últimas mensagens da conversa e os resultados das ferramentas
  (agregados, categorias, estabelecimento e valor dos lançamentos pedidos). **Nunca:** texto de notificação,
  nome completo, e-mail, CPF, número de conta ou cartão, ids reais (na categorização os ids são mascarados).
- **Categorização por IA:** último recurso, sob demanda na tela de revisão, até 25 lançamentos sem categoria;
  envia só estabelecimento e tipo (receita/despesa) e a lista de categorias; saída em JSON com esquema fechado
  (enum de categorias). O resultado é só sugestão: o usuário confirma cada uma.
- **Insights** continuam determinísticos (doc 04 §4.6), sem reescrita por IA: o texto-modelo já é claro e evita
  mandar dados à IA sem pedido do usuário.
