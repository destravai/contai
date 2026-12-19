/**
 * Política de privacidade — RASCUNHO, pendente de revisão jurídica.
 * Fonte única do texto exibido em /privacidade.
 */
export const POLICY_VERSION = '2026-12-rascunho-3';

export const POLICY_SECTIONS: { title: string; items: string[] }[] = [
  {
    title: 'O que coletamos',
    items: [
      'Dados de conta: nome, e-mail e senha (guardada pelo provedor de autenticação, nunca em texto puro).',
      'Dados que você informa: idade, composição familiar, receitas, despesas, orçamentos, lançamentos e metas de economia (valores que você registra como guardados).',
      'Dados técnicos mínimos para o app funcionar e ficar seguro (ex.: sessão de login).',
    ],
  },
  {
    title: 'O que não coletamos',
    items: [
      'Senha de banco, dados de cartão completos, número de conta ou CPF.',
      'Acesso ao seu internet banking. O ContAI não faz scraping de sites de bancos.',
      'Conversas, mensagens ou notificações de aplicativos que você não autorizou.',
    ],
  },
  {
    title: 'Como usamos',
    items: [
      'Exclusivamente para calcular e mostrar sua situação financeira, alertas e projeções.',
      'Não vendemos nem compartilhamos seus dados com terceiros para publicidade.',
      'Os cálculos financeiros são feitos por regras fixas e verificáveis, não por inteligência artificial.',
    ],
  },
  {
    title: 'Inteligência artificial',
    items: [
      'Os recursos de IA (o assistente "Converse com seu dinheiro" e a sugestão de categoria) só funcionam depois do seu consentimento, que pode ser desligado a qualquer momento.',
      'No assistente, o app envia à IA a sua pergunta e os fatos que o próprio app calculou para respondê-la: totais do mês, gastos por categoria e lançamentos encontrados (data, valor, estabelecimento, categoria e forma de pagamento). Não envia nome, e-mail, observações nem textos de notificações.',
      'Na sugestão de categoria, só vão o nome do estabelecimento e se é gasto ou entrada. A sugestão nunca é aplicada sem a sua confirmação.',
      'A IA é o Claude, da Anthropic, usado pela API comercial: pelos termos da Anthropic, esses dados não são usados para treinar modelos. O ContAI não guarda as conversas; guarda só a contagem diária de uso.',
      'A IA não calcula valores. Todo número citado vem dos cálculos do app e é conferido antes de aparecer; se não bater, a resposta não é mostrada.',
    ],
  },
  {
    title: 'Captura de notificações (Android)',
    items: [
      'Disponível apenas no aplicativo Android (em teste) e somente se você ativar.',
      'Você escolhe, um por um, quais aplicativos financeiros podem ser lidos. Nenhum vem ativado.',
      'O texto da notificação fica cifrado só no celular, por até 72 horas, para você revisar; ao servidor vão apenas os campos que você confirmar: tipo, valor, data e hora, estabelecimento, categoria e forma de pagamento.',
      'Você pode desligar cada aplicativo ou revogar tudo a qualquer momento; desligar apaga as capturas guardadas daquele app.',
    ],
  },
  {
    title: 'Segurança',
    items: [
      'Conexões criptografadas (HTTPS) e banco de dados criptografado em repouso, hospedado no Brasil (São Paulo).',
      'Cada conta só acessa os próprios dados: o isolamento é garantido no banco de dados.',
      'Registros técnicos não contêm valores, estabelecimentos ou textos de notificações.',
    ],
  },
  {
    title: 'Seus direitos (LGPD)',
    items: [
      'Você pode ver e corrigir seus dados a qualquer momento no próprio app.',
      'Exportação dos dados e exclusão completa da conta pelo app estão em desenvolvimento; até lá, solicite pelo canal de suporte.',
    ],
  },
];
