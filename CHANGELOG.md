# Histórico de versões

Formato livre, por etapa do plano (doc 08). Datas no fuso de São Paulo. Os valores de dinheiro do app são
sempre calculados por código testado, nunca pela IA.

## [Não publicado] — Etapa 12: preparação para lançamento

- Publicação na Vercel (`vercel.json`, valores públicos em `apps/web/.env.production`): build, roteamento da SPA, cache e cabeçalhos de segurança, incluindo CSP sem
  `unsafe-inline`. O script de tema saiu do HTML para `theme-init.js`.
- Funções do Supabase: origens permitidas por `ALLOWED_ORIGINS` no agente, e `GET` como verificação de
  saúde. Publicação pelo workflow manual "Publicar funções do Supabase" (GitHub Actions).
- Termos de uso (rascunho) e páginas públicas `/termos` e `/politica`. Aceite no cadastro e novo aceite
  quando a versão muda (migração 16).
- Registro próprio de erros do app (`client_errors`): texto sem e-mails nem números, até 30 por hora por
  pessoa, guardado 30 dias. Nova tela "Algo deu errado".
- Nova identidade visual "Feira" (jabuticaba, manga e limão, contornos em tinta, títulos em Bricolage
  Grotesque) nos temas claro e escuro, com logo, ícones do app e e-mails na mesma paleta.
- Início: atalhos do mês em blocos com ícone dentro do cartão principal; "Fixas" em coral na barra de
  composição.
- Menu inferior flutuante (pílula solta da borda, item ativo destacado) no celular.
- Botões principais no estilo "adesivo" (manga, contorno e sombra em tinta). Início: saldo maior com
  centavos menores, etiqueta com o limite por dia e botão "Perguntar ao assistente" no fim da página.
- Android: ícone, ícone adaptável e tela de abertura com o novo logo (`npm run icons -w @contai/mobile`).
  A CI guarda o APK de debug como artefato por 14 dias.
- Assistente: erro da IA não conta no limite diário (migração 17). Correções no esquema das ferramentas
  enviado à API e no registro de erros da função.
- Modelos de e-mail do login em pt-BR (`supabase/templates/`).
- Acessibilidade: auditoria axe sem violações nos temas claro e escuro. Tons de cor ajustados para contraste
  AA.
- Telas menos usadas carregam sob demanda: o pacote inicial caiu de 956 KB para 817 KB.
- `robots.txt`, versão e commit em Ajustes, roteiro de testes manuais (doc 09) e teste de fumaça
  (`scripts/smoke`).

## Etapa 11 — Direitos do titular (LGPD)

- Exportar todos os dados (JSON e CSV, com proteção contra fórmulas), apagar dados de captura e excluir a
  conta, com as regras para quem é dono do domicílio (migração 15).

## Etapa 10 — Domicílio compartilhado

- Convites por link, papéis e saída do domicílio (migração 14).
- Observações dos lançamentos cifradas no aparelho (pacote `crypto`, AES-GCM).

## Etapa 9 — Metas e simulação

- Motor de recorrências, metas, simulação de compra parcelada e sugestões de despesa fixa (migração 13).
- Ferramenta `simular_compra` no agente.

## Etapa 8 — Camada de IA

- Assistente e sugestão de categoria com a API do Claude, na Edge Function `agent`, com consentimento.
- A IA recebe só dados estruturados mínimos e todo valor que ela cita é conferido (migração 12).

## Etapa 7 — Captura de notificações no Android

- Shell Capacitor com `NotificationListenerService` mínimo em Kotlin e pacote `capture-parser`.
- Telas de apps conectados, consentimento e revisão. O texto das notificações nunca sai do aparelho
  (migração 11).

## Etapa 6 — Offline e sincronização

- Cache persistente por pessoa, fila de alterações offline e central de sincronização.

## Etapa 5 — Alertas e fechamento

- Motor de alertas e fechamento mensal (migrações 8 a 10) e job diário (`daily-check`).
- Web Push discreto por padrão.

## Etapa 4 — Painel

- Indicadores, gráficos, filtros e atualização em tempo real.

## Etapa 3 — Lançamentos

- Lançamentos, revisão, importação de extratos (OFX/CSV), regras de categorização e deduplicação.

## Etapa 2 — Começo guiado

- Onboarding, planejamento, fotografia financeira e política de privacidade.

## Etapa 1 — Fundação

- Monorepo, `shared` (dinheiro em centavos, datas) e `finance-engine`.
- Esquema com RLS por domicílio e testes pgTAP.
- PWA com autenticação, layout adaptativo e CI.
