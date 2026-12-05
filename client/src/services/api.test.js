import { describe, it, expect, beforeEach } from 'vitest';
import { AxiosError } from 'axios';
import api from './api';
import { useAuthStore } from '../store/authStore';
import { useCartStore } from '../store/cartStore';
import { useUiStore } from '../store/uiStore';

// Toda requisição "volta" com o status pedido, sem rede.
function respondWith(status) {
  api.defaults.adapter = (config) =>
    Promise.reject(
      new AxiosError('falhou', String(status), config, null, { status, data: { message: 'x' }, headers: {}, config })
    );
}

describe('api: sessão expirada (K-I1)', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: { id: 'u1', name: 'Ana' }, isAuthenticated: true, isLoading: false });
    useCartStore.setState({ items: [{ id: 1 }] });
    useUiStore.setState({ toasts: [] });
  });

  it('401 em /cart limpa a sessão e o carrinho e avisa uma vez', async () => {
    respondWith(401);
    await Promise.allSettled([api.get('/cart'), api.post('/orders', {})]);

    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useCartStore.getState().items).toEqual([]);
    const toasts = useUiStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0].message).toMatch(/Sessão expirada/);
  });

  it('marca o erro para quem chamou não repetir o aviso', async () => {
    respondWith(401);
    const err = await api.get('/cart').catch((e) => e);
    expect(err.sessionExpired).toBe(true);
  });

  it('401 do login (senha errada) não mexe na sessão', async () => {
    useAuthStore.setState({ user: null, isAuthenticated: false });
    respondWith(401);
    await api.post('/auth/login', {}).catch(() => {});
    expect(useUiStore.getState().toasts).toHaveLength(0);
  });

  it('500 não encerra a sessão', async () => {
    respondWith(500);
    await api.get('/cart').catch(() => {});
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useCartStore.getState().items).toHaveLength(1);
  });
});
