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

| Passo | Fonte                                                                                                         | Confiança                     |
| ----- | ------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| 1     | Regra do usuário `merchant_exact` (+ `source_app`, se houver)                                                 | 0,99                          |
| 2     | Regra do usuário `merchant_contains` / `description_contains`                                                 | 0,90                          |
| 3     | Histórico: mesmo estabelecimento normalizado já confirmado ≥ 2 vezes na mesma categoria, sem conflito         | 0,85 (0,70 se houve conflito) |
| 4     | Dicionário de padrões do sistema (ex.: "IFOOD" → Alimentação fora, "UBER" → Transporte, MCC quando houver)    | 0,60–0,75                     |
| 5     | Claude (opcional, sob demanda na revisão, com consentimento): só estabelecimento + tipo + lista de categorias | só sugestão, sem confiança    |
| —     | Nenhuma                                                                                                       | `uncategorized`               |

**Normalização do estabelecimento:** maiúsculas, sem acentos, remove prefixos de adquirentes
(`PAG*`, `MP*`, `MERCADOPAGO*`, `PIX `, `EC *`, `IFD*`), números de loja/CNPJ, sufixos de cidade/UF.

**Política de confirmação** (configurável por origem):

- padrão: auto-confirmar se confiança ≥ 0,85; sugerir (fila de revisão) entre 0,50 e 0,85; abaixo disso perguntar sem sugestão;
- usuário pode exigir confirmação para tudo, ou para valores acima de R$ X.

**Aprendizado:** ao confirmar/corrigir, cria ou atualiza `category_rules` (`merchant_exact`) e reaplica, se o usuário
aceitar, às transações `pending_review` semelhantes. Regras são editáveis/excluíveis em Configurações.

**Proibido:** a categorização nunca altera valor, data, tipo ou estabelecimento.

**Sugestão da IA (Etapa 8):** aparece como "Sugestão da IA: X" no cartão de revisão, com o botão "Usar
sugestão". Nunca é confirmada sozinha nem gravada antes do clique; ao usar, segue o mesmo caminho da
confirmação manual (inclusive o aprendizado de regra).

## 4.5.1 Respostas do assistente com IA

- Todo número vem das ferramentas, que calculam com o `finance-engine`; a IA não soma, não subtrai e não
  estima.
- Cada `R$` da resposta tem de coincidir, em centavos, com um valor devolvido pelas ferramentas na mesma
  pergunta (`packages/agent/src/verify.ts`). Abreviações ("R$ 2 mil") contam como valor não conferido.
- Falha na conferência → uma tentativa de correção → mensagem neutra ("Não consegui conferir os valores…").
- Sem dado nas ferramentas, a resposta diz que não há informação. Sem conselho de investimento e sem pedir senha.
- Limite: 50 pedidos por dia por usuário (chat e categorização somados), contados no fuso de Brasília.
- Pedido em que a IA falha (erro da API, sem créditos, indisponível) é devolvido e não conta no limite
  (`refund_ai_quota`, migração 17, só pela chave de serviço dentro da função).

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
| Vencida                                   | fixa pendente com vencimento já passado                                          |
| Falha de sincronização / app desconectado | último sync com erro, ou sem heartbeat do dispositivo há 24 h (Etapa 7)          |
| Aguardando categorização                  | ≥ 1 transação em `pending_review` há ≥ 24 h (resumo, não uma por transação)      |
| Possível duplicidade                      | candidata detectada (§4.4)                                                       |

Limites de relevância: no máximo 3 insights no dashboard, ordenados por severidade × impacto em R$; alertas
de orçamento de categorias com limite < R$ 50 ficam silenciosos por padrão.

Implementação (Etapa 5): `evaluateAlerts` em `packages/finance-engine/src/alerts.ts`, função pura, 10 tipos
(o de sincronização entra com o Android). Configurável por domicílio em `alert_settings`: percentuais do
orçamento (50/60/75/80/90/100), margem do ritmo, dias de antecedência do vencimento, dias de atraso da receita
e tipos desligados. O texto é montado só com números já calculados e nomes vindos do banco (`alertText`);
nenhuma IA participa. Severidades: `critical` (vencida, fechamento negativo, risco de caixa, 100%),
`warning`, `info`. O mesmo código roda no PWA (avaliação ao vivo, gravação idempotente por `dedupe_key`)
e no job diário (Edge Function `daily-check`, 08:00 de Brasília), que grava, envia push só de `warning`/`critical`
e marca `notified_at`.

## 4.7 Fechamento mensal

Executado no 1º dia do mês seguinte (cron) ou sob demanda: congela um `snapshot` do finance-engine para M,
compara com M−1, lista categorias acima/abaixo do orçamento, recorrências detectadas (mesmo estabelecimento
em ≥ 3 meses com valor ±10%), e propõe o orçamento de M+1 = média ponderada dos últimos 3 meses por categoria,
limitada para que o saldo planejado não fique negativo. A proposta só vira `budgets` após confirmação.

Implementação (Etapa 5, `packages/finance-engine/src/closing.ts`):

- Pesos 3, 2, 1 (mês mais recente pesa mais), meses sem gasto contam como zero; arredondamento para cima em R$ 10.
- Se a soma proposta passar de renda prevista − fixas previstas de M+1, todas as linhas são reduzidas na mesma
  proporção (arredondando para baixo em R$ 10) até caber.
- Recorrência: mesmo `merchant_normalized` em ≥ 3 meses distintos com todos os valores a ±10% da mediana.
- O job grava o fechamento de M−1 se ainda não existir (`source = 'job'`); o usuário pode refazer a qualquer
  momento (`source = 'user'`). A confirmação usa `confirm_closing_proposal`, aceita só categorias variáveis,
  e limite 0 remove o orçamento da categoria em M+1.

## 4.8 Projeções (Etapa 9)

### Sugestão de despesa fixa (`suggestRecurringFixed`)

- Mesma regra de recorrência do fechamento: mesmo estabelecimento normalizado em ≥ 3 meses dos últimos 6,
  com o total de cada mês a ± 10% da mediana.
- Além disso: apareceu no mês atual ou no anterior; nenhum lançamento dele é de conta prevista; não foi
  ignorado; o nome não coincide com uma despesa fixa cadastrada (comparação sem acento e pontuação).
- Valor sugerido = média mensal; dia = mediana do primeiro lançamento de cada mês; categoria = a mais usada
  (se não for de despesa fixa, cai em "Outros compromissos fixos").
- Se a cobrança do mês atual já foi lançada, a despesa começa no mês seguinte, para não contar em dobro.
- A sugestão só preenche o formulário; a despesa fixa existe depois que o usuário salva.

### Metas de economia (`goalProgress`, `goalsFitPlan`)

- Guardado = soma dos depósitos menos retiradas com data até hoje (nunca abaixo de zero).
- Meses restantes = do mês atual ao mês do prazo, inclusive. Guardar por mês = falta ÷ meses restantes,
  arredondado para cima ao centavo.
- Ritmo: esperado até hoje = alvo × dias decorridos ÷ dias totais (início → prazo). "No ritmo" se guardado ≥
  esperado; senão "abaixo do ritmo". Prazo passado sem concluir = "prazo vencido". Sem prazo = sem ritmo.
- Encaixe: soma do "guardar por mês" das metas com prazo × sobra planejada do mês (renda prevista − fixas −
  orçamento variável).

### Simulação de compra (`simulatePurchase`)

- A compra entra como gasto hipotético confirmado de hoje no mesmo `computeMonthSummary`; o "antes" e o
  "depois" saem das mesmas fórmulas de §4.2. Nada é gravado.
- Consequência das fórmulas: gasto dentro do orçamento restante de uma categoria variável não muda o
  disponível (já estava comprometido), só o limite diário; o que passa do orçamento reduz o disponível.
- Parcelas: divisão inteira; os centavos que sobram vão na primeira. Opção "primeira parcela no mês seguinte".
- Meses seguintes: sobra planejada do mês atual − parcela (supõe que o plano se repete).
- Resultado: "não cabe" se algum mês com parcela fica negativo; "aperta" se algum fica abaixo de 10% da renda
  prevista; senão "cabe". Só vale para o mês atual.
- O assistente usa a mesma função (`simular_compra`); o valor vem da pergunta da pessoa e volta no
  resultado, então passa pela conferência de valores (§4.5.1).

## 4.9 Domicílio compartilhado (Etapa 10)

- Cada conta pertence a exatamente um domicílio. Papéis: **dono** (convida, cancela convites, muda papéis,
  remove pessoas, liga ou redefine a proteção das observações) e **membro** (usa todos os dados).
- O domicílio nunca fica sem dono: a última pessoa dona não pode sair nem virar membro enquanto houver
  outras pessoas.
- Convite: link `…/convite#<token>.<segredo>`, uso único, 7 dias, até 5 em aberto. Quem aceita estando
  sozinho no próprio domicílio confirma que ele será apagado (lançamentos, planejamento e metas). Quem sai ou
  é removido começa um domicílio novo e refaz a configuração inicial.
- Antes de trocar de domicílio, o app exige que não haja alterações offline pendentes e, depois, apaga a cópia
  local de leitura e as chaves do aparelho.
- Proteção das observações: com a proteção ligada, o app cifra a observação antes de gravar (inclusive na fila
  offline). Sem a chave no aparelho, o campo fica trancado e a observação existente é mantida intacta. Ao ligar,
  as observações antigas em texto claro são cifradas pelo aparelho do dono.
- Frase de segurança: ao menos 10 caracteres; nunca enviada. Esqueceu? Um novo link do dono reentrega a chave.
  Se ninguém tiver a chave, o dono pode redefinir: as observações protegidas são apagadas.
