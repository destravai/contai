// Aplica o tema salvo antes da renderização para evitar piscar. Arquivo próprio (não inline) para a
// CSP não precisar de 'unsafe-inline'.
try {
  var t = localStorage.getItem('contai.theme') || 'system';
  var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
} catch {
  // Sem localStorage (modo privado restrito): fica o tema claro.
}
