# 5. Design system

Direção: **"Feira"** (escolhida em 21/12/2026). Brasileira, alegre e confiante: blocos de cor de feira,
números grandes e contornos marcados em tinta, para que cuidar do dinheiro pareça leve. As cores
semânticas continuam usadas só quando significam algo (estouro, atenção, ok), sempre com ícone ou texto.

## 5.1 Tokens (CSS custom properties)

A fonte da verdade é `apps/web/src/design-system/tokens.css`. Resumo:

| Papel                            | Claro                                      | Escuro                                     |
| -------------------------------- | ------------------------------------------ | ------------------------------------------ |
| Marca (`--c-brand-900`)          | jabuticaba `#4b1d6b`                       | igual (cartão principal, tela de abertura) |
| Links e ativos (`--c-brand-500`) | `#5e2a84`                                  | manga `#ffc83d`                            |
| Destaque (`--c-accent`)          | manga `#ffc83d` (texto em tinta)           | igual                                      |
| Apoio (`--c-lime`)               | limão `#c9f27a` (botão de novo lançamento) | igual                                      |
| Contorno (`--c-ink`)             | tinta `#1e1433`, 2 px (`--outline`)        | `#7a68a0` (≥ 3:1 sobre fundo e superfície) |
| Fundo / superfície               | `#f6f3ff` / `#ffffff`                      | `#150e22` / `#1f1631`                      |
| Navegação inferior               | tinta, item ativo em manga                 | `#0f0919`, item ativo em manga             |
| Composição da renda              | jabuticaba, manga, verde `#3fae6a`         | lilás `#b99ad6`, manga, verde `#6fd394`    |

- **Tipografia:** títulos, valores em destaque e botões em Bricolage Grotesque (`--font-display`); texto
  corrido em Inter (`--font-sans`), com números tabulares. As duas são servidas pelo próprio app.
- **Forma:** cartões, chips, botões secundários e o sino com contorno de 2 px; raios `--r-md` 16 px e
  `--r-lg` 22 px; sem sombras difusas nos cartões.
- **Botões de destaque ("adesivo"):** o botão principal (`variant="primary"`) é manga com contorno e
  sombra sólida em tinta (`--shadow-pop`, 4 px; 3 px no tamanho pequeno). Ao passar o mouse ele sobe 1 px e
  ao tocar "afunda" 2 px. O botão de novo lançamento usa o mesmo efeito em limão. No tema escuro a
  sombra é lilás (`--c-ink`) para aparecer no fundo.
- **Cartão principal do Início:** bloco jabuticaba, saldo grande com centavos menores e a etiqueta manga
  torta com o limite por dia; dentro dele as cores de texto e composição são
  trocadas localmente para manter o contraste (na barra, "Fixas" usa coral `#ff8a6b`, para não sumir no
  fundo roxo). Os atalhos do mês ficam em blocos translúcidos com ícone manga, em grade de 2 colunas
  (3 a partir de 560 px).
- **Menu inferior (celular):** pílula flutuante em tinta, 12 px acima da borda, com o item ativo em
  fundo translúcido e texto manga. `--bottom-nav-h` (76 px) é o espaço total reservado: menu + folga.
- **Logo:** mesmo desenho (C com barras e ponto) em jabuticaba, branco, limão e manga. Ícones do app
  gerados de `apps/web/public/favicon.svg` com `npm run icons -w @contai/web`.
- **E-mails do login** (`supabase/templates/`): mesma paleta; depois de mudar, colar de novo no painel do
  Supabase.

Contraste: todo texto ≥ 4,5:1 (AA); cores semânticas nunca são o único sinal (sempre ícone/texto).

## 5.2 Componentes base

| Componente                       | Uso                                                                                                             |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `Money`                          | Formata centavos → `R$ 1.234,56`; variantes `display`/`inline`; sinal e cor opcionais; `aria-label` por extenso |
| `StatCard`                       | Rótulo + número grande + delta/legenda                                                                          |
| `BudgetBar`                      | Barra de progresso com marcador do "ritmo ideal" (% do mês decorrido); verde → âmbar (≥75%) → vermelho (>100%)  |
| `Card`, `Section`, `ListItem`    | Estrutura                                                                                                       |
| `Sheet`                          | Bottom sheet no mobile / modal lateral no desktop                                                               |
| `AmountInput`                    | Teclado numérico, digita da direita para a esquerda (centavos)                                                  |
| `CategoryChip`, `CategoryPicker` | Ícone + cor por categoria; picker em grade com busca e "Nova categoria"                                         |
| `ConfidenceBadge`                | Alta / Média / Baixa (nunca porcentagem crua para o usuário)                                                    |
| `InsightCard`                    | Mensagem do agente com ação ("Ver categoria", "Ajustar orçamento")                                              |
| `EmptyState`                     | Ilustração simples + ação principal; nunca dados de exemplo                                                     |
| `PendingIntegration`             | Selo/estado para funcionalidades ainda não disponíveis no dispositivo                                           |
| `BottomNav`, `SideNav`, `TopBar` | Navegação adaptativa                                                                                            |
| `Toast`, `Banner`                | Feedback e avisos (offline, nova versão)                                                                        |
| `ChatBubble`, `ChatComposer`     | Conversa com seu dinheiro, com chips de perguntas sugeridas                                                     |

## 5.3 Gráficos

Componentes SVG/HTML próprios em `apps/web/src/charts` (`LineChart`, `ColumnChart`, `BarRows`, `ChartCard`).

- **Paleta categórica fixa** (`--chart-1` azul, `--chart-2` laranja, `--chart-3` verde-água), validada para
  daltonismo e contraste nas superfícies clara e escura do app. Receitas/entradas usam `--chart-3`,
  despesas/saídas `--chart-2`, séries de gasto realizado `--chart-1`. Excesso de orçamento usa
  `--chart-critical`, sempre com ícone e texto.
- Linhas de 2 px; barras de até 24 px com ponta arredondada e base reta; 2 px de respiro entre barras;
  linha de referência (orçamento, previsto) tracejada de 1,5 px na cor de texto secundária, com nome e valor.
- Legenda quando há 2+ séries; rótulo direto só no último valor da série principal.
- Tooltip com cruz vertical (linhas) ou faixa inteira (colunas), também pelo teclado (setas).
- Todo gráfico tem **"Ver tabela"** com os mesmos números; estado vazio quando não há dados
  (nunca gráfico com zeros fingindo dado).
- Projeção sempre tracejada, realizado sempre sólido.

## 5.4 Padrões de layout

- Mobile: coluna única, `padding: var(--sp-4)`, alvo de toque ≥ 44 px, ação principal no polegar.
- Painel mobile: saldo disponível (display) → limite diário e projeção → indicadores → gráficos em coluna; o cartão "O que merece atenção" (até 3 insights) aparece no Início e no Painel do mês atual.
- Faixa de estado no topo (`SyncStatusBar`): sem conexão com a idade dos dados, envios pendentes ou
  recusados; some quando está tudo em dia.
- Sino de alertas fixo no canto superior direito no celular; cabeçalhos de página reservam `--bell-clear` (52 px) à direita.
- Desktop: grade 12 colunas; KPIs em linha; gráficos 2×N; lista + detalhe lado a lado.
- Respeitar `prefers-reduced-motion` e `prefers-color-scheme` (tema "automático" como opção).
- Tom de voz: segunda pessoa, direto, sem jargão, sem culpa ("Seu mercado está em 75%" e não "Você gastou demais").
