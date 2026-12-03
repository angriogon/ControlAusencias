import { useMemo, useState } from 'react';
import type { AppData } from '../data/useAppData';
import type { Employee } from '../types';
import { Modal } from '../components/ui';
import { formatDate } from '../lib/dates';
import { useAdmin } from '../components/admin';
import { useUi } from '../components/ui';
import { setPersonYear, usedByYear, vacBalance } from '../lib/vacations';

/** Ficha rápida: datos de contacto y resumen del año de una persona. */
export function EmployeeCard({ emp, year, data, onClose, onEdit }: {
  emp: Employee; year: number; data: AppData; onClose: () => void; onEdit: () => void;
}) {
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of data.entries.values()) {
      if (e.employeeId === emp.id && e.date.startsWith(`${year}-`)) m.set(e.code, (m.get(e.code) ?? 0) + 1);
    }
    return m;
  }, [data.entries, emp.id, year]);
  const yearNotes = useMemo(() => [...data.notes.values()]
    .filter((n) => n.employeeId === emp.id && n.date.startsWith(`${year}-`))
    .sort((a, b) => b.date.localeCompare(a.date)), [data.notes, emp.id, year]);
  const admin = useAdmin();
  const { toast } = useUi();
  const bal = useMemo(() => vacBalance(data.vacCfg, emp, year, usedByYear(data.entries, year)), [data.vacCfg, data.entries, emp, year]);
  const [adjust, setAdjust] = useState<{ dias: string; vp: string } | null>(null);
  const saveAdjust = async () => {
    if (!adjust || !(await admin.requestAdmin('Cambiar las vacaciones requiere el modo administrador.'))) return;
    const n = (x: string) => (x.trim() === '' ? undefined : Math.max(0, Math.min(99, Number(x))));
    try {
      await data.saveVacCfg(setPersonYear(data.vacCfg, emp, year, { dias: n(adjust.dias), vp: n(adjust.vp) }), `Vacaciones ${year}: ${emp.nombre}`);
      toast('Vacaciones guardadas');
      setAdjust(null);
    } catch (err) { toast((err as Error).message, 'error'); }
  };

  const rows: [string, string][] = [
    ['Siglas', emp.siglas], ['Teléfono', emp.telefono], ['Extensión', emp.extension], ['Equipo', emp.equipo], ['Zona', emp.zona],
    ['Sede', emp.sede], ['Almacén VK', emp.almacen], ['Team leader', emp.teamLeader], ['Guardias', emp.guardias], ['Notas', emp.notas],
  ];

  return (
    <Modal title={emp.nombre} onClose={onClose} footer={<>
      <button onClick={onClose}>Cerrar</button>
      {data.canEdit && <button className="primary" onClick={onEdit}>Editar ficha</button>}
    </>}>
      <dl className="card-dl">
        {rows.filter(([, val]) => val).map(([k, val]) => (
          <div key={k}><dt>{k}</dt><dd>{k === 'Teléfono' ? <a href={`tel:${val.replace(/[^\d+]/g, '').slice(0, 12)}`}>{val}</a> : val}</dd></div>
        ))}
      </dl>
      <h3>Año {year}</h3>
      <div className="stats">
        <div className="stat"><b>{bal.left}</b><span>vacaciones pendientes<br />({bal.usedV} de {bal.dias} usadas)</span></div>
        <div className="stat"><b>{bal.vpLeft}</b><span>VP año anterior pendientes<br />({bal.usedVP} de {bal.vp} usadas)</span></div>
      </div>
      {data.canEdit && !adjust && (
        <button className="link small" onClick={() => setAdjust({ dias: String(bal.dias), vp: String(bal.vp) })}>
          {admin.active ? '' : '🔒 '}Ajustar días o VP de {year}
        </button>
      )}
      {adjust && (
        <div className="inline-form vac-adjust">
          <label>Días {year} <input type="number" min={0} max={99} className="vac-input" value={adjust.dias} onChange={(e) => setAdjust({ ...adjust, dias: e.target.value })} /></label>
          <label>VP <input type="number" min={0} max={99} className="vac-input" value={adjust.vp} onChange={(e) => setAdjust({ ...adjust, vp: e.target.value })} /></label>
          <button onClick={() => setAdjust(null)}>Cancelar</button>
          <button className="primary" onClick={saveAdjust}>Guardar</button>
        </div>
      )}
      <div className="legend compact">
        {data.codes.filter((c) => counts.has(c.code)).map((c) => (
          <span key={c.code} className="legend-item" title={c.label}>
            <span className="chip small" style={{ background: c.color, color: c.textColor }}>{c.code}</span>
            {c.label}: <b>{counts.get(c.code)}</b>
          </span>
        ))}
        {!counts.size && <span className="muted">Sin marcas este año.</span>}
      </div>
      {yearNotes.length > 0 && (
        <>
          <h3>Notas de {year} ({yearNotes.length})</h3>
          <ul className="note-list">
            {yearNotes.map((n) => (
              <li key={n.date}><b>{formatDate(n.date)}</b>{n.text}{n.author && <span className="muted small"> — {n.author}</span>}</li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}
