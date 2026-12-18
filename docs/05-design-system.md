# 5. Design system

Direção: **calmo, preciso, premium.** Fundo claro levemente quente, números grandes em fonte tabular,
uma cor de marca profunda (verde-petróleo) que transmite segurança, e cores semânticas usadas só quando
significam algo (estouro, atenção, ok). Nada de grade de planilha: listas espaçadas, cards com raio generoso.

## 5.1 Tokens (CSS custom properties)

```css
:root {
  /* Marca */
  --c-brand-900: #0b3b3c;
  --c-brand-700: #0f5c5d;
  --c-brand-500: #168a8b;
  --c-brand-100: #ddf1ef;
  --c-accent: #e8b04a; /* destaque pontual (metas) */

  /* Superfícies (claro) */
  --c-bg: #f6f5f1;
  --c-surface: #ffffff;
  --c-surface-2: #efede7;
  --c-border: #e2dfd6;
  --c-text: #1b1f1e;
  --c-text-2: #5c6360;
  --c-text-3: #8a918d;

  /* Semânticas */
  --c-positive: #1e8a5a;
  --c-warning: #c98a12;
  --c-negative: #c8463d;
  --c-info: #2f6fb3;

  /* Tipografia */
  --font-sans: 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  --font-num: 'Inter', system-ui; /* font-variant-numeric: tabular-nums */
  --fs-display: clamp(2rem, 6vw, 2.75rem); /* saldo principal */
  --fs-h1: 1.5rem;
  --fs-h2: 1.125rem;
  --fs-body: 1rem;
  --fs-small: 0.875rem;
  --fs-micro: 0.75rem;

  /* Espaço, raio, sombra */
  --sp-1: 4px;
  --sp-2: 8px;
  --sp-3: 12px;
  --sp-4: 16px;
  --sp-5: 24px;
  --sp-6: 32px;
  --sp-7: 48px;
  --r-sm: 8px;
  --r-md: 14px;
  --r-lg: 20px;
  --r-pill: 999px;
  --shadow-1: 0 1px 2px rgb(11 59 60 / 0.06), 0 2px 8px rgb(11 59 60 / 0.05);
  --shadow-2: 0 8px 28px rgb(11 59 60 / 0.12);

  /* Movimento */
  --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
  --dur-1: 120ms;
  --dur-2: 220ms;
}
[data-theme='dark'] {
  --c-bg: #0e1413;
  --c-surface: #151d1c;
  --c-surface-2: #1c2625;
  --c-border: #263230;
  --c-text: #eef2f0;
  --c-text-2: #a6b0ac;
  --c-text-3: #74807b;
  --c-brand-500: #3fb6b3;
  --c-brand-100: #123536;
}
```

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
