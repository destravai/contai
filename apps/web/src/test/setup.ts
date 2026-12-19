import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

afterEach(() => cleanup());

// jsdom não implementa <dialog>.showModal/close.
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}

// O aceite dos termos tem testes próprios (privacy/terms.test.tsx). Nos demais, a pessoa já aceitou
// a versão atual, para as telas não pararem na tela de aceite.
vi.mock('../features/privacy/acceptance', async () => {
  const { POLICY_VERSION } = await import('../features/privacy/policy');
  return {
    termsKey: ['terms', 'accepted'],
    useTermsAcceptance: () => ({
      data: POLICY_VERSION,
      isPending: false,
      isError: false,
      isSuccess: true,
    }),
    useAcceptTerms: () => ({
      mutate: () => {},
      isPending: false,
      isError: false,
      isIdle: true,
    }),
  };
});
