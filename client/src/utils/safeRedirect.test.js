import { describe, it, expect } from 'vitest';
import { safeRedirect, redirectQuery } from './safeRedirect';

describe('safeRedirect (P-M14)', () => {
  it.each([
    ['/checkout', '/checkout'],
    ['/produtos?category=x', '/produtos?category=x'],
    ['//evil.example', '/'],
    ['/\\evil.example', '/'],
    ['https://evil.example', '/'],
    ['javascript:alert(1)', '/'],
    ['', '/'],
    [null, '/'],
  ])('%s → %s', (value, expected) => {
    expect(safeRedirect(value)).toBe(expected);
  });

  it('redirectQuery codifica o destino e omite a home', () => {
    expect(redirectQuery('/produtos/camisa?x=1')).toBe('?redirect=%2Fprodutos%2Fcamisa%3Fx%3D1');
    expect(redirectQuery('/')).toBe('');
    expect(redirectQuery('//evil')).toBe('');
  });
});
