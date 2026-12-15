import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register PWA Service Worker with silent fallback in sandboxed preview environments
try {
  registerSW({ immediate: true });
} catch {
  // Service worker registration skipped if unsupported
}

createRoot(document.getElementById('root')!).render(<App />);
