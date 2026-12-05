import axios from 'axios';
import { useAuthStore } from '../store/authStore';
import { useCartStore } from '../store/cartStore';
import { useUiStore } from '../store/uiStore';

const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
});

// 401 que não quer dizer "sessão expirou": senha errada no login, e o `getMe` do
// boot, que o `checkSession` trata (visitante sem cookie é o caso normal).
const NOT_A_SESSION_401 = ['/auth/login', '/auth/me'];

// Sessão expirada em qualquer rota autenticada (`/cart`, `/orders`, `/payments`...)
// encerra a sessão no front também (K-I1). Antes só rotas `/auth/` limpavam: o
// Header seguia com o avatar, o carrinho antigo ficava no drawer, e toda ação
// falhava com "Sessão expirada" sem saída a não ser recarregar a página.
// Com `isAuthenticated` falso, o ProtectedRoute leva ao login com `?redirect=`.
function expireSession() {
  const auth = useAuthStore.getState();
  // Várias requisições podem voltar 401 juntas: um toast só.
  if (!auth.isAuthenticated) return;
  auth.clearUser();
  useCartStore.getState().clearLocal();
  useUiStore.getState().addToast({ type: 'info', message: 'Sessão expirada. Entre de novo para continuar.' });
}

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const url = err.config?.url ?? '';
    if (err.response?.status === 401 && !NOT_A_SESSION_401.some((path) => url.startsWith(path))) {
      expireSession();
      // Quem chamou não precisa avisar de novo: o toast de sessão expirada já saiu.
      err.sessionExpired = true;
    }
    return Promise.reject(err);
  }
);

export default api;
