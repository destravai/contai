# 6. Integração PWA ↔ Android (captura de notificações)

## 6.1 Restrição de base

Nenhum navegador expõe notificações de outros aplicativos. A única via legítima no Android é
`NotificationListenerService`, que exige um app nativo instalado e a concessão manual do usuário em
_Configurações → Notificações → Acesso a notificações_. Não há equivalente no iOS (o sistema não permite
que apps leiam notificações de terceiros) — no iOS a captura **não existe**.

## 6.2 Opções avaliadas

| Opção                                                | Prós                                                                                                                                                             | Contras                                                                                                                                                 |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Capacitor shell + plugin Kotlin** (recomendada) | Mesmo bundle React do PWA, zero duplicação de UI; consentimento e "Aplicativos conectados" são telas do próprio PWA chamando o plugin; uma única sessão de login | Exige APK; WebView do sistema                                                                                                                           |
| B. App auxiliar mínimo separado                      | PWA puro intocado; app nativo minúsculo                                                                                                                          | Precisa de UI nativa própria (consentimento, pareamento), segundo login ou pareamento por QR, duas instalações, duas fontes de verdade para a allowlist |
| C. TWA (Trusted Web Activity) + serviço nativo       | PWA real dentro do APK                                                                                                                                           | Ponte JS↔nativo em TWA é limitada (sem plugin direto); complexidade alta                                                                                |

**Decisão:** opção A. O APK é um _shell_ Capacitor que contém o mesmo build do PWA mais **um** plugin
(`@contai/capacitor-notification-capture`). Tudo o que não é captura continua sendo código web.

Atualização de UI sem nova publicação: o shell carrega o bundle embarcado e verifica a versão web publicada;
quando houver nova versão compatível com a versão do plugin (campo `minNativeVersion` no manifesto de versão),
baixa e aplica o novo bundle (live update via Capacitor). Mudanças no código Kotlin exigem novo APK —
por isso o nativo deve ser mínimo e estável, e as regras de parsing são **dados**, não código (§6.5).

## 6.3 Componentes nativos

```
ContaiNotificationListener : NotificationListenerService
  onNotificationPosted(sbn)
    1. if sbn.packageName !in allowlist (memória, carregada do armazenamento cifrado) → return   // nem lê extras
    2. lê apenas EXTRA_TITLE, EXTRA_TEXT, EXTRA_BIG_TEXT, postTime, key
    3. FinancialParser.parse(package, title, text, rules[package])
         → ParsedCapture { type?, amountCents?, merchant?, description?, occurredAt?, paymentMethod?, confidence, parseStatus }
    4. parseStatus == not_financial → descarta tudo (não persiste nada)
    5. calcula externalId (sha256) e grava na fila local (Room, SQLCipher)
    6. agenda SyncWorker (WorkManager, constraint: rede)

SyncWorker (WorkManager)
  - envia lotes para POST /functions/v1/ingest-captures com o JWT do usuário (refresh automático)
  - backoff exponencial; marca enviados; heartbeat do dispositivo
  - apaga texto bruto local após processamento ou em no máximo 72 h

NotificationCapturePlugin (Capacitor, ponte com o PWA)
  isSupported() · getListenerPermissionStatus() · openListenerSettings()
  getAllowlist() · setAppEnabled(package, enabled) · revokeAll()
  getInstalledSupportedApps()            // só checa os packages do catálogo, não lista todos os apps
  getQueueStatus() · syncNow() · testConnection(package) · purgeLocal(package?)
  eventos: captureQueued, syncFinished, permissionChanged
```

No PWA, `src/native/notificationCapture.ts` usa `Capacitor.isNativePlatform()`; no navegador, todas as
telas dependentes mostram `PendingIntegration` com a explicação, sem simular nada.

## 6.4 Garantia de que só apps autorizados são monitorados

Defesa em camadas:

1. **Consentimento granular na UI:** lista com checkbox por app (Bradesco, Mercado Pago, Carteira Google), todos
   desmarcados por padrão; cada marcação grava um registro em `consents` com versão do texto.
2. **Filtro no dispositivo, antes de ler o conteúdo:** a primeira instrução de `onNotificationPosted` compara
   `sbn.packageName` com a allowlist; notificações de outros apps são ignoradas sem acessar `extras`.
3. **Filtro no servidor:** `ingest-captures` rejeita (e registra em `sync_runs.rejected`) qualquer captura cujo
   `package_name` não esteja `enabled` em `connected_apps` para aquele `device_id` — protege contra app adulterado
   ou allowlist local desatualizada.
4. **Revogação imediata:** desmarcar no dispositivo atualiza a allowlist em memória na hora. Desmarcar em
   outro dispositivo (PWA no desktop) grava em `connected_apps`; o dispositivo recebe via Realtime ou no próximo
   sync/heartbeat e o servidor já rejeita a partir do instante da revogação. "Revogar tudo" também chama
   `requestUnbind()` e orienta o usuário a desligar o acesso nas configurações do Android.
5. **Catálogo fechado:** só packages presentes em `supported_apps` podem ser marcados. Adicionar um app novo =
   nova linha no catálogo + regras de parsing, sem mudar código.

Packages iniciais (a confirmar em dispositivo real antes de ativar): Bradesco `com.bradesco`,
Mercado Pago `com.mercadopago.wallet`, Carteira Google `com.google.android.apps.walletnfcrel`.

## 6.5 Parsing

- Feito **no dispositivo**, para que o texto bruto não precise sair do aparelho.
- Regras por app em JSON versionado (`parser_rules`), baixado do backend e assinado; fallback embarcado no APK:
  ```json
  {
    "package": "com.mercadopago.wallet",
    "version": 3,
    "patterns": [
      {
        "id": "pix_sent",
        "type": "expense",
        "paymentMethod": "pix",
        "regex": "Você (?:fez um )?Pix de R\\$ ?(?<amount>[\\d.]+,\\d{2}) para (?<merchant>.+?)\\.?$"
      }
    ],
    "financialKeywords": ["R$", "Pix", "compra", "pagamento", "transferência"]
  }
  ```
- Sem padrão reconhecido mas com palavra-chave financeira → `unparsed`: fica na fila **local** para o usuário
  revisar no app ("Identificamos uma notificação do Bradesco que parece financeira"); só os campos que o usuário
  confirmar sobem. Nada é inventado: campos ausentes ficam `null`, `occurred_at_precision = capture_time`.
- Testes JUnit com amostras de notificações **reais anonimizadas** (coletadas com consentimento pelo próprio
  usuário em modo de calibração), não textos imaginados. Até existirem amostras reais, os apps ficam com status
  "em calibração".

## 6.6 Sincronização segura

- Sessão Supabase no Android guardada em `EncryptedSharedPreferences` (chave no Android Keystore); mesmo usuário
  da WebView (o plugin recebe o refresh token pela ponte após login, uma vez).
- Payload mínimo: `{ device_id, package_name, external_id, posted_at, parsed: {...}, parser_version }`.
- Servidor: valida JWT → valida `device` não revogado → valida allowlist → idempotência por `external_id` →
  deduplicação → categorização → insere → responde por item (`created`/`duplicate`/`rejected`).
- Rate limit por dispositivo; payload com tamanho máximo; nenhum log com valores ou estabelecimentos (só contagens).

## 6.7 Limitações conhecidas

- **iOS:** captura impossível. Desktop: idem.
- **Formatos mudam** a cada versão dos apps dos bancos; parsers precisam de manutenção e telemetria de
  `unparsed` (contagem, não conteúdo).
- **Notificações incompletas:** muitos bancos omitem estabelecimento, ou enviam só "Compra aprovada". Carteira
  Google às vezes não mostra valor.
- **Notificação ≠ transação:** promoções, avisos de fatura, estornos, compras negadas, Pix agendado. O parser só
  cria transação com padrão explícito; "negada/recusada" é descartada; estorno vira receita/ajuste.
- **Usuário desliga notificações do banco** → nada é capturado (avisar via heartbeat sem capturas por X dias).
- **Android 13+ "configurações restritas":** em APK instalado fora da Play Store, o sistema bloqueia a concessão
  de acesso a notificações até o usuário liberar em _Informações do app → Permitir configurações restritas_.
  O onboarding precisa guiar esse passo.
- **Android 15+:** o sistema pode ocultar conteúdo sensível (ex.: códigos de verificação) de listeners não
  confiáveis — bom para privacidade; não afeta valores de compra na maioria dos casos, mas deve ser testado.
- **Economia de bateria** de fabricantes (Xiaomi, Samsung) pode matar o serviço; o app deve pedir exclusão de
  otimização de bateria e detectar desconexão (`onListenerDisconnected` → `requestRebind`).
- **Google Play:** apps que usam acesso a notificações estão sujeitos à política de Dados do Usuário (divulgação
  em destaque, política de privacidade, declaração de uso). Distribuição inicial por APK interno/teste fechado.

## 6.8 O que a Etapa 7 entregou (e onde difere do desenho acima)

Abordagem **calibração primeiro**: enquanto não houver notificações reais conferidas, nenhum campo é
deduzido além do que está literalmente escrito, e toda captura passa pela revisão do usuário.

| Parte                                | Entregue                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/mobile` (Capacitor 9, Kotlin)  | Shell com o mesmo build do PWA (`webDir: ../web/dist`). minSdk 26, compileSdk 37.                                                                                                                                                                                                                                                               |
| `ContaiNotificationListener`         | Compara o package com a allowlist **antes** de ler `extras`; ignora resumos de grupo e notificações contínuas; lê só título e texto (ou texto expandido); descarta o que não parece financeiro ou é compra negada; `requestRebind` ao desconectar.                                                                                              |
| `CaptureStore` / `CaptureRepository` | Fila local cifrada com AES-256-GCM (chave no Android Keystore, arquivo em `noBackupFilesDir`), no máximo 100 itens e **72 h**; id = SHA-256 (package, horário, título, texto) para deduplicar; desligar um app apaga as capturas dele.                                                                                                          |
| Plugin `NotificationCapture`         | `getStatus`, `setDeviceId`, `setAppEnabled`, `revokeAll` (com `requestUnbind`), `listCaptures`, `removeCaptures`, `openListenerSettings`, `openAppDetails`; evento `captureQueued`.                                                                                                                                                             |
| `packages/capture-parser`            | Regras em JSON (`rules/capture-rules.json`, copiado para os assets do APK por `npm run sync -w @contai/mobile`; a CI confere que são iguais). Os 3 apps estão `calibrating`, sem padrões: o parser só sugere tipo e forma de pagamento por palavra-chave e o valor **apenas** quando há um único `R$` no texto. Estabelecimento fica em branco. |
| Telas                                | `/captura` (consentimento `captura-v1`, permissão, apps por checkbox desmarcados por padrão, revogar tudo, aparelhos registrados) e `/capturas` (revisão). No navegador ambas mostram **integração pendente** e só permitem revogar aparelhos.                                                                                                  |
| Servidor                             | RPC `ingest_captures` (em vez da Edge Function `ingest-captures`): mesma validação — aparelho do usuário e não revogado, allowlist no servidor, 1–50 itens, idempotência por `external_id`. Também `register_device`, `set_app_consent`, `revoke_device`.                                                                                       |

Diferenças em relação ao desenho original, por decisão desta etapa:

- **Sem WorkManager nem envio em segundo plano.** O envio acontece quando o usuário revisa e confirma no app.
  Sem padrões calibrados não há o que enviar sem revisão, e assim o APK não precisa guardar sessão do Supabase.
- **Sem Room/SQLCipher:** um arquivo cifrado pequeno basta para até 100 itens por 72 h.
- **Regras embarcadas no APK**, sem download assinado do backend (fica para quando houver padrões reais).
- O texto da notificação aparece só na tela de revisão, lido do armazenamento cifrado do aparelho; as consultas
  ao plugin não entram na cópia offline do IndexedDB e nada do texto sobe ao servidor.

Pendente: testar num aparelho real, coletar amostras anonimizadas com o usuário para calibrar cada app,
distribuir o APK (teste interno) e pedir exclusão da otimização de bateria.

## 6.9 Ícones e APK de teste

- Ícone, ícone adaptável (Android 8+) e tela de abertura saem do logo do PWA
  (`apps/web/public/favicon.svg`): `npm run icons -w @contai/mobile` regrava os PNGs em
  `apps/mobile/android/app/src/main/res`. O fundo do ícone adaptável é jabuticaba (`#4B1D6B`).
- APK de teste: `npm run build -w @contai/web && npm run build:debug -w @contai/mobile` gera
  `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`. A CI guarda o mesmo arquivo como
  artefato `contai-debug-apk` por 14 dias.
- O APK de debug é assinado com a chave de desenvolvimento: serve para instalar em aparelhos de teste, não
  para a Play Store. A versão de loja precisa de uma chave de assinatura própria, guardada fora do
  repositório.
