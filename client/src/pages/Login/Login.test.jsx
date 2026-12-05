import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import Login from './Login';
import Register from '../Register/Register';
import { authService } from '../../services/authService';
import { useSettingsStore } from '../../store/settingsStore';
import { useCartStore } from '../../store/cartStore';
import { useAuthStore } from '../../store/authStore';

vi.mock('../../services/authService', () => ({
  authService: { login: vi.fn(), register: vi.fn() },
}));

const FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true };

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{`${pathname}${search}`}</p>;
}

function renderAt(entry) {
  return render(
    <MemoryRouter initialEntries={[entry]} future={FUTURE}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/cadastro" element={<Register />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );
}

async function login() {
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@teste.dev' } });
  fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'segredo' } });
  fireEvent.click(screen.getByRole('button', { name: 'ENTRAR' }));
  return screen.findByTestId('where');
}

describe('Login e cadastro: para onde o usuário volta', () => {
  beforeEach(() => {
    useSettingsStore.setState({ settings: { brand: { nameParts: ['LOJA', 'TESTE'] } }, status: 'ready' });
    useCartStore.setState({ fetchCart: vi.fn().mockResolvedValue(true) });
    useAuthStore.setState({ user: null, isAuthenticated: false, isLoading: false });
    authService.login.mockResolvedValue({ user: { id: 'u1', name: 'Ana' } });
    authService.register.mockResolvedValue({ user: { id: 'u1', name: 'Ana' } });
  });

  it('volta para o redirect depois do login', async () => {
    renderAt('/login?redirect=%2Fprodutos%2Fcamisa');
    expect(await login()).toHaveTextContent('/produtos/camisa');
  });

  it('P-M14: //outro.host é ignorado e vai para a home', async () => {
    renderAt('/login?redirect=%2F%2Fevil.example');
    expect(await login()).toHaveTextContent(/^\/$/);
    expect(screen.queryByText('E-mail ou senha incorretos.')).not.toBeInTheDocument();
  });

  it('P-I10: o redirect segue do login para o cadastro e volta ao checkout', async () => {
    renderAt('/login?redirect=%2Fcheckout');
    fireEvent.click(screen.getByRole('link', { name: 'Criar conta grátis' }));

    fireEvent.change(await screen.findByLabelText('Nome completo'), { target: { value: 'Ana' } });
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@teste.dev' } });
    fireEvent.change(screen.getByLabelText('Senha', { exact: true }), { target: { value: 'segredo' } });
    fireEvent.change(screen.getByLabelText('Confirmar senha'), { target: { value: 'segredo' } });
    fireEvent.click(screen.getByRole('button', { name: 'CRIAR CONTA' }));

    expect(await screen.findByTestId('where')).toHaveTextContent('/checkout');
  });

  it('o link "Entrar" do cadastro também leva o redirect', () => {
    renderAt('/cadastro?redirect=%2Fcheckout');
    expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login?redirect=%2Fcheckout');
  });
});
