import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { GlobalButtonProgressEnhancer } from '@shared-ui/ActionButton';
import { LandingPage } from './pages/LandingPage';
import { FeaturesPage } from './pages/FeaturesPage';
import { MarketplacePage, ListingDetailPage } from './pages/MarketplacePage';
import { LoginPage, RegisterPage, AcceptInvitationPage } from './pages/AuthPage';
import { LandlordPortalPage } from './pages/LandlordPortalPage';
import { TenantPortalPage } from './pages/TenantPortalPage';
import { HouseHuntingPortalPage } from './pages/HouseHuntingPortalPage';
import { PaymentCallbackPage } from './pages/PaymentCallbackPage';

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <GlobalButtonProgressEnhancer />
      <BrowserRouter>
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
          <Route path="/house-hunting" element={<HouseHuntingPortalPage />} />
          <Route path="/payment-callback" element={<PaymentCallbackPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
};

export default App;
