import React from 'react';
import ReactDOM from 'react-dom/client';
import { initTauriBridge } from './tauriBridge';
import App from './App';
import './index.css';

// Initialize drop-in Tauri v2 native bridge before React mounts (no-op in Electron/web!)
initTauriBridge();

// Eliminate startup waterfall: prefetch the 3D PetWidget chunk immediately in pet/web mode
// while keeping cardWin 100% Three.js-free!
const winMode = new URLSearchParams(window.location.search).get('window');
if (winMode !== 'card') {
  void import('./components/PetWidget');
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
