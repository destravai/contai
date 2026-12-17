# ContAI — Agente Financeiro Pessoal Inteligente

PWA de gestão financeira pessoal e familiar com inteligência artificial: receitas, despesas fixas,
orçamento variável, categorização inteligente, alertas, fechamento mensal e conversa com o agente.
Captura autorizada de notificações financeiras via módulo nativo Android mínimo (Capacitor + Kotlin).

> Estado atual: **fase de planejamento**. Nenhum código de produto foi escrito ainda.

## Documentação

| # | Documento | Conteúdo |
|---|-----------|----------|
| 1 | [Produto e navegação](docs/01-produto-e-navegacao.md) | Visão, personas, escopo PWA × Android, mapa de telas |
| 2 | [Arquitetura técnica](docs/02-arquitetura.md) | Camadas, stack, estrutura de pastas, PWA/offline, IA |
| 3 | [Banco de dados](docs/03-banco-de-dados.md) | Modelo relacional, RLS, índices, retenção |
| 4 | [Regras de negócio](docs/04-regras-de-negocio.md) | Fórmulas determinísticas, saldos, deduplicação, categorização, alertas |
| 5 | [Design system](docs/05-design-system.md) | Tokens, tipografia, componentes, padrões de layout |
| 6 | [Integração Android](docs/06-integracao-android.md) | Capacitor, NotificationListenerService, parsing, sincronização |
| 7 | [Privacidade, consentimento e riscos](docs/07-privacidade-seguranca-riscos.md) | LGPD, consentimento, ameaças, limitações |
| 8 | [Backlog por etapas](docs/08-backlog.md) | Fases do MVP e critérios de aceite |

## Convenções

- Idioma da interface: pt-BR. Moeda: R$ (`Intl.NumberFormat('pt-BR', { currency: 'BRL' })`).
- Datas exibidas em DD/MM/AAAA; fuso `America/Sao_Paulo`.
- Valores monetários sempre em **centavos inteiros** (`bigint` no banco, `number` inteiro no TS). Nunca `float`.
- Cálculos financeiros são determinísticos e testados; a IA só interpreta resultados.
