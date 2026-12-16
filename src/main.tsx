window.addEventListener('vite:preloadError', () => {
  const key = 'sll_chunk_reload';
  if (!sessionStorage.getItem(key)) {
    sessionStorage.setItem(key, '1');
    window.location.reload();
  }
});
import './lib/offlineFetch';
import { getActiveReferralCode } from '@/lib/auth';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import "./styles/tokens.css";
import "./styles/tables.css";
import App from './App.tsx';
import { AuthProvider } from './contexts/AuthContext.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </StrictMode>,
);

// Guarda o codigo de indicacao (?ref=) assim que o app abre, antes de cadastro/login/OAuth
getActiveReferralCode();

