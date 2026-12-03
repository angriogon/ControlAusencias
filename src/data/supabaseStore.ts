import { createClient, type SupabaseClient, type RealtimeChannel } from '@supabase/supabase-js';
import type { DataStore } from './store';
import type { Database, Json } from './database.types';
import { colorForName } from '../lib/colors';
import {
  AdminRequiredError, ConflictError,
  type AdminStatus, type PresenceUser, type UserProfile,
  type AppUser, type CellChange, type ChangeFilter, type ChangeLog, type Code, type Dataset,
  type Employee, type Entry, type LiveEvent, type Note, type NoteChange, type SnapshotInfo, type AppErrorReport, type AppErrorRow,
} from '../types';

// ---------- conversión filas SQL (snake_case) <-> app (camelCase) ----------
type Row = Record<string, unknown>;
type TableName = keyof Database['public']['Tables'];
/** Objeto de la app → JSON para una función de Supabase (los jsonb no tienen forma fija en el esquema). */
const asJson = (x: unknown) => x as Json;
/**
 * El generador de tipos declara todos los argumentos de las funciones como obligatorios,
 * pero en SQL pueden ser NULL (p. ej. contraseña actual al crearla por primera vez).
 */
const sqlNull = <T,>(v: T | null | undefined) => v as T;

const empFromRow = (r: Row): Employee => ({
  id: r.id as string,
  nombre: (r.nombre as string) ?? '',
  siglas: (r.siglas as string) ?? '',
  telefono: (r.telefono as string) ?? '',
  extension: (r.extension as string) ?? '',
  almacen: (r.almacen as string) ?? '',
  teamLeader: (r.team_leader as string) ?? '',
  equipo: (r.equipo as string) ?? '',
  zona: (r.zona as string) ?? '',
  guardias: (r.guardias as string) ?? '',
  sede: (r.sede as string) ?? '',
  diasVacaciones: Number(r.dias_vacaciones ?? 0),
  vpPendientes: Number(r.vp_pendientes ?? 0),
  diasLh: Number(r.dias_lh ?? 0),
  notas: (r.notas as string) ?? '',
  orden: Number(r.orden ?? 0),
  activo: r.activo !== false,
});

const empToRow = (e: Employee): Row => ({
  id: e.id, nombre: e.nombre, siglas: e.siglas ?? '', telefono: e.telefono, extension: e.extension, almacen: e.almacen,
  team_leader: e.teamLeader, equipo: e.equipo, zona: e.zona, guardias: e.guardias, sede: e.sede,
  dias_vacaciones: e.diasVacaciones, vp_pendientes: e.vpPendientes, dias_lh: e.diasLh,
  notas: e.notas, orden: e.orden, activo: e.activo,
});

const codeFromRow = (r: Row): Code => ({
  code: r.code as string,
  label: r.label as string,
  color: r.color as string,
  textColor: r.text_color as string,
  category: r.category as Code['category'],
  orden: Number(r.orden ?? 0),
  activo: r.activo !== false,
});

const codeToRow = (c: Code): Row => ({
  code: c.code, label: c.label, color: c.color, text_color: c.textColor,
  category: c.category, orden: c.orden, activo: c.activo,
});

const entryFromRow = (r: Row): Entry => ({
  employeeId: r.employee_id as string,
  date: r.day as string,
  code: r.code as string,
  updatedAt: r.updated_at as string | undefined,
  updatedBy: r.updated_by as string | undefined,
});

const noteFromRow = (r: Row): Note => ({
  employeeId: r.employee_id as string,
  date: r.day as string,
  text: (r.text as string) ?? '',
  author: (r.author as string) ?? '',
  updatedAt: r.updated_at as string | undefined,
});

const logFromRow = (r: Row): ChangeLog => {
  const conv = (v: unknown) => {
    if (v == null || typeof v !== 'object') return v ?? null;
    const o = v as Row;
    if (r.entity === 'employee') return empFromRow(o);
    if (r.entity === 'code') return codeFromRow(o);
    return v;
  };
  return {
    id: Number(r.id),
    ts: r.ts as string,
    userName: r.user_name as string,
    entity: r.entity as ChangeLog['entity'],
    action: r.action as ChangeLog['action'],
    employeeId: (r.employee_id as string) ?? null,
    date: (r.day as string) ?? null,
    oldValue: conv(r.old_value),
    newValue: conv(r.new_value),
    batchId: (r.batch_id as string) ?? null,
    batchLabel: (r.batch_label as string) ?? null,
    revertedBy: r.reverted_by == null ? null : Number(r.reverted_by),
    revertOf: r.revert_of == null ? null : Number(r.revert_of),
  };
};

function fail(error: { message: string } | null) {
  if (!error) return;
  const msg = error.message ?? 'Error desconocido';
  if (msg.includes('CONFLICT:')) throw new ConflictError(msg.split('CONFLICT:')[1].trim());
  if (msg.includes('ADMIN_REQUIRED:')) throw new AdminRequiredError(msg.split('ADMIN_REQUIRED:')[1].trim());
  if (msg.includes('employees_siglas_uq')) throw new Error('Esas siglas ya las tiene otra persona. Elige otras.');
  throw new Error(msg);
}

/**
 * Backend compartido: PostgreSQL en Supabase. El historial lo escribe la propia
 * base de datos con triggers (no se puede falsear desde el navegador) y los
 * cambios llegan al resto de compañeros al instante por Realtime.
 */
export class SupabaseStore implements DataStore {
  readonly mode = 'supabase' as const;
  private sb: SupabaseClient<Database>;
  private user: AppUser | null = null;
  private presence: RealtimeChannel | null = null;

  constructor(url: string, key: string) {
    this.sb = createClient<Database>(url, key, { auth: { persistSession: true, autoRefreshToken: true } });
  }

  // ---------- sesión ----------
  private async profile(id: string, email: string): Promise<AppUser> {
    const { data } = await this.sb.from('profiles').select('display_name, role').eq('id', id).maybeSingle();
    this.user = {
      id, email,
      name: (data?.display_name as string) ?? email.split('@')[0],
      role: ((data?.role as AppUser['role']) ?? 'lector'),
    };
    return this.user;
  }

  async currentUser() {
    const { data } = await this.sb.auth.getSession();
    const u = data.session?.user;
    return u ? this.profile(u.id, u.email ?? '') : null;
  }

  async signIn(email: string, password: string) {
    const { data, error } = await this.sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(error.message.includes('Invalid login') ? 'Correo o contraseña incorrectos' : error.message);
    return this.profile(data.user.id, data.user.email ?? '');
  }

  async signOut() {
    await this.presence?.unsubscribe();
    await this.sb.auth.signOut();
    this.user = null;
  }

  async resetPassword(email: string) {
    const { error } = await this.sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.href });
    fail(error);
  }

  // ---------- lectura ----------
  /** Supabase devuelve como mucho 1000 filas por consulta: se pagina. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- el constructor de consultas cambia de tipo con cada filtro
  private async all(table: TableName, build: (q: any) => any, select = '*'): Promise<Row[]> {
    const out: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await build(this.sb.from(table).select(select)).range(from, from + 999);
      fail(error);
      out.push(...(data as Row[]));
      if (!data || data.length < 1000) return out;
    }
  }

  async loadBase() {
    const [emps, codes] = await Promise.all([
      this.all('employees', (q) => q.order('orden').order('id')),
      this.all('codes', (q) => q.order('orden')),
    ]);
    return { employees: emps.map(empFromRow), codes: codes.map(codeFromRow) };
  }

  async loadEntries(from: string, to: string) {
    const rows = await this.all('entries', (q) => q.gte('day', from).lte('day', to).order('day').order('employee_id'));
    return rows.map(entryFromRow);
  }

  async loadNotes(from: string, to: string) {
    const rows = await this.all('notes', (q) => q.gte('day', from).lte('day', to).order('day').order('employee_id'));
    return rows.map(noteFromRow);
  }

  // ---------- escritura ----------
  async applyChanges(changes: CellChange[], label: string) {
    // Lotes de 2000 celdas para no superar el tamaño de petición.
    let batch: string | null = null;
    for (let i = 0; i < changes.length; i += 2000) {
      const part = changes.slice(i, i + 2000).map((c) => ({ employee_id: c.employeeId, day: c.date, code: c.code }));
      const { data, error } = await this.sb.rpc('apply_entries', { p_changes: part, p_label: label });
      fail(error);
      // Si hubo varios trozos, solo el último se puede deshacer con un clic (raro: >2000 celdas)
      batch = (data as string) ?? null;
    }
    return changes.length > 2000 ? null : batch;
  }

  async applyNotes(changes: NoteChange[], label: string) {
    const { data, error } = await this.sb.rpc('apply_notes', {
      p_changes: changes.map((c) => ({ employee_id: c.employeeId, day: c.date, text: c.text })),
      p_label: label,
    });
    fail(error);
    return (data as string) ?? null;
  }

  async syncExcelPeople(people: Employee[], label: string) {
    if (!people.length) return;
    const { error } = await this.sb.rpc('sync_excel_people', { p_people: asJson(people.map(empToRow)), p_label: label });
    if (error?.message?.includes('sync_excel_people')) throw new Error('Falta aplicar la migración 014 (sincronizar personas) en Supabase.');
    fail(error);
  }

  async applyExternal(cells: CellChange[], notes: NoteChange[], label: string) {
    let batch: string | null = null;
    // Trozos de 2000 para no superar el tamaño de petición (cada trozo es un lote del historial)
    for (let i = 0; i < Math.max(cells.length, notes.length); i += 2000) {
      const { data, error } = await this.sb.rpc('sync_excel', {
        p_entries: cells.slice(i, i + 2000).map((c) => ({ employee_id: c.employeeId, day: c.date, code: c.code })),
        p_notes: notes.slice(i, i + 2000).map((c) => ({ employee_id: c.employeeId, day: c.date, text: c.text })),
        p_label: label,
      });
      fail(error);
      batch = (data as string) ?? null;
    }
    return batch;
  }

  async saveEmployee(e: Employee) {
    const { data: exists } = await this.sb.from('employees').select('id').eq('id', e.id).maybeSingle();
    const { error } = await this.sb.rpc('save_employee', {
      p_emp: asJson(empToRow(e)), p_label: exists ? `Edita ficha de ${e.nombre}` : `Alta de ${e.nombre}`,
    });
    fail(error);
    return e;
  }

  async saveCode(c: Code) {
    const { error } = await this.sb.rpc('save_code', { p_code: asJson(codeToRow(c)), p_label: `Clave ${c.code}` });
    fail(error);
  }

  async deleteEmployee(id: string) {
    const { data } = await this.sb.from('employees').select('nombre').eq('id', id).maybeSingle();
    const { error } = await this.sb.rpc('delete_employee', { p_id: id, p_label: `Elimina a ${data?.nombre ?? 'persona'}` });
    fail(error);
  }

  // ---------- ajustes y usuarios ----------
  async loadSettings() {
    const { data, error } = await this.sb.from('app_settings').select('key, value');
    // Si la migración 007 aún no está aplicada, la app funciona con los valores por defecto
    if (error) return {};
    return Object.fromEntries((data as Row[]).map((r) => [r.key as string, r.value]));
  }

  async saveSetting(key: string, value: unknown, label: string) {
    const { error } = await this.sb.rpc('save_setting', { p_key: key, p_value: asJson(value), p_label: label });
    fail(error);
  }

  async markExport() {
    await this.sb.rpc('mark_export').then(() => undefined, () => undefined);
  }

  async logError(e: AppErrorReport) {
    // Sin await del resultado: si falla (sin conexión, migración 010 sin aplicar), no se hace nada
    await this.sb.rpc('log_error', { p_message: e.message, p_stack: sqlNull(e.stack), p_version: e.version, p_url: e.url, p_user_agent: e.userAgent })
      .then(() => undefined, () => undefined);
  }

  async listErrors(limit: number): Promise<AppErrorRow[]> {
    const { data, error } = await this.sb.rpc('list_errors', { p_limit: limit });
    if (error?.message?.includes('list_errors')) throw new Error('Falta aplicar la migración 010 (registro de errores) en Supabase.');
    fail(error);
    return (data as Row[]).map((r) => ({
      id: r.id as number, ts: r.ts as string, userName: (r.user_name as string) ?? '', version: (r.version as string) ?? '',
      message: r.message as string, stack: (r.stack as string) ?? undefined, url: (r.url as string) ?? '', userAgent: (r.user_agent as string) ?? '',
    }));
  }

  async listProfiles(): Promise<UserProfile[]> {
    const { data, error } = await this.sb.from('profiles').select('id, email, display_name, role').order('display_name');
    fail(error);
    return (data as Row[]).map((r) => ({
      id: r.id as string, email: (r.email as string) ?? '',
      name: (r.display_name as string) || ((r.email as string) ?? '').split('@')[0],
      role: r.role as UserProfile['role'],
    }));
  }

  async setUserRole(id: string, role: UserProfile['role']) {
    const { error } = await this.sb.rpc('set_user_role', { p_id: id, p_role: role });
    fail(error);
  }

  // ---------- historial ----------
  async listChanges(f: ChangeFilter) {
    let q = this.sb.from('change_log').select('*').order('id', { ascending: false }).limit(f.limit);
    if (f.beforeId != null) q = q.lt('id', f.beforeId);
    if (f.userName) q = q.eq('user_name', f.userName);
    if (f.employeeId) q = q.eq('employee_id', f.employeeId);
    const { data, error } = await q;
    fail(error);
    return (data as Row[]).map(logFromRow);
  }

  async listUsers() {
    const { data, error } = await this.sb.from('profiles').select('display_name').order('display_name');
    fail(error);
    return (data as Row[]).map((r) => r.display_name as string);
  }

  async revertChange(id: number, force: boolean) {
    const { error } = await this.sb.rpc('revert_changes', { p_ids: [id], p_force: force });
    fail(error);
  }

  async revertBatch(batchId: string, force: boolean) {
    const { error } = await this.sb.rpc('revert_batch', { p_batch: batchId, p_force: force });
    fail(error);
  }

  // ---------- copias ----------
  async listSnapshots(): Promise<SnapshotInfo[]> {
    const { data, error } = await this.sb.from('snapshots')
      .select('id, created_at, label, created_by, auto, employees_count, entries_count')
      .order('id', { ascending: false });
    fail(error);
    return (data as Row[]).map((r) => ({
      id: Number(r.id), createdAt: r.created_at as string, label: r.label as string,
      createdBy: r.created_by as string, auto: !!r.auto,
      employees: Number(r.employees_count), entries: Number(r.entries_count),
    }));
  }

  async createSnapshot(label: string) {
    const { error } = await this.sb.rpc('create_snapshot', { p_label: label, p_auto: false });
    fail(error);
  }

  async getSnapshot(id: number): Promise<Dataset> {
    const { data, error } = await this.sb.from('snapshots').select('data').eq('id', id).single();
    fail(error);
    const d = data!.data as { employees: Row[]; codes: Row[]; entries: Row[]; notes?: Row[] };
    return {
      employees: d.employees.map(empFromRow),
      codes: d.codes.map(codeFromRow),
      entries: d.entries.map(entryFromRow),
      notes: (d.notes ?? []).map(noteFromRow),
    };
  }

  async restoreSnapshot(id: number) {
    const { error } = await this.sb.rpc('restore_snapshot', { p_id: id });
    fail(error);
  }

  async importDataset(d: Dataset, label: string) {
    const { error } = await this.sb.rpc('replace_all', {
      p_data: asJson({
        employees: d.employees.map(empToRow),
        codes: d.codes.map(codeToRow),
        entries: d.entries.map((e) => ({ employee_id: e.employeeId, day: e.date, code: e.code })),
        notes: (d.notes ?? []).map((n) => ({ employee_id: n.employeeId, day: n.date, text: n.text, author: n.author })),
      }),
      p_label: label,
      p_action: 'import',
    });
    fail(error);
  }

  // ---------- tiempo real ----------
  subscribe(cb: (e: LiveEvent) => void) {
    let first = true;
    // Canal privado: solo usuarios con sesión (migración 013); las filas además las filtra RLS
    const ch = this.sb.channel('cambios', { config: { private: true } })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'entries' }, (p) => {
        const row = (p.eventType === 'DELETE' ? p.old : p.new) as Row;
        cb({
          type: 'entry',
          entry: p.eventType === 'DELETE' ? null : entryFromRow(row),
          employeeId: row.employee_id as string,
          date: row.day as string,
        });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notes' }, (p) => {
        const row = (p.eventType === 'DELETE' ? p.old : p.new) as Row;
        cb({
          type: 'note',
          note: p.eventType === 'DELETE' ? null : noteFromRow(row),
          employeeId: row.employee_id as string,
          date: row.day as string,
        });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'employees' }, (p) => {
        const row = (p.eventType === 'DELETE' ? p.old : p.new) as Row;
        cb({ type: 'employee', employee: p.eventType === 'DELETE' ? null : empFromRow(row), id: row.id as string });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'codes' }, (p) => {
        const row = (p.eventType === 'DELETE' ? p.old : p.new) as Row;
        cb({ type: 'code', code: p.eventType === 'DELETE' ? null : codeFromRow(row), key: row.code as string });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'app_settings' }, () => cb({ type: 'settings' }))
      .subscribe((status) => {
        // Si se corta la conexión y vuelve, se recarga todo para no perder nada.
        if (status === 'SUBSCRIBED') {
          if (!first) cb({ type: 'reload' });
          first = false;
        }
      });
    return () => { this.sb.removeChannel(ch); };
  }

  // ---------- presencia: quién está conectado y en qué celda ----------
  private presenceKey = crypto.randomUUID();
  private cursor: { employeeId: string; date: string } | null = null;
  private cursorTimer: ReturnType<typeof setTimeout> | null = null;

  private presencePayload() {
    const name = this.user?.name ?? 'Anónimo';
    return { name, color: colorForName(name), cell: this.cursor };
  }

  onPresence(cb: (users: PresenceUser[]) => void) {
    // Canal privado: solo usuarios con sesión (política en realtime.messages, migración 012)
    const ch = this.sb.channel('conectados', { config: { private: true, presence: { key: this.presenceKey } } });
    ch.on('presence', { event: 'sync' }, () => {
      const state = ch.presenceState<{ name: string; color: string; cell: PresenceUser['cell'] }>();
      const users: PresenceUser[] = Object.entries(state).map(([key, metas]) => {
        const m = metas[metas.length - 1];
        return { key, name: m.name, color: m.color ?? colorForName(m.name), cell: m.cell ?? null };
      });
      cb(users.map((u) => ({ ...u, key: u.key === this.presenceKey ? 'me' : u.key })));
    }).subscribe(async (status) => {
      if (status === 'SUBSCRIBED') await ch.track(this.presencePayload());
    });
    this.presence = ch;
    return () => { this.sb.removeChannel(ch); this.presence = null; };
  }

  setCursor(cell: { employeeId: string; date: string } | null) {
    this.cursor = cell;
    // Como mucho un envío cada 150 ms al moverse rápido con las flechas
    if (this.cursorTimer) return;
    this.cursorTimer = setTimeout(() => {
      this.cursorTimer = null;
      this.presence?.track(this.presencePayload());
    }, 150);
  }

  // ---------- modo administrador ----------
  async adminStatus(): Promise<AdminStatus> {
    const { data, error } = await this.sb.rpc('admin_status');
    fail(error);
    const d = (data ?? {}) as { configured?: boolean; until?: string | null; canManage?: boolean };
    return { configured: !!d.configured, until: d.until ?? null, canManage: !!d.canManage };
  }

  async adminUnlock(password: string) {
    const { data, error } = await this.sb.rpc('admin_unlock', { p_password: password });
    fail(error);
    return (data as string) ?? null;
  }

  async adminLock() {
    const { error } = await this.sb.rpc('admin_lock');
    fail(error);
  }

  async setAdminPassword(current: string | null, next: string) {
    const { error } = await this.sb.rpc('set_admin_password', { p_current: sqlNull(current), p_new: next });
    fail(error);
  }
}
