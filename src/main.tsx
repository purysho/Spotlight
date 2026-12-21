import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/app.css';

const container = document.getElementById('root');
if (!container) throw new Error('Spotlight root element is missing');
createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Registration is skipped in the Electron shell, which ships its own local app:// files.
if ('serviceWorker' in navigator && !window.spotlightDesktop && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const swUrl = `${import.meta.env.BASE_URL}sw.js`;
    navigator.serviceWorker.register(swUrl, { scope: import.meta.env.BASE_URL }).catch(() => {
      // Offline support is an enhancement; the app remains fully usable without it.
    });
  });
}
