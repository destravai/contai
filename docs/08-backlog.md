# 8. Backlog por etapas

Cada etapa termina com: testes passando no CI, build do PWA, migrações aplicadas, documentação atualizada e
nenhuma tela sem funcionamento real. Telas de etapas futuras não são criadas antes da hora.

## Fase A — MVP PWA (sem Android)

### Etapa 1 — Fundação ✅

- Monorepo (npm workspaces), TS estrito, ESLint/Prettier, Vitest, GitHub Actions (lint, typecheck, test, build).
- `packages/shared`: `Money` (centavos, parse/format pt-BR), datas no fuso America/Sao_Paulo, competência, Zod base.
- `packages/finance-engine`: fórmulas do doc 04 §4.2 com testes (limite diário, projeção, saldos, %), sem I/O.
- `apps/web`: Vite + React + Router, design tokens, componentes base, layout adaptativo (bottom nav / side nav),
  manifest + Service Worker (app shell offline, prompt de atualização, instalação).
- Supabase: projeto dedicado, migrações de identidade/domicílio/categorias/planejamento/transações com RLS,
  testes pgTAP de isolamento, seed de categorias padrão.
- Telas: Splash, Login/Cadastro (Supabase Auth), Configurações (perfil, tema claro/escuro, sair).
- **Aceite:** instalar o PWA no celular, criar conta, entrar/sair, abrir offline mostrando o shell; `npm test` cobre o finance-engine.

### Etapa 2 — Onboarding e planejamento ✅

- Onboarding conversacional (dados pessoais → pessoas → receitas → fixas por segmento → orçamento variável com
  sugestão editável → revisão).
- Telas Receitas, Despesas fixas, Orçamentos por categoria (CRUD completo), `ensure_month`.
- Fotografia financeira inicial (finance-engine). Política de privacidade (rascunho) e tela Privacidade.
- Entregue também: `settle_planned_item` (marcar fixa como paga / receita como recebida já gera o lançamento
  com `source = 'planned'`), insights do planejamento (`planning-insights`) e 30 testes pgTAP das funções.

### Etapa 3 — Transações e categorização ✅

- Lançamento manual rápido (`AmountInput`), edição, exclusão (com desfazer), busca e filtros.
- Marcar despesa fixa como paga / receita como recebida (vínculo `planned_item`).
- `packages/categorization` (normalização, regras, histórico, padrões) e `packages/dedup` com testes.
- Fila de revisão + interface de categorização ("Identifiquei uma despesa de R$ … em …"), aprendizado de regras,
  configuração de auto-confirmação.
- Importação CSV/OFX com deduplicação.
- Decisões tomadas na implementação:
  - **Importação no próprio aparelho** (`packages/statement-import`), não numa Edge Function: o arquivo nunca é
    enviado ao servidor; só as linhas estruturadas vão para a RPC `import_transactions` (≤ 5.000 linhas, idempotente
    por `external_id`). Importações podem ser desfeitas (`undo_import`).
  - Deduplicação entre origens feita por trigger no banco (`flag_possible_duplicate`) com a mesma regra do
    `packages/dedup`; estabelecimentos também são compatíveis quando as palavras de um estão contidas no outro.
  - Vínculo com item previsto mantém o status do item sincronizado por trigger (`sync_planned_from_transaction`).
  - Fila offline de lançamentos manuais fica para a Etapa 6; hoje há só idempotência por `client_id`.

### Etapa 4 — Dashboard e gráficos ✅

- KPIs e os 8 gráficos da seção 5 do briefing (fórmulas no doc 04), todos a partir de dados reais; filtros; Realtime atualizando.
- Decisões tomadas na implementação:
  - Tela **Painel** (`/painel`) como aba própria; Início continua como resumo rápido com link para o painel.
  - Gráficos em SVG próprio em vez de Recharts (doc 02/05): marcas sob controle, sem dependência, testáveis.
  - Instituição financeira passa a ser registrada na importação e no lançamento manual (catálogo
    `institutions`), para o filtro "Instituição" ter dado real. Captura Android preencherá na Etapa 7.
  - Realtime só avisa "mudou"; o PWA refaz as consultas (um aviso agrupa várias mudanças em 0,5 s).
  - Insights no painel ficam para a Etapa 5, com o motor de alertas.

### Etapa 5 — Alertas, fechamento e projeção ✅

- Motor de alertas determinístico + configurações de limites; tela Alertas; notificações push do PWA (opt-in).
- Fechamento mensal (cron + sob demanda), projeção do próximo mês com confirmação de orçamento.
- Decisões tomadas na implementação:
  - Um só código para cliente e servidor: o motor (`finance-engine`) e a montagem linha → motor (`packages/jobs`)
    rodam no PWA e na Edge Function `daily-check`, então a tela e o job não divergem.
  - O PWA avalia os alertas ao vivo e grava os novos com `ignoreDuplicates` em `(household_id, dedupe_key)`;
    o job diário faz o mesmo para quem não abriu o app e envia o push.
  - Web Push implementado no próprio repositório (RFC 8291/8292 com WebCrypto), testado contra o vetor do
    Apêndice A da RFC 8291; sem dependência de biblioteca de push no Deno.
  - Agendamento por `pg_cron` + `pg_net` no próprio banco, com segredos no Vault, em vez de agendador externo.
  - Push só para `warning`/`critical`, uma vez por alerta; conteúdo discreto por padrão.
  - No iOS, push exige instalar o PWA na tela inicial (o cartão de Ajustes explica).
  - Narrativa do fechamento pela IA fica para a Etapa 8; hoje os textos são montados por regra.

### Etapa 6 — Offline e sincronização ✅

- Persistência de queries em IndexedDB, fila de mutações idempotente, Central de sincronização (estado web).
- Decisões tomadas na implementação:
  - IndexedDB acessado diretamente (≈80 linhas) em vez de Dexie: só duas stores simples.
  - Fila própria em vez das mutações pausadas do TanStack Query: precisa ser listada, descartada e
    reenviada pela Central, e separada por usuário.
  - Ações offline: lançar, editar, excluir/restaurar, confirmar categoria e marcar conta paga/recebida.
    Planejamento, orçamento, regras, importação, fechamento e ajustes continuam exigindo conexão.
  - Itens pendentes não entram nos totais; a lista de lançamentos avisa quantos aguardam envio e o
    planejamento mostra o estado escolhido com um ícone de "aguardando envio".
  - Sair da conta apaga a cópia local e a fila (pede confirmação se houver pendências).
  - Marcar paga sem conexão usa o horário do envio para o lançamento gerado (regra de `settle_planned_item`).

## Fase B — Android

### Etapa 7 — Captura de notificações 🟡 (código pronto; falta aparelho real)

- Entregue: projeto Capacitor (`apps/mobile`) + plugin Kotlin (listener com allowlist antes de ler o conteúdo,
  fila cifrada de 72 h, regras JSON); pacote `capture-parser`; migração 11 com `ingest_captures`; telas
  `/captura` e `/capturas`; testes JUnit, Vitest e pgTAP; job de CI que gera o APK de debug.
- Decisões tomadas na implementação (detalhes em 06 §6.8):
  - Calibração primeiro: os 3 apps começam "em calibração", sem padrões; toda captura passa por revisão e o
    valor só é pré-preenchido quando há um único `R$` no texto. O estabelecimento nunca é deduzido.
  - RPC `ingest_captures` em vez da Edge Function; envio ao confirmar, sem WorkManager nem sessão no Kotlin.
  - Arquivo cifrado com Keystore em vez de Room/SQLCipher.
- Falta: teste em aparelho real, calibração com notificações reais de Bradesco, Mercado Pago e Carteira Google,
  distribuição do APK (teste interno), exclusão de otimização de bateria, live update do bundle web.

## Fase C — Inteligência

### Etapa 8 — Agente 🟡 (código pronto; falta a chave da Claude API)

- Entregue: pacote `agent` (ferramentas, conferência de valores, laço de chat, categorização); Edge Function
  `agent`; migração 12 (consentimento de IA, `ai_usage`, limite diário); tela `/assistente` ("Converse com seu
  dinheiro"); sugestão de categoria por IA na revisão; política de privacidade atualizada; testes Vitest
  (inclusive regressão "nenhum valor inventado") e pgTAP.
- Decisões tomadas na implementação (detalhes em 02 §2.6 e 04 §4.5.1):
  - Messages API com laço próprio em vez de Managed Agents: RLS nas ferramentas, conversa não guardada,
    conferência antes de exibir.
  - Conversa só na memória da tela (sem `agent_conversations`); no banco, só contagens.
  - Insights continuam determinísticos, sem reescrita por IA.
  - Sugestão de categoria nunca é aplicada sem o clique do usuário.
- Falta: o usuário cadastrar `ANTHROPIC_API_KEY` nos secrets das Edge Functions; teste com login real.

### Etapa 9 — Projeções ✅

- Entregue: sugestões de despesa fixa a partir de gastos recorrentes (Planejamento → Fixas), metas de economia
  (`/metas`), simulação de compra à vista ou parcelada (`/simular`) e a ferramenta `simular_compra` no
  assistente; migração 13; testes do motor, pgTAP e de tela. Regras em 04 §4.8.
- Decisões tomadas na implementação:
  - A simulação reaproveita o motor do mês com um gasto hipotético, em vez de fórmulas novas.
  - Meses seguintes usam a sobra planejada do mês atual (o previsto de meses futuros ainda não existe no banco).
  - Depósitos em metas ficam fora das transações (o app não move dinheiro nem lê saldo de banco).
  - Metas e sugestões exigem conexão (não entram na fila offline).
- Comparação multi-mês já existia (painel e `comparar_meses`).

### Etapa 10 — Domicílio compartilhado e cifragem ✅

- Entregue: tela Domicílio e pessoas (`/domicilio`) com papéis dono/membro, convite por link de uso único,
  cancelamento de convites, remoção e saída do domicílio; aceite em `/convite` (também antes do login);
  proteção das observações cifradas no aparelho (pacote `@contai/crypto`); migração 14; testes pgTAP, de
  criptografia e de tela. Regras em 04 §4.9.
- Decisões tomadas na implementação:
  - Cifragem no aparelho em vez de Vault/pgsodium no servidor: com a chave no banco, a proteção pouco
    acrescentaria à criptografia de disco. O custo é que observações protegidas não aparecem na busca.
  - Só `notes` é cifrada; `description` continua em claro (regras `description_contains` e importação).
  - Um domicílio por conta. Aceitar convite estando sozinho apaga o domicílio antigo, com confirmação.
  - Dois papéis (dono e membro). Papel "só leitura" ficou de fora: exigiria esconder edição em todas as telas.
  - A chave das observações viaja embrulhada pelo segredo do link (fragmento `#`, nunca enviado ao servidor).

### Etapa 11 — Direitos do titular (LGPD) ✅

- Entregue: em Privacidade › Seus dados, exportação completa (JSON) e planilha de lançamentos (CSV pt-BR:
  `;`, vírgula decimal, DD/MM/AAAA, proteção contra fórmulas), geradas no aparelho; exclusão da conta com frase
  de confirmação, limpando o aparelho em seguida; em Captura de notificações, "Apagar dados da captura" por app
  ou de todos. Migração 15 (`export_my_data`, `purge_capture_data`, `delete_my_account`), testes pgTAP, de
  funções puras e de tela.
- Decisões tomadas na implementação:
  - A limpeza da captura vale só para os aparelhos da própria pessoa; num domicílio compartilhado, cada um
    apaga o que coletou.
  - Excluir a conta num domicílio compartilhado não apaga os dados do domicílio: eles são das outras pessoas
    também. A única dona precisa passar a posse antes.
  - Observações protegidas saem abertas na exportação só se a chave estiver no aparelho; senão vão cifradas.

## Fase D — Lançamento

### Etapa 12 — Preparação para lançamento 🟡 (código pronto; falta publicar)

- Entregue no código:
  - publicação na Vercel (`vercel.json`) com cabeçalhos de segurança, testados no navegador e por teste automatizado;
  - origens e endpoint de saúde nas funções;
  - Termos de uso, `/termos` e `/politica` públicos, aceite no cadastro e novo aceite quando a versão muda;
  - modelos de e-mail em pt-BR;
  - registro de erros próprio (`client_errors`) e tela "Algo deu errado";
  - auditoria axe sem violações em 17 telas, nos temas claro e escuro (tons de cor ajustados para contraste
    AA);
  - Lighthouse em 100 de acessibilidade e boas práticas;
  - telas menos usadas carregadas sob demanda;
  - roteiro de testes (doc 09) e teste de fumaça;
  - versão e commit em Ajustes, e `CHANGELOG.md`.
  - Migração 16 e testes pgTAP.
- Falta, nos painéis (checklist em 07 §7.6): ligar o domínio na Vercel, URLs e SMTP do Supabase Auth, colar os
  modelos de e-mail, `ALLOWED_ORIGINS` e o monitor de disponibilidade. Depois, rodar o roteiro do doc 09.

Ponto de partida (levantado em 19/12/2026):

- Não há configuração de hospedagem. O build publica os _source maps_ junto.
- A CSP prometida em 07 §7.5 ainda não existe.
- A Edge Function `agent` responde a qualquer origem (`Access-Control-Allow-Origin: *`).
- O Supabase Auth ainda aponta para `127.0.0.1` e usa o envio de e-mail padrão, que tem limite baixo e texto
  em inglês.
- O cadastro não mostra nem registra o aceite da política, apesar de o escopo `terms` existir em `consents`.
- A política só abre depois do login.
- Não há registro de erros do app nem monitoramento de disponibilidade.

Entregas:

1. **Publicação do PWA**
   - `vercel.json` (antes `netlify.toml`) com build do workspace, rota única (`/(.*) → /index.html`) e cache longo e imutável para
     `assets/`.
   - `sw.js` e `manifest` sem cache, para atualizações chegarem na hora.
   - As variáveis públicas (`VITE_SUPABASE_URL`, chave publicável, VAPID público) ficam no painel da hospedagem.
   - _Deploy previews_ por branch. Domínio próprio é opcional; até lá, o subdomínio da hospedagem.
2. **Segurança do front e das funções**
   - Cabeçalhos:
     - CSP sem `unsafe-eval` e sem `unsafe-inline` em scripts;
     - `connect-src` só para o Supabase (https e wss) e os serviços de push;
     - `frame-ancestors 'none'`;
     - HSTS, `X-Content-Type-Options`, `Referrer-Policy: no-referrer` e `Permissions-Policy` mínima.
   - Teste automatizado que lê o `vercel.json` e confere as diretivas.
   - _Source maps_ gerados mas não publicados.
   - Funções `agent` e `daily-check`: origens permitidas por variável (`ALLOWED_ORIGINS`), com testes.
3. **Cadastro, termos e política**
   - `/privacidade` e `/termos` abertas sem login.
   - Rascunho dos Termos de uso, para revisão jurídica.
   - No cadastro, uma caixa "Li e aceito" com links. O aceite é gravado em `consents` (`terms` + versão) no
     primeiro acesso.
   - Quando a versão da política mudar, o app pede um novo aceite antes de continuar.
4. **E-mails de acesso**
   - Modelos em pt-BR versionados em `supabase/templates/`: confirmação de cadastro, redefinição de senha,
     troca de e-mail e convite. Visual do design system, sem dados financeiros.
   - SMTP próprio (ex.: Resend com domínio verificado). URL do site e redirecionamentos de produção no
     Supabase Auth.
   - Revisão dos limites de envio e da proteção contra senhas vazadas.
5. **Erros e disponibilidade**
   - Registro de erros do próprio app, sem terceiros:
     - tabela `client_errors` gravada por RPC com limite por usuário;
     - só tipo, mensagem saneada (sem números, e-mails ou textos digitados), rota, versão e navegador;
     - retenção de 30 dias, com testes do saneamento.
   - Endpoint de saúde nas Edge Functions.
   - Monitor de disponibilidade do site e das funções (ex.: UptimeRobot), com alerta por e-mail.
   - Conferir se o agendamento diário (`pg_cron`) roda no projeto remoto.
6. **Qualidade antes de convidar pessoas**
   - Lighthouse (PWA, desempenho e acessibilidade) e axe nas telas principais, com correções.
   - Roteiro de teste manual em `docs/09-roteiro-de-testes.md`: duas contas, convite, proteção das observações,
     modo avião, exportação e exclusão de conta.
   - Teste de fumaça (Playwright) contra o _deploy preview_ com uma conta de teste dedicada.
7. **Versão e entrega**
   - Versão e commit visíveis em Ajustes. `CHANGELOG.md` desde a Etapa 1.
   - Marca `v0.1.0`. PR para `main` só quando você pedir.

Fica para depois:

- Domínio próprio e loja de apps.
- Planos pagos e cópias de segurança contínuas (PITR) do Supabase. É decisão de custo; fica registrada em 07.

Decisões que dependem de você:

- Hospedagem: Vercel (escolha do usuário em dezembro/2026; a Netlify foi descartada).
- Domínio: próprio ou subdomínio da hospedagem por enquanto.
- Provedor de SMTP e domínio remetente.
- Registro de erros: próprio, como proposto, ou serviço externo com filtro de dados.
- Monitor de disponibilidade.

## Dependências externas a resolver

| Item                                                            | Quem                   | Quando                     |
| --------------------------------------------------------------- | ---------------------- | -------------------------- |
| Projeto Supabase dedicado (região sa-east-1 recomendada)        | usuário aprova criação | Etapa 1                    |
| Domínio/hosting do PWA (Vercel, `contaiapp.online`)             | usuário                | Etapa 1–2                  |
| Chave da Claude API em secret do Supabase (`ANTHROPIC_API_KEY`) | usuário                | Etapa 8                    |
| Celular Android físico com os 3 apps para calibração            | usuário                | Etapa 7                    |
| Conta Google Play Console (opcional)                            | usuário                | Etapa 7                    |
| Revisão jurídica da política de privacidade                     | usuário                | antes de usuários externos |
| Revisão jurídica dos Termos de uso                              | usuário                | Etapa 12                   |
| URL do site e redirecionamentos no Supabase Auth                | usuário                | Etapa 12                   |
| SMTP próprio (ex.: Resend) com domínio remetente verificado     | usuário                | Etapa 12                   |
