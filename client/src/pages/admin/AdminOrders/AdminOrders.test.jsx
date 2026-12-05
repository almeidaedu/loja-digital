import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import AdminOrders from './AdminOrders';
import api from '../../../services/api';
import { useUiStore } from '../../../store/uiStore';

vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), put: vi.fn() } }));

const order = (over) => ({
  id: 'abcdef12-0000-4000-8000-000000000000',
  customerName: 'Maria',
  totalAmount: '100.00',
  status: 'approved',
  nextStatuses: ['shipped', 'refunded'],
  createdAt: '2026-12-05T12:00:00Z',
  ...over,
});

const select = () => screen.getByRole('combobox', { name: /Mudar status do pedido #ABCDEF12/ });

describe('AdminOrders', () => {
  beforeEach(() => {
    api.put.mockReset();
    useUiStore.setState({ toasts: [] });
  });

  it('o select oferece o status atual e só os próximos que o servidor permite', async () => {
    api.get.mockResolvedValue({ data: { orders: [order()] } });
    render(<AdminOrders />);
    await screen.findByText('Maria');

    const options = within(select()).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['Pagamento aprovado', 'Enviado', 'Estornado']);
  });

  it('pedido sem próximos status fica com o select desabilitado', async () => {
    api.get.mockResolvedValue({ data: { orders: [order({ status: 'refunded', nextStatuses: [] })] } });
    render(<AdminOrders />);
    await screen.findByText('Maria');
    expect(select()).toBeDisabled();
  });

  it('usa o pedido devolvido pelo servidor (com as novas opções)', async () => {
    api.get.mockResolvedValue({ data: { orders: [order()] } });
    api.put.mockResolvedValue({ data: { order: order({ status: 'shipped', nextStatuses: ['delivered', 'refunded'] }) } });
    render(<AdminOrders />);
    await screen.findByText('Maria');

    fireEvent.change(select(), { target: { value: 'shipped' } });

    await waitFor(() => expect(select()).toHaveValue('shipped'));
    const options = within(select()).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['Enviado', 'Entregue', 'Estornado']);
  });

  it('transição recusada (409) vira aviso com a mensagem do servidor', async () => {
    api.get.mockResolvedValue({ data: { orders: [order()] } });
    api.put.mockRejectedValue({ response: { status: 409, data: { message: 'O pedido mudou enquanto você editava.' } } });
    render(<AdminOrders />);
    await screen.findByText('Maria');

    fireEvent.change(select(), { target: { value: 'shipped' } });

    await waitFor(() =>
      expect(useUiStore.getState().toasts.map((t) => t.message)).toContain('O pedido mudou enquanto você editava.')
    );
    expect(select()).toHaveValue('approved');
  });
});
