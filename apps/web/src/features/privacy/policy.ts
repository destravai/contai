/**
 * Política de privacidade — RASCUNHO, pendente de revisão jurídica.
 * Fonte única do texto exibido em /privacidade e /politica. A versão vale também para os Termos de
 * uso (terms.ts): mudar qualquer um dos textos exige trocar a versão, e o app pede um novo aceite.
 */
export const POLICY_VERSION = '2026-12-rascunho-6';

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
    title: 'Domicílio compartilhado',
    items: [
      'Quem é dono do domicílio pode convidar outras pessoas por um link de uso único, válido por 7 dias. Quem aceita passa a ver e editar os mesmos lançamentos, planejamento e metas.',
      'Cada conta participa de um domicílio só. Aceitar um convite apaga o domicílio anterior da pessoa, se ela era a única nele, depois de uma confirmação.',
      'Quem sai ou é removido deixa de ver os dados do domicílio, que continuam com as outras pessoas, e começa um domicílio novo e vazio.',
    ],
  },
  {
    title: 'Observações protegidas',
    items: [
      'Com a proteção ligada, as observações dos lançamentos são cifradas no seu aparelho antes de serem enviadas. O ContAI guarda só o texto cifrado e não consegue lê-lo.',
      'Cada pessoa desbloqueia com a própria frase de segurança, que nunca sai do aparelho. Se todas as pessoas do domicílio esquecerem a frase, as observações protegidas não podem ser recuperadas.',
      'Valores, datas, estabelecimentos e categorias não são cifrados dessa forma, porque o app precisa deles para calcular o painel e os alertas.',
    ],
  },
  {
    title: 'Segurança',
    items: [
      'Conexões criptografadas (HTTPS) e banco de dados criptografado em repouso, hospedado no Brasil (São Paulo).',
      'Cada conta só acessa os dados do próprio domicílio: o isolamento é garantido no banco de dados.',
      'Registros técnicos não contêm valores, estabelecimentos ou textos de notificações.',
      'Quando o app encontra um erro, registra no nosso próprio banco de dados o tipo do erro, a tela, a versão do app e o navegador. Antes de sair do aparelho, a mensagem perde números, e-mails e trechos digitados. Esses registros não vão para empresas de monitoramento e são apagados depois de 30 dias.',
    ],
  },
  {
    title: 'Seus direitos (LGPD)',
    items: [
      'Você pode ver e corrigir seus dados a qualquer momento no próprio app.',
      'Exportar: em Privacidade › Seus dados, baixe tudo o que o domicílio guarda (JSON) ou só os lançamentos em planilha (CSV). O arquivo é gerado no seu aparelho.',
      'Apagar por origem: em Captura de notificações, apague as capturas de um app (ou de todos) e os lançamentos criados a partir delas.',
      'Excluir a conta: em Privacidade › Seus dados. Seus dados pessoais são apagados na hora; se você estava só no domicílio, os dados financeiros dele também. Num domicílio compartilhado, os dados continuam com as outras pessoas, sem o seu nome nos lançamentos.',
      'Cópias de segurança do provedor do banco de dados podem guardar dados excluídos por até alguns dias, até serem substituídas.',
    ],
  },
];
