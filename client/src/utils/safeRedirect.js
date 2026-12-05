// Destino depois do login vindo da URL (`?redirect=`). Só caminho interno da loja:
// `//outro.host` ou `/\outro.host` o navegador lê como outro site, e o
// `navigate` lançava `SecurityError` depois do login já feito (P-M14).
export function safeRedirect(value) {
  if (typeof value !== 'string' || !value.startsWith('/')) return '/';
  if (value.startsWith('//') || value.startsWith('/\\')) return '/';
  return value;
}

// `?redirect=` para levar de volta à página atual, ou nada se ela for a home.
export function redirectQuery(path) {
  const target = safeRedirect(path);
  return target === '/' ? '' : `?redirect=${encodeURIComponent(target)}`;
}
