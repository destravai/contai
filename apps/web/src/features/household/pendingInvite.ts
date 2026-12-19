// Convite aberto antes do login: guardado só neste navegador, por até 1 dia, para retomar depois
// de entrar ou criar a conta. É apagado ao aceitar, recusar ou quando o convite não vale mais.
import type { InviteLink } from '@contai/crypto';

const KEY = 'contai:convite';
const TTL_MS = 24 * 60 * 60 * 1000;

export function savePendingInvite(link: InviteLink, now = Date.now()) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...link, at: now }));
  } catch {
    // armazenamento indisponível: o convite só vale nesta página
  }
}

export function readPendingInvite(now = Date.now()): InviteLink | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<InviteLink & { at: number }>;
    if (
      typeof v.token !== 'string' ||
      typeof v.secret !== 'string' ||
      typeof v.at !== 'number' ||
      now - v.at > TTL_MS
    ) {
      localStorage.removeItem(KEY);
      return null;
    }
    return { token: v.token, secret: v.secret };
  } catch {
    return null;
  }
}

export function clearPendingInvite() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // idem
  }
}
