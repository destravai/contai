import { describe, expect, it } from 'vitest';
import { authErrorMessage, validateEmail, validatePassword } from './auth-errors';

describe('authErrorMessage', () => {
  it('traduz códigos conhecidos', () => {
    expect(authErrorMessage({ code: 'invalid_credentials' })).toBe('E-mail ou senha incorretos.');
  });
  it('identifica falha de rede', () => {
    expect(authErrorMessage(new TypeError('Failed to fetch'))).toMatch(/Sem conexão/);
  });
  it('não vaza mensagem desconhecida', () => {
    expect(authErrorMessage({ message: 'internal: db timeout at node 3' })).toBe(
      'Não foi possível concluir agora. Tente novamente.',
    );
  });
});

describe('validações', () => {
  it('senha', () => {
    expect(validatePassword('curta1')).not.toBeNull();
    expect(validatePassword('somenteletras')).not.toBeNull();
    expect(validatePassword('senhaforte1')).toBeNull();
  });
  it('e-mail', () => {
    expect(validateEmail('ana@exemplo.com')).toBeNull();
    expect(validateEmail('ana@')).not.toBeNull();
  });
});
