import { describe, expect, it } from 'vitest';
import { fillSiglas, makeSiglas } from './siglas';
import type { Employee } from '../types';

describe('siglas', () => {
  it('genera iniciales de nombre y apellidos', () => {
    expect(makeSiglas('ÁLVARO JOSÉ PEÑA MUÑOZ')).toBe('AJPM');
    expect(makeSiglas('LORENTE VIDAL, JUAN CARLOS(especialista)')).toBe('JCLV');
    expect(makeSiglas('NAVARRO DE LA TORRE, PABLO ANDRÉS')).toBe('PANT');
    expect(makeSiglas('MARTA SOLÍS (Organismo público) No cubrimos, si REMOTO')).toBe('MS');
    expect(makeSiglas('SERGIO MORALES RUIZ-TAGLE (In plant cliente)')).toBe('SMR');
    expect(makeSiglas('LAURA DE LA FUENTE MOLINA (Grupo A)')).toBe('LFM');
  });
  it('no repite siglas y respeta las ya puestas', () => {
    const e = (nombre: string, siglas = '') => ({ id: nombre, nombre, siglas } as Employee);
    const r = fillSiglas([e('Juan Pérez'), e('Julia Pinto'), e('Ana López', 'JP')]);
    expect(r.map((x) => x.siglas)).toEqual(['JP2', 'JP3', 'JP']);
  });
});
