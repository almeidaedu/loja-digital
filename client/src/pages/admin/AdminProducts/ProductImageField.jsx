import { useEffect, useState } from 'react';
import { ImagePlaceholderIcon } from '../../../components/ui/Icons';
import { ACCEPTED_IMAGE_TYPES, checkImageFile } from '../../../services/uploadService';

// Foto do produto no formulário do admin. O arquivo escolhido fica só no
// navegador (prévia local) e sobe junto com o "Salvar": cancelar o modal não
// deixa foto órfã no servidor.
//
// `imageUrl` é a foto salva; `file` é a escolhida e ainda não enviada.
export default function ProductImageField({ imageUrl, file, onSelect, onRemove }) {
  const [error, setError] = useState('');
  const [previewUrl, setPreviewUrl] = useState(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function handleChange(e) {
    const chosen = e.target.files?.[0];
    e.target.value = ''; // escolher o mesmo arquivo de novo também dispara
    if (!chosen) return;
    const problem = checkImageFile(chosen);
    setError(problem ?? '');
    if (!problem) onSelect(chosen);
  }

  const shown = previewUrl ?? imageUrl;

  return (
    <div className="form-group product-image-field">
      <span className="form-label" id="product-image-label">Foto</span>
      <div className="product-image-row">
        <div className="product-image-preview">
          {shown ? (
            <img src={shown} alt="Prévia da foto do produto" />
          ) : (
            <ImagePlaceholderIcon sx={{ fontSize: 32 }} aria-hidden="true" />
          )}
        </div>
        <div className="product-image-actions">
          <label className="btn-ghost product-image-pick">
            {shown ? 'Trocar foto' : 'Escolher foto'}
            <input
              type="file"
              className="sr-only"
              accept={ACCEPTED_IMAGE_TYPES.join(',')}
              aria-labelledby="product-image-label"
              onChange={handleChange}
            />
          </label>
          {shown && (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                setError('');
                onRemove();
              }}
            >
              Remover
            </button>
          )}
          <p className="product-image-hint">
            {file ? 'A foto sobe ao salvar o produto.' : 'JPG, PNG ou WebP, até 5 MB.'}
          </p>
        </div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  );
}
