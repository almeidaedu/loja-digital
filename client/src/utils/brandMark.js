// Monograma da marca: as iniciais das partes do logo sobre a cor de destaque.
// É o favicon da loja (opção aprovada em 2026-12-05) e as iniciais da sidebar
// colapsada do admin. Vem das configurações, então cada lojista tem o seu sem
// arquivo nenhum.

export function brandInitials(nameParts) {
  return nameParts
    .map((part) => part.trim().charAt(0))
    .join('')
    .toUpperCase();
}

const XML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const escapeXml = (text) => text.replace(/[&<>"']/g, (ch) => XML_ESCAPES[ch]);

export function monogramSvg(initials, { background, ink }) {
  // Duas letras pedem fonte menor para caber no quadrado de 32 com folga.
  const fontSize = initials.length > 1 ? 15 : 19;
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
    `<rect width="32" height="32" rx="7" fill="${background}"/>` +
    `<text x="16" y="21.5" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" ` +
    `font-weight="900" font-size="${fontSize}" letter-spacing="-1" fill="${ink}">${escapeXml(initials)}</text>` +
    '</svg>'
  );
}

// Cores dos tokens do tema, para o favicon acompanhar o `globals.css`.
// Fora do navegador (ou antes do CSS carregar) ficam os valores padrão.
export function readBrandColors(root = document.documentElement) {
  const css = getComputedStyle(root);
  return {
    background: css.getPropertyValue('--brand-accent').trim() || '#00FF87',
    ink: css.getPropertyValue('--ink-on-accent').trim() || '#000000',
  };
}

export function applyFavicon(svg, doc = document) {
  let link = doc.querySelector('link[rel="icon"]');
  if (!link) {
    link = doc.createElement('link');
    link.rel = 'icon';
    doc.head.appendChild(link);
  }
  link.type = 'image/svg+xml';
  link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
