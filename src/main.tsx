import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import './styles.css';

// Instalable como app de escritorio (PWA) y se actualiza sola al publicar una versión nueva.
registerSW({ immediate: true });

/*
 * Protección contra «clickjacking»: GitHub Pages no permite la cabecera que lo impide
 * (frame-ancestors / X-Frame-Options), así que si otra web mete la app dentro de un
 * marco, no se dibuja nada y se ofrece abrirla en su propia ventana.
 */
const framed = (() => { try { return window.self !== window.top; } catch { return true; } })();

const root = document.getElementById('root')!;
if (framed) {
  root.innerHTML = '';
  const p = document.createElement('p');
  p.style.cssText = 'font: 16px system-ui, sans-serif; padding: 24px';
  const a = document.createElement('a');
  a.href = location.href;
  a.target = '_top';
  a.rel = 'noopener';
  a.textContent = 'Abrir Control de Ausencias en su propia ventana';
  p.append('Por seguridad, esta aplicación no se puede usar dentro de otra página. ', a);
  root.append(p);
} else {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
