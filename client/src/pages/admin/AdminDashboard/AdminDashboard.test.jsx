import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import AdminDashboard from './AdminDashboard';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({ default: { get: vi.fn() } }));

const statValue = (label) => screen.getByText(label).closest('.stat-card').querySelector('.stat-value');

describe('AdminDashboard', () => {
  beforeEach(() => api.get.mockReset());

  it('busca os pedidos em /admin/orders e mostra os totais', async () => {
    api.get.mockImplementation(async (url) =>
      url === '/admin/stats'
        ? { data: { totalOrders: 3, revenue: 150.5, pending: 1, delivered: 1 } }
        : { data: { orders: [] } }
    );
    render(<AdminDashboard />);

    expect(await screen.findByText('3')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/admin/orders?limit=5');
  });

  // P-I18: com a API fora, zero pareceria dado real.
  it('falha na API mostra "—" nos cards, não zero', async () => {
    api.get.mockImplementation(async (url) => {
      if (url === '/admin/stats') throw new Error('500');
      return { data: { orders: [] } };
    });
    render(<AdminDashboard />);

    expect(await screen.findByText('Erro ao carregar dados.')).toBeInTheDocument();
    expect(statValue('Total de Pedidos')).toHaveTextContent('—');
    expect(statValue('Receita (aprovados)')).toHaveTextContent('—');
  });
});
