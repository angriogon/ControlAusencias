import { useCallback, useEffect, useState } from 'react';
import type { DataStore } from '../data/store';
import type { AppData } from '../data/useAppData';
import type { AppUser, SnapshotInfo } from '../types';
import { formatDate, formatDateTime } from '../lib/dates';
import { parseWorkbook, type ImportResult } from '../lib/excelImport';
import { exportToExcel } from '../lib/excelExport';
import { Modal, useUi, Empty } from '../components/ui';
import { AdminGate, useAdmin } from '../components/admin';
import type { ExcelSync } from '../data/useExcelSync';
import type { DiffKind, PersonDiff } from '../lib/excelSync';
import { relativeTime } from '../lib/dates';
import { keepSiglas } from '../lib/siglas';
import { EXPORT_EVERY_DAYS, exportDays } from '../lib/exportReminder';

/** Copias de seguridad, exportar a Excel e importar el Excel antiguo. */
/** «copias»: puntos de restauración. «excel»: sincronización, exportar e importar. */
export function DataView({ store, data, user, sync, part }: { store: DataStore; data: AppData; user: AppUser; sync: ExcelSync; part: 'copias' | 'excel' }) {
  const { toast, confirm } = useUi();
  const [snaps, setSnaps] = useState<SnapshotInfo[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const year = new Date().getFullYear();
  const [expFrom, setExpFrom] = useState(`${year}-01-01`);
  const [expTo, setExpTo] = useState(`${year}-12-31`);
  const admin = useAdmin();
  const isAdmin = admin.active;

  const refresh = useCallback(() => store.listSnapshots().then(setSnaps).catch((e) => toast(e.message, 'error')), [store, toast]);
  useEffect(() => { refresh(); }, [refresh]);

  const wrap = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    try { await fn(); } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(null); }
  };

  const create = () => wrap('create', async () => {
    await store.createSnapshot(label.trim() || `Copia manual de ${user.name}`);
    setLabel('');
    toast('Copia de seguridad creada');
    await refresh();
  });

  const restore = async (s: SnapshotInfo) => {
    if (!(await admin.requestAdmin('Restaurar una copia completa requiere el modo administrador.'))) return;
    const ok = await confirm({
      title: 'Restaurar copia',
      danger: true,
      ok: 'Sí, restaurar',
      message: <>
        Se sustituirán <b>todos</b> los datos actuales por los de la copia <b>«{s.label}»</b> del {formatDateTime(s.createdAt)} ({s.employees} personas, {s.entries} marcas).
        <br /><br />Antes se guardará automáticamente una copia del estado actual, por si hay que volver atrás.
      </>,
    });
    if (!ok) return;
    await wrap(`restore-${s.id}`, async () => {
      await store.restoreSnapshot(s.id);
      await data.reloadAll();
      toast('Copia restaurada');
      await refresh();
    });
  };

  const downloadSnap = (s: SnapshotInfo) => wrap(`dl-${s.id}`, async () => {
    const d = await store.getSnapshot(s.id);
    const dates = d.entries.map((e) => e.date).sort();
    await exportToExcel(d, dates[0] ?? expFrom, dates[dates.length - 1] ?? expTo, `Copia ${formatDateTime(s.createdAt).replace(/[/: ]/g, '-')}.xlsx`);
    await data.markExport();
  });

  const exportNow = () => wrap('export', async () => {
    if (expFrom > expTo) throw new Error('La fecha "desde" es posterior a "hasta"');
    const years = new Set<number>();
    for (let y = Number(expFrom.slice(0, 4)); y <= Number(expTo.slice(0, 4)); y++) years.add(y);
    await Promise.all([...years].map((y) => data.loadYear(y)));
    await exportToExcel(
      { employees: data.employees, codes: data.codes, entries: [...data.entries.values()], notes: [...data.notes.values()] },
      expFrom, expTo, `Control Ausencias ${formatDate(expFrom).replace(/\//g, '-')} a ${formatDate(expTo).replace(/\//g, '-')}.xlsx`,
      data.vacCfg,
    );
    await data.markExport();
  });

  const pickFile = (f: File | undefined) => {
    if (!f) return;
    wrap('parse', async () => {
      const buf = await f.arrayBuffer();
      const parsed = parseWorkbook(buf);
      // El Excel no trae siglas: se conservan las ya asignadas (por nombre)
      const { employees, kept } = keepSiglas(parsed.dataset.employees, data.employees);
      const lost = data.employees.filter((e) => e.activo && e.siglas).length - kept;
      setPreview({
        ...parsed,
        dataset: { ...parsed.dataset, employees },
        warnings: [
          `🔒 Se conservan las siglas de ${kept} persona(s).${lost > 0 ? ` ${lost} persona(s) con siglas no están en este Excel (o con otro nombre): sus siglas no pasan.` : ''}`,
          ...parsed.warnings,
        ],
      });
    });
  };

  const doImport = async () => {
    if (!preview) return;
    await wrap('import', async () => {
      await store.importDataset(preview.dataset, `Importa Excel (${preview.stats.employees} personas)`);
      setPreview(null);
      await data.reloadAll();
      toast('Datos importados. Hay una copia automática del estado anterior por si acaso.');
      await refresh();
    });
  };

  return (
    <div className="subpage">
      {part === 'excel' && <SyncPanel sync={sync} user={user} />}

      {part === 'copias' && <>
      <section className="panel">
        <h2>Crear copia ahora</h2>
        <div className="inline-form">
          <input placeholder="Nombre de la copia (opcional), p. ej. «Antes de cargar festivos 2027»" value={label} onChange={(e) => setLabel(e.target.value)} />
          <button className="primary" onClick={create} disabled={!!busy || !data.canEdit}>{busy === 'create' ? 'Guardando…' : '💾 Crear copia'}</button>
        </div>
        <p className="muted small">
          {store.mode === 'supabase'
            ? 'Además, el servidor puede hacer una copia automática cada noche (ver guía de instalación) y siempre guarda una antes de restaurar o importar.'
            : 'Modo local: las copias se guardan en este navegador. Se guarda una automática antes de restaurar o importar.'}
        </p>
      </section>

      <section className="panel">
        <h2>Copias guardadas</h2>
        {!snaps.length ? <Empty>Aún no hay copias.</Empty> : (
          <table className="table">
            <thead><tr><th>Fecha</th><th>Nombre</th><th>Creada por</th><th>Contenido</th><th /></tr></thead>
            <tbody>
              {snaps.map((s) => (
                <tr key={s.id}>
                  <td className="nowrap">{formatDateTime(s.createdAt)}</td>
                  <td>{s.label} {s.auto && <span className="tag gray">automática</span>}</td>
                  <td>{s.createdBy}</td>
                  <td className="nowrap">{s.employees} personas · {s.entries} marcas</td>
                  <td className="nowrap right">
                    <button onClick={() => downloadSnap(s)} disabled={!!busy}>⬇ Excel</button>{' '}
                    <button className="danger-ghost" onClick={() => restore(s)} disabled={!!busy || !data.canEdit}>{isAdmin ? '' : '🔒 '}↺ Restaurar</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!isAdmin && <p className="muted small">Restaurar una copia completa requiere el modo administrador. Para deshacer cambios concretos usa el Historial.</p>}
      </section>

      </>}

      {part === 'excel' && <>
      <section className="panel">
        <h2>Exportar a Excel</h2>
        <div className="inline-form">
          <label>Desde <input type="date" value={expFrom} onChange={(e) => setExpFrom(e.target.value)} /></label>
          <label>Hasta <input type="date" value={expTo} onChange={(e) => setExpTo(e.target.value)} /></label>
          <button onClick={exportNow} disabled={!!busy}>{busy === 'export' ? 'Generando…' : '⬇ Descargar Excel'}</button>
        </div>
        <p className="muted small">Mismo formato que la hoja de siempre (con colores), más una hoja de resumen y la leyenda.</p>
        <p className={`small ${exportDays(data.lastExport) > EXPORT_EVERY_DAYS ? 'warn-box' : 'muted'}`}>
          💾 <b>Copia fuera de la app:</b> {data.lastExport
            ? <>última exportación {relativeTime(data.lastExport)} ({formatDateTime(data.lastExport)}).</>
            : <>todavía no se ha exportado nunca.</>}
          {' '}Guarda el Excel en SharePoint al menos una vez por semana: si Supabase fallara, sería la copia de seguridad.
        </p>
      </section>

      <section className="panel">
          <h2>Importar el Excel antiguo</h2>
          <p className="muted small">
            Carga el archivo «Control Ausencias» (.xlsx o .xlsm). Se lee en tu ordenador; verás un resumen antes de confirmar.
            <b> Sustituye todos los datos actuales</b> (se guarda una copia automática antes).
          </p>
          <AdminGate what="Importar">
            <input type="file" accept=".xlsx,.xlsm" onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} disabled={!!busy || !data.canEdit} />
            {busy === 'parse' && <p>Leyendo el archivo…</p>}
          </AdminGate>
        </section>
      </>}

      {preview && (
        <Modal title="Revisar importación" wide onClose={() => setPreview(null)} footer={<>
          <button onClick={() => setPreview(null)}>Cancelar</button>
          <button className="primary" onClick={doImport} disabled={busy === 'import'}>{busy === 'import' ? 'Importando…' : 'Importar y sustituir'}</button>
        </>}>
          <div className="stats">
            <div className="stat"><b>{preview.stats.employees}</b><span>personas</span></div>
            <div className="stat"><b>{preview.stats.entries}</b><span>marcas</span></div>
            <div className="stat"><b>{preview.stats.notes}</b><span>notas</span></div>
            <div className="stat"><b>{preview.stats.from ? formatDate(preview.stats.from) : '-'}</b><span>desde</span></div>
            <div className="stat"><b>{preview.stats.to ? formatDate(preview.stats.to) : '-'}</b><span>hasta</span></div>
          </div>
          <p className="muted small">Hoja leída: «{preview.stats.sheet}»</p>
          {preview.warnings.length > 0 && (
            <div className="warn-box">
              <b>Avisos</b>
              <ul>{preview.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </div>
          )}
          <h3>Primeras personas</h3>
          <table className="table small">
            <thead><tr><th>Nombre</th><th>Equipo</th><th>Zona</th><th>Sede</th><th>Vac. año</th><th>Marcas</th><th>Notas</th></tr></thead>
            <tbody>
              {preview.dataset.employees.slice(0, 8).map((e) => (
                <tr key={e.id}>
                  <td>{e.nombre}</td><td>{e.equipo}</td><td>{e.zona}</td><td>{e.sede}</td><td>{e.diasVacaciones}</td>
                  <td>{preview.dataset.entries.filter((x) => x.employeeId === e.id).length}</td>
                  <td>{(preview.dataset.notes ?? []).filter((x) => x.employeeId === e.id).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Modal>
      )}
    </div>
  );
}

/** Sincronización en un solo sentido: Excel de SharePoint (vía OneDrive en este PC) → app. */
function SyncPanel({ sync, user }: { sync: ExcelSync; user: AppUser }) {
  const s = sync;
  return (
    <section className="panel sync-panel">
      <h2>🔄 Sincronizar con el Excel de SharePoint <span className="tag gray">solo lectura</span></h2>
      {(() => {
        const text = <>La app lee el Excel y aplica sola lo que cambie en él. <b>Nunca escribe en el Excel</b>: lo que hagas en la app se queda en la app.
          Si una misma celda cambia después en el Excel, gana el Excel (queda en el Historial y se puede deshacer).</>;
        return s.state === 'off' || s.state === 'unsupported'
          ? <p className="muted small">{text}</p>
          : <details className="muted small sync-about"><summary>Cómo funciona</summary><p>{text}</p></details>;
      })()}
      {user.role !== 'admin' ? (
        <p className="muted">Solo un usuario administrador puede activar la sincronización.</p>
      ) : s.state === 'unsupported' ? (
        <p className="warn-box">Este navegador no permite vigilar archivos. Usa <b>Microsoft Edge</b> o <b>Google Chrome</b> en el PC.</p>
      ) : s.state === 'off' ? (
        <>
          <ol className="sync-steps">
            <li>En SharePoint, abre la biblioteca donde está el Excel y pulsa <b>Sincronizar</b> (se añade a OneDrive en tu PC).</li>
            <li>En el Explorador de Windows, sobre el archivo: clic derecho → <b>Mantener siempre en este dispositivo</b>.</li>
            <li>Pulsa el botón y elige ese Excel dentro de la carpeta de OneDrive.</li>
          </ol>
          <button className="primary" onClick={s.choose}>📂 Elegir el Excel sincronizado</button>
          <p className="muted small">Funciona mientras la app esté abierta en este PC. Los cambios llegan en lo que tarde OneDrive en sincronizar (normalmente segundos o un par de minutos) y los ven al instante todos los que tengan la app abierta.</p>
        </>
      ) : (
        <>
          <div className="sync-status">
            <span className={`sync-dot ${s.state}`} />
            <div>
              <b>{s.state === 'watching' ? 'Vigilando' : s.state === 'needs-permission' ? 'En pausa: falta tu permiso' : 'Error al leer'}</b> «{s.fileName}»
              <div className="muted small">
                {s.lastCheck && <>Última comprobación: {relativeTime(s.lastCheck)}</>}
                {s.fileTime && <> · Excel guardado: {formatDateTime(s.fileTime)}</>}
              </div>
              {s.last && (
                <div className="small">
                  Último cambio aplicado: {s.last.cells} día(s) y {s.last.notes} nota(s) de {s.last.people} persona(s), {relativeTime(s.last.at)}
                  {s.last.overwritten > 0 && <span className="tag warn-tag">{s.last.overwritten} cambio(s) de la app sustituidos</span>}
                </div>
              )}
              {s.state === 'error' && <div className="error small">{s.error} · Se reintentará solo.</div>}
              {s.stale != null && (
                <div className="warn-box small stale-box">
                  <b>⚠ El Excel no ha cambiado en este PC desde hace {s.stale >= 120 ? `${Math.floor(s.stale / 60)} h ${s.stale % 60} min` : `${s.stale} min`}.</b>{' '}
                  Puede ser normal si nadie lo ha tocado. Si en SharePoint ves cambios más recientes que «Excel guardado», OneDrive se ha atascado:
                  <ol>
                    <li>Pulsa el icono de la <b>nube de OneDrive</b> junto al reloj: mira si está en pausa, con errores o pidiendo iniciar sesión.</li>
                    <li>Si está en pausa, <b>Reanudar sincronización</b>; si hay un error, sigue lo que indique.</li>
                    <li>Cuando el archivo tenga el ✓ verde en el Explorador, pulsa aquí <b>Comprobar ahora</b>.</li>
                  </ol>
                </div>
              )}
            </div>
          </div>
          <div className="inline-form" style={{ marginTop: 10 }}>
            {s.state === 'needs-permission' && <button className="primary" onClick={s.resume}>▶ Reanudar (dar permiso)</button>}
            {s.state !== 'needs-permission' && <button onClick={s.checkNow} disabled={s.checking}>{s.checking ? '⏳ Comprobando…' : '🔄 Comprobar ahora'}</button>}
            {s.state !== 'needs-permission' && <button onClick={s.compare} disabled={s.checking} title="Compara el Excel entero con la app, borrados incluidos, y te deja elegir qué aplicar">🔍 Revisar diferencias con el Excel</button>}
            <button className="danger-ghost" onClick={s.stop}>Desactivar</button>
          </div>
        </>
      )}
      {s.warnings.map((w) => <p key={w} className="warn-box small">{w}</p>)}
      {s.review && (s.review.rows.length > 0 || s.review.people.length > 0) && <ReviewDialog sync={s} />}
      {s.pending && (
        <Modal title="Primera sincronización con el Excel" onClose={() => s.stop()} footer={<>
          <button onClick={() => s.confirmFirst(false)}>Empezar desde ahora</button>
          <button className="primary" disabled={!s.pending.plan.cells.length && !s.pending.plan.notes.length} onClick={() => s.confirmFirst(true)}>
            Aplicar {s.pending.plan.cells.length + s.pending.plan.notes.length} diferencia(s)
          </button>
        </>}>
          <div className="form">
            <p>Archivo: <b>{s.pending.fileName}</b></p>
            <div className="stats">
              <div className="stat"><b>{s.pending.plan.cells.length}</b><span>días distintos en el Excel</span></div>
              <div className="stat"><b>{s.pending.plan.notes.length}</b><span>notas distintas</span></div>
              <div className="stat"><b>{s.pending.plan.people}</b><span>personas afectadas</span></div>
            </div>
            <p className="muted small">
              <b>Aplicar</b>: la app copia del Excel lo que tenga distinto (sin borrar nada de la app). <b>Empezar desde ahora</b>: no se toca nada y solo se aplicarán los cambios que se hagan en el Excel a partir de este momento.
              En los dos casos queda en el Historial.
            </p>
          </div>
        </Modal>
      )}
    </section>
  );
}

const KIND: Record<DiffKind, { label: string; help: string; def: boolean }> = {
  'code-diff': { label: 'Claves distintas o que faltan en la app', help: 'El Excel tiene una clave distinta (o la app no tiene ninguna). Se pone la del Excel.', def: true },
  'code-app-only': { label: 'Claves que el Excel ya no tiene', help: 'Borradas en el Excel o puestas solo en la app (p. ej. PC de una planificación). Se quitan de la app.', def: true },
  'note-diff': { label: 'Notas distintas o que faltan en la app', help: 'Se pone la nota del Excel.', def: true },
  'note-app-only': { label: 'Notas que el Excel no tiene', help: 'Incluye las notas y tareas hechas solo en la app (🩺, 📌…). Se borran de la app.', def: false },
};

const PERSON_KIND: Record<PersonDiff['kind'], string> = {
  'person-new': 'Alta', 'person-back': 'Vuelve', 'person-gone': 'Baja', 'person-field': 'Datos',
};

/** Revisión completa Excel ↔ app: el usuario elige qué tipos y qué filas aplicar. */
function ReviewDialog({ sync }: { sync: ExcelSync }) {
  const rows = sync.review!.rows;
  const [kinds, setKinds] = useState<Set<DiffKind>>(() => new Set((Object.keys(KIND) as DiffKind[]).filter((k) => KIND[k].def)));
  const [off, setOff] = useState<Set<number>>(new Set());
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const count = (k: DiffKind) => rows.filter((r) => r.kind === k).length;
  const chosen = rows.filter((r, i) => kinds.has(r.kind) && !off.has(i));
  const visible = rows.map((r, i) => ({ r, i })).filter(({ r }) => kinds.has(r.kind) && (!q.trim() || r.emp.nombre.toLowerCase().includes(q.trim().toLowerCase())));
  const show = (v: string | null) => (v == null ? <span className="muted">(vacío)</span> : v.length > 60 ? `${v.slice(0, 60)}…` : v);
  const people = sync.review!.people;
  const [peopleOff, setPeopleOff] = useState<Set<number>>(new Set());
  const chosenPeople = people.filter((_, i) => !peopleOff.has(i));
  const apply = async () => { setBusy(true); await sync.applyReview(chosen, chosenPeople); setBusy(false); };
  return (
    <Modal title="🔍 Diferencias entre el Excel y la app" wide onClose={sync.closeReview} footer={<>
      <span className="muted small" style={{ marginRight: 'auto' }}>Se aplica el valor del Excel. Queda en el Historial como un solo lote y se puede deshacer.</span>
      <button onClick={sync.closeReview}>Cancelar</button>
      <button className="primary" disabled={busy || !(chosen.length + chosenPeople.length)} onClick={apply}>{busy ? 'Aplicando…' : `Aplicar ${chosen.length + chosenPeople.length} cambio(s)`}</button>
    </>}>
      <div className="form">
        {people.length > 0 && (
          <div className="review-people">
            <h3>Personas (filas del Excel) · {people.length}</h3>
            <p className="muted small">Una <b>baja</b> oculta a la persona del calendario: se conservan sus marcas y el historial, y se puede reactivar en Ajustes → Personas.</p>
            <table className="table small">
              <tbody>
                {people.map((p, i) => (
                  <tr key={`${p.kind}-${p.nombre}`} className={peopleOff.has(i) ? 'inactive' : ''}>
                    <td><input type="checkbox" checked={!peopleOff.has(i)} aria-label={`Aplicar: ${p.nombre}`}
                      onChange={() => setPeopleOff((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; })} /></td>
                    <td className="nowrap"><span className={`tag ${p.kind === 'person-gone' ? 'warn-tag' : ''}`}>{PERSON_KIND[p.kind]}</span></td>
                    <td><b>{p.nombre}</b></td>
                    <td className="muted">{p.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">Comparación del Excel entero (guardado el {formatDateTime(sync.review!.fileTime)}) con la app, del {formatDate(sync.review!.from)} al {formatDate(sync.review!.to)}, solo para las personas que están en los dos.</p>
        <div className="review-kinds">
          {(Object.keys(KIND) as DiffKind[]).map((k) => (
            <label key={k} className="check" title={KIND[k].help}>
              <input type="checkbox" checked={kinds.has(k)} disabled={!count(k)}
                onChange={(e) => setKinds((s) => { const n = new Set(s); if (e.target.checked) n.add(k); else n.delete(k); return n; })} />
              <span><b>{KIND[k].label}</b> ({count(k)})<br /><span className="muted small">{KIND[k].help}</span></span>
            </label>
          ))}
        </div>
        <input className="search" placeholder="🔍 Filtrar por persona…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="table-scroll review-table">
          <table className="table small">
            <thead><tr><th /><th>Persona</th><th>Día</th><th>Qué</th><th>En la app</th><th>En el Excel</th></tr></thead>
            <tbody>
              {visible.slice(0, 600).map(({ r, i }) => (
                <tr key={i} className={off.has(i) ? 'inactive' : ''}>
                  <td><input type="checkbox" checked={!off.has(i)} aria-label="Aplicar esta fila"
                    onChange={() => setOff((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; })} /></td>
                  <td>{r.emp.nombre}</td>
                  <td className="nowrap">{formatDate(r.date)}</td>
                  <td className="nowrap">{r.kind.startsWith('code') ? 'Clave' : 'Nota'}</td>
                  <td>{show(r.app)}</td>
                  <td>{show(r.excel)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {visible.length > 600 && <p className="muted small pad">… y {visible.length - 600} más (se aplican igualmente si su tipo está marcado).</p>}
        </div>
      </div>
    </Modal>
  );
}
