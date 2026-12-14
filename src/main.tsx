import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/yatra-one/latin-400.css';
import './index.css';
import App from './App.tsx';
import { loadMotionPreference } from './ui/motion.ts';
import { loadMutePreference } from './utils/soundEffects.ts';

loadMutePreference();
loadMotionPreference();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
