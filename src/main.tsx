import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { UPDATE_AVAILABLE_EVENT } from './application/operations';
import { configureUpdates } from './application/updates';
import { App } from './ui/App';
import './ui/styles.css';

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh: () => window.dispatchEvent(new Event(UPDATE_AVAILABLE_EVENT)),
});
configureUpdates({ reload: async () => { await updateSW(true); } });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
