import CheckoutIntentWatcher from '@/components/auth/CheckoutIntentWatcher';
import AuthRedirect from '@/components/auth/AuthRedirect';
import SellerGate, { HideForSeller } from '@/components/auth/SellerGate';
import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { SocialPopupOverlay } from '@/components/SocialPopupOverlay';
import { Toaster } from 'sonner';
import { GlobalAlertModal } from '@/components/common/AppModal';
import ScrollToTop from '@/components/layout/ScrollToTop';
import { useAuth } from './contexts/AuthContext';
import { LojaProvider } from './contexts/LojaContext';
import { OnboardingModal } from './components/OnboardingModal';
import { CommentAlertModal } from './components/alerts/CommentAlerts';
import NoahChatWidget from '@/components/support/NoahChatWidget';
import SuportePage from '@/pages/suporte/SuportePage';
import { SubscriptionGate } from './components/auth/SubscriptionGate';
import { ModuleGate } from './components/auth/ModuleGate';
import { AdminGuard } from '@/components/admin/AdminGuard';
import { GlobalTrialBanner } from '@/components/layout/GlobalTrialBanner';
import { GlobalTopBar } from '@/components/layout/GlobalTopBar';
import TrialExpiredModal from '@/components/layout/TrialExpiredModal';
import DashboardShell from '@/components/layout/DashboardShell';
import { AccountGate } from '@/components/auth/AccountGate';
import { useLoja } from '@/contexts/LojaContext';
const ReativarContaPage = lazy(() => import('@/pages/ReativarContaPage'));
const LandingHub = lazy(() => import("@/pages/LandingHub"));
const CalculadoraFretePage = lazy(() => import('@/pages/public/CalculadoraFretePage'));
const AvaliarPage = lazy(() => import('./modules/pulse/pages/public/AvaliarPage'));
const StreamSellLanding = lazy(() => import('@/pages/landing/StreamSellLanding'));
const VidlyticsLanding = lazy(() => import('@/pages/landing/VidlyticsLanding'));
const GestorSalesPage = lazy(() => import('@/pages/landing/GestorSalesPage'));
const BuilderListPage = lazy(() => import('@/modules/builder/pages/BuilderListPage'));
const BuilderOverviewPage = lazy(() => import('@/modules/builder/pages/BuilderOverviewPage'));
const BuilderTemplatesPage = lazy(() => import('@/modules/builder/pages/BuilderTemplatesPage'));
const BuilderEditorPage = lazy(() => import('@/modules/builder/pages/BuilderEditorPage'));
const BuilderLayout = lazy(() => import('@/modules/builder/components/BuilderLayout'));
const PulseLayout = lazy(() => import('@/modules/pulse/components/PulseLayout'));
const PulseSoon = lazy(() => import('@/modules/pulse/components/PulseSoon'));
const RadarRoutes = lazy(() => import('@/pages/radar/RadarRoutes'));
const LiveCockpitRedirect = lazy(() => import('@/pages/streamsell/LiveCockpitRedirect'));
const AdminMasterPage = lazy(() => import('@/pages/admin/AdminMasterPage'));
const MedidasBotao = lazy(() => import('@/pages/MedidasBotao'));
const MedidasAparencia = lazy(() => import('@/pages/MedidasAparencia'));
const MedidasLayout = lazy(() => import('@/modules/medidas/components/MedidasLayout'));
const PromocoesLayout = lazy(() => import('@/modules/promocoes/components/PromocoesLayout'));
const PromocoesSoon = lazy(() => import('@/modules/promocoes/components/PromocoesSoon'));
const PrivacyPage = lazy(() => import('@/pages/legal/PrivacyPage'));
const AboutPage = lazy(() => import('@/pages/legal/AboutPage'));
const TermsPage = lazy(() => import('@/pages/legal/TermsPage'));
const ExclusaoDadosPage = lazy(() => import('@/pages/legal/ExclusaoDadosPage'));

// Carregamento sob demanda (Code-Splitting via React.lazy)
const Dashboard = lazy(() => import('./pages/Dashboard'));
const StudioArtesPage = lazy(() => import('@/modules/promocoes/studio-artes/StudioArtesPage'));
const RoletaPage = lazy(() => import('@/modules/promocoes/pages/RoletaPage').then((m) => ({ default: m.RoletaPage })));
const RoletaTestePage = lazy(() => import('@/modules/promocoes/roleta/RoletaTestePage').then((m) => ({ default: m.RoletaTestePage })));
const TryOnPage = lazy(() => import('./pages/TryOn/TryOnPage'));
const TryOnModule = lazy(() => import('./pages/TryOn/TryOnModule'));
const BillingSuccess = lazy(() => import('./pages/checkout/BillingSuccess'));
const CheckoutIdRedirect = lazy(() => import('./pages/checkout/CheckoutIdRedirect'));
const Metricas = lazy(() => import('./pages/Metricas'));
const Login = lazy(() => import('./pages/auth/Login'));
const Vidlytics = lazy(() => import('./pages/modules/Vidlytics'));
const StreamSell = lazy(() => import('./pages/modules/StreamSell'));
const LiveAdminPage = lazy(() => import('./pages/modules/LiveAdminPage'));
const LiveCockpit = lazy(() => import('./pages/streamsell/LiveCockpit'));
const StreamDestinos = lazy(() => import('./pages/streamsell/Destinos'));
const StreamSellLayout = lazy(() => import('./components/streamsell/StreamSellLayout'));
const LegacyLiveRedirect = lazy(() => import('./pages/streamsell/LegacyLiveRedirect'));
const Products = lazy(() => import('./pages/Products'));
const GestorRoutes = lazy(() => import('@/modules/gestor/GestorRoutes'));
const PdvRoutes = lazy(() => import('@/modules/pdv/PdvRoutes'));
const PulsePage = lazy(() => import('@/modules/pulse/pages/PulsePage'));
const PulseWidgetsTab = lazy(() => import('@/modules/pulse/pages/PulseWidgetsTab'));
const Medidas = lazy(() => import('./pages/Medidas'));
const IndicaEGanha = lazy(() => import('./pages/afiliados/IndicaEGanha'));
const ClubeRules = lazy(() => import('./pages/afiliados/ClubeRules'));
const SettingsPage = lazy(() => import('./pages/configuracoes/SettingsPage'));
const Assinaturas = lazy(() => import('./pages/assinaturas/Assinaturas'));
const MeuPlano = lazy(() => import('@/pages/meu-plano/MeuPlanoPage'));
const Planos = lazy(() => import('./pages/planos/Planos'));
const Checkout = lazy(() => import('./pages/checkout/CheckoutPage'));
const PlanosGatePage = lazy(() => import('./pages/planos/PlanosGatePage'));
const IntegrationPage = lazy(() => import('./pages/integracoes/IntegracoesPage'));
const InstalacaoPage = lazy(() => import('./pages/instalacao/InstalacaoPage'));
const ResetPassword = lazy(() => import('./pages/auth/ResetPassword'));
const DicasNoah = lazy(() => import('./pages/dicas/DicasNoah'));
const InstagramCallback = lazy(() => import('./pages/auth/InstagramCallback'));
const IdeasBoard = lazy(() => import('@/pages/IdeasBoard'));
const LeadsPage = lazy(() => import('@/modules/leads/pages/LeadsPage'));

function PageLoader() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50">
      <div className="w-10 h-10 border-4 border-[color:color-mix(in_srgb,var(--sll-b-brand)_20%,transparent)] border-t-[#0094eb] rounded-full animate-spin mb-4" />
      <span className="text-sm font-medium text-gray-600 tracking-wide">
        Carregando SLL Hub...
      </span>
    </div>
  );
}

function AppRoutes() {
  const { user, loading } = useAuth();
  const { loading: lojaLoading, accountStatus } = useLoja() as any;
  const { pathname } = useLocation();
  const isPdvRoute = pathname.startsWith('/dashboard/modules/pdv') || pathname.startsWith('/dashboard/modules/gestor/pdv');

  const checkingLoginStore = typeof window !== 'undefined' && sessionStorage.getItem('sll_checking_store') === '1';
  if (loading || checkingLoginStore || (user && lojaLoading && pathname !== '/reativar-conta')) {
    return <PageLoader />;
  }

  return (
    <Suspense fallback={<PageLoader />}>
      {/* Modal de Onboarding: só aparece se needsOnboarding for true */}
      {user && accountStatus === 'active' && <HideForSeller><OnboardingModal /></HideForSeller>}
      {user && <HideForSeller><CommentAlertModal /></HideForSeller>}
      {user && !isPdvRoute && <HideForSeller><NoahChatWidget /></HideForSeller>}
      {user && <HideForSeller><GlobalTrialBanner /><GlobalTopBar /></HideForSeller>}
      {user && <HideForSeller><TrialExpiredModal /></HideForSeller>}

      <><CheckoutIntentWatcher /><HideForSeller><SocialPopupOverlay /></HideForSeller><ScrollToTop />
      <SellerGate>
      <DashboardShell>
          <Routes>
        <Route path="/sobre" element={<AboutPage />} />
        <Route path="/calculadora-frete" element={<CalculadoraFretePage />} />
            <Route path="/avaliar/:token" element={<AvaliarPage />} />
        <Route path="/privacidade" element={<PrivacyPage />} />
        <Route path="/termos" element={<TermsPage />} />
            <Route path="/exclusao-de-dados" element={<ExclusaoDadosPage />} />
            <Route path="/term" element={<Navigate to="/termos" replace />} />
        <Route path="/" element={user ? <AuthRedirect /> : <Suspense fallback={null}><LandingHub /></Suspense>} />
        <Route path="/dashboard/products" element={<Navigate to="/dashboard/produtos" replace />} />
        <Route path="/auth" element={user ? <AuthRedirect /> : <Login />} />
        <Route path="/reativar-conta" element={user ? <ReativarContaPage /> : <Navigate to="/auth" replace />} />
        <Route path="/auth/instagram/callback" element={<InstagramCallback />} />

        {/* Landing Page de Bloqueio/Upgrade (Acessível a usuários logados) */}
        <Route
          path="/planos-bloqueio"
          element={user ? <PlanosGatePage /> : <Navigate to="/auth" replace />}
        />

        {/* Área de Planos e Assinaturas (Sempre acessível para permitir contratação) */}
        <Route
          path="/dashboard/planos"
          element={user ? <Planos /> : <Navigate to="/auth" replace />}
        />
        <Route
          path="/dashboard/meu-plano"
          element={user ? <MeuPlano /> : <Navigate to="/auth" replace />}
        />
        <Route
          path="/dashboard/assinaturas"
          element={user ? <Assinaturas /> : <Navigate to="/auth" replace />}
        />

        {/* Checkout próprio: cupom + dados fiscais antes de ir ao Asaas */}
        <Route
          path="/dashboard/checkout"
          element={user ? <Checkout /> : <Navigate to="/auth" replace />}
        />

        {/* Rotas Operacionais Protegidas pelo SubscriptionGate */}
        <Route
          path="/dashboard"
          element={
            user ? (
              <AccountGate>
                <SubscriptionGate>
                  <Dashboard />
                </SubscriptionGate>
              </AccountGate>
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />
        <Route
          path="/dashboard/modules/vidlytics"
          element={
            user ? (
              <SubscriptionGate>
                <ModuleGate moduleKey="vidlytics"><Vidlytics /></ModuleGate>
              </SubscriptionGate>
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />
        <Route path="/stream-sell" element={<StreamSellLanding />} />
        <Route path="/stream-sell/destinos" element={<Navigate to="/dashboard/modules/stream-sell/destinos" replace />} />
        <Route path="/stream-sell/live/:id/admin" element={<LegacyLiveRedirect to="/dashboard/modules/stream-sell/live/:id/admin" />} />
        <Route path="/stream-sell/live/:id/estudio" element={<LegacyLiveRedirect to="/dashboard/modules/stream-sell/live/:id/cockpit" />} />
        <Route path="/stream-sell/live/:id/cockpit" element={<LiveCockpitRedirect />} />
        <Route path="/dashboard/modules/live-commerce" element={<LegacyLiveRedirect to="/dashboard/modules/stream-sell" />} />
            <Route path="/dashboard/modules/live-commerce/admin/:id" element={<LegacyLiveRedirect to="/dashboard/modules/stream-sell/live/:id/admin" />} />
            <Route
              path="/dashboard/modules/stream-sell/live/:id/estudio"
              element={
                user ? (
                  <SubscriptionGate>
                    <ModuleGate moduleKey="stream_sell"><StreamSellLayout><LiveCockpit /></StreamSellLayout></ModuleGate>
                  </SubscriptionGate>
                ) : (
                  <Navigate to="/auth" replace />
                )
              }
            />
            <Route
              path="/dashboard/modules/stream-sell/destinos"
              element={
                user ? (
                  <SubscriptionGate>
                    <ModuleGate moduleKey="stream_sell"><StreamSellLayout><StreamDestinos /></StreamSellLayout></ModuleGate>
                  </SubscriptionGate>
                ) : (
                  <Navigate to="/auth" replace />
                )
              }
            />
            <Route
          path="/dashboard/modules/stream-sell"
          element={
            user ? (
              <SubscriptionGate>
                <ModuleGate moduleKey="stream_sell"><StreamSell /></ModuleGate>
              </SubscriptionGate>
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />
        <Route
          path="/dashboard/modules/stream-sell/live/:id/admin"
          element={
            user ? (
              <SubscriptionGate>
                <ModuleGate moduleKey="stream_sell"><LiveAdminPage /></ModuleGate>
              </SubscriptionGate>
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />
        <Route
          path="/dashboard/produtos"
          element={
            user ? (
              <SubscriptionGate>
                <Products />
              </SubscriptionGate>
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />
        <Route
          path="/dashboard/medidas"
          element={
            user ? (
              <SubscriptionGate>
                <Medidas />
              </SubscriptionGate>
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />
        <Route
          path="/dashboard/afiliados"
          element={
            user ? (
              <SubscriptionGate>
                <IndicaEGanha />
              </SubscriptionGate>
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />
        <Route
          path="/dashboard/settings"
          element={
            user ? (
              <SubscriptionGate>
                <SettingsPage />
              </SubscriptionGate>
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />
        <Route
          path="/dashboard/modules"
          element={<Navigate to="/dashboard/modules/vidlytics" replace />}
        />
        <Route
          path="/dashboard/integracao"
          element={
            user ? (
              <SubscriptionGate>
                <IntegrationPage />
              </SubscriptionGate>
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />
            <Route
          path="/dashboard/instalacao"
          element={
            user ? (
              <SubscriptionGate>
                <InstalacaoPage />
              </SubscriptionGate>
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />

        <Route
              path="/dashboard/leads"
              element={
                user ? (
                  <SubscriptionGate>
                    <LeadsPage />
                  </SubscriptionGate>
                ) : (
                  <Navigate to="/auth" replace />
                )
              }
            />

            {/* SLL Master (SuperAdmin): protegido pelo AdminGuard, fora do SubscriptionGate */}
        <Route
          path="/admin-master"
          element={
            user ? (
              <AdminGuard>
                <AdminMasterPage />
              </AdminGuard>
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />

        <Route path="/vidlytics" element={<VidlyticsLanding />} />
          <Route path="/gestor" element={<GestorSalesPage />} />
              <Route path="/dashboard/dicas/vidlytics" element={<Navigate to="/dashboard/insights-noah" replace />} />
        <Route
          path="/dashboard/insights-noah"
          element={
            user ? (
              <SubscriptionGate>
                <DicasNoah />
              </SubscriptionGate>
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />
        <Route
          path="/dashboard/afiliados/regras"
          element={
            user ? (
              <SubscriptionGate>
                <ClubeRules />
              </SubscriptionGate>
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />
        <Route path="/dashboard/pedidos-dos-lojistas" element={user ? <IdeasBoard /> : <Navigate to="/auth" replace />} />
        <Route path="/dashboard/onboarding" element={<Navigate to="/dashboard" replace />} />
        <Route
          path="/dashboard/dicas"
          element={
            user ? (
              <SubscriptionGate>
                <DicasNoah />
              </SubscriptionGate>
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />
      <Route
          path="/dashboard/suporte"
          element={
            user ? (
              <SubscriptionGate>
                <SuportePage />
              </SubscriptionGate>
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />
      <Route path="/metricas" element={<Navigate to="/dashboard/metricas" replace />} />
      <Route path="/relatorios" element={<Navigate to="/dashboard/metricas" replace />} />
      <Route
          path="/dashboard/metricas"
          element={
            user ? (
              <SubscriptionGate>
                <Metricas />
              </SubscriptionGate>
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />
        <Route path="/billing/plans" element={<Navigate to="/dashboard/planos" replace />} />
        <Route path="/billing/success" element={user ? <BillingSuccess /> : <Navigate to="/auth" replace />} />
        <Route path="/checkout/:id" element={user ? <CheckoutIdRedirect /> : <Navigate to="/auth" replace />} />
        <Route path="/redefinir-senha" element={<ResetPassword />} />
        <Route path="/auth/reset-password" element={<ResetPassword />} />
        <Route path="/dashboard/modules/radar/*" element={user ? (<SubscriptionGate><ModuleGate moduleKey="radar"><RadarRoutes /></ModuleGate></SubscriptionGate>) : <Navigate to="/auth" replace />} />
        <Route path="/dashboard/modules/gestor/*" element={user ? (<SubscriptionGate><ModuleGate moduleKey="gestor"><GestorRoutes /></ModuleGate></SubscriptionGate>) : <Navigate to="/auth" replace />} />
        <Route path="/dashboard/modules/pdv/*" element={user ? (<SubscriptionGate><ModuleGate moduleKey="pdv"><PdvRoutes /></ModuleGate></SubscriptionGate>) : <Navigate to="/auth" replace />} />
        <Route path="/dashboard/modules/gate" element={<Navigate to="/dashboard/modules/pulse" replace />} />
    <Route path="/dashboard/modules/pulse" element={user ? <ModuleGate moduleKey="gate"><PulseLayout>{(tab) => (tab === 'campanhas' || tab === 'instalacao' ? <PulsePage tab={tab} /> : tab === 'widgets' ? <Suspense fallback={null}><PulseWidgetsTab /></Suspense> : <PulseSoon tab={tab} />)}</PulseLayout></ModuleGate> : <Navigate to="/auth" replace />} />
    <Route path="/dashboard/modules/medidas" element={user ? <ModuleGate moduleKey="medidas"><MedidasLayout>{(tab) => (tab === 'aparencia' ? <MedidasAparencia /> : <MedidasBotao />)}</MedidasLayout></ModuleGate> : <Navigate to="/auth" replace />} />
        <Route path="/dashboard/modules/builder" element={user ? <ModuleGate moduleKey="builder"><BuilderLayout><BuilderOverviewPage /></BuilderLayout></ModuleGate> : <Navigate to="/auth" replace />} />
        <Route path="/dashboard/modules/builder/paginas" element={user ? <ModuleGate moduleKey="builder"><BuilderLayout><BuilderListPage /></BuilderLayout></ModuleGate> : <Navigate to="/auth" replace />} />
        <Route path="/dashboard/modules/builder/templates" element={user ? <ModuleGate moduleKey="builder"><BuilderLayout><BuilderTemplatesPage /></BuilderLayout></ModuleGate> : <Navigate to="/auth" replace />} />
        <Route path="/dashboard/modules/builder/:id" element={user ? <ModuleGate moduleKey="builder"><BuilderLayout editor><BuilderEditorPage /></BuilderLayout></ModuleGate> : <Navigate to="/auth" replace />} />
        <Route path="/dashboard/modules/tryon" element={user ? (<SubscriptionGate><ModuleGate moduleKey="tryon"><TryOnModule /></ModuleGate></SubscriptionGate>) : <Navigate to="/auth" replace />} />
        <Route path="/roleta-teste/:wheelId" element={user ? (<Suspense fallback={null}><RoletaTestePage /></Suspense>) : <Navigate to="/auth" replace />} />
        <Route path="/dashboard/modules/promocoes" element={user ? (<SubscriptionGate><ModuleGate moduleKey="promocoes"><PromocoesLayout>{(tab) => (tab === 'studio' ? <Suspense fallback={null}><StudioArtesPage /></Suspense> : tab === 'roleta' ? <Suspense fallback={null}><RoletaPage /></Suspense> : <PromocoesSoon />)}</PromocoesLayout></ModuleGate></SubscriptionGate>) : <Navigate to="/auth" replace />} />
        <Route path="/dashboard/modules/promocoes/studio-artes" element={<Navigate to="/dashboard/modules/promocoes" replace />} />
        <Route path="/medidas/botao" element={<MedidasBotao />} />
        <Route path="/medidas/aparencia" element={<MedidasAparencia />} />
        <Route path="*" element={<Navigate to="/auth" replace />} />
    </Routes></DashboardShell>
      </SellerGate></>
    </Suspense>
  );
}

function TryOnSwitch({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  if (pathname === '/tryon' || pathname.startsWith('/tryon/')) {
    return <Suspense fallback={null}><TryOnPage /></Suspense>;
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <Router><TryOnSwitch>
      <LojaProvider>
        <AppRoutes />
        <Toaster richColors position="top-right" />
        <GlobalAlertModal />
      </LojaProvider>
    </TryOnSwitch></Router>
  );
}








