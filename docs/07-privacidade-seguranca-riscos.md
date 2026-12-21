# 7. Privacidade, consentimento, segurança e riscos

## 7.1 Base legal e princípios (LGPD)

- Dados financeiros pessoais tratados com base no **consentimento** (art. 7º, I) e execução do serviço contratado.
- Finalidade única: gestão financeira do próprio usuário. Sem venda, sem compartilhamento com terceiros, sem
  publicidade baseada nos dados.
- Minimização: não pedimos CPF, senha bancária, número de conta/cartão, nem acesso a internet banking.
  Sem scraping. Sem Open Finance no MVP.
- Direitos do titular dentro do app (Etapa 11): ver, exportar (JSON completo ou CSV de lançamentos, gerados no
  aparelho), corrigir, apagar dados da captura por app e excluir a conta. A exclusão é imediata no banco;
  cópias de segurança do provedor podem guardar os dados por alguns dias até serem substituídas.

## 7.2 Jornada de consentimento da captura

1. Tela "Como a captura funciona" (texto curto + "Saiba mais"):
   - **O que** é monitorado: somente notificações dos apps que você marcar abaixo.
   - **O que** extraímos: valor, estabelecimento, tipo (compra/Pix/recebimento), data/hora, app de origem.
   - **O que não** fazemos: ler mensagens, conversas, e-mails, notificações de outros apps; pedir senha; acessar seu banco.
   - **Onde** fica: o texto da notificação é lido e interpretado no seu celular; ao servidor vão só os campos extraídos.
   - **Como desligar:** aqui em Aplicativos conectados ou nas configurações do Android, a qualquer momento.
   - **Como apagar:** "Apagar dados da captura" remove o que foi coletado (por app ou de todos).
2. Seleção individual (todos desmarcados).
3. Botão "Abrir configurações do Android" → concessão do sistema (+ passo de configurações restritas, se necessário).
4. Confirmação do estado real (`getListenerPermissionStatus`) — a UI nunca afirma "ativo" sem verificar.
5. Registro em `consents` (escopo por app, versão do texto, data, dispositivo).

Consentimentos separados e opcionais: **processamento por IA** (chat, insights redigidos, categorização por IA).
Sem ele, o produto funciona com regras determinísticas e textos-modelo.

## 7.3 Controles de segurança

| Controle                | Implementação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Autenticação            | Supabase Auth (e-mail + senha forte e/ou link mágico; MFA TOTP opcional); sessão curta + refresh                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Isolamento              | RLS em todas as tabelas; testes pgTAP; `service_role` só nas Edge Functions, nunca no cliente                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Trânsito                | HTTPS/TLS 1.2+; HSTS no domínio do PWA                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Repouso                 | Criptografia de disco do Supabase (AES-256); no Android, fila de capturas cifrada com chave do Keystore                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Campos sensíveis        | Observações (`notes`) cifradas no aparelho quando o dono liga a proteção (Etapa 10): AES-GCM 256 com chave do domicílio gerada no navegador; o servidor guarda só `notes_enc`, um valor de conferência e a chave embrulhada pela frase de cada pessoa (PBKDF2-SHA256, 600 mil iterações). A chave desbloqueada fica no IndexedDB do aparelho até "Trancar este aparelho" ou sair da conta. `description` (texto do extrato) continua em claro porque as regras e a importação usam o texto; números de conta não são armazenados |
| Segredos                | Chave da Claude API e service role em secrets do Supabase; `.env` fora do git; varredura de segredos no CI                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Job diário              | Edge Function `daily-check` sem verificação de JWT, protegida por segredo próprio (`x-cron-secret`, comparação em tempo constante) guardado no Vault; responde só contagens                                                                                                                                                                                                                                                                                                                                                      |
| Push                    | Opt-in por aparelho; texto discreto por padrão ("Você tem um novo alerta financeiro."), detalhes com valores só se o usuário ligar; Web Push cifrado ponta a ponta (RFC 8291) com VAPID (RFC 8292); inscrições inválidas (404/410 ou 5 falhas) são apagadas                                                                                                                                                                                                                                                                      |
| Dados no aparelho       | Cópia local das consultas e fila de alterações no IndexedDB do navegador, separadas por usuário; validade de 7 dias; apagadas ao sair da conta (com aviso se houver alterações não enviadas). Não são cifradas pelo app: dependem do bloqueio do aparelho                                                                                                                                                                                                                                                                        |
| Logs                    | Sem valores, estabelecimentos ou textos de notificação; apenas ids, contagens e códigos de erro                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| IA (Etapa 8)            | Desligada até o consentimento específico (`ai_processing`), revogável na tela do assistente. Só a Edge Function fala com a Claude API (Anthropic), com o JWT do usuário e RLS. Vão só a pergunta e resultados agregados das ferramentas; na categorização, só estabelecimento e tipo, com ids mascarados. A conversa não é salva; no banco ficam só contagens de pedidos e tokens. Limite de 50 pedidos/dia. Dados enviados pela API não são usados para treinar modelos                                                         |
| Captura (Etapa 7)       | Texto das notificações só no aparelho: arquivo cifrado AES-256-GCM com chave no Android Keystore, em `noBackupFilesDir`, até 100 itens e 72 h; `allowBackup=false` e regras de extração excluindo tudo. Ao servidor sobem só os campos confirmados na revisão. As consultas ao plugin ficam fora da cópia offline do IndexedDB                                                                                                                                                                                                   |
| Android                 | Plugin só exportado para a WebView do próprio app; serviço com `android:permission="BIND_NOTIFICATION_LISTENER_SERVICE"`; sem `exported` desnecessário; ofuscação R8                                                                                                                                                                                                                                                                                                                                                             |
| Extratos                | CSV/OFX lidos no próprio aparelho; o arquivo nunca é enviado; só data, valor, descrição e id da linha vão ao banco; sem número de conta (só 4 últimos dígitos como dica)                                                                                                                                                                                                                                                                                                                                                         |
| Convites                | Link de uso único, 7 dias, só donos criam (até 5 em aberto). Token e segredo vão no fragmento (`#`), que não é enviado a servidores; o app tira o fragmento da barra de endereço ao abrir. O banco guarda só o hash do token; o segredo, que embrulha a chave das observações, nunca sai dos aparelhos                                                                                                                                                                                                                           |
| Dispositivos            | Cada APK registrado em `devices`; revogar dispositivo invalida ingestão dele                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Abuso                   | Rate limit nas Edge Functions; validação Zod de todo payload; tamanho máximo                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Cabeçalhos (Etapa 12)   | No `vercel.json`, com teste automatizado das diretivas: CSP sem `unsafe-inline`/`unsafe-eval` (o script do tema virou arquivo próprio), `connect-src` só o site e o projeto Supabase, `frame-ancestors 'none'`, HSTS, `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` mínima. Conferido num navegador real: nenhuma tela é bloqueada. Source maps não são publicados                                                                                                                                             |
| Origens (Etapa 12)      | A função `agent` só libera as origens da variável `ALLOWED_ORIGINS` quando ela existe (o token do usuário é exigido de todo jeito). As duas funções respondem `GET` com `{"ok":true}` para o monitor, sem tocar no banco                                                                                                                                                                                                                                                                                                         |
| Erros do app (Etapa 12) | `client_errors` no próprio banco, sem serviço de terceiros e sem leitura pela API. Mensagem saneada no aparelho e de novo no banco (sem números, e-mails ou trechos entre aspas); rota sem consulta nem fragmento; navegador só com família e versão. Até 10 por sessão e 30 por hora por pessoa; apagados depois de 30 dias                                                                                                                                                                                                     |

## 7.4 Riscos e mitigação

| Risco                                               | Impacto | Mitigação                                                                                                         |
| --------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------- |
| Vazamento entre usuários por RLS mal escrita        | Crítico | Política padrão única via função; teste pgTAP por tabela no CI; advisors do Supabase                              |
| Captura de apps não autorizados                     | Crítico | Filtro antes de ler extras + filtro no servidor + catálogo fechado (doc 06 §6.4)                                  |
| Texto bruto de notificação vazar                    | Alto    | Parse local; nunca enviado; TTL local 72 h cifrado                                                                |
| Dados financeiros enviados à IA além do necessário  | Alto    | Tools retornam agregados; revisão de prompts; consentimento separado                                              |
| IA "alucinar" números                               | Alto    | Números vêm de tools/finance-engine; conferência automática de todo `R$` antes de exibir; testes de regressão     |
| Dupla contagem (captura + manual, fatura + compras) | Alto    | Doc 04 §4.1 e §4.4; testes                                                                                        |
| Token do Android roubado                            | Médio   | Keystore; device revogável; escopo do JWT = mesmo usuário (RLS)                                                   |
| Parser quebra após atualização do banco             | Médio   | Regras como dados atualizáveis; métrica de `unparsed`; alerta ao usuário                                          |
| Fila offline duplicar lançamentos                   | Médio   | `client_id` idempotente                                                                                           |
| Rejeição na Play Store                              | Médio   | Divulgação em destaque, política de privacidade, distribuição inicial por teste fechado                           |
| Link de convite repassado a terceiros               | Alto    | Uso único, validade de 7 dias, cancelamento pelo dono, remoção de membros; o aceite mostra o domicílio antes      |
| Frase de segurança esquecida                        | Médio   | Novo link do dono reentrega a chave; aviso claro de que, sem nenhuma cópia, as observações se perdem              |
| Custos de IA                                        | Baixo   | Limite de 50 pedidos/dia por usuário; esforço baixo na categorização; cache do prompt de sistema; insights sem IA |

## 7.5 Política de privacidade e Termos de uso

Os textos ficam em `apps/web/src/features/privacy/policy.ts` e `terms.ts`, com uma versão única
(`POLICY_VERSION`). Aparecem em `/politica` e `/termos`, abertos sem login, e na tela Privacidade. O cadastro
exige o aceite. O aceite fica em `consents` (scope `terms`), e uma versão nova pede novo aceite antes de entrar
no app. Ainda são rascunhos: revisão jurídica obrigatória antes de abrir para pessoas fora do time.

## 7.6 Checklist de publicação (o que só se faz nos painéis)

| Onde                                | O quê                                                                                                                                    |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Vercel                              | Projeto ligado ao repositório, sem diretório raiz. Build, saída e cabeçalhos vêm do `vercel.json`; valores públicos do `.env.production` |
| Supabase › Authentication › URL     | `Site URL` = endereço do site; `Redirect URLs` = endereço do site, `/redefinir-senha` e o endereço das prévias, se usadas                |
| Supabase › Authentication › Emails  | SMTP próprio (ex.: Resend, domínio remetente verificado) e os modelos de `supabase/templates/` com os assuntos do `config.toml`          |
| Supabase › Authentication › Senhas  | Proteção contra senhas vazadas e tamanho mínimo de 8                                                                                     |
| Supabase › Edge Functions › Secrets | `ALLOWED_ORIGINS` = endereço do site e `https://localhost` (app Android). A `ANTHROPIC_API_KEY` também fica aqui                         |
| Monitor (ex.: UptimeRobot)          | `GET` no site e nas funções `agent` e `daily-check`, com alerta por e-mail                                                               |

Valores escolhidos (dezembro/2026):

- Endereço do app: `https://contaiapp.online`, no ar desde 21/12/2026. Projeto `contai` no time DestravAI da
  Vercel, publicado a cada envio para a branch de produção. DNS na GoDaddy: `A @` para `216.198.79.1` e
  `64.29.17.1`, e `CNAME www` para o endereço da Vercel; `www` redireciona (308) para o domínio sem prefixo.
- Monitor: UptimeRobot, a cada 5 minutos, conferindo `<title>ContAI` na página inicial, com alerta por e-mail.
  Desde 21/12/2026 também confere `"ok":true` no `GET` das funções `agent` e `daily-check`.
- Publicação das funções do Supabase: à mão, pelo workflow "Publicar funções do Supabase" do GitHub Actions
  (`.github/workflows/deploy-functions.yml`). Ele confere os bundles, roda os testes, publica com
  `--no-verify-jwt --yes` e testa o `GET` de saúde. Primeira publicação: 21/12/2026. Usa o segredo de repositório `SUPABASE_ACCESS_TOKEN`, um token
  pessoal do Supabase que só fica no GitHub.
- E-mails do login: Resend, região São Paulo, remetente `ContAI <nao-responda@contaiapp.online>`. SMTP
  `smtp.resend.com`, porta 465, usuário `resend`; a senha é uma chave de API do Resend, colada direto no
  painel do Supabase, nunca no repositório nem em conversa.
- `ALLOWED_ORIGINS` = `https://contaiapp.online,https://localhost`.
