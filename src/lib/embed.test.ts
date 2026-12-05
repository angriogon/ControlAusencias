import { describe, expect, it } from 'vitest';
import { embedAllowed, parseOrigins } from './embed';

describe('meter la app en un marco', () => {
  const allowed = parseOrigins(' https://consola.ejemplo.com/ , http://evil.com, https://otra.ejemplo.com/ruta, http://localhost:5173');
  it('solo acepta orígenes https (o localhost) sin ruta', () => {
    expect(allowed).toEqual(['https://consola.ejemplo.com', 'http://localhost:5173']);
    expect(parseOrigins(undefined)).toEqual([]);
  });
  it('sin lista, nunca', () => {
    expect(embedAllowed([], ['https://consola.ejemplo.com'], '')).toBe(false);
  });
  it('todos los antepasados deben estar en la lista', () => {
    expect(embedAllowed(allowed, ['https://consola.ejemplo.com'], '')).toBe(true);
    expect(embedAllowed(allowed, ['https://consola.ejemplo.com', 'https://malo.com'], '')).toBe(false);
    expect(embedAllowed(allowed, [], 'https://consola.ejemplo.com/')).toBe(false);
  });
  it('sin ancestorOrigins usa el referrer', () => {
    expect(embedAllowed(allowed, null, 'https://consola.ejemplo.com/herramientas')).toBe(true);
    expect(embedAllowed(allowed, null, 'https://malo.com/')).toBe(false);
    expect(embedAllowed(allowed, null, '')).toBe(false);
  });
});
