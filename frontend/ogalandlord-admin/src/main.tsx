import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrandThemeProvider } from '@shared-ui/BrandThemeContext';
import { resolveRuntimeApiBase } from '@shared-ui/runtimeConfig';
import App from './App';
import './index.css';

const ADMIN_API_BASE = resolveRuntimeApiBase(
  import.meta.env.VITE_API_BASE_URL,
  'http://localhost:5088/api/v1'
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrandThemeProvider apiBaseUrl={ADMIN_API_BASE}>
      <App />
    </BrandThemeProvider>
  </React.StrictMode>
);
