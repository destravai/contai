# 1. Produto e navegação

## 1.1 Visão

O ContAI é um **agente financeiro pessoal e familiar**. Ele não é uma planilha: entende o contexto
financeiro do usuário (renda, compromissos fixos, orçamento por categoria), registra movimentações
(manuais, importadas ou capturadas de notificações autorizadas no Android), categoriza, calcula e
explica — com alertas e projeções baseados exclusivamente em dados reais.

Princípios:

1. **Números são determinísticos.** Todo valor exibido vem do motor de cálculo (`packages/finance-engine`),
   testado. A IA nunca calcula saldo, nunca inventa valor, data ou estabelecimento.
2. **Previsto ≠ realizado.** Despesa pendente não é despesa paga; receita prevista não é receita recebida.
3. **Consentimento granular.** Captura de notificações só para apps marcados individualmente pelo usuário.
4. **Sem dados fictícios.** Telas vazias mostram estado vazio e um caminho para começar, nunca exemplos que
   pareçam reais. Integrações não implementadas aparecem como "integração pendente".
5. **Simples primeiro.** Mobile-first, poucos números grandes, uma ação principal por tela.

## 1.2 Público

- Pessoa que quer controlar o próprio mês (renda única, poucos compromissos).
- Casal/família com 2+ fontes de renda e despesas compartilhadas (campo "pessoa responsável").

O MVP é **uma conta por domicílio** (um login). Multiusuário real (dois logins compartilhando o mesmo
domicílio) fica para depois; o modelo de dados já tem `household_id` para não exigir migração destrutiva.

## 1.3 O que funciona onde

| Funcionalidade                                         | PWA (qualquer navegador)                            | Android com módulo nativo      |
| ------------------------------------------------------ | --------------------------------------------------- | ------------------------------ |
| Login, onboarding, orçamento, receitas, despesas fixas | ✅                                                  | ✅ (mesma UI)                  |
| Lançamento manual, importação CSV/OFX                  | ✅                                                  | ✅                             |
| Dashboard, gráficos, alertas, fechamento, chat         | ✅                                                  | ✅                             |
| Funcionamento offline parcial                          | ✅ (Service Worker + IndexedDB)                     | ✅                             |
| Notificações push do ContAI                            | ✅ Android/desktop; iOS ≥ 16.4 só com PWA instalado | ✅                             |
| **Captura de notificações de outros apps**             | ❌ impossível no navegador                          | ✅ NotificationListenerService |
| Aplicativos conectados / histórico de capturas         | 👁 visualização e revogação                          | ✅ completo                    |

No iOS, desktop e navegadores sem o módulo nativo, a área "Aplicativos conectados" explica a limitação e
direciona para lançamento manual e importação.

## 1.4 Mapa de navegação

```
Splash
 └─ Login / Cadastro
     └─ Onboarding (conversacional, 6 passos)
         └─ Fotografia financeira inicial
             └─ App
                 ├─ Início (resumo do mês)         [tab]
                 ├─ Painel (indicadores + 8 gráficos, filtros) [tab]
                 ├─ Transações                     [tab]
                 │   ├─ Nova transação (sheet)
                 │   ├─ Detalhe / edição
                 │   ├─ Revisão de identificadas (fila de categorização)
                 │   └─ Importar (CSV/OFX)
                 ├─ (+) Lançar                     [tab central, ação rápida]
                 ├─ Orçamento                      [tab]
                 │   ├─ Orçamentos por categoria
                 │   ├─ Receitas
                 │   └─ Despesas fixas
                 ├─ Converse com seu dinheiro      [tab]
                 └─ Mais (menu)
                     ├─ Alertas
                     ├─ Fechamento mensal
                     ├─ Projeções
                     ├─ Central de sincronização
                     │   └─ Histórico de capturas
                     ├─ Aplicativos conectados
                     ├─ Privacidade e permissões
                     └─ Configurações (perfil, tema, limites de alerta, regras de categorização)
```

- **Implementado na Etapa 5:** Alertas em `/alertas` (sino fixo no topo no celular, item na barra lateral no
  desktop, com contador de não lidos) e Fechamento em `/fechamento?mes=AAAA-MM` (acesso pelo Início e pelo Painel
  de meses anteriores). Limites de alerta e notificações push ficam em Ajustes.
- **Implementado na Etapa 6:** Central de sincronização em `/sincronizacao` (acesso por Ajustes e pela faixa
  de estado no topo). A captura Android aparece ali como integração pendente.
- **Mobile (< 768 px):** barra inferior com 5 itens (Início, Transações, +, Orçamento, Conversa);
  "Mais" acessado pelo avatar no topo. Formulários em bottom sheets.
- **Tablet (768–1199 px):** rail lateral compacto (ícones + rótulo curto).
- **Desktop (≥ 1200 px):** menu lateral completo, dashboard em grade de 12 colunas, painéis de detalhe
  lado a lado (lista de transações + edição).

## 1.5 Telas (20) e dependências

| #   | Tela                                | Etapa | Depende de Android?                     |
| --- | ----------------------------------- | ----- | --------------------------------------- |
| 1   | Splash / apresentação               | 1     | não                                     |
| 2   | Login e cadastro                    | 1     | não                                     |
| 3   | Onboarding financeiro               | 2     | não                                     |
| 4   | Fotografia financeira               | 2     | não                                     |
| 5   | Dashboard                           | 4     | não                                     |
| 6   | Transações                          | 3     | não                                     |
| 7   | Categorização                       | 3     | não                                     |
| 8   | Orçamentos por categoria            | 2     | não                                     |
| 9   | Receitas                            | 2     | não                                     |
| 10  | Despesas fixas                      | 2     | não                                     |
| 11  | Conversa com agente                 | 8     | não                                     |
| 12  | Alertas                             | 5     | não                                     |
| 13  | Fechamento mensal                   | 5     | não                                     |
| 14  | Projeções                           | 5 / 9 | não                                     |
| 15  | Configurações                       | 1+    | não                                     |
| 16  | Privacidade e permissões            | 2 / 7 | parcial                                 |
| 17  | Aplicativos conectados              | 7     | sim (leitura no PWA)                    |
| 18  | Central de sincronização            | 6 / 7 | parcial                                 |
| 19  | Histórico de capturas               | 7     | sim                                     |
| 20  | Revisão de transações identificadas | 3 / 7 | não (fila serve também para importação) |
