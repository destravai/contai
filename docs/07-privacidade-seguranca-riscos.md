# 7. Privacidade, consentimento, segurança e riscos

## 7.1 Base legal e princípios (LGPD)

- Dados financeiros pessoais tratados com base no **consentimento** (art. 7º, I) e execução do serviço contratado.
- Finalidade única: gestão financeira do próprio usuário. Sem venda, sem compartilhamento com terceiros, sem
  publicidade baseada nos dados.
- Minimização: não pedimos CPF, senha bancária, número de conta/cartão, nem acesso a internet banking.
  Sem scraping. Sem Open Finance no MVP.
- Direitos do titular dentro do app: ver, exportar (JSON/CSV), corrigir, excluir por origem, excluir conta.

## 7.2 Jornada de consentimento da captura

1. Tela "Como a captura funciona" (texto curto + "Saiba mais"):
   - **O que** é monitorado: somente notificações dos apps que você marcar abaixo.
   - **O que** extraímos: valor, estabelecimento, tipo (compra/Pix/recebimento), data/hora, app de origem.
   - **O que não** fazemos: ler mensagens, conversas, e-mails, notificações de outros apps; pedir senha; acessar seu banco.
   - **Onde** fica: o texto da notificação é lido e interpretado no seu celular; ao servidor vão só os campos extraídos.
   - **Como desligar:** aqui em Aplicativos conectados ou nas configurações do Android, a qualquer momento.
   - **Como apagar:** "Excluir dados desta origem" remove o que foi coletado.
2. Seleção individual (todos desmarcados).
3. Botão "Abrir configurações do Android" → concessão do sistema (+ passo de configurações restritas, se necessário).
4. Confirmação do estado real (`getListenerPermissionStatus`) — a UI nunca afirma "ativo" sem verificar.
5. Registro em `consents` (escopo por app, versão do texto, data, dispositivo).

Consentimentos separados e opcionais: **processamento por IA** (chat, insights redigidos, categorização por IA).
Sem ele, o produto funciona com regras determinísticas e textos-modelo.

## 7.3 Controles de segurança

| Controle          | Implementação                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Autenticação      | Supabase Auth (e-mail + senha forte e/ou link mágico; MFA TOTP opcional); sessão curta + refresh                                                                                                                                                                                                                                                                                                                                                                         |
| Isolamento        | RLS em todas as tabelas; testes pgTAP; `service_role` só nas Edge Functions, nunca no cliente                                                                                                                                                                                                                                                                                                                                                                            |
| Trânsito          | HTTPS/TLS 1.2+; HSTS no domínio do PWA                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Repouso           | Criptografia de disco do Supabase (AES-256); no Android, fila de capturas cifrada com chave do Keystore                                                                                                                                                                                                                                                                                                                                                                  |
| Campos sensíveis  | `notes` e `description` livres podem ser cifrados com pgsodium/Vault numa etapa posterior; números de conta não são armazenados                                                                                                                                                                                                                                                                                                                                          |
| Segredos          | Chave da Claude API e service role em secrets do Supabase; `.env` fora do git; varredura de segredos no CI                                                                                                                                                                                                                                                                                                                                                               |
| Job diário        | Edge Function `daily-check` sem verificação de JWT, protegida por segredo próprio (`x-cron-secret`, comparação em tempo constante) guardado no Vault; responde só contagens                                                                                                                                                                                                                                                                                              |
| Push              | Opt-in por aparelho; texto discreto por padrão ("Você tem um novo alerta financeiro."), detalhes com valores só se o usuário ligar; Web Push cifrado ponta a ponta (RFC 8291) com VAPID (RFC 8292); inscrições inválidas (404/410 ou 5 falhas) são apagadas                                                                                                                                                                                                              |
| Dados no aparelho | Cópia local das consultas e fila de alterações no IndexedDB do navegador, separadas por usuário; validade de 7 dias; apagadas ao sair da conta (com aviso se houver alterações não enviadas). Não são cifradas pelo app: dependem do bloqueio do aparelho                                                                                                                                                                                                                |
| Logs              | Sem valores, estabelecimentos ou textos de notificação; apenas ids, contagens e códigos de erro                                                                                                                                                                                                                                                                                                                                                                          |
| IA (Etapa 8)      | Desligada até o consentimento específico (`ai_processing`), revogável na tela do assistente. Só a Edge Function fala com a Claude API (Anthropic), com o JWT do usuário e RLS. Vão só a pergunta e resultados agregados das ferramentas; na categorização, só estabelecimento e tipo, com ids mascarados. A conversa não é salva; no banco ficam só contagens de pedidos e tokens. Limite de 50 pedidos/dia. Dados enviados pela API não são usados para treinar modelos |
| Captura (Etapa 7) | Texto das notificações só no aparelho: arquivo cifrado AES-256-GCM com chave no Android Keystore, em `noBackupFilesDir`, até 100 itens e 72 h; `allowBackup=false` e regras de extração excluindo tudo. Ao servidor sobem só os campos confirmados na revisão. As consultas ao plugin ficam fora da cópia offline do IndexedDB                                                                                                                                           |
| Android           | Plugin só exportado para a WebView do próprio app; serviço com `android:permission="BIND_NOTIFICATION_LISTENER_SERVICE"`; sem `exported` desnecessário; ofuscação R8                                                                                                                                                                                                                                                                                                     |
| Extratos          | CSV/OFX lidos no próprio aparelho; o arquivo nunca é enviado; só data, valor, descrição e id da linha vão ao banco; sem número de conta (só 4 últimos dígitos como dica)                                                                                                                                                                                                                                                                                                 |
| Dispositivos      | Cada APK registrado em `devices`; revogar dispositivo invalida ingestão dele                                                                                                                                                                                                                                                                                                                                                                                             |
| Abuso             | Rate limit nas Edge Functions; validação Zod de todo payload; tamanho máximo                                                                                                                                                                                                                                                                                                                                                                                             |
| CSP               | Content-Security-Policy restritiva no PWA (sem `unsafe-eval`, `connect-src` só Supabase)                                                                                                                                                                                                                                                                                                                                                                                 |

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
| Custos de IA                                        | Baixo   | Limite de 50 pedidos/dia por usuário; esforço baixo na categorização; cache do prompt de sistema; insights sem IA |

## 7.5 Política de privacidade

Rascunho em `docs/legal/politica-de-privacidade.md` (Etapa 2), revisão jurídica recomendada antes de abrir
para usuários fora do time.
