/** Maiúsculas sem acento e espaços simples (para comparar cabeçalhos). */
export function foldTextLite(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}
