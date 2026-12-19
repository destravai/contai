# 9. Roteiro de testes antes de convidar pessoas

Testes automáticos cobrem regras, banco e telas com dados simulados. Este roteiro cobre o que só se confere
com o app publicado, contas reais e aparelhos reais. Use duas contas de teste (A e B), de preferência em dois
aparelhos, e marque cada item.

## 9.1 Publicação

- [ ] O site abre pelo endereço definitivo em HTTPS, e `http://` redireciona para `https://`.
- [ ] Os cabeçalhos de segurança estão no ar. Rode `node scripts/smoke/smoke.mjs` com `BASE_URL` apontando
      para o site (§9.8).
- [ ] O app instala na tela de início (Android/Chrome e iPhone/Safari) e abre em tela cheia.
- [ ] Publicar uma versão nova mostra o aviso de atualização no app aberto.

## 9.2 Cadastro e acesso

- [ ] Sem marcar o aceite dos Termos e da Política, a conta não é criada.
- [ ] O e-mail de confirmação chega em pt-BR, com o remetente certo e sem cair no spam, e o link abre o app
      já logado.
- [ ] No primeiro acesso não aparece a tela de aceite, porque o aceite do cadastro já vale.
- [ ] "Esqueci minha senha": o e-mail chega, o link abre `/redefinir-senha` e a nova senha funciona.
- [ ] Ao mudar `POLICY_VERSION` e publicar, quem já tem conta vê "Os termos mudaram" e só entra depois de
      aceitar.

## 9.3 Uso diário (conta A)

- [ ] Configuração inicial completa e Fotografia do mês coerente com o que foi informado.
- [ ] Lançamento manual, importação de um extrato real (CSV/OFX), revisão de duplicados e de categorias.
- [ ] O painel e os alertas batem com uma conta feita à mão para o mês.
- [ ] Notificação push: ativar, receber o aviso do dia seguinte e conferir que o texto é discreto.

## 9.4 Sem internet

- [ ] Em modo avião, o app abre com os dados do último acesso, inclusive as telas carregadas sob demanda
      (Metas, Importar, Assistente).
- [ ] Um lançamento criado offline aparece na Central de sincronização e sobe quando a conexão volta.

## 9.5 Domicílio compartilhado (A e B)

- [ ] A gera o convite. B abre o link deslogado, cria a conta e entra no domicílio de A.
- [ ] A liga a proteção das observações. B desbloqueia com a própria frase pelo convite e lê uma observação
      escrita por A.
- [ ] A torna B dona, B remove A e A começa um domicílio novo e vazio.

## 9.6 Direitos do titular

- [ ] Exportar JSON e CSV: o CSV abre no Excel e no Google Planilhas com acentos, datas e valores corretos.
- [ ] Apagar dados da captura de um app (se houver aparelho Android registrado).
- [ ] Excluir a conta B, que estava num domicílio compartilhado: os dados continuam para A, sem o nome de B.
- [ ] Excluir uma conta sozinha: no painel do Supabase, nada dela sobra em `households` nem em `auth.users`.

## 9.7 Operação

- [ ] `GET` nas funções `agent` e `daily-check` responde `{"ok":true}`, e o monitor de disponibilidade mostra
      as duas no ar.
- [ ] Forçar um erro no app: aparece "Algo deu errado", e em `client_errors` surge uma linha sem números,
      e-mails ou textos digitados.
- [ ] A verificação diária rodou: há um registro novo em `cron.job_run_details`.

## 9.8 Teste de fumaça automático

`scripts/smoke/smoke.mjs` usa o Chromium do Playwright. Ele confere os cabeçalhos de segurança, as páginas
públicas, o `robots.txt` e a ausência de erros e bloqueios de CSP no console. Com uma conta de teste
dedicada (nunca uma conta com dados reais), também entra no app e abre as telas principais:

```bash
BASE_URL=https://seu-site.netlify.app node scripts/smoke/smoke.mjs
# com login (a senha fica só na variável de ambiente local):
BASE_URL=... SMOKE_EMAIL=teste@... SMOKE_PASSWORD=... node scripts/smoke/smoke.mjs
```
