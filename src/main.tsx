// Envoltura de la app suelta (PWA en GitHub Pages). El módulo en sí es ControlAusencias.tsx.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import ControlAusencias from './ControlAusencias';
import { embedAllowed, parseOrigins } from './lib/embed';
import './shell.css';

// Instalable como app de escritorio (PWA) y se actualiza sola al publicar una versión nueva.
registerSW({ immediate: true });

/*
 * Protección contra «clickjacking»: GitHub Pages no permite la cabecera que lo impide
 * (frame-ancestors / X-Frame-Options), así que si otra web mete la app dentro de un
 * marco, no se dibuja nada y se ofrece abrirla en su propia ventana. Excepción: las
 * webs de VITE_EMBED_ORIGINS (la consola de operaciones), ver lib/embed.ts.
 */
const framed = (() => { try { return window.self !== window.top; } catch { return true; } })();
const allowedHere = framed && embedAllowed(
  parseOrigins(import.meta.env.VITE_EMBED_ORIGINS as string | undefined),
  location.ancestorOrigins ? Array.from(location.ancestorOrigins) : null,
  document.referrer,
);

const root = document.getElementById('root')!;
if (framed && !allowedHere) {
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
      <ControlAusencias />
    </StrictMode>,
  );
}
