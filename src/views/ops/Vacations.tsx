import { useEffect, useMemo, useState } from 'react';
import type { AppData } from '../../data/useAppData';
import type { Employee } from '../../types';
import { Modal, useUi } from '../../components/ui';
import { useAdmin } from '../../components/admin';
import { ExtractDialog } from '../../components/ExtractDialog';
import { matches } from '../../lib/search';
import { prepareYear, setPersonYear, usedByYear, vacBalance, type VacConfig, type VacSource } from '../../lib/vacations';

const SOURCE: Record<VacSource, string> = { persona: 'Ajustado para esta persona', año: 'Días por defecto del año (RRHH)', ficha: 'De la ficha (Excel)' };

/**
 * Vacaciones por año: días (RRHH) y VP de cada persona, usados y pendientes, con el año
 * anterior y el siguiente al lado. En modo administrador se ajustan aquí mismo y se
 * prepara el año nuevo (reinicio del 1 de enero).
 */
export function Vacations({ data }: { data: AppData }) {
  const { toast } = useUi();
  const admin = useAdmin();
  const [year, setYear] = useState(new Date().getFullYear());
  const [cfg, setCfg] = useState<VacConfig>(data.vacCfg);
  const [q, setQ] = useState('');
  const [equipo, setEquipo] = useState('');
  const [zona, setZona] = useState('');
  const [busy, setBusy] = useState(false);
  const [prep, setPrep] = useState(false);
  const [send, setSend] = useState(false);
  useEffect(() => setCfg(data.vacCfg), [data.vacCfg]);
  const { loadYear } = data;
  useEffect(() => { loadYear(year - 1); loadYear(year); loadYear(year + 1); }, [year, loadYear]);

  const dirty = JSON.stringify(cfg) !== JSON.stringify(data.vacCfg);
  const edit = admin.active && data.canEdit;
  const active = useMemo(() => data.employees.filter((e) => e.activo), [data.employees]);
  const opts = (k: keyof Employee) => [...new Set(active.map((e) => String(e[k] ?? '')).filter(Boolean))].sort();
  const people = active.filter((e) => (!equipo || e.equipo === equipo) && (!zona || e.zona === zona) && matches(q, e.nombre, e.siglas, e.zona));
  const used = useMemo(() => ({
    prev: usedByYear(data.entries, year - 1), cur: usedByYear(data.entries, year), next: usedByYear(data.entries, year + 1),
  }), [data.entries, year]);
  // Un año sin ninguna marca en la app (p. ej. antes de empezar a usarla) no tiene saldo que enseñar
  const prevHasData = useMemo(() => [...data.entries.values()].some((x) => x.date.startsWith(`${year - 1}-`)), [data.entries, year]);

  const setNum = (e: Employee, y: number, field: 'dias' | 'vp', raw: string) => {
    const v = raw.trim() === '' ? undefined : Math.max(0, Math.min(99, Math.round(Number(raw) * 2) / 2));
    if (v !== undefined && !Number.isFinite(v)) return;
    setCfg((c) => setPersonYear(c, e, y, { [field]: v }));
  };
  const setDefault = (raw: string) => {
    const v = Number(raw);
    setCfg((c) => {
      const porDefecto = { ...c.porDefecto };
      if (raw.trim() === '' || !Number.isFinite(v)) delete porDefecto[String(year)]; else porDefecto[String(year)] = Math.max(0, Math.min(99, v));
      return { ...c, porDefecto };
    });
  };
  const save = async (next: VacConfig, label: string) => {
    if (!(await admin.requestAdmin('Cambiar las vacaciones requiere el modo administrador.'))) return false;
    setBusy(true);
    try { await data.saveVacCfg(next, label); toast('Vacaciones guardadas'); return true; }
    catch (err) { toast((err as Error).message, 'error'); return false; } finally { setBusy(false); }
  };

  const numCell = (e: Employee, y: number, field: 'dias' | 'vp', value: number, from: VacSource) => (edit
    ? <input type="number" min={0} max={99} step={0.5} className={`vac-input src-${from}`} value={value} title={SOURCE[from]}
        aria-label={`${field === 'dias' ? 'Días' : 'VP'} ${y} de ${e.nombre}`} onChange={(ev) => setNum(e, y, field, ev.target.value)} />
    : <span className={`src-${from}`} title={SOURCE[from]}>{value}</span>);

  return (
    <div className="vacations">
      <div className="inline-form">
        <button className="icon-btn" onClick={() => setYear(year - 1)} aria-label="Año anterior">‹</button>
        <b className="year">{year}</b>
        <button className="icon-btn" onClick={() => setYear(year + 1)} aria-label="Año siguiente">›</button>
        <input className="search" placeholder="🔍 Buscar…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 180 }} />
        <select value={equipo} onChange={(e) => setEquipo(e.target.value)} aria-label="Equipo"><option value="">Todos los equipos</option>{opts('equipo').map((o) => <option key={o}>{o}</option>)}</select>
        <select value={zona} onChange={(e) => setZona(e.target.value)} aria-label="Zona"><option value="">Todas las zonas</option>{opts('zona').map((o) => <option key={o}>{o}</option>)}</select>
        <span className="spacer" />
        <button onClick={() => setSend(true)} title="Copiar o exportar solo las vacaciones (V) de estas personas">📤 Enviar vacaciones</button>
        <button onClick={() => setPrep(true)} disabled={!data.canEdit} title={`Reinicio del 1 de enero: días de ${year + 1} y VP`}>{admin.active ? '' : '🔒 '}🔁 Preparar {year + 1}</button>
      </div>

      <p className="muted small vac-help">
        Días por defecto de {year} (los fija RRHH):{' '}
        {edit
          ? <input type="number" min={0} max={99} className="vac-input" value={cfg.porDefecto[String(year)] ?? ''} placeholder="ficha" onChange={(e) => setDefault(e.target.value)} aria-label={`Días por defecto de ${year}`} />
          : <b>{cfg.porDefecto[String(year)] ?? 'los de cada ficha'}</b>}
        {' · '}<span className="src-persona">negrita</span> = ajustado para la persona · <span className="src-ficha">gris</span> = de la ficha (Excel).
        {!admin.active && ' Para cambiar días o VP, activa el modo administrador.'}
      </p>

      <div className="table-scroll">
        <table className="table vac-table">
          <thead>
            <tr className="vac-years">
              <th />
              <th className="num yr-side">{year - 1}</th>
              <th className="num yr-cur" colSpan={5}>{year}</th>
              <th className="num yr-side" colSpan={2}>{year + 1}</th>
            </tr>
            <tr>
              <th>Persona</th>
              <th className="num yr-side" title={`Vacaciones que le quedaron en ${year - 1}`}>Quedaron</th>
              <th className="num yr-cur" title="Días de vacaciones del año">Días</th>
              <th className="num yr-cur" title="Vacaciones pendientes del año anterior (VP)">VP</th>
              <th className="num yr-cur" title="Días marcados con V">V usadas</th>
              <th className="num yr-cur" title="Días marcados con VP">VP usadas</th>
              <th className="num yr-cur" title="Vacaciones que quedan (y VP, si tiene)">Quedan</th>
              <th className="num yr-side" title={`Días de ${year + 1}`}>Días</th>
              <th className="num yr-side" title={`V ya marcadas en ${year + 1}`}>V marcadas</th>
            </tr>
          </thead>
          <tbody>
            {people.map((e) => {
              const p = vacBalance(cfg, e, year - 1, used.prev);
              const c = vacBalance(cfg, e, year, used.cur);
              const n = vacBalance(cfg, e, year + 1, used.next);
              const left = c.left + c.vpLeft;
              const prevLeft = p.left + p.vpLeft;
              return (
                <tr key={e.id}>
                  <td><b>{e.nombre}</b><div className="muted small">{[e.equipo, e.zona].filter(Boolean).join(' · ')}</div></td>
                  <td className={`num yr-side ${prevHasData && prevLeft < 0 ? 'neg' : ''}`} title={prevHasData ? undefined : `Sin datos de ${year - 1} en la app`}>{prevHasData ? prevLeft : '–'}</td>
                  <td className="num yr-cur">{numCell(e, year, 'dias', c.dias, c.diasFrom)}</td>
                  <td className="num yr-cur">{numCell(e, year, 'vp', c.vp, c.vpFrom)}</td>
                  <td className="num yr-cur">{c.usedV}</td>
                  <td className="num yr-cur">{c.usedVP || ''}</td>
                  <td className={`num yr-cur ${left < 0 ? 'neg' : left >= 10 ? 'warn' : ''}`} title={`${c.left} de vacaciones${c.vp ? ` + ${c.vpLeft} de VP` : ''}`}>
                    <b>{c.left}</b>{c.vp > 0 && <span className="small"> + {c.vpLeft} VP</span>}
                  </td>
                  <td className="num yr-side">{numCell(e, year + 1, 'dias', n.dias, n.diasFrom)}</td>
                  <td className="num yr-side">{n.usedV || ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {dirty && (
        <div className="modal-actions sticky-actions">
          <span className="muted small" style={{ marginRight: 'auto' }}>Cambios sin guardar en las vacaciones.</span>
          <button onClick={() => setCfg(data.vacCfg)}>Descartar</button>
          <button className="primary" disabled={busy} onClick={() => save(cfg, `Vacaciones ${year}: ajustes`)}>{busy ? 'Guardando…' : 'Guardar cambios'}</button>
        </div>
      )}
      {prep && <PrepareDialog data={data} cfg={cfg} year={year} busy={busy} onClose={() => setPrep(false)}
        onConfirm={async (next) => { if (await save(next, `Preparar vacaciones ${year + 1}`)) { setPrep(false); setYear(year + 1); } }} />}
      {send && <ExtractDialog data={data} initialKind="vacaciones" filters={{ equipo, zona }} onClose={() => setSend(false)} />}
    </div>
  );
}

/** Reinicio del 1 de enero: días del año nuevo (RRHH), congelar el año que se cierra y, si se quiere, pasar lo que sobre a VP. */
function PrepareDialog({ data, cfg, year, busy, onClose, onConfirm }: {
  data: AppData; cfg: VacConfig; year: number; busy: boolean; onClose: () => void; onConfirm: (next: VacConfig) => void;
}) {
  const active = data.employees.filter((e) => e.activo);
  const used = usedByYear(data.entries, year);
  // Propuesta: los días más habituales del año que se cierra
  const common = useMemo(() => {
    const n = new Map<number, number>();
    for (const e of active) { const d = vacBalance(cfg, e, year, used).dias; n.set(d, (n.get(d) ?? 0) + 1); }
    return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 25;
  }, [active, cfg, year, used]);
  const [days, setDays] = useState(String(cfg.porDefecto[String(year + 1)] ?? common));
  const [carry, setCarry] = useState(false);
  const leftover = active.reduce((s, e) => s + Math.max(0, vacBalance(cfg, e, year, used).left), 0);
  const ok = days.trim() !== '' && Number(days) >= 0 && Number(days) <= 99;
  return (
    <Modal title={`🔁 Preparar las vacaciones de ${year + 1}`} onClose={onClose} footer={<>
      <button onClick={onClose}>Cancelar</button>
      <button className="primary" disabled={!ok || busy} onClick={() => onConfirm(prepareYear(cfg, active, used, year, Number(days), carry))}>Preparar {year + 1}</button>
    </>}>
      <div className="form">
        <label>Días de vacaciones de {year + 1} para todos (los fija RRHH)
          <input type="number" min={0} max={99} value={days} onChange={(e) => setDays(e.target.value)} autoFocus />
        </label>
        <label className="check"><input type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} />
          Pasar a VP de {year + 1} lo que le sobre a cada uno de {year} ({leftover} días en total)</label>
        <p className="muted small">
          Los días y la VP de {year} quedan fijados tal y como están ahora, para que no cambien aunque luego cambie la ficha.
          Después puedes ajustar a mano a cualquier persona en esta misma tabla; el cambio queda anotado en el Historial.
        </p>
      </div>
    </Modal>
  );
}
