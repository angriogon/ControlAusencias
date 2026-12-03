import type { Employee, Entry } from '../types';
import { addDays, dateRange, formatDate, isWeekend, weekday } from './dates';

/**
 * «Enviar»: extraer SOLO unas claves del calendario para mandarlas por correo.
 *  - Guardias: TS y TF (quién está de guardia cada día), para Soporte Nivel 1.
 *  - Vacaciones: V agrupadas en periodos, para team leaders y compañeros de zona.
 * Nunca sale ninguna otra clave ni nota.
 */
export type ExtractKind = 'guardias' | 'vacaciones';
export const GUARD_CODES = ['TS', 'TF'];
const DAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

export interface GuardRow { date: string; code: string; emp: Employee }

/** Guardias (TS/TF) del periodo, por fecha y nombre. */
export function guardRows(employees: Employee[], entries: Map<string, Entry>, from: string, to: string): GuardRow[] {
  const out: GuardRow[] = [];
  for (const date of dateRange(from, to)) {
    for (const emp of employees) {
      const code = entries.get(`${emp.id}|${date}`)?.code;
      if (code && GUARD_CODES.includes(code)) out.push({ date, code, emp });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code) || a.emp.nombre.localeCompare(b.emp.nombre));
}

export interface VacRange { from: string; to: string; days: number }
export interface VacRow { emp: Employee; ranges: VacRange[]; days: number }

/**
 * Vacaciones (V) del periodo agrupadas en tramos. Dos tramos separados solo por fin de
 * semana o festivo (FN/FL) sin otra clave son un único periodo: «lunes 7 a viernes 18».
 * `days` cuenta solo los días marcados con V.
 */
export function vacationRows(employees: Employee[], entries: Map<string, Entry>, from: string, to: string): VacRow[] {
  const out: VacRow[] = [];
  for (const emp of employees) {
    const ranges: VacRange[] = [];
    let cur: VacRange | null = null;
    for (const date of dateRange(from, to)) {
      const code = entries.get(`${emp.id}|${date}`)?.code;
      if (code === 'V') {
        if (cur) { cur.to = date; cur.days++; } else { cur = { from: date, to: date, days: 1 }; ranges.push(cur); }
      } else if (cur && (code === 'FN' || code === 'FL' || (!code && isWeekend(date)))) {
        // fin de semana o festivo dentro de unas vacaciones: el periodo sigue
      } else {
        cur = null;
      }
    }
    if (ranges.length) out.push({ emp, ranges, days: ranges.reduce((s, r) => s + r.days, 0) });
  }
  return out.sort((a, b) => a.emp.nombre.localeCompare(b.emp.nombre));
}

/** «Sáb 12/12/2026» */
export const dayLabel = (d: string) => `${DAY_NAMES[weekday(d)].slice(0, 3)} ${formatDate(d)}`;
export const rangeLabel = (r: VacRange) =>
  r.from === r.to ? `${dayLabel(r.from)} (1 día)` : `${dayLabel(r.from)} – ${dayLabel(r.to)} (${r.days} días)`;

/** Tabla lista para copiar o exportar: cabeceras + filas de texto. */
export interface ExtractTable { title: string; headers: string[]; rows: string[][] }

export function guardTable(rows: GuardRow[], from: string, to: string, withPhone: boolean): ExtractTable {
  const headers = ['Fecha', 'Clave', 'Técnico', 'Zona', 'Sede', ...(withPhone ? ['Teléfono'] : [])];
  return {
    title: `Guardias (TS/TF) del ${formatDate(from)} al ${formatDate(to)}`,
    headers,
    rows: rows.map((r) => [dayLabel(r.date), r.code === 'TS' ? 'TS · trabaja sábado' : 'TF · trabaja festivo', r.emp.nombre, r.emp.zona, r.emp.sede,
      ...(withPhone ? [r.emp.telefono] : [])]),
  };
}

export function vacationTable(rows: VacRow[], from: string, to: string, withPhone: boolean): ExtractTable {
  const headers = ['Técnico', 'Zona', 'Vacaciones (V)', 'Días', ...(withPhone ? ['Teléfono'] : [])];
  return {
    title: `Vacaciones del ${formatDate(from)} al ${formatDate(to)}`,
    headers,
    rows: rows.map((r) => [r.emp.nombre, r.emp.zona, r.ranges.map(rangeLabel).join('\n'), String(r.days), ...(withPhone ? [r.emp.telefono] : [])]),
  };
}

/** Texto plano (tabuladores): se pega bien en Excel, Teams o un correo de texto. */
export function toPlainText(t: ExtractTable): string {
  const esc = (s: string) => s.replace(/\t/g, ' ').replace(/\n/g, ' · ');
  return [t.title, '', t.headers.join('\t'), ...t.rows.map((r) => r.map(esc).join('\t'))].join('\n');
}

/** HTML (tabla con bordes): al pegar en Outlook queda como tabla. Todo el texto escapado. */
export function toHtml(t: ExtractTable): string {
  const e = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
  const cell = 'border:1px solid #9aa7b8;padding:4px 8px;font:13px Calibri,Arial,sans-serif;vertical-align:top';
  return `<p style="font:bold 14px Calibri,Arial,sans-serif">${e(t.title)}</p>`
    + `<table style="border-collapse:collapse"><tr>${t.headers.map((h) => `<th style="${cell};background:#dce6f1;text-align:left">${e(h)}</th>`).join('')}</tr>`
    + t.rows.map((r) => `<tr>${r.map((c) => `<td style="${cell}">${e(c)}</td>`).join('')}</tr>`).join('')
    + '</table>';
}

/** Lunes de la semana de una fecha. */
export const mondayOf = (d: string) => addDays(d, -((weekday(d) + 6) % 7));
