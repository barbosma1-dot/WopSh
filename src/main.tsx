import { initTheme } from './kit';
import React, { StrictMode, Component, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { registerServiceWorker } from './lib/pwa';
import PoSyncAdminButton from './PoSyncAdminButton';

registerServiceWorker();

// Erro global para depuração em tempo real
window.onerror = (message, source, lineno, colno, error) => {
  const errorMsg = `[Global Error] ${message} at ${source}:${lineno}:${colno}`;
  console.error(errorMsg);
  const debugDiv = document.createElement('div');
  debugDiv.id = 'debug-error-overlay';
  debugDiv.style.cssText = 'position:fixed;top:0;left:0;right:0;background:rgba(220,38,38,0.95);color:white;padding:15px;z-index:99999;font-family:monospace;font-size:12px;box-shadow:0 4px 6px -1px rgba(0,0,0,0.1);backdrop-filter:blur(4px);border-bottom:2px solid rgba(0,0,0,0.1);';
  debugDiv.innerHTML = `
    <div style="font-weight:bold;margin-bottom:5px;">Erro Crítico Detectado:</div>
    <div>${message}</div>
    <div style="margin-top:5px;font-size:10px;opacity:0.8;">Local: ${source}:${lineno}:${colno}</div>
    <button onclick="localStorage.clear();location.reload();" style="margin-top:10px;background:white;color:red;border:none;padding:5px 10px;border-radius:4px;font-weight:bold;cursor:pointer;">Limpar Dados e Reiniciar</button>
  `;
  document.body.appendChild(debugDiv);
};

const rootElement = document.getElementById('root');
if (rootElement) {
  try {
    initTheme();
    const root = createRoot(rootElement);
    root.render(
      <StrictMode>
        <App />
      </StrictMode>
    );
  } catch (e: any) {
    console.error("Mounting error:", e);
    const errDiv = document.createElement('div');
    errDiv.style.cssText = 'padding:20px;color:red;text-align:center;';
    errDiv.innerText = "Falha crítica ao montar o aplicativo: " + e.message;
    rootElement.appendChild(errDiv);
  }
}

// Hub: o Wop é a fonte de usuários, níveis e catálogo (PO, PA e demais apps puxam daqui). Não há mais sync do PO no login.
// Botão discreto "Hub" só para admin (falha aqui nunca derruba o app).
try {
  const poSyncEl = document.createElement('div');
  poSyncEl.id = 'po-sync-root';
  document.body.appendChild(poSyncEl);
  createRoot(poSyncEl).render(<PoSyncAdminButton />);
} catch (error) {
  console.error('Botão Hub não iniciado:', error);
}
