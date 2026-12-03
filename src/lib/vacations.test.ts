import { describe, expect, it } from 'vitest';
import { allowance, parseVacConfig, prepareYear, setPersonYear, usedByYear, vacBalance, type VacConfig } from './vacations';
import type { Employee, Entry } from '../types';

const emp = (id: string, nombre: string, dias = 25, vp = 3): Employee => ({
  id, nombre, siglas: '', telefono: '', extension: '', almacen: '', teamLeader: '', equipo: '', zona: '', guardias: '', sede: '',
  diasVacaciones: dias, vpPendientes: vp, diasLh: 0, notas: '', orden: 0, activo: true,
});
const entries = (list: [string, string, string][]) =>
  new Map<string, Entry>(list.map(([id, date, code]) => [`${id}|${date}`, { employeeId: id, date, code }]));

describe('vacaciones por año', () => {
  const a = emp('a', 'Ana Gil');
  const cfg = parseVacConfig(undefined, 2026);

  it('sin ajustes: el año de la ficha usa la ficha; los demás, la ficha sin VP', () => {
    expect(allowance(cfg, a, 2026)).toMatchObject({ dias: 25, vp: 3, diasFrom: 'ficha', vpFrom: 'ficha' });
    expect(allowance(cfg, a, 2027)).toMatchObject({ dias: 25, vp: 0 });
  });

  it('días por defecto del año y ajuste de la persona (por nombre, sin tildes)', () => {
    let c: VacConfig = { ...cfg, porDefecto: { 2027: 23 } };
    expect(allowance(c, a, 2027)).toMatchObject({ dias: 23, diasFrom: 'año' });
    c = setPersonYear(c, emp('x', 'ANA  GIL'), 2027, { dias: 24 });
    expect(allowance(c, a, 2027)).toMatchObject({ dias: 24, diasFrom: 'persona' });
    c = setPersonYear(c, a, 2027, { dias: undefined });
    expect(c.personas).toEqual({});
  });

  it('V descuenta de los días y VP de la VP, solo del año pedido', () => {
    const used = usedByYear(entries([['a', '2026-08-03', 'V'], ['a', '2026-08-04', 'V'], ['a', '2026-01-10', 'VP'], ['a', '2025-12-29', 'V']]), 2026);
    expect(vacBalance(cfg, a, 2026, used)).toMatchObject({ usedV: 2, usedVP: 1, left: 23, vpLeft: 2 });
  });

  it('preparar el año siguiente: congela el que se cierra, fija los días de RRHH y pasa lo que sobra a VP', () => {
    const used = usedByYear(entries([['a', '2026-08-03', 'V']]), 2026);
    const c = prepareYear(cfg, [a], used, 2026, 23, true);
    expect(c.porDefecto['2027']).toBe(23);
    expect(allowance(c, { ...a, diasVacaciones: 30 }, 2026)).toMatchObject({ dias: 25, vp: 3 }); // congelado
    expect(allowance(c, a, 2027)).toMatchObject({ dias: 23, vp: 24 });
    expect(allowance(prepareYear(cfg, [a], used, 2026, 23, false), a, 2027).vp).toBe(0);
  });

  it('lee con seguridad un ajuste dañado', () => {
    expect(parseVacConfig({ porDefecto: { 2027: 'x' }, personas: { k: { 2027: { dias: 'y' } } } }, 2026))
      .toEqual({ anioFicha: 2026, porDefecto: {}, personas: {} });
  });
});
