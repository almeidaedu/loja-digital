import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AdminProducts from './AdminProducts';
import api from '../../../services/api';
import { categoryService } from '../../../services/categoryService';
import { uploadService } from '../../../services/uploadService';

vi.mock('../../../services/api', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
vi.mock('../../../services/categoryService', () => ({
  categoryService: { getAll: vi.fn() },
}));
vi.mock('../../../services/uploadService', async (importOriginal) => ({
  ...(await importOriginal()),
  uploadService: { uploadProductImage: vi.fn() },
}));

const PRODUCT = {
  id: 7,
  name: 'Camisa Lisa',
  categoryId: 1,
  categoryName: 'Seleções',
  price: '120.00',
  stock: 4,
  active: true,
  imageUrl: '/uploads/products/antiga.webp',
};

const photo = (type = 'image/jpeg', size = 1000) =>
  new File([new Uint8Array(size)], 'foto.jpg', { type });

const fileInput = () => screen.getByLabelText('Foto');
const choose = (file) => fireEvent.change(fileInput(), { target: { files: [file] } });

async function renderAndOpenNew() {
  render(<AdminProducts />);
  fireEvent.click(await screen.findByRole('button', { name: '+ Novo Produto' }));
}

describe('AdminProducts', () => {
  beforeEach(() => {
    api.get.mockResolvedValue({ data: { products: [PRODUCT] } });
    api.post.mockReset();
    api.put.mockReset();
    categoryService.getAll.mockResolvedValue({ categories: [{ id: 1, name: 'Seleções' }] });
    uploadService.uploadProductImage.mockReset();
    // O jsdom não tem as URLs de objeto que a prévia usa.
    URL.createObjectURL = vi.fn(() => 'blob:previa');
    URL.revokeObjectURL = vi.fn();
  });

  // P-C1: a rota devolve { categories }; guardar o objeto quebrava o modal.
  it('modal de novo produto abre com as categorias', async () => {
    await renderAndOpenNew();
    expect(screen.getByRole('option', { name: 'Seleções' })).toBeInTheDocument();
  });

  it('foto escolhida aparece na prévia e só sobe ao salvar', async () => {
    uploadService.uploadProductImage.mockResolvedValue('/uploads/products/nova.webp');
    api.post.mockResolvedValue({ data: { product: { ...PRODUCT, id: 8, name: 'Nova' } } });
    await renderAndOpenNew();

    choose(photo());
    expect(screen.getByAltText('Prévia da foto do produto')).toHaveAttribute('src', 'blob:previa');
    expect(uploadService.uploadProductImage).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Nome do produto *'), { target: { value: 'Nova' } });
    fireEvent.change(screen.getByLabelText('Categoria *'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Preço atual (R$) *'), { target: { value: '99.90' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar Produto' }));

    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(uploadService.uploadProductImage).toHaveBeenCalledWith(expect.any(File));
    expect(api.post.mock.calls[0][1].imageUrl).toBe('/uploads/products/nova.webp');
  });

  it('arquivo de tipo errado ou grande demais é barrado antes do envio', async () => {
    await renderAndOpenNew();

    choose(photo('image/gif'));
    expect(screen.getByRole('alert')).toHaveTextContent('JPG, PNG ou WebP');

    choose(photo('image/png', 5 * 1024 * 1024 + 1));
    expect(screen.getByRole('alert')).toHaveTextContent('5 MB');
    expect(screen.queryByAltText('Prévia da foto do produto')).not.toBeInTheDocument();
  });

  it('remover a foto salva manda imageUrl vazio', async () => {
    api.put.mockResolvedValue({ data: { product: { ...PRODUCT, imageUrl: null } } });
    render(<AdminProducts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));

    expect(screen.getByAltText('Prévia da foto do produto')).toHaveAttribute('src', PRODUCT.imageUrl);
    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar Produto' }));

    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls[0][1].imageUrl).toBe('');
    expect(uploadService.uploadProductImage).not.toHaveBeenCalled();
  });

  it('falha no envio da foto mostra a mensagem do servidor e não salva', async () => {
    uploadService.uploadProductImage.mockRejectedValue({
      response: { data: { message: 'Arquivo não é uma imagem válida.' } },
    });
    render(<AdminProducts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));

    choose(photo());
    fireEvent.click(screen.getByRole('button', { name: 'Salvar Produto' }));

    expect(await screen.findByText('Arquivo não é uma imagem válida.')).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });
});
