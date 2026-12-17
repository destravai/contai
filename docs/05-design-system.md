# 5. Design system

Direção: **calmo, preciso, premium.** Fundo claro levemente quente, números grandes em fonte tabular,
uma cor de marca profunda (verde-petróleo) que transmite segurança, e cores semânticas usadas só quando
significam algo (estouro, atenção, ok). Nada de grade de planilha: listas espaçadas, cards com raio generoso.

## 5.1 Tokens (CSS custom properties)

```css
:root {
  /* Marca */
  --c-brand-900: #0B3B3C;  --c-brand-700: #0F5C5D;  --c-brand-500: #168A8B;
  --c-brand-100: #DDF1EF;  --c-accent: #E8B04A;            /* destaque pontual (metas) */

  /* Superfícies (claro) */
  --c-bg: #F6F5F1;  --c-surface: #FFFFFF;  --c-surface-2: #EFEDE7;
  --c-border: #E2DFD6;  --c-text: #1B1F1E;  --c-text-2: #5C6360;  --c-text-3: #8A918D;

  /* Semânticas */
  --c-positive: #1E8A5A;  --c-warning: #C98A12;  --c-negative: #C8463D;  --c-info: #2F6FB3;

  /* Tipografia */
  --font-sans: "Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-num: "Inter", system-ui;  /* font-variant-numeric: tabular-nums */
  --fs-display: clamp(2rem, 6vw, 2.75rem);  /* saldo principal */
  --fs-h1: 1.5rem; --fs-h2: 1.125rem; --fs-body: 1rem; --fs-small: .875rem; --fs-micro: .75rem;

  /* Espaço, raio, sombra */
  --sp-1: 4px; --sp-2: 8px; --sp-3: 12px; --sp-4: 16px; --sp-5: 24px; --sp-6: 32px; --sp-7: 48px;
  --r-sm: 8px; --r-md: 14px; --r-lg: 20px; --r-pill: 999px;
  --shadow-1: 0 1px 2px rgb(11 59 60 / .06), 0 2px 8px rgb(11 59 60 / .05);
  --shadow-2: 0 8px 28px rgb(11 59 60 / .12);

  /* Movimento */
  --ease: cubic-bezier(.2,.8,.2,1); --dur-1: 120ms; --dur-2: 220ms;
}
[data-theme="dark"] {
  --c-bg: #0E1413; --c-surface: #151D1C; --c-surface-2: #1C2625; --c-border: #263230;
  --c-text: #EEF2F0; --c-text-2: #A6B0AC; --c-text-3: #74807B;
  --c-brand-500: #3FB6B3; --c-brand-100: #123536;
}
```

Contraste: todo texto ≥ 4,5:1 (AA); cores semânticas nunca são o único sinal (sempre ícone/texto).

## 5.2 Componentes base

| Componente | Uso |
|---|---|
| `Money` | Formata centavos → `R$ 1.234,56`; variantes `display`/`inline`; sinal e cor opcionais; `aria-label` por extenso |
| `StatCard` | Rótulo + número grande + delta/legenda |
| `BudgetBar` | Barra de progresso com marcador do "ritmo ideal" (% do mês decorrido); verde → âmbar (≥75%) → vermelho (>100%) |
| `Card`, `Section`, `ListItem` | Estrutura |
| `Sheet` | Bottom sheet no mobile / modal lateral no desktop |
| `AmountInput` | Teclado numérico, digita da direita para a esquerda (centavos) |
| `CategoryChip`, `CategoryPicker` | Ícone + cor por categoria; picker em grade com busca e "Nova categoria" |
| `ConfidenceBadge` | Alta / Média / Baixa (nunca porcentagem crua para o usuário) |
| `InsightCard` | Mensagem do agente com ação ("Ver categoria", "Ajustar orçamento") |
| `EmptyState` | Ilustração simples + ação principal; nunca dados de exemplo |
| `PendingIntegration` | Selo/estado para funcionalidades ainda não disponíveis no dispositivo |
| `BottomNav`, `SideNav`, `TopBar` | Navegação adaptativa |
| `Toast`, `Banner` | Feedback e avisos (offline, nova versão) |
| `ChatBubble`, `ChatComposer` | Conversa com seu dinheiro, com chips de perguntas sugeridas |

## 5.3 Gráficos

Recharts, com paleta derivada dos tokens; legendas diretas no gráfico quando possível; tooltip com valor
formatado em R$ e data DD/MM; estado vazio quando não há dados (nunca gráfico com zeros fingindo dado).
Planejado sempre tracejado, realizado sempre sólido.

## 5.4 Padrões de layout

- Mobile: coluna única, `padding: var(--sp-4)`, alvo de toque ≥ 44 px, ação principal no polegar.
- Dashboard mobile: saldo disponível (display) → limite diário → 3 insights → orçamento por categoria → gráficos em carrossel vertical.
- Desktop: grade 12 colunas; KPIs em linha; gráficos 2×N; lista + detalhe lado a lado.
- Respeitar `prefers-reduced-motion` e `prefers-color-scheme` (tema "automático" como opção).
- Tom de voz: segunda pessoa, direto, sem jargão, sem culpa ("Seu mercado está em 75%" e não "Você gastou demais").
