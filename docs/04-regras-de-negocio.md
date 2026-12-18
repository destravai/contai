# 4. Regras de negócio

Todas as regras deste documento são implementadas como funções puras em `packages/finance-engine`,
`packages/categorization` e `packages/dedup`, com testes automatizados. Nenhuma depende de IA.

## 4.1 Período

- Mês de competência = mês civil em America/Sao_Paulo (00:00 do dia 1 até 23:59:59.999 do último dia).
- `dias_restantes` inclui o dia de hoje. Ex.: em 19/12 restam 13 dias (19..31).
- Compras no cartão de crédito entram na competência da **data da compra** (visão de consumo). O
  pagamento da fatura é `transfer` e **não** é despesa — evita contar a compra duas vezes. (Visão de caixa
  por vencimento de fatura fica para etapa posterior.)

## 4.2 Fórmulas (mês M)

| Indicador                          | Fórmula                                                                                                           |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Renda total prevista               | Σ `planned_items` de receita em M                                                                                 |
| Receita realizada                  | Σ `transactions` `income` confirmadas em M                                                                        |
| Despesas fixas previstas           | Σ `planned_items` de despesa fixa em M (exceto `skipped`)                                                         |
| Despesas fixas pagas               | Σ `planned_items` `paid` em M                                                                                     |
| Orçamento variável                 | Σ `budgets.limit_cents` das categorias `variable` em M                                                            |
| Saldo planejado                    | renda prevista − fixas previstas − orçamento variável                                                             |
| Gasto realizado por categoria      | Σ `transactions` `expense` **confirmadas**, não excluídas, da categoria em M                                      |
| Orçamento restante (categoria)     | limite − gasto realizado (pode ser negativo)                                                                      |
| % consumido                        | gasto realizado / limite (limite 0 → "sem orçamento", não divide)                                                 |
| Saldo de caixa estimado (contábil) | receitas efetivamente recebidas − despesas efetivamente pagas em M                                                |
| Saldo comprometido                 | fixas pendentes do mês (inclusive vencidas e ainda não pagas) + orçamento variável restante (só a parte positiva) |
| Saldo disponível                   | saldo de caixa − saldo comprometido                                                                               |
| Renda comprometida (%)             | fixas previstas / renda prevista                                                                                  |
| Limite diário recomendado          | max(0, Σ orçamento variável restante positivo) / dias_restantes                                                   |
| Projeção de fechamento             | receitas previstas + despesas fixas previstas + projeção variável (abaixo) → saldo                                |

Item previsto marcado como pago/recebido sem transação vinculada conta pelo valor previsto; com transação
confirmada vinculada, conta pelo valor da transação (mesmo que difira do previsto).

**Projeção variável** de cada categoria = gasto realizado + max(restante esperado pelo ritmo, compromissos conhecidos),
onde ritmo = gasto realizado / dias decorridos. Até o 5º dia do mês, usa-se a média dos 3 meses anteriores
(se houver), porque o ritmo de poucos dias é ruidoso. Se não houver histórico, projeta pelo orçamento.

**Regras de integridade**

- Despesa `pending` nunca entra em "pago". Transação `pending_review` nunca entra em realizado.
- Uma transação vinculada a um `planned_item` liquida esse item; o item deixa de ser contado como previsto
  pendente e a transação conta como realizada — nunca as duas coisas como despesa adicional.
- `transfer` nunca entra em receita nem despesa.
- Transação com `possible_duplicate_of` só conta se confirmada explicitamente pelo usuário.

## 4.3 Gastos por pessoa e filtros

Filtros (mês, categoria, tipo, forma de pagamento, pessoa, instituição, origem) aplicam-se à mesma
função de agregação; o dashboard nunca usa números calculados por outro caminho.

Implementação: `applyFilters` (finance-engine) recorta a entrada e todos os indicadores e gráficos saem de
`computeMonthSummary` e das funções de `dashboard.ts` sobre a entrada recortada. Regras do recorte:

- **Lançamentos** ficam se atenderem a todos os filtros ativos (E).
- **Itens previstos** (receitas e fixas) ficam nos filtros que eles têm: categoria, tipo, pessoa e forma de
  pagamento (herdados da receita/despesa fixa). Com filtro de instituição ou origem, saem da conta.
- **Orçamentos** só têm categoria: valem sem filtro, com filtro de categoria ou com "só despesas".
- Filtro de tipo "receitas" tira despesas, fixas e orçamentos.

**Séries diárias** (gráficos de gasto acumulado, planejado × realizado, fluxo diário e saldo disponível):

- Realizado do dia = mesmos eventos que o resumo soma (testes garantem que a soma dos dias = resumo).
- Item marcado como pago/recebido sem lançamento conta no vencimento, ou hoje se foi marcado antes.
- Curva planejada = fixas previstas acumuladas pelo vencimento + orçamento variável distribuído por igual nos dias.
- Saldo disponível no dia D = o resumo do mês considerando só o que tinha acontecido até D.
- Dias futuros não têm valor realizado (nunca são preenchidos com zero).

**Comparação mensal:** últimos 6 meses (o atual incluso), cada um calculado pelo mesmo motor; meses anteriores
não criam previsto (`ensure_month` só roda no mês aberto). Os 3 meses anteriores também alimentam a projeção.

## 4.4 Deduplicação

1. **Idempotência exata**
   - Captura: `external_id = sha256(package | notification_key | posted_at_ms | texto_normalizado)` calculado no dispositivo.
     Atualizações da mesma notificação (mesma `key`) com o mesmo conteúdo financeiro geram o mesmo fingerprint financeiro (abaixo) e são descartadas.
   - Importação: `FITID` do OFX ou hash da linha do CSV.
   - Manual offline: `client_id`.
2. **Fingerprint financeiro** = `sha256(household | type | amount_cents | merchant_normalized | data local | source_app)`.
   Igual dentro de 10 minutos → mesma transação (descartada, contada em `sync_runs.duplicates`).
3. **Candidata a duplicidade (entre origens)**: mesmo `type` e `amount_cents`, `|Δt| ≤ 48 h` (ou mesma data se
   `date_only`), estabelecimentos compatíveis (iguais, um vazio, todas as palavras de um contidas no outro ou
   similaridade de trigramas ≥ 0,6), **origens diferentes** (dentro da mesma origem vale a idempotência do passo 1). Marca
   `possible_duplicate_of` e cria alerta; **nunca apaga automaticamente**. O usuário escolhe "São a mesma" (mescla,
   mantendo os dados mais completos) ou "São diferentes" (grava decisão para não perguntar de novo).
4. Duas compras legítimas iguais (ex.: dois cafés de R$ 8,00 no mesmo minuto) — por isso o passo 3 pergunta em vez de decidir.

## 4.5 Categorização

Ordem de decisão (para na primeira que atinge confiança):

| Passo | Fonte                                                                                                      | Confiança                     |
| ----- | ---------------------------------------------------------------------------------------------------------- | ----------------------------- |
| 1     | Regra do usuário `merchant_exact` (+ `source_app`, se houver)                                              | 0,99                          |
| 2     | Regra do usuário `merchant_contains` / `description_contains`                                              | 0,90                          |
| 3     | Histórico: mesmo estabelecimento normalizado já confirmado ≥ 2 vezes na mesma categoria, sem conflito      | 0,85 (0,70 se houve conflito) |
| 4     | Dicionário de padrões do sistema (ex.: "IFOOD" → Alimentação fora, "UBER" → Transporte, MCC quando houver) | 0,60–0,75                     |
| 5     | Claude (opcional, se habilitado): só estabelecimento normalizado + descrição curta + lista de categorias   | máx. 0,70                     |
| —     | Nenhuma                                                                                                    | `uncategorized`               |

**Normalização do estabelecimento:** maiúsculas, sem acentos, remove prefixos de adquirentes
(`PAG*`, `MP*`, `MERCADOPAGO*`, `PIX `, `EC *`, `IFD*`), números de loja/CNPJ, sufixos de cidade/UF.

**Política de confirmação** (configurável por origem):

- padrão: auto-confirmar se confiança ≥ 0,85; sugerir (fila de revisão) entre 0,50 e 0,85; abaixo disso perguntar sem sugestão;
- usuário pode exigir confirmação para tudo, ou para valores acima de R$ X.

**Aprendizado:** ao confirmar/corrigir, cria ou atualiza `category_rules` (`merchant_exact`) e reaplica, se o usuário
aceitar, às transações `pending_review` semelhantes. Regras são editáveis/excluíveis em Configurações.

**Proibido:** a categorização nunca altera valor, data, tipo ou estabelecimento.

## 4.6 Alertas e insights

Cada alerta tem `dedupe_key` (ex.: `budget:75:<categoria>:2026-12`) — o mesmo alerta não se repete no mês.

| Alerta                                    | Gatilho padrão (configurável)                                                    |
| ----------------------------------------- | -------------------------------------------------------------------------------- |
| Orçamento 50/75/90/100%                   | % consumido cruza o limiar                                                       |
| Ritmo acima do necessário                 | % consumido > % do mês decorrido + 15 p.p. (a partir do 5º dia)                  |
| Fechamento negativo                       | projeção de fechamento < 0                                                       |
| Vencimento próximo                        | fixa pendente com vencimento em ≤ 3 dias                                         |
| Receita não recebida                      | receita prevista com data passada há ≥ 2 dias sem liquidação                     |
| Gasto fora do padrão                      | transação > 3× a mediana da categoria (mín. 5 amostras)                          |
| Aumento de categoria                      | gasto do mês até hoje > 1,2× o mesmo período do mês anterior e diferença ≥ R$ 50 |
| Risco de caixa                            | saldo disponível projetado < 0 antes da próxima receita prevista                 |
| Falha de sincronização / app desconectado | último sync com erro, ou sem heartbeat do dispositivo há 24 h                    |
| Aguardando categorização                  | ≥ 1 transação em `pending_review` há ≥ 24 h (resumo, não uma por transação)      |
| Possível duplicidade                      | candidata detectada (§4.4)                                                       |

Limites de relevância: no máximo 3 insights no dashboard, ordenados por severidade × impacto em R$; alertas
de orçamento de categorias com limite < R$ 50 ficam silenciosos por padrão.

## 4.7 Fechamento mensal

Executado no 1º dia do mês seguinte (cron) ou sob demanda: congela um `snapshot` do finance-engine para M,
compara com M−1, lista categorias acima/abaixo do orçamento, recorrências detectadas (mesmo estabelecimento
em ≥ 3 meses com valor ±10%), e propõe o orçamento de M+1 = média ponderada dos últimos 3 meses por categoria,
limitada para que o saldo planejado não fique negativo. A proposta só vira `budgets` após confirmação.
