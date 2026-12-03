import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AppData } from '../data/useAppData';
import { entryKey } from '../data/useAppData';
import { MASS_PEOPLE_LIMIT, PROTECTED_CODES, type CellChange, type Code, type Employee, type PresenceUser } from '../types';
import { useAdmin } from '../components/admin';
import { MONTHS, dateRange, isWeekend, monthDays, todayIso, parseIso, formatDate } from '../lib/dates';
import { codeMap } from '../lib/codes';
import { matches } from '../lib/search';
import { Grid, type GridRow, type GroupRow } from '../components/Grid';
import { Modal, useUi } from '../components/ui';
import { EmployeeCard } from './EmployeeCard';
import { PlanningImport } from './PlanningImport';
import { ExtractDialog } from '../components/ExtractDialog';
import { coverageImpact, type CoverageWarning } from '../lib/ops';
import { groupOf } from '../lib/groups';
import { usedByYear, vacBalance } from '../lib/vacations';

type GroupBy = 'none' | 'equipo' | 'zona' | 'teamLeader' | 'sede';
const GROUP_LABEL: Record<GroupBy, string> = { none: 'Sin agrupar', equipo: 'Por equipo', zona: 'Por zona', teamLeader: 'Por TL', sede: 'Por sede' };

const PREFS = 'ca-calendar-prefs';
function loadPrefs() {
  try { return JSON.parse(localStorage.getItem(PREFS) ?? '{}'); } catch { return {}; }
}

export function CalendarView({ data, onEditEmployee, onSaveSiglas, presence, onCursor, focus }: {
  data: AppData; onEditEmployee: (e: Employee) => void;
  focus?: { employeeId: string; date: string; n: number } | null;
  onSaveSiglas?: (e: Employee, siglas: string) => Promise<boolean>;
  presence: PresenceUser[]; onCursor: (c: { employeeId: string; date: string } | null) => void;
}) {
  const t = parseIso(todayIso());
  const saved = loadPrefs();
  const [ym, setYm] = useState({ y: t.y, m: t.m0 });
  const [q, setQ] = useState('');
  const [equipo, setEquipo] = useState<string>(saved.equipo ?? '');
  const [zona, setZona] = useState<string>(saved.zona ?? '');
  const [tl, setTl] = useState<string>(saved.tl ?? '');
  const [groupBy, setGroupBy] = useState<GroupBy>(saved.groupBy ?? 'none');
  const [showLegend, setShowLegend] = useState<boolean>(saved.showLegend ?? true);
  const [period, setPeriod] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [extract, setExtract] = useState(false);
  const [card, setCard] = useState<Employee | null>(null);
  /** Filtro de la leyenda de grupos: id del grupo, '-' = sin grupo, '' = todos. */
  const [grp, setGrp] = useState('');
  const [more, setMore] = useState(false);
  const moreCount = (tl ? 1 : 0) + (groupBy !== 'none' ? 1 : 0);

  useEffect(() => {
    try { localStorage.setItem(PREFS, JSON.stringify({ equipo, zona, tl, groupBy, showLegend })); } catch { /* sin almacenamiento */ }
  }, [equipo, zona, tl, groupBy, showLegend]);

  useEffect(() => { data.loadYear(ym.y); }, [ym.y, data.loadYear]);

  // Ir a una celda (desde la agenda): su mes y sin filtros que la oculten
  useEffect(() => {
    if (!focus) return;
    const f = parseIso(focus.date);
    setYm({ y: f.y, m: f.m0 });
    setQ(''); setEquipo(''); setZona(''); setTl(''); setGrp('');
  }, [focus?.n]);

  const days = useMemo(() => monthDays(ym.y, ym.m), [ym.y, ym.m]);
  const codeByKey = useMemo(() => codeMap(data.codes), [data.codes]);
  const active = useMemo(() => data.employees.filter((e) => e.activo), [data.employees]);
  const opts = (k: keyof Employee) => [...new Set(active.map((e) => String(e[k] ?? '')).filter(Boolean))].sort();

  const groupFor = useCallback((e: Employee) => groupOf(data.groups, e), [data.groups]);
  // Leyenda: solo los grupos que tiene alguien del calendario
  const usedGroups = useMemo(() => {
    const ids = new Set(active.map((e) => groupFor(e)?.id).filter(Boolean));
    return data.groups.lista.filter((g) => ids.has(g.id));
  }, [active, groupFor, data.groups]);

  const filtered = useMemo(() => {
    return active.filter((e) => (!equipo || e.equipo === equipo) && (!zona || e.zona === zona) && (!tl || e.teamLeader === tl)
      && (!grp || (grp === '-' ? !groupFor(e) : groupFor(e)?.id === grp))
      && matches(q, e.nombre, e.siglas, e.sede, e.zona, e.equipo, e.almacen, e.telefono, e.extension, e.teamLeader, groupFor(e)?.nombre));
  }, [active, q, equipo, zona, tl, grp, groupFor]);
  const noGroup = useMemo(() => active.filter((e) => !groupFor(e)).length, [active, groupFor]);

  const { rows, ordered } = useMemo(() => {
    if (groupBy === 'none') {
      return { ordered: filtered, rows: filtered.map((emp, idx): GridRow => ({ kind: 'emp', emp, idx })) };
    }
    const groups = new Map<string, Employee[]>();
    for (const e of filtered) {
      const k = String(e[groupBy] || '(sin dato)');
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(e);
    }
    const ordered: Employee[] = [];
    const rows: (GridRow | GroupRow)[] = [];
    for (const [label, list] of groups) {
      rows.push({ kind: 'group', label, count: list.length });
      for (const emp of list) { rows.push({ kind: 'emp', emp, idx: ordered.length }); ordered.push(emp); }
    }
    return { rows, ordered };
  }, [filtered, groupBy]);

  // Vacaciones que quedan en el año que se está viendo
  const vacLeft = useMemo(() => {
    const used = usedByYear(data.entries, ym.y);
    return new Map(active.map((e) => [e.id, vacBalance(data.vacCfg, e, ym.y, used).left]));
  }, [data.entries, active, ym.y, data.vacCfg]);

  const go = (delta: number) => setYm(({ y, m }) => {
    const n = m + delta;
    return { y: y + Math.floor(n / 12), m: ((n % 12) + 12) % 12 };
  });

  const filtersOn = !!(q || equipo || zona || tl || grp);
  const usedCodes = useMemo(() => {
    const s = new Set<string>();
    for (const e of ordered) for (const d of days) { const c = data.entries.get(entryKey(e.id, d))?.code; if (c) s.add(c); }
    return s;
  }, [ordered, days, data.entries]);

  return (
    <div className="calendar-view">
      <div className="toolbar">
        <div className="month-nav">
          <button className="icon-btn big" onClick={() => go(-1)} aria-label="Mes anterior">‹</button>
          <div className="month-title">
            <select value={ym.m} onChange={(e) => setYm({ ...ym, m: Number(e.target.value) })} aria-label="Mes">
              {MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}
            </select>
            <input type="number" value={ym.y} min={2000} max={2100} onChange={(e) => setYm({ ...ym, y: Number(e.target.value) || ym.y })} aria-label="Año" />
          </div>
          <button className="icon-btn big" onClick={() => go(1)} aria-label="Mes siguiente">›</button>
          <button onClick={() => setYm({ y: t.y, m: t.m0 })}>Hoy</button>
        </div>

        <div className="filters">
          <input className="search cal-search" placeholder="🔍 Buscar…" title="Busca por nombre, siglas, sede, zona, equipo, teléfono o grupo" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={equipo} onChange={(e) => setEquipo(e.target.value)} aria-label="Equipo" className={equipo ? 'on' : ''}>
            <option value="">Equipos</option>
            {opts('equipo').map((o) => <option key={o}>{o}</option>)}
          </select>
          <select value={zona} onChange={(e) => setZona(e.target.value)} aria-label="Zona" className={zona ? 'on' : ''}>
            <option value="">Zonas</option>
            {opts('zona').map((o) => <option key={o}>{o}</option>)}
          </select>
          <div className="more-filters">
            <button className={moreCount ? 'on-toggle' : ''} aria-expanded={more} onClick={() => setMore((v) => !v)} title="Team leader y agrupar filas">
              ⋯ Más{moreCount ? ` (${moreCount})` : ''}
            </button>
            {more && (
              <>
                <div className="menu-backdrop" onClick={() => setMore(false)} />
                <div className="menu-pop more-pop">
                  <select value={tl} onChange={(e) => setTl(e.target.value)} aria-label="Team leader" className={tl ? 'on' : ''}>
                    <option value="">Team leader</option>
                    {opts('teamLeader').map((o) => <option key={o}>{o}</option>)}
                  </select>
                  <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} aria-label="Agrupar" title="Agrupar filas" className={groupBy !== 'none' ? 'on' : ''}>
                    {Object.entries(GROUP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
              </>
            )}
          </div>
          {filtersOn && <button className="link" onClick={() => { setQ(''); setEquipo(''); setZona(''); setTl(''); setGrp(''); }} title="Quitar filtros">✕ Filtros</button>}
        </div>

        <div className="actions">
          <button className="primary" onClick={() => setPeriod(true)} disabled={!data.canEdit} title="Marcar un periodo (vacaciones de X a Y, festivo para un equipo…)">＋ Periodo</button>
          <button onClick={() => setPlanning(true)} disabled={!data.canEdit} title="Importar planificación: marca PC desde un Excel de planificación">📥 Planificación</button>
          <button onClick={() => setExtract(true)} title="Copiar o exportar a Excel solo las guardias (TS/TF) o solo las vacaciones (V), para enviarlas por correo">📤 Enviar</button>
          <button className={showLegend ? 'on-toggle' : ''} aria-pressed={showLegend} onClick={() => setShowLegend((v) => !v)} title={showLegend ? 'Ocultar la leyenda de claves y grupos' : 'Ver la leyenda de claves y grupos'}>🎨 Leyenda</button>
        </div>
      </div>

      {showLegend && <Legend codes={data.codes} used={usedCodes} extra={usedGroups.length > 0 && (
        <div className="grp-legend" aria-label="Grupos de personal">
          <span className="grp-legend-title">Grupos:</span>
          {usedGroups.map((g) => (
            <button key={g.id} className={`link grp-chip ${grp === g.id ? 'on' : ''}`} aria-pressed={grp === g.id}
              onClick={() => setGrp(grp === g.id ? '' : g.id)} title={`Ver solo ${g.nombre} (clic otra vez para quitar)`}>
              <span className="grp-swatch" style={{ background: g.color }} />{g.nombre}
            </button>
          ))}
          {noGroup > 0 && (
            <button className={`link grp-chip ${grp === '-' ? 'on' : ''}`} aria-pressed={grp === '-'}
              onClick={() => setGrp(grp === '-' ? '' : '-')} title="Ver solo a quien no tiene grupo (clic otra vez para quitar)">
              <span className="grp-swatch grp-none" />Sin grupo ({noGroup})
            </button>
          )}
        </div>
      )} />}


      {ordered.length === 0
        ? <div className="empty">No hay nadie que coincida con los filtros.</div>
        : (
          <Grid
            days={days}
            rows={rows}
            employees={ordered}
            entries={data.entries}
            notes={data.notes}
            codes={data.codes}
            codeByKey={codeByKey}
            flash={data.flash}
            canEdit={data.canEdit}
            vacLeft={vacLeft}
            onApply={data.apply}
            onSaveNote={data.saveNote}
            onApplyCombined={data.applyCombined}
            presence={presence}
            onCursor={onCursor}
            onOpenEmployee={setCard}
            onSaveSiglas={onSaveSiglas}
            groupOf={groupFor}
            focus={focus}
            ensureYears={async (ys) => { await Promise.all(ys.map((y) => data.loadYear(y))); }}
          />
        )}

      {planning && <PlanningImport data={data} onClose={() => setPlanning(false)} />}
      {extract && <ExtractDialog data={data} filters={{ equipo, zona, tl }} onClose={() => setExtract(false)} />}
      {period && (
        <PeriodDialog
          employees={ordered}
          codes={data.codes.filter((c) => c.activo)}
          month={ym}
          existing={(id, d) => data.entries.get(entryKey(id, d))?.code ?? null}
          impact={(c) => coverageImpact(c, data.employees, data.entries, data.codes, data.ops)}
          onClose={() => setPeriod(false)}
          onApply={async (changes, label) => { if (await data.apply(changes, label)) setPeriod(false); }}
        />
      )}
      {card && (
        <EmployeeCard
          emp={card}
          year={ym.y}
          data={data}
          onClose={() => setCard(null)}
          onEdit={() => { setCard(null); onEditEmployee(card); }}
        />
      )}
    </div>
  );
}

function Legend({ codes, used, extra }: { codes: Code[]; used: Set<string>; extra?: ReactNode }) {
  return (
    <div className="legend" aria-label="Leyenda de claves">
      {codes.filter((c) => c.activo).map((c) => (
        <span key={c.code} className={`legend-item ${used.has(c.code) ? '' : 'unused'}`} title={c.label}>
          <span className="chip small" style={{ background: c.color, color: c.textColor }}>{c.code}</span>
          {c.label}
        </span>
      ))}
      {extra}
    </div>
  );
}

/** Para marcar vacaciones de X a Y, festivos para todo un equipo, etc. sin arrastrar. */
function PeriodDialog({ employees, codes, month, existing, impact, onClose, onApply }: {
  employees: Employee[]; codes: Code[]; month: { y: number; m: number };
  existing: (id: string, date: string) => string | null;
  impact: (changes: CellChange[]) => CoverageWarning[];
  onClose: () => void; onApply: (c: CellChange[], label: string) => void;
}) {
  const { toast } = useUi();
  const admin = useAdmin();
  const first = `${month.y}-${String(month.m + 1).padStart(2, '0')}-01`;
  const [who, setWho] = useState<string>(employees[0]?.id ?? '');
  const [from, setFrom] = useState(todayIso().slice(0, 7) === first.slice(0, 7) ? todayIso() : first);
  const [to, setTo] = useState(from);
  const [code, setCode] = useState('V');
  const [skipWeekends, setSkipWeekends] = useState(true);
  const [overwrite, setOverwrite] = useState(false);
  const [busy, setBusy] = useState(false);

  const targets = who === '*' ? employees : employees.filter((e) => e.id === who);
  const dates = from && to ? dateRange(from, to).filter((d) => !skipWeekends || !isWeekend(d)) : [];
  const changes: CellChange[] = [];
  const protectedHits: { emp: Employee; date: string; code: string }[] = [];
  let skipped = 0;
  for (const e of targets) for (const d of dates) {
    const cur = existing(e.id, d);
    if (cur === code) continue;
    // FN, FL y F nunca se sobrescriben desde aquí, aunque se marque "Sustituir"
    if (cur && PROTECTED_CODES.includes(cur)) { protectedHits.push({ emp: e, date: d, code: cur }); continue; }
    if (cur && !overwrite) { skipped++; continue; }
    changes.push({ employeeId: e.id, date: d, code });
  }
  const tooLong = from && to && dateRange(from, to).length >= 1000;
  const people = new Set(changes.map((c) => c.employeeId)).size;
  const needsAdmin = people > MASS_PEOPLE_LIMIT && !admin.active;
  const coverage = useMemo(() => (changes.length && changes.length < 3000 ? impact(changes) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [who, from, to, code, skipWeekends, overwrite]);

  const submit = async () => {
    if (!changes.length) { toast('No hay nada que marcar con esas opciones', 'info'); return; }
    if (needsAdmin && !(await admin.requestAdmin(`Vas a marcar a ${people} personas. Los cambios a más de ${MASS_PEOPLE_LIMIT} personas a la vez requieren el modo administrador.`))) return;
    setBusy(true);
    const whoTxt = who === '*' ? `${targets.length} personas` : targets[0]?.nombre;
    await onApply(changes, `Periodo ${code} · ${whoTxt} · ${formatDate(from)}–${formatDate(to)}`);
    setBusy(false);
  };

  return (
    <Modal title="Marcar un periodo" wide onClose={onClose} footer={<>
      <button onClick={onClose}>Cancelar</button>
      <button className="primary" disabled={busy || !changes.length || !!tooLong} onClick={submit}>
        {busy ? 'Guardando…' : `${needsAdmin ? '🔒 ' : ''}Marcar ${changes.length} día(s)`}
      </button>
    </>}>
      <div className="form">
        <label>Persona
          <select value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="*">— Todas las que se ven ahora ({employees.length}) —</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
          </select>
        </label>
        <div className="row2">
          <label>Desde<input type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} /></label>
          <label>Hasta<input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
        <label>Clave
          <div className="code-choice">
            {codes.map((c) => (
              <button type="button" key={c.code} className={`chip-btn ${code === c.code ? 'on' : ''}`} onClick={() => setCode(c.code)} title={c.label}>
                <span className="chip small" style={{ background: c.color, color: c.textColor }}>{c.code}</span>
                <span>{c.label}</span>
              </button>
            ))}
          </div>
        </label>
        <label className="check"><input type="checkbox" checked={skipWeekends} onChange={(e) => setSkipWeekends(e.target.checked)} /> Saltar sábados y domingos</label>
        <label className="check"><input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} /> Sustituir los días que ya tienen otra clave (nunca FN, FL ni F)</label>
        {protectedHits.length > 0 && (
          <div className="danger-box" role="alert">
            <b>⚠ En el periodo hay {protectedHits.length} día(s) con FN, FL o F. No se modificarán:</b>
            <ul>
              {protectedHits.slice(0, 40).map((h) => <li key={`${h.emp.id}${h.date}`}>{h.code} · {formatDate(h.date)}{targets.length > 1 ? ` · ${h.emp.nombre}` : ''}</li>)}
              {protectedHits.length > 40 && <li>… y {protectedHits.length - 40} más</li>}
            </ul>
          </div>
        )}
        {coverage.length > 0 && (
          <div className="warn-box" role="alert">
            <b>⚠ Con este periodo, {coverage.length === 1 ? 'una zona se queda' : `${coverage.length} días de zona se quedan`} por debajo del mínimo de técnicos:</b>
            <ul>
              {coverage.slice(0, 20).map((w) => <li key={`${w.zona}${w.date}`}><b>{w.zona}</b> · {formatDate(w.date)} · {w.working} trabajando (mínimo {w.min})</li>)}
              {coverage.length > 20 && <li>… y {coverage.length - 20} más</li>}
            </ul>
            <span className="small">Se puede marcar igualmente; revisa la cobertura en Operativa.</span>
          </div>
        )}
        {needsAdmin && <p className="warn-box">🔒 Afecta a {people} personas: al confirmar se pedirá la contraseña de administrador.</p>}
        {tooLong && <p className="warn">El periodo es demasiado largo.</p>}
        {skipped > 0 && !overwrite && <p className="muted">{skipped} día(s) ya tienen otra clave y no se tocarán.</p>}
      </div>
    </Modal>
  );
}
