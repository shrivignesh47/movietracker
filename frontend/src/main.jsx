import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import App from './App';
import './index.css';

// Lists load after the page opens, so a restored scroll position lands in the wrong place.
if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';

// PWA: cache the static shell so the app opens instantly (and offline).
// Registered only for the production build — a service worker during `vite dev`
// would keep serving stale modules while editing.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* private mode / unsupported — the site still works, just uncached */
    });
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
      <Toaster
        position="bottom-right"
        containerStyle={{ paddingBottom: 'env(safe-area-inset-bottom)', paddingRight: 'env(safe-area-inset-right)' }}
        toastOptions={{
          icon: '🎬',
          style: { background: '#0a0b0e', color: '#fff', border: '1px solid #f43f5e' },
          success: { iconTheme: { primary: '#10b981', secondary: '#fff' } },
          error: { iconTheme: { primary: '#ef4444', secondary: '#fff' } },
        }}
      />
    </BrowserRouter>
  </React.StrictMode>
);
