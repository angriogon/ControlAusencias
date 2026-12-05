import App from './App';
import './styles.css';

/**
 * El MÓDULO «Control de Ausencias»: lo que se copia a otra web (p. ej. la consola de
 * operaciones). No toca html ni body, no registra service worker y todo su estilo
 * queda dentro de .ca-root. Ocupa el alto de su contenedor: dale una altura.
 * Para que tome el aspecto de la web anfitriona, cambia las variables --ca-*
 * (ver el principio de styles.css).
 */
export default function ControlAusencias({ className }: { className?: string }) {
  return (
    <div className={className ? `ca-root ${className}` : 'ca-root'}>
      <App />
    </div>
  );
}
