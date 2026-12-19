/** Recarrega o app em outra rota, descartando o estado em memória. Isolado para os testes. */
export function hardNavigate(url: string): void {
  window.location.assign(url);
}
