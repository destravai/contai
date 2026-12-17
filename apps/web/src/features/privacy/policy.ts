/**
 * Política de privacidade — RASCUNHO, pendente de revisão jurídica.
 * Fonte única do texto exibido em /privacidade.
 */
export const POLICY_VERSION = '2026-12-rascunho-1';

export const POLICY_SECTIONS: { title: string; items: string[] }[] = [
  {
    title: 'O que coletamos',
    items: [
      'Dados de conta: nome, e-mail e senha (guardada pelo provedor de autenticação, nunca em texto puro).',
      'Dados que você informa: idade, composição familiar, receitas, despesas, orçamentos e lançamentos.',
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
      'Quando os recursos de IA forem ativados, só serão enviados dados estruturados e resumidos (por exemplo, totais por categoria), nunca o texto completo de notificações ou seus dados de identificação.',
      'O uso de IA terá consentimento próprio e poderá ser desligado.',
    ],
  },
  {
    title: 'Captura de notificações (Android)',
    items: [
      'Funcionalidade futura, disponível apenas no aplicativo Android e somente se você ativar.',
      'Você escolherá, um por um, quais aplicativos financeiros podem ser lidos. Nenhum vem ativado.',
      'O texto da notificação é interpretado no próprio celular; ao servidor vão apenas valor, estabelecimento, data e tipo.',
      'Você poderá desativar a qualquer momento e apagar os dados coletados de cada origem.',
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
