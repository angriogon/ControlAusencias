import type { Employee, Entry } from '../types';
import { personKey } from './excelSync';

/**
 * Vacaciones por año (se reinician el 1 de enero con los días que decida RRHH).
 * Se guarda en el ajuste compartido «vacaciones», por NOMBRE de persona (como los
 * grupos: sobrevive a reimportar el Excel). Para cada año y persona:
 *   días = ajuste de esa persona · o días por defecto del año · o el valor de su ficha (Excel)
 *   VP   = ajuste de esa persona · o la VP de su ficha si es el año de la ficha · o 0
 * V descuenta de los días del año; VP, de las vacaciones pendientes del año anterior.
 */
export interface VacYear { dias?: number; vp?: number }
export interface VacConfig {
  /** Año al que corresponden los días y la VP de las fichas (los del Excel). */
  anioFicha: number;
  /** Días por defecto de cada año, decididos por RRHH: { "2027": 23 }. */
  porDefecto: Record<string, number>;
  /** personKey(nombre) → año → ajuste. */
  personas: Record<string, Record<string, VacYear>>;
}

export const defaultVacConfig = (year = new Date().getFullYear()): VacConfig => ({ anioFicha: year, porDefecto: {}, personas: {} });

export function parseVacConfig(raw: unknown, year = new Date().getFullYear()): VacConfig {
  const o = (raw ?? {}) as Partial<VacConfig>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  const porDefecto: Record<string, number> = {};
  for (const [y, v] of Object.entries(o.porDefecto ?? {})) { const n = num(v); if (n != null) porDefecto[y] = n; }
  const personas: VacConfig['personas'] = {};
  for (const [k, years] of Object.entries(o.personas ?? {})) {
    for (const [y, v] of Object.entries(years ?? {})) {
      const dias = num((v as VacYear)?.dias), vp = num((v as VacYear)?.vp);
      if (dias == null && vp == null) continue;
      (personas[k] ??= {})[y] = { ...(dias != null ? { dias } : {}), ...(vp != null ? { vp } : {}) };
    }
  }
  return { anioFicha: num(o.anioFicha) ?? year, porDefecto, personas };
}

/** De dónde sale el número: para enseñarlo en pantalla. */
export type VacSource = 'persona' | 'año' | 'ficha';
export interface VacAllowance { dias: number; vp: number; diasFrom: VacSource; vpFrom: VacSource }

export function allowance(cfg: VacConfig, emp: Pick<Employee, 'nombre' | 'diasVacaciones' | 'vpPendientes'>, year: number): VacAllowance {
  const own = cfg.personas[personKey(emp.nombre)]?.[String(year)];
  const def = cfg.porDefecto[String(year)];
  const dias = own?.dias ?? def ?? emp.diasVacaciones;
  const diasFrom: VacSource = own?.dias != null ? 'persona' : def != null ? 'año' : 'ficha';
  const vp = own?.vp ?? (year === cfg.anioFicha ? emp.vpPendientes : 0);
  const vpFrom: VacSource = own?.vp != null ? 'persona' : year === cfg.anioFicha ? 'ficha' : 'año';
  return { dias, vp, diasFrom, vpFrom };
}

/** Días V y VP usados por persona en un año. */
export function usedByYear(entries: Map<string, Entry>, year: number): Map<string, { v: number; vp: number }> {
  const out = new Map<string, { v: number; vp: number }>();
  const prefix = `${year}-`;
  for (const e of entries.values()) {
    if (!e.date.startsWith(prefix) || (e.code !== 'V' && e.code !== 'VP')) continue;
    const u = out.get(e.employeeId) ?? { v: 0, vp: 0 };
    if (e.code === 'V') u.v++; else u.vp++;
    out.set(e.employeeId, u);
  }
  return out;
}

export interface VacBalance extends VacAllowance { usedV: number; usedVP: number; left: number; vpLeft: number }

export function vacBalance(cfg: VacConfig, emp: Employee, year: number, used: Map<string, { v: number; vp: number }>): VacBalance {
  const a = allowance(cfg, emp, year);
  const u = used.get(emp.id) ?? { v: 0, vp: 0 };
  return { ...a, usedV: u.v, usedVP: u.vp, left: a.dias - u.v, vpLeft: a.vp - u.vp };
}

/** Pone (o quita, con undefined) el ajuste de una persona para un año. */
export function setPersonYear(cfg: VacConfig, emp: Pick<Employee, 'nombre'>, year: number, v: VacYear): VacConfig {
  const k = personKey(emp.nombre);
  const years = { ...cfg.personas[k] };
  const merged = { ...years[String(year)], ...v };
  const clean: VacYear = {};
  if (merged.dias != null) clean.dias = merged.dias;
  if (merged.vp != null) clean.vp = merged.vp;
  if (clean.dias == null && clean.vp == null) delete years[String(year)]; else years[String(year)] = clean;
  const personas = { ...cfg.personas };
  if (Object.keys(years).length) personas[k] = years; else delete personas[k];
  return { ...cfg, personas };
}

/**
 * Preparar el año siguiente (reinicio del 1 de enero):
 *  - fija los días por defecto del año nuevo (los de RRHH);
 *  - congela los días y la VP del año que se cierra (para que no cambien si luego cambia la ficha);
 *  - opcionalmente pasa como VP del año nuevo lo que le sobre a cada persona.
 */
export function prepareYear(cfg: VacConfig, employees: Employee[], used: Map<string, { v: number; vp: number }>,
  closing: number, defaultDays: number, carryOver: boolean): VacConfig {
  let next: VacConfig = { ...cfg, porDefecto: { ...cfg.porDefecto, [String(closing + 1)]: defaultDays } };
  for (const e of employees) {
    const b = vacBalance(cfg, e, closing, used);
    next = setPersonYear(next, e, closing, { dias: b.dias, vp: b.vp });
    if (carryOver) next = setPersonYear(next, e, closing + 1, { vp: Math.max(0, b.left) });
  }
  return next;
}
