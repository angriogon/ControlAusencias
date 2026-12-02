import { describe, expect, it } from 'vitest';
import { matches } from './search';

describe('búsqueda', () => {
  it('no distingue tildes ni mayúsculas', () => {
    expect(matches('pena', 'ÁLVARO JOSÉ PEÑA MUÑOZ')).toBe(true);
    expect(matches('GARCIA', 'Nuria Campos García')).toBe(true);
    expect(matches('muñoz', 'PENA MUNOZ')).toBe(true);
    expect(matches('', 'cualquiera')).toBe(true);
    expect(matches('madrid', 'Sevilla', undefined)).toBe(false);
  });
});
