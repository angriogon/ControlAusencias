import { useEffect, useMemo, useState } from 'react';
import type { AppData } from '../data/useAppData';
import type { Employee } from '../types';
import { addDays, daysInMonth, formatDate, iso, MONTHS, parseIso, todayIso } from '../lib/dates';
import {
  guardRows, guardTable, mondayOf, toHtml, toPlainText, vacationRows, vacationTable, type ExtractKind, type ExtractTable,
} from '../lib/extract';
import { copyText } from '../lib/groups';
import { Modal, useUi } from './ui';

type Mode = 'semana' | 'mes' | 'fechas';
const KINDS: [ExtractKind, string][] = [['guardias', '🛡️ Guardias (TS/TF)'], ['vacaciones', '🏖️ Vacaciones (V)']];

/** Rango del periodo elegido (semana de lunes a domingo, mes natural o fechas a mano). */
function rangeOf(mode: Mode, anchor: string, from: string, to: string): [string, string] {
  if (mode === 'semana') { const m = mondayOf(anchor); return [m, addDays(m, 6)]; }
  if (mode === 'mes') { const { y, m0 } = parseIso(anchor); return [iso(y, m0, 1), iso(y, m0, daysInMonth(y, m0))]; }
  return from <= to ? [from, to] : [to, from];
}

/**
 * «Enviar»: copia o exporta SOLO las guardias (TS/TF) o SOLO las vacaciones (V) de las
 * personas elegidas en un periodo, para mandarlas por correo. Ninguna otra clave ni nota.
 */
export function ExtractDialog({ data, initialKind = 'guardias', filters, onClose }: {
  data: AppData; initialKind?: ExtractKind;
  /** Filtros del calendario al abrir (se pueden cambiar aquí). */
  filters?: { equipo?: string; zona?: string; tl?: string };
  onClose: () => void;
}) {
  const { toast } = useUi();
  const today = todayIso();
  const [kind, setKind] = useState<ExtractKind>(initialKind);
  const [mode, setMode] = useState<Mode>(initialKind === 'guardias' ? 'semana' : 'mes');
  const [anchor, setAnchor] = useState(today);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 30));
  const [equipo, setEquipo] = useState(filters?.equipo ?? '');
  const [zona, setZona] = useState(filters?.zona ?? '');
  const [tl, setTl] = useState(filters?.tl ?? '');
  const [phone, setPhone] = useState(initialKind === 'guardias');
  const [busy, setBusy] = useState(false);

  const pickKind = (k: ExtractKind) => { setKind(k); setMode(k === 'guardias' ? 'semana' : 'mes'); setPhone(k === 'guardias'); };
  const [start, end] = rangeOf(mode, anchor, from, to);

  // Los años del periodo tienen que estar cargados
  const { loadYear } = data;
  useEffect(() => {
    for (let y = parseIso(start).y; y <= parseIso(end).y; y++) loadYear(y);
  }, [start, end, loadYear]);

  const active = useMemo(() => data.employees.filter((e) => e.activo), [data.employees]);
  const opts = (k: keyof Employee) => [...new Set(active.map((e) => String(e[k] ?? '')).filter(Boolean))].sort();
  const people = useMemo(() => active.filter((e) => (!equipo || e.equipo === equipo) && (!zona || e.zona === zona) && (!tl || e.teamLeader === tl)),
    [active, equipo, zona, tl]);

  const table: ExtractTable = useMemo(() => (kind === 'guardias'
    ? guardTable(guardRows(people, data.entries, start, end), start, end, phone)
    : vacationTable(vacationRows(people, data.entries, start, end), start, end, phone)),
  [kind, people, data.entries, start, end, phone]);

  const move = (dir: -1 | 1) => {
    if (mode === 'semana') setAnchor(addDays(anchor, dir * 7));
    else { const { y, m0 } = parseIso(anchor); const m = m0 + dir; setAnchor(iso(y + Math.floor(m / 12), ((m % 12) + 12) % 12, 1)); }
  };
  const periodLabel = mode === 'mes'
    ? `${MONTHS[parseIso(anchor).m0]} ${parseIso(anchor).y}`
    : `${formatDate(start)} – ${formatDate(end)}`;

  const copy = async () => {
    const text = toPlainText(table);
    let ok = false;
    try {
      // Con formato: al pegar en Outlook queda como tabla
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([toHtml(table)], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' }),
      })]);
      ok = true;
    } catch { ok = await copyText(text); }
    toast(ok ? `📋 Copiado: ${table.rows.length} fila(s). Pégalo en el correo.` : 'No se ha podido copiar.', ok ? 'ok' : 'error');
  };
  const excel = async () => {
    setBusy(true);
    try {
      const { exportExtract } = await import('../lib/extractExport');
      const name = `${kind === 'guardias' ? 'Guardias' : 'Vacaciones'} ${formatDate(start).replace(/\//g, '-')} a ${formatDate(end).replace(/\//g, '-')}.xlsx`;
      await exportExtract(table, name);
    } catch (e) { toast(`No se pudo exportar: ${(e as Error).message}`, 'error'); } finally { setBusy(false); }
  };

  const empty = kind === 'guardias' ? 'Nadie tiene TS ni TF en ese periodo.' : 'Nadie tiene vacaciones (V) en ese periodo.';
  return (
    <Modal title="📤 Enviar guardias o vacaciones" wide onClose={onClose} footer={<>
      <span className="muted small" style={{ marginRight: 'auto' }}>
        {kind === 'guardias' ? 'Solo se incluyen TS y TF.' : 'Solo se incluyen las vacaciones (V).'} Ninguna otra clave ni nota.
      </span>
      <button onClick={excel} disabled={busy || !table.rows.length}>{busy ? 'Generando…' : '⬇ Excel'}</button>
      <button className="primary" onClick={copy} disabled={!table.rows.length}>📋 Copiar</button>
    </>}>
      <div className="extract">
        <div className="seg extract-kind">
          {KINDS.map(([k, l]) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => pickKind(k)}>{l}</button>)}
        </div>
        <div className="inline-form">
          <div className="seg">
            {(['semana', 'mes', 'fechas'] as Mode[]).map((m) => (
              <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m === 'semana' ? 'Semana' : m === 'mes' ? 'Mes' : 'Fechas'}</button>
            ))}
          </div>
          {mode === 'fechas' ? (
            <>
              <label>Desde <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
              <label>Hasta <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
            </>
          ) : (
            <>
              <button className="icon-btn" onClick={() => move(-1)} aria-label="Anterior">‹</button>
              <b className="extract-period">{periodLabel}</b>
              <button className="icon-btn" onClick={() => move(1)} aria-label="Siguiente">›</button>
              <button className="link" onClick={() => setAnchor(today)}>{mode === 'semana' ? 'Esta semana' : 'Este mes'}</button>
            </>
          )}
        </div>
        <div className="inline-form">
          <select value={equipo} onChange={(e) => setEquipo(e.target.value)} aria-label="Equipo"><option value="">Todos los equipos</option>{opts('equipo').map((o) => <option key={o}>{o}</option>)}</select>
          <select value={zona} onChange={(e) => setZona(e.target.value)} aria-label="Zona"><option value="">Todas las zonas</option>{opts('zona').map((o) => <option key={o}>{o}</option>)}</select>
          <select value={tl} onChange={(e) => setTl(e.target.value)} aria-label="Team leader"><option value="">Todos los TL</option>{opts('teamLeader').map((o) => <option key={o}>{o}</option>)}</select>
          <label className="check"><input type="checkbox" checked={phone} onChange={(e) => setPhone(e.target.checked)} /> Incluir teléfono</label>
          <span className="muted small">{people.length} persona(s)</span>
        </div>
        {table.rows.length ? (
          <div className="table-scroll extract-preview">
            <table className="table small">
              <thead><tr>{table.headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} style={{ whiteSpace: 'pre-line' }}>{c}</td>)}</tr>)}</tbody>
            </table>
          </div>
        ) : <p className="muted extract-empty">{empty}</p>}
      </div>
    </Modal>
  );
}
