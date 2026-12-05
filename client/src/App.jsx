import { useEffect } from 'react';
import { BrowserRouter } from 'react-router-dom';
import AppRouter from './router/AppRouter';
import { useAuthStore } from './store/authStore';
import { useCartStore } from './store/cartStore';
import { useSettingsStore } from './store/settingsStore';
import ToastContainer from './components/ui/Toast/ToastContainer';
import Button from './components/ui/Button/Button';
import CartDrawer from './components/cart/CartDrawer/CartDrawer';
import ExitPopup from './components/home/ExitPopup/ExitPopup';
import RouteTransition from './components/ui/RouteTransition/RouteTransition';
import { brandInitials, monogramSvg, readBrandColors, applyFavicon } from './utils/brandMark';

// Sessão do boot; com usuário logado, o carrinho dele vem junto.
async function checkSession() {
  const user = await useAuthStore.getState().checkSession();
  if (user) useCartStore.getState().fetchCart();
}

// A loja só monta com as configurações na mão: marca, frete, promo e popup vêm
// delas. Renderizar com padrões e trocar depois piscaria o banner e o logo — e
// exigiria uma cópia dos padrões aqui, uma segunda fonte.
function BootScreen({ failed, onRetry }) {
  return (
    <div className="route-fallback">
      {failed ? (
        <div role="alert" className="boot-error">
          <p>Não foi possível carregar a loja.</p>
          <Button onClick={onRetry}>Tentar de novo</Button>
        </div>
      ) : (
        <span className="spinner" role="status" aria-label="Carregando a loja" />
      )}
    </div>
  );
}

export default function App() {
  const settingsStatus = useSettingsStore((s) => s.status);
  // Só este campo do authStore: assinar o store inteiro re-renderizaria a árvore a
  // cada login, logout ou item no carrinho.
  const sessionFailed = useAuthStore((s) => s.sessionFailed);
  const load = useSettingsStore((s) => s.load);
  const brandName = useSettingsStore((s) => s.settings?.brand.name);
  // String, não o array: o seletor devolve um primitivo e o efeito só roda
  // quando as iniciais mudam de fato.
  const initials = useSettingsStore((s) => s.settings && brandInitials(s.settings.brand.nameParts));
  const leadCaptureEnabled = useSettingsStore((s) => s.settings?.leadCapture.enabled);

  // Configurações e sessão em paralelo.
  useEffect(() => {
    load();
    checkSession();
  }, [load]);

  // "Tentar de novo" refaz só o que falhou.
  const retry = () => {
    if (settingsStatus === 'error') load();
    if (sessionFailed) checkSession();
  };

  // O <title> do index.html é o que buscador e prévia de link leem; este é o da
  // aba, e acompanha a marca configurada no painel.
  useEffect(() => {
    if (brandName) document.title = brandName;
  }, [brandName]);

  // Favicon: monograma da marca. O `/favicon.svg` do index.html é só o que
  // aparece antes das configurações chegarem (e para buscadores).
  useEffect(() => {
    if (initials) applyFavicon(monogramSvg(initials, readBrandColors()));
  }, [initials]);

  if (settingsStatus !== 'ready' || sessionFailed) {
    return <BootScreen failed={settingsStatus === 'error' || sessionFailed} onRetry={retry} />;
  }

  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <RouteTransition />
      <AppRouter />
      <CartDrawer />
      <ToastContainer />
      {/* Gate aqui e não dentro do popup: desligado, ele nem monta e o
          exit intent não arma listener nenhum. */}
      {leadCaptureEnabled && <ExitPopup />}
    </BrowserRouter>
  );
}
