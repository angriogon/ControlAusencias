# Integrar Control de Ausencias en otra web (consola de operaciones)

La app es un **módulo** (`src/ControlAusencias.tsx`) más una envoltura para usarla suelta como PWA (`src/main.tsx` + `src/shell.css`). Hay dos formas de meterla en otra web.

## A · Dentro de un marco (iframe): lo más rápido

1. Compilar con la variable `VITE_EMBED_ORIGINS` con el origen de la consola, por ejemplo `https://consola.empresa.com` (varios, separados por comas; solo `https://`, o `http://localhost` para pruebas).
2. En la consola: `<iframe src="https://…/ControlAusencias/" style="width:100%;height:100%;border:0"></iframe>`.

Sin esa variable, la app se niega a dibujarse dentro de cualquier marco (protección contra «clickjacking»). Con ella, solo dentro de esas webs. El inicio de sesión sigue siendo el de la app.

## B · Como componente React (copiar el código)

Si la consola es React (18 o 19):

1. Copiar `src/` **sin** `main.tsx` ni `shell.css`, y añadir las dependencias de `package.json` (`@supabase/supabase-js`, `fflate`, `exceljs`).
2. Darle una altura al contenedor y usar el módulo:

   ```tsx
   import ControlAusencias from './control-ausencias/ControlAusencias';
   <div style={{ height: 'calc(100vh - 56px)' }}><ControlAusencias /></div>
   ```
3. Variables de compilación: `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (vacías = modo local de prueba). Si la consola tiene su propia política de seguridad (CSP), debe permitir en `connect-src` el host de Supabase (`https://…supabase.co` y `wss://…supabase.co`).

Qué hace y qué no hace el módulo:

- **No toca** `html` ni `body`, no registra service worker ni cambia la CSP: eso es de la web anfitriona.
- **Todo su estilo queda dentro de `.ca-root`**: no pisa los estilos de la consola y los genéricos de la consola (`button { … }`) no le afectan.
- Lo que guarda en el navegador (preferencias de vista) usa claves que empiezan por `ca-` y la base local `control-ausencias`.
- Los mensajes, ventanas y avisos usan `position: fixed`: ocupan la pantalla, no solo el contenedor.

## Aspecto: que se parezca a la consola

Los colores y redondeos son variables CSS. La consola puede cambiarlas sin tocar el código de la app:

```css
.ca-root {
  --ca-brand: #0b5cad;      /* barra superior, botones principales */
  --ca-brand-2: #1a73d9;    /* enlaces, foco, hoy */
  --ca-brand-soft: #e6f0fb; /* fondos suaves de selección */
  --ca-bg: #f5f7fa;         /* fondo general */
  --ca-panel: #ffffff;      /* tarjetas y ventanas */
  --ca-text: #1d2733;
  --ca-muted: #667085;
  --ca-line: #e3e7ee;
  --ca-line-strong: #c9d1dc;
  --ca-danger: #c0392b;
  --ca-ok: #1e8449;
  --ca-radius: 10px;
  font-family: inherit;     /* usar la letra de la consola */
}
```

Los colores de las **claves** (V, TS, B…) son datos de la app (Ajustes → Claves), no del tema.

## Pendiente cuando se conozca la consola

- **Inicio de sesión único**: si la consola entra con la cuenta de Microsoft de la empresa, Supabase admite ese proveedor (Azure / Entra ID). Hace falta que IT registre la aplicación en Entra ID; después la app tendría un botón «Entrar con Microsoft» y, como módulo, podría recibir la sesión de la consola.
- **Datos**: si la consola tiene su propio servidor, basta con escribir otra implementación de `DataStore` (`src/data/store.ts`); las pantallas no cambian.
