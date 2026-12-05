import { describe, it, expect, afterEach } from 'vitest';
import { brandInitials, monogramSvg, applyFavicon } from './brandMark';

describe('brandInitials', () => {
  it('pega a primeira letra de cada parte, em maiúscula', () => {
    expect(brandInitials(['campo', 'Cheio'])).toBe('CC');
  });

  it('ignora espaço nas pontas e parte vazia', () => {
    expect(brandInitials(['  Loja', ''])).toBe('L');
  });
});

describe('monogramSvg', () => {
  it('escapa caracteres de XML nas iniciais', () => {
    expect(monogramSvg('A&', { background: '#000', ink: '#fff' })).toContain('>A&amp;</text>');
  });

  it('usa as cores recebidas', () => {
    const svg = monogramSvg('CC', { background: '#123456', ink: '#abcdef' });
    expect(svg).toContain('fill="#123456"');
    expect(svg).toContain('fill="#abcdef"');
  });
});

describe('applyFavicon', () => {
  afterEach(() => document.head.querySelectorAll('link[rel="icon"]').forEach((l) => l.remove()));

  it('troca o href do link existente por um data URI do SVG', () => {
    const link = document.createElement('link');
    link.rel = 'icon';
    link.href = '/favicon.svg';
    document.head.appendChild(link);

    applyFavicon('<svg/>');

    expect(document.head.querySelectorAll('link[rel="icon"]')).toHaveLength(1);
    expect(link.href).toBe('data:image/svg+xml,%3Csvg%2F%3E');
  });

  it('cria o link quando o index.html não tem', () => {
    applyFavicon('<svg/>');
    expect(document.head.querySelector('link[rel="icon"]').type).toBe('image/svg+xml');
  });
});
