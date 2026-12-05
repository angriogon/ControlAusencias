/**
 * ¿Se puede dibujar la app dentro de un marco (iframe)?
 * Por defecto no (protección contra «clickjacking»). Para meterla en la consola de
 * operaciones se añaden sus orígenes en VITE_EMBED_ORIGINS (separados por comas,
 * p. ej. «https://consola.empresa.com»): solo esas webs pueden contenerla.
 * Cada antepasado del marco tiene que estar en la lista.
 */
export function parseOrigins(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter((s) => /^https:\/\/[^/\s]+$/.test(s) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(s));
}

/**
 * ancestors: los orígenes de quienes contienen la app (location.ancestorOrigins en
 * Edge/Chrome/Safari). Si el navegador no los da (Firefox), se usa el del referrer,
 * que solo vale cuando hay un único nivel de marco.
 */
export function embedAllowed(allowed: string[], ancestors: string[] | null, referrer: string): boolean {
  if (!allowed.length) return false;
  if (ancestors) return ancestors.length > 0 && ancestors.every((o) => allowed.includes(o));
  try { return allowed.includes(new URL(referrer).origin); } catch { return false; }
}
