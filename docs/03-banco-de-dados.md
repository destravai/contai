# 3. Banco de dados (PostgreSQL / Supabase)

## 3.1 Convenções

- Chaves `uuid` (`gen_random_uuid()`), `created_at`/`updated_at` `timestamptz` (gatilho de atualização).
- Dinheiro em `bigint` **centavos** com `check (amount_cents >= 0)`; o sentido vem de `type`.
- Mês de competência em `date` sempre no dia 1 (`competence_month`), calculado no fuso America/Sao_Paulo.
- Toda tabela de usuário tem `household_id` e RLS habilitado. Política padrão:
  `household_id in (select household_id from household_members where user_id = auth.uid())`
  (função `security definer` `current_household_ids()` para evitar recursão e custo).
- Enums como `text` + `check` (mais fáceis de evoluir que `create type`).
- Sem `delete cascade` para dados financeiros fora da exclusão de conta (LGPD), que é feita por função dedicada.

## 3.2 Tabelas

### Identidade e domicílio

| Tabela              | Campos principais                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `profiles`          | `id` (= auth.users.id), `display_name`, `birth_year`, `theme`, `timezone` default `America/Sao_Paulo`, `onboarding_completed_at` |
| `households`        | `id`, `name`, `members_count`, `earners_count`                                                                                   |
| `household_members` | `household_id`, `user_id` (único: um domicílio por conta), `role` (`owner` ou `member`)                                          |
| `people`            | `id`, `household_id`, `name`, `is_earner` — "Pessoa 1/2" responsáveis por receitas e gastos (não precisam de login)              |

### Catálogos

| Tabela          | Campos principais                                                                                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `categories`    | `id`, `household_id` (null = padrão do sistema), `name`, `kind` (`income`/`fixed`/`variable`), `segment` (habitação, educação…), `icon`, `color`, `archived_at`                             |
| `subcategories` | `id`, `category_id`, `name`                                                                                                                                                                 |
| `institutions`  | `id`, `code`, `name` (Bradesco, Mercado Pago, Google…) — catálogo global                                                                                                                    |
| `accounts`      | `id`, `household_id`, `institution_id`, `nickname`, `kind` (`checking`/`credit_card`/`wallet`/`cash`), `person_id` — **sem** número de conta/cartão (no máximo 4 últimos dígitos, opcional) |

### Planejamento

| Tabela           | Campos principais                                                                                                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `income_sources` | `id`, `household_id`, `person_id`, `name`, `origin`, `amount_cents`, `recurrence` (`monthly`/`none`), `expected_day`, `starts_on`, `ends_on`, `active`                                                                                                                   |
| `fixed_expenses` | `id`, `household_id`, `category_id`, `name`, `amount_cents`, `due_day`, `recurrence` (`monthly`/`yearly`/`installments`), `installments_total`, `payment_method`, `account_id`, `starts_on`, `ends_on`, `active`                                                         |
| `planned_items`  | ocorrências mensais materializadas de receitas e despesas fixas: `id`, `household_id`, `source_type` (`income`/`fixed_expense`), `source_id`, `competence_month`, `due_date`, `amount_cents`, `status` (`pending`/`paid`/`received`/`skipped`), `settled_transaction_id` |
| `budgets`        | `id`, `household_id`, `category_id`, `competence_month`, `limit_cents`, `suggested_cents`, `confirmed_at` — único por (household, categoria, mês)                                                                                                                        |

`planned_items` é gerado por `ensure_month(household, month)` (idempotente) a partir dos modelos recorrentes.
Isso separa o **previsto** (planned_items) do **realizado** (transactions) e permite marcar "paga" vinculando
a transação que liquidou a conta — evitando contar a mesma despesa duas vezes.

### Movimentações

`transactions`

| Campo                                       | Tipo             | Observação                                                                              |
| ------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------- |
| `id`                                        | uuid             |                                                                                         |
| `household_id`, `created_by`                | uuid             |                                                                                         |
| `client_id`                                 | uuid null        | idempotência da fila offline; único por household                                       |
| `occurred_at`                               | timestamptz      | data/hora real (ou da captura, se a notificação não trouxer)                            |
| `occurred_at_precision`                     | text             | `exact` / `date_only` / `capture_time` — nunca inventar hora                            |
| `competence_month`                          | date             |                                                                                         |
| `type`                                      | text             | `income` / `expense` / `transfer`                                                       |
| `amount_cents`                              | bigint null      | null permitido só em `pending_review` quando a notificação não tinha valor              |
| `merchant_raw`, `merchant_normalized`       | text             |                                                                                         |
| `description`                               | text             |                                                                                         |
| `category_id`, `subcategory_id`             | uuid null        |                                                                                         |
| `payment_method`                            | text             | `pix`/`debit`/`credit`/`boleto`/`ted`/`cash`/`other`/null                               |
| `account_id`, `institution_id`, `person_id` | uuid null        |                                                                                         |
| `source`                                    | text             | `manual` / `import` / `capture` / `planned`                                             |
| `source_app`                                | text null        | package Android (ex. `com.bradesco`)                                                    |
| `external_id`                               | text null        | id do extrato/OFX ou fingerprint da captura; único por (household, source, external_id) |
| `fingerprint`                               | text             | hash de deduplicação (doc 04 §4)                                                        |
| `categorization_status`                     | text             | `uncategorized` / `auto` / `suggested` / `user_confirmed`                               |
| `categorization_confidence`                 | numeric(4,3)     |                                                                                         |
| `categorization_rule_id`                    | uuid null        | regra que classificou                                                                   |
| `confirmation_status`                       | text             | `pending_review` / `confirmed` / `ignored`                                              |
| `possible_duplicate_of`                     | uuid null        |                                                                                         |
| `is_recurring`                              | bool             |                                                                                         |
| `planned_item_id`                           | uuid null        | liquida um item previsto                                                                |
| `notes`                                     | text             |                                                                                         |
| `deleted_at`                                | timestamptz null | exclusão lógica (permite desfazer e sincronização)                                      |

Índices: `(household_id, competence_month)`, `(household_id, occurred_at desc)`, `(household_id, category_id, competence_month)`,
`(household_id, fingerprint)`, trigram em `merchant_normalized` para busca.

### Aprendizado

`category_rules`: `id`, `household_id`, `match_type` (`merchant_exact`/`merchant_contains`/`description_contains`),
`pattern`, `source_app` null, `category_id`, `subcategory_id`, `hits`, `created_from_transaction_id`, `active`.
Única por `(household_id, match_type, pattern, source_app)`.

`households` (política de confirmação): `auto_confirm_min_confidence` (padrão 0,85), `review_all`, `review_above_cents`.

`import_batches`: `id`, `household_id`, `format` (`csv`/`ofx`), contagens (`rows_total`, `inserted`, `duplicates`,
`flagged`, `pending_review`), `period_start`/`period_end`, `created_by`, `created_at`, `undone_at`. Nome e conteúdo
do arquivo **não** são guardados.

`duplicate_decisions`: pares que o usuário declarou "São diferentes", para não perguntar de novo.

### Funções (RPC, `security invoker`, respeitam RLS)

| Função                                        | O que faz                                                                                      |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `import_transactions(rows jsonb)`             | insere linhas de extrato (ignora `external_id` repetido), devolve lote e contagens             |
| `undo_import(batch_id)`                       | exclusão lógica das transações do lote                                                         |
| `confirm_transaction(id, category_id, learn)` | confirma; com `learn`, cria/atualiza regra `merchant_exact`; devolve semelhantes pendentes     |
| `apply_category_to_similar(id)`               | aplica a categoria confirmada às pendentes do mesmo estabelecimento                            |
| `resolve_duplicate(id, same)`                 | "São a mesma" → mescla na original e exclui logicamente; "São diferentes" → grava decisão      |
| `categorization_history()`                    | contagem de confirmações por (estabelecimento normalizado, categoria) para o passo 3 do doc 04 |
| `confirm_closing_proposal(month, lines)`      | grava os orçamentos de M+1 confirmados no fechamento (só categorias variáveis; 0 remove)       |
| `save_push_subscription(endpoint, …)`         | registra a inscrição push do aparelho para o usuário atual (move o endpoint se já existia)     |

Triggers: `flag_possible_duplicate` (antes de inserir) e `sync_planned_from_transaction` (status do item previsto).

**Realtime:** `transactions`, `planned_items` e `budgets` estão na publicação `supabase_realtime`. O PWA usa o
aviso só para refazer as consultas (sob RLS); `import_transactions` aceita `institution_id`.

**Job diário (Etapa 5):** `pg_cron` agenda `contai-daily-check` às 11:00 UTC (08:00 em Brasília) e chama
`private.invoke_daily_check()`, que usa `pg_net` para fazer POST na Edge Function `daily-check` com o cabeçalho
`x-cron-secret`. URL, segredo do cron e chave privada VAPID ficam no **Supabase Vault**
(`contai_daily_check_url`, `contai_cron_secret`, `contai_vapid_private_jwk`); a função lê os dois últimos por
`public.job_secret(name)`, executável só pelo `service_role`.

### Captura Android e consentimento

| Tabela           | Campos principais                                                                                                                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `devices`        | `id`, `household_id`, `user_id`, `platform`, `model`, `app_version`, `registered_at`, `last_seen_at`, `revoked_at`                                                                                                                          |
| `supported_apps` | catálogo global: `package_name`, `display_name`, `institution_id`, `parser_version`, `enabled`                                                                                                                                              |
| `connected_apps` | allowlist: `household_id`, `device_id`, `package_name`, `enabled`, `consented_at`, `revoked_at`, `last_capture_at`, `last_sync_status`                                                                                                      |
| `captures`       | registro **minimizado** da captura: `id`, `household_id`, `device_id`, `package_name`, `posted_at`, `parse_status` (`parsed`/`partial`/`not_financial`/`unparsed`), `parser_version`, `transaction_id`, `fingerprint`. **Sem texto bruto.** |
| `consents`       | trilha de auditoria imutável: `user_id`, `scope` (`notification_capture:<package>`, `ai_processing`, `terms`), `action` (`granted`/`revoked`), `version`, `at`, `device_id`                                                                 |
| `sync_runs`      | `device_id`, `started_at`, `finished_at`, `received`, `created`, `duplicates`, `rejected`, `error_code`                                                                                                                                     |

**Implementado na Etapa 7 (migração `20261222000011_capture.sql`):** todas as tabelas acima começam com
`revoke all ... from anon, authenticated` e recebem só as permissões de coluna necessárias. `supported_apps`
traz `status` (`calibrating`/`active`/`disabled`) no lugar de `enabled`; `devices.install_id` é único por usuário;
`connected_apps` só aceita update em `last_capture_at`; `consents` é só leitura e inserção do próprio usuário.
Funções:

| Função                                                   | O que faz                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `register_device(install_id, model, app_version) → uuid` | Registra (ou reaproveita) a instalação do APK e atualiza `last_seen_at`.                                                                                                                                                                                                                                                                           |
| `set_app_consent(device, package, enabled, version)`     | Liga/desliga um app do catálogo no aparelho e grava `consents` (`granted`/`revoked`) na mesma transação.                                                                                                                                                                                                                                           |
| `revoke_device(device, version)`                         | Marca o aparelho revogado, desliga todos os apps e registra as revogações.                                                                                                                                                                                                                                                                         |
| `ingest_captures(device, items jsonb) → jsonb`           | 1–50 itens; aparelho do usuário e não revogado; allowlist no servidor; valida id (SHA-256), horário, tipo e valor; idempotência por `fingerprint`. Cria a transação (`source = 'capture'`, `occurred_at_precision = 'capture_time'`) e o registro minimizado em `captures`; grava `sync_runs`. Responde `created`/`duplicate`/`rejected` por item. |

### Inteligência

| Tabela               | Campos principais                                                                                                                                                                                                                                                            |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `alert_settings`     | `household_id`, `budget_thresholds smallint[]`, `pace_margin_pp`, `due_soon_days`, `income_late_days`, `disabled_kinds text[]`                                                                                                                                               |
| `alerts`             | `id`, `household_id`, `kind`, `dedupe_key`, `severity`, `competence_month`, `category_id`, `payload jsonb` (só números e ids), `created_at`, `notified_at`, `read_at`, `dismissed_at` — único por `(household_id, dedupe_key)`; o cliente só altera `read_at`/`dismissed_at` |
| `monthly_closings`   | `household_id`, `competence_month` (único), `snapshot jsonb`, `proposal jsonb`, `source` (`user`/`job`), `confirmed_at` (só via RPC)                                                                                                                                         |
| `push_subscriptions` | `user_id`, `household_id`, `endpoint` (https, único), `p256dh`, `auth`, `show_details` (padrão falso), `failure_count`, `last_success_at`                                                                                                                                    |
| `ai_usage`           | `user_id`, `day` (America/Sao_Paulo), `requests`, `input_tokens`, `output_tokens` — só contagens; leitura do próprio usuário, escrita só pelas funções abaixo. O chat **não** é guardado no banco                                                                            |

Funções de IA (Etapa 8):

| Função                             | O que faz                                                                                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ai_consent_status()`              | Último registro de `consents` com escopo `ai_processing`: ligado ou não, versão e data.                                                                |
| `set_ai_consent(enabled, version)` | Grava `granted`/`revoked` em `consents`.                                                                                                               |
| `ai_daily_limit() → int`           | Limite diário de pedidos à IA por usuário (50).                                                                                                        |
| `consume_ai_quota() → int`         | Usada pela Edge Function antes de cada chamada: erro `ai_consent_required` sem consentimento, `ai_quota_exceeded` acima do limite; devolve o restante. |
| `record_ai_tokens(input, output)`  | Soma as contagens de tokens do dia (valores limitados).                                                                                                |

### Metas e recorrências (Etapa 9)

| Tabela                  | Campos principais                                                                                                                                                                 |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `savings_goals`         | `household_id`, `name`, `target_cents` (> 0), `target_date` (opcional, ≥ `started_on`), `started_on`, `archived_at` — depois de criada, só nome, alvo, prazo e arquivamento mudam |
| `goal_contributions`    | `household_id`, `goal_id` (chave composta com o domicílio da meta), `amount_cents` (≠ 0; negativo = retirada), `occurred_on`, `note`, `created_by`                                |
| `recurrence_dismissals` | `household_id`, `merchant` — recorrências que o usuário mandou não sugerir de novo                                                                                                |

Todas com a política padrão do domicílio. Depósitos em metas não são transações: não entram em
receitas nem despesas do mês.

### Domicílio compartilhado e proteção das observações (Etapa 10)

| Tabela              | Campos principais                                                                                                                                                                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `household_invites` | `household_id`, `token_hash` (SHA-256 do token; o token não é guardado), `key_id` + `wrapped_key` (chave das observações embrulhada pelo segredo do link, opcional), `expires_at` (7 dias), `used_by`/`used_at`, `revoked_at` — donos leem só as colunas sem token e sem chave |
| `household_crypto`  | `household_id` (PK), `key_id`, `check_value` (texto fixo cifrado, para conferir a chave), `enabled_by`, `enabled_at` — leitura pelos membros; escrita só por função                                                                                                            |
| `member_keys`       | `household_id`, `user_id`, `key_id` (tem de ser a chave atual), `wrapped_key` (embrulhada pela frase da pessoa, PBKDF2-SHA256), `salt`, `iterations` — cada pessoa só vê a própria                                                                                             |
| `transactions`      | nova coluna `notes_enc` (`v1.` + base64url de IV + AES-GCM). Gatilho: com a proteção ligada, `notes` em texto claro é recusado; sem ela, `notes_enc` é recusado                                                                                                                |

Funções (públicas `security invoker` que repassam para `private.*` `security definer`, com checagem de papel):

| Função                                                                    | O que faz                                                                                                                                                                                                              |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `household_members_list()`                                                | Pessoas do domicílio com nome, papel, data de entrada e se têm a chave atual.                                                                                                                                          |
| `create_invite(key_id?, wrapped_key?)`                                    | Só dono; até 5 convites em aberto; exige a chave atual quando a proteção está ligada. Devolve o token (32 bytes aleatórios) uma única vez.                                                                             |
| `invite_preview(token)`                                                   | Situação do convite (`valid`, `already_member`, `expired`, `used`, `revoked`, `not_found`), nome do domicílio, quem convidou e o impacto para quem aceita.                                                             |
| `accept_invite(token, discard_own)`                                       | Uso único. Se a pessoa estava sozinha, exige `discard_own` e apaga o domicílio antigo; se era a última dona de um domicílio com outras pessoas, recusa. Para quem já é membro, só marca como usado (entrega de chave). |
| `revoke_invite(id)`, `set_member_role(user, role)`, `remove_member(user)` | Só dono. O domicílio nunca fica sem dono. Quem é removido ganha um domicílio novo e vazio.                                                                                                                             |
| `leave_household()`                                                       | Sai e começa um domicílio novo (refaz a configuração inicial). Última pessoa dona precisa passar o papel antes.                                                                                                        |
| `enable_notes_encryption(...)`, `reset_notes_encryption()`                | Só dono. Ligar grava o valor de conferência e a cópia da chave do dono; redefinir apaga as observações cifradas e desliga a proteção.                                                                                  |

Ao trocar de domicílio, os aparelhos de captura da pessoa são apagados (registravam no domicílio antigo) e as
inscrições de push passam para o novo domicílio.

### Lançamento (Etapa 12)

| Objeto                                                        | Uso                                                                                                                                                 |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `terms_accepted_version()`                                    | Última versão dos Termos e da Política aceita pela pessoa (`consents`, scope `terms`), ou nulo                                                      |
| `accept_terms(p_version)`                                     | Registra o aceite (imutável, como os demais consentimentos)                                                                                         |
| `client_errors`                                               | Erros do app: tipo, mensagem saneada, rota, versão, navegador. RLS ligada e nenhum acesso pela API (só no painel). Apagada em cascata com o usuário |
| `report_client_error(kind, message, route, version, browser)` | Grava um erro com saneamento no banco (`private.scrub_error_text`) e limite de 30 por hora por pessoa                                               |
| `private.purge_client_errors()`                               | Retenção de 30 dias, agendada às 03:30 UTC onde houver `pg_cron`                                                                                    |

## 3.3 Retenção e exclusão

- `captures`: metadados por 180 dias; texto bruto **nunca** chega ao servidor (fica no dispositivo, cifrado, por no máximo 72 h para reprocessamento — doc 06).
- "Apagar dados da captura" (Etapa 11): `purge_capture_data(p_package text default null, p_keep_confirmed
boolean default true)` apaga as `captures` dos **aparelhos da própria pessoa** (de um app ou de todos) e as
  transações `source='capture'` ligadas a elas; com `p_keep_confirmed`, as já confirmadas ficam. Devolve
  `{capturas, lancamentos}`. Capturas de aparelhos de outras pessoas do domicílio não são tocadas. No Android, o
  app também apaga as capturas ainda guardadas no aparelho.
- "Exportar meus dados": `export_my_data()` (security invoker — a RLS decide o que entra) devolve um JSON
  `contai-exportacao-v1` com todas as tabelas do domicílio, as categorias padrão, as instituições usadas e os
  dados só da pessoa (perfil, aparelhos, apps conectados, consentimentos, uso da IA, inscrições de push sem
  endereço nem chaves). Ficam de fora segredos técnicos: `member_keys`, `household_invites` e as chaves de push.
  O CSV de lançamentos é montado no aparelho a partir desse JSON.
- "Excluir minha conta": `delete_my_account()`. Se a pessoa é a única dona e há outras pessoas, recusa com
  `last_owner`. Se está sozinha, apaga o domicílio inteiro. Depois apaga o usuário do Auth; perfil, vínculo,
  aparelhos, consentimentos, push, uso de IA e cópia da chave caem em cascata, e os lançamentos que registrou
  num domicílio compartilhado ficam sem autor (`created_by` nulo).

## 3.4 Testes do banco

`supabase/tests/*.sql` com pgTAP: para cada tabela, um usuário A não lê/escreve linhas do usuário B;
`connected_apps` revogado impede ingestão; `ensure_month` é idempotente; convites são de uso único e só donos
convidam, removem ou mudam papéis; observação em texto claro é recusada com a proteção ligada; exportação, limpeza da captura e exclusão da
conta respeitam o domicílio e os aparelhos de cada pessoa.
