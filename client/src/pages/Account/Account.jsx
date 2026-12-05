import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { authService } from '../../services/authService';
import { PackageIcon } from '../../components/ui/Icons';
import './Account.css';

const ROLE_LABELS = { admin: 'Admin', user: 'Cliente' };

export default function Account() {
  const user = useAuthStore((s) => s.user);

  const [passwords, setPasswords] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState('');
  // `field` diz qual campo marcar: vem da validação local ou do `field` da resposta
  // do servidor (P-M16: antes era comparação com o texto da mensagem).
  const [error, setError] = useState({ message: '', field: null });

  const fail = (message, field = null) => setError({ message, field });
  const inputClass = (field) => `form-input${error.field === field ? ' error' : ''}`;

  function handleChange(e) {
    setPasswords((prev) => ({ ...prev, [e.target.name]: e.target.value }));
    setError({ message: '', field: null });
    setSuccess('');
  }

  async function handlePasswordSubmit(e) {
    e.preventDefault();
    const { currentPassword, newPassword, confirmPassword } = passwords;

    const empty = ['currentPassword', 'newPassword', 'confirmPassword'].find((f) => !passwords[f]);
    if (empty) {
      fail('Preencha todos os campos.', empty);
      return;
    }
    if (newPassword.length < 6) {
      fail('A nova senha deve ter no mínimo 6 caracteres.', 'newPassword');
      return;
    }
    if (newPassword !== confirmPassword) {
      fail('As novas senhas não coincidem.', 'confirmPassword');
      return;
    }

    setLoading(true);
    try {
      await authService.changePassword(currentPassword, newPassword);
      setSuccess('Senha alterada com sucesso!');
      setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err) {
      const data = err.response?.data;
      fail(data?.message || 'Erro ao alterar senha.', data?.field ?? null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="account-page">
      <div className="container">
        <h1 className="account-title">MINHA CONTA</h1>

        <div className="account-grid">
          {/* Profile card */}
          <div className="account-card">
            <div className="account-avatar">
              {user?.name?.charAt(0).toUpperCase() ?? '?'}
            </div>
            <h2 className="account-name">{user?.name}</h2>
            <p className="account-email">{user?.email}</p>
            {user?.role && (
              <span className="account-role-badge">
                {ROLE_LABELS[user.role] ?? user.role}
              </span>
            )}

            <Link to="/meus-pedidos" className="btn-ghost account-orders-link">
              <PackageIcon sx={{ fontSize: '16px' }} /> Ver Meus Pedidos
            </Link>
          </div>

          {/* Password change */}
          <div className="account-card">
            <h3 className="account-section-title">Alterar Senha</h3>
            <form onSubmit={handlePasswordSubmit} noValidate>
              <div className="form-group" style={{ marginBottom: 16 }}>
                <label htmlFor="currentPassword" className="form-label">Senha atual</label>
                <input
                  id="currentPassword"
                  name="currentPassword"
                  type="password"
                  className={inputClass('currentPassword')}
                  aria-invalid={error.field === 'currentPassword'}
                  placeholder="Sua senha atual"
                  value={passwords.currentPassword}
                  onChange={handleChange}
                  autoComplete="current-password"
                />
              </div>

              <div className="form-group" style={{ marginBottom: 16 }}>
                <label htmlFor="newPassword" className="form-label">Nova senha</label>
                <input
                  id="newPassword"
                  name="newPassword"
                  type="password"
                  className={inputClass('newPassword')}
                  aria-invalid={error.field === 'newPassword'}
                  placeholder="Mínimo 6 caracteres"
                  value={passwords.newPassword}
                  onChange={handleChange}
                  autoComplete="new-password"
                />
              </div>

              <div className="form-group" style={{ marginBottom: 20 }}>
                <label htmlFor="confirmPassword" className="form-label">Confirmar nova senha</label>
                <input
                  id="confirmPassword"
                  name="confirmPassword"
                  type="password"
                  className={inputClass('confirmPassword')}
                  aria-invalid={error.field === 'confirmPassword'}
                  placeholder="Repita a nova senha"
                  value={passwords.confirmPassword}
                  onChange={handleChange}
                  autoComplete="new-password"
                />
              </div>

              {error.message && <p className="form-error" role="alert" style={{ marginBottom: 12 }}>{error.message}</p>}
              {success && <p className="account-success-msg">{success}</p>}

              <button
                type="submit"
                className="btn-primary"
                disabled={loading}
                style={{ width: '100%', padding: '13px' }}
              >
                {loading ? <span className="spinner" /> : 'SALVAR SENHA'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
