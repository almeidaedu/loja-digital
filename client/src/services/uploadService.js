import api from './api';

// O servidor recusa o mesmo que este front recusa; conferir aqui só poupa o envio.
export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function checkImageFile(file) {
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) return 'Use uma imagem JPG, PNG ou WebP.';
  if (file.size > MAX_IMAGE_BYTES) return 'A imagem passa de 5 MB.';
  return null;
}

export const uploadService = {
  // Devolve o endereço público da foto já tratada (webp, até 1200px).
  uploadProductImage: (file) => {
    const body = new FormData();
    body.append('image', file);
    return api.post('/admin/uploads/products', body).then((r) => r.data.url);
  },
};
