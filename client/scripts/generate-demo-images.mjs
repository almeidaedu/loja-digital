// Gera as ilustrações de camisa que o seed usa como imagem de demonstração
// (opção A, aprovada em 2026-12-05). São do template, não de um cliente: o
// lojista troca pelas fotos dele no painel.
//
//   node scripts/generate-demo-images.mjs
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'images', 'demo');
const SHIRT = 'M40 8 L24 14 L6 30 L18 46 L28 39 L28 94 L92 94 L92 39 L102 46 L114 30 L96 14 L80 8 Q60 22 40 8 Z';

const variants = {
  'lisa-verde':       { bg: '#12241B', base: '#00C46A', collar: '#0A0A0A', seams: '#00A85A' },
  'lisa-branca':      { bg: '#1E1E1E', base: '#F2F2F2', collar: '#1A1A1A', seams: '#D6D6D6' },
  'listras-azul':     { bg: '#15202B', base: '#3D8BFF', collar: '#0A0A0A', pattern: '<rect x="38" y="0" width="8" height="100"/><rect x="56" y="0" width="8" height="100"/><rect x="74" y="0" width="8" height="100"/>', patternFill: '#E8F1FF' },
  'listras-preto':    { bg: '#1C1C1C', base: '#F2F2F2', collar: '#0A0A0A', pattern: '<rect x="30" y="0" width="10" height="100"/><rect x="50" y="0" width="10" height="100"/><rect x="70" y="0" width="10" height="100"/><rect x="90" y="0" width="10" height="100"/>', patternFill: '#141414' },
  'faixa-laranja':    { bg: '#2A1A12', base: '#FF8A3D', collar: '#1A1A1A', pattern: '<rect x="0" y="48" width="120" height="12"/>', patternFill: '#1A1A1A' },
  'aros-vermelho':    { bg: '#2A1214', base: '#E5383B', collar: '#F2F2F2', pattern: '<rect x="0" y="34" width="120" height="9"/><rect x="0" y="52" width="120" height="9"/><rect x="0" y="70" width="120" height="9"/>', patternFill: '#F2F2F2' },
  'bicolor-amarelo':  { bg: '#22220F', base: '#FFD60A', collar: '#0A0A0A', pattern: '<rect x="60" y="0" width="60" height="100"/>', patternFill: '#00A85A' },
  'diagonal-vermelho':{ bg: '#1E1E1E', base: '#F2F2F2', collar: '#1A1A1A', pattern: '<path d="M10 20 L30 20 L110 100 L90 100 Z"/>', patternFill: '#E5383B' },
  'retro-marinho':    { bg: '#111827', base: '#1F3A6E', collar: '#F2F2F2', polo: true },
};

for (const [name, v] of Object.entries(variants)) {
  const clipId = `c-${name}`;
  const pattern = v.pattern
    ? `<g clip-path="url(#${clipId})" fill="${v.patternFill}">${v.pattern}</g>`
    : '';
  const seams = v.seams
    ? `<path d="M28 39 L28 94 M92 39 L92 94" stroke="${v.seams}" stroke-width="2"/>`
    : '';
  const collar = v.polo
    ? `<path d="M40 8 L60 30 L80 8" fill="none" stroke="${v.collar}" stroke-width="5" stroke-linejoin="round"/><path d="M60 30 L60 44" stroke="${v.collar}" stroke-width="2.5"/>`
    : `<path d="M40 8 Q60 22 80 8" fill="none" stroke="${v.collar}" stroke-width="3" stroke-linecap="round"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" role="img" aria-label="Ilustração de camisa">
<rect width="120" height="120" fill="${v.bg}"/>
<g transform="translate(18 24) scale(0.7)">
<defs><clipPath id="${clipId}"><path d="${SHIRT}"/></clipPath></defs>
<path d="${SHIRT}" fill="${v.base}"/>
${pattern}${seams}${collar}
</g>
</svg>
`;
  writeFileSync(path.join(outDir, `camisa-${name}.svg`), svg);
}
console.log(Object.keys(variants).length, 'arquivos');
