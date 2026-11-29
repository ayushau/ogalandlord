import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { GlobalButtonProgressEnhancer } from '@shared-ui/ActionButton';
import { GlobalStyledAlertHost } from '@shared-ui/StatusBanner';
import { LandingPage } from './pages/LandingPage';
import { LoginPage, RegisterPage, AcceptInvitationPage } from './pages/AuthPage';

const FeaturesPage = lazy(() =>
  import('./pages/FeaturesPage').then((m) => ({ default: m.FeaturesPage }))
);
const MarketplacePage = lazy(() =>
  import('./pages/MarketplacePage').then((m) => ({ default: m.MarketplacePage }))
);
const ListingDetailPage = lazy(() =>
  import('./pages/MarketplacePage').then((m) => ({ default: m.ListingDetailPage }))
);
const LandlordPortalPage = lazy(() =>
  import('./pages/LandlordPortalPage').then((m) => ({ default: m.LandlordPortalPage }))
);
const TenantPortalPage = lazy(() =>
  import('./pages/TenantPortalPage').then((m) => ({ default: m.TenantPortalPage }))
);
const PaymentCallbackPage = lazy(() =>
  import('./pages/PaymentCallbackPage').then((m) => ({ default: m.PaymentCallbackPage }))
);

const RouteLoadingFallback: React.FC = () => (
  <div className="min-h-screen flex items-center justify-center bg-[#F6F7F3] text-[#123D32]">
    <div className="flex items-center gap-3 text-sm font-medium">
      <div className="h-5 w-5 rounded-full border-2 border-[#123D32] border-t-transparent animate-spin" />
      <span>Loading workspace...</span>
    </div>
  </div>
);

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <GlobalButtonProgressEnhancer />
      <GlobalStyledAlertHost />
      <BrowserRouter>
        <Suspense fallback={<RouteLoadingFallback />}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/features" element={<FeaturesPage />} />
            <Route path="/marketplace" element={<MarketplacePage />} />
            <Route path="/marketplace/:slug" element={<ListingDetailPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/accept-invitation" element={<AcceptInvitationPage />} />
            <Route path="/landlord" element={<LandlordPortalPage />} />
            <Route path="/tenant" element={<TenantPortalPage />} />
            <Route path="/payment-callback" element={<PaymentCallbackPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
};

export default App;
