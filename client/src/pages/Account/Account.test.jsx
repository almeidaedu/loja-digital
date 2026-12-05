import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Account from './Account';
import { authService } from '../../services/authService';
import { useAuthStore } from '../../store/authStore';

vi.mock('../../services/authService', () => ({
  authService: { changePassword: vi.fn() },
}));

function fillAndSubmit({ current = 'antiga', next = 'nova-senha', confirm = 'nova-senha' } = {}) {
  fireEvent.change(screen.getByLabelText('Senha atual'), { target: { value: current } });
  fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: next } });
  fireEvent.change(screen.getByLabelText('Confirmar nova senha'), { target: { value: confirm } });
  fireEvent.click(screen.getByRole('button', { name: 'SALVAR SENHA' }));
}

describe('Account: troca de senha (P-C2, P-M16)', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: { name: 'Ana', email: 'ana@teste.dev', role: 'user' }, isAuthenticated: true });
    authService.changePassword.mockReset();
    render(<MemoryRouter><Account /></MemoryRouter>);
  });

  it('chama o service e confirma', async () => {
    authService.changePassword.mockResolvedValue(undefined);
    fillAndSubmit();
    expect(await screen.findByText('Senha alterada com sucesso!')).toBeInTheDocument();
    expect(authService.changePassword).toHaveBeenCalledWith('antiga', 'nova-senha');
  });

  it('marca o campo que o servidor apontou', async () => {
    authService.changePassword.mockRejectedValue({
      response: { status: 422, data: { message: 'Senha atual incorreta.', field: 'currentPassword' } },
    });
    fillAndSubmit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Senha atual incorreta.');
    expect(screen.getByLabelText('Senha atual')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Nova senha')).toHaveAttribute('aria-invalid', 'false');
  });

  it('confirmação diferente marca o campo de confirmação, sem chamar o servidor', () => {
    fillAndSubmit({ confirm: 'outra-senha' });
    expect(screen.getByLabelText('Confirmar nova senha')).toHaveAttribute('aria-invalid', 'true');
    expect(authService.changePassword).not.toHaveBeenCalled();
  });
});
