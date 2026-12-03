import { describe, expect, it } from 'vitest';
import { guardRows, guardTable, mondayOf, toHtml, toPlainText, vacationRows, vacationTable } from './extract';
import type { Employee, Entry } from '../types';

const emp = (id: string, nombre: string): Employee => ({
  id, nombre, siglas: '', telefono: '600 000 000', extension: '', almacen: '', teamLeader: '', equipo: 'TEC.P', zona: 'Occ',
  guardias: '', sede: 'Huelva', diasVacaciones: 25, vpPendientes: 0, diasLh: 0, notas: '', orden: 0, activo: true,
});
const entries = (list: [string, string, string][]) =>
  new Map<string, Entry>(list.map(([id, date, code]) => [`${id}|${date}`, { employeeId: id, date, code }]));

const a = emp('a', 'Ana Gil');
const b = emp('b', 'Bruno Sanz');

describe('guardias (TS/TF)', () => {
  it('solo salen TS y TF, por fecha', () => {
    const en = entries([['a', '2026-12-05', 'TS'], ['b', '2026-12-08', 'TF'], ['a', '2026-12-07', 'V'], ['b', '2026-12-05', 'PC']]);
    const rows = guardRows([a, b], en, '2026-12-01', '2026-12-31');
    expect(rows.map((r) => [r.date, r.code, r.emp.id])).toEqual([['2026-12-05', 'TS', 'a'], ['2026-12-08', 'TF', 'b']]);
  });
  it('la tabla lleva el teléfono solo si se pide', () => {
    const rows = guardRows([a], entries([['a', '2026-12-05', 'TS']]), '2026-12-01', '2026-12-07');
    expect(guardTable(rows, '2026-12-01', '2026-12-07', true).headers).toContain('Teléfono');
    expect(guardTable(rows, '2026-12-01', '2026-12-07', false).headers).not.toContain('Teléfono');
    expect(guardTable(rows, '2026-12-01', '2026-12-07', true).rows[0]).toEqual(['Sáb 05/12/2026', 'TS · trabaja sábado', 'Ana Gil', 'Occ', 'Huelva', '600 000 000']);
  });
});

describe('vacaciones (V)', () => {
  it('une los tramos separados por fin de semana o festivo y cuenta solo los días V', () => {
    // Lunes 7 a viernes 11, fin de semana, FN el lunes 14, martes 15 a miércoles 16
    const en = entries([
      ...['07', '08', '09', '10', '11', '15', '16'].map((d) => ['a', `2026-12-${d}`, 'V'] as [string, string, string]),
      ['a', '2026-12-14', 'FN'],
    ]);
    const [r] = vacationRows([a], en, '2026-12-01', '2026-12-31');
    expect(r.ranges).toEqual([{ from: '2026-12-07', to: '2026-12-16', days: 7 }]);
  });
  it('un día laborable sin V corta el periodo; otras claves no salen', () => {
    const en = entries([['a', '2026-12-07', 'V'], ['a', '2026-12-09', 'V'], ['a', '2026-12-08', 'B'], ['b', '2026-12-07', 'TS']]);
    const rows = vacationRows([a, b], en, '2026-12-01', '2026-12-31');
    expect(rows).toHaveLength(1);
    expect(rows[0].ranges.map((x) => [x.from, x.to])).toEqual([['2026-12-07', '2026-12-07'], ['2026-12-09', '2026-12-09']]);
  });
  it('la tabla no incluye el teléfono por defecto', () => {
    const t = vacationTable(vacationRows([a], entries([['a', '2026-12-07', 'V']]), '2026-12-01', '2026-12-31'), '2026-12-01', '2026-12-31', false);
    expect(t.headers).toEqual(['Técnico', 'Zona', 'Vacaciones (V)', 'Días']);
    expect(t.rows[0][2]).toBe('Lun 07/12/2026 (1 día)');
  });
});

describe('formatos para copiar', () => {
  it('HTML escapado y texto plano con tabuladores', () => {
    const t = { title: 'Prueba', headers: ['A', 'B'], rows: [['<b>x</b>', 'línea1\nlínea2']] };
    expect(toHtml(t)).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(toHtml(t)).toContain('línea1<br>línea2');
    expect(toPlainText(t).split('\n')).toEqual(['Prueba', '', 'A\tB', '<b>x</b>\tlínea1 · línea2']);
  });
  it('lunes de la semana', () => {
    expect(mondayOf('2026-12-06')).toBe('2026-11-30'); // domingo → lunes anterior
    expect(mondayOf('2026-12-07')).toBe('2026-12-07');
  });
});
