import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrandThemeProvider } from '@shared-ui/BrandThemeContext';
import { API_BASE } from './lib/api';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrandThemeProvider apiBaseUrl={API_BASE}>
      <App />
    </BrandThemeProvider>
  </React.StrictMode>
);
