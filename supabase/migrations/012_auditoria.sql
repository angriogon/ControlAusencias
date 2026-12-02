-- =====================================================================
-- Auditoría de seguridad (v1.11.1)
--  1) Copias: solo la copia programada y el rol admin pueden crear copias
--     «automáticas» (antes un editor podía crear 60 desde la API y desplazar
--     las nocturnas buenas). Máximo 10 copias manuales por persona y hora.
--  2) Notas: los cambios de notas a más de 5 personas exigen modo admin (como
--     las claves); texto de nota máx. 2000 caracteres; etiquetas de lote
--     recortadas a 200.
--  3) Presencia en tiempo real («conectados») solo para usuarios con sesión.
--  4) Defensa en profundidad: el rol anónimo no tiene ningún permiso sobre
--     tablas ni funciones de la app (hoy ya lo frenaba RLS; ahora además no hay
--     permiso). Tampoco los usuarios con sesión pueden leer admin_config.
-- =====================================================================

-- 1) Copias
create or replace function public.create_snapshot(p_label text, p_auto boolean default false)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_data jsonb;
  -- «automática» solo para pg_cron (sin usuario) o un administrador (p. ej. antes de importar)
  v_auto boolean := coalesce(p_auto, false) and (auth.uid() is null or public.my_role() = 'admin');
begin
  if auth.uid() is not null and public.my_role() not in ('admin', 'editor') then
    raise exception 'No tienes permiso para crear copias';
  end if;
  if auth.uid() is not null and not v_auto and (
    select count(*) from public.snapshots
     where not auto and created_by = public.my_name() and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Has creado muchas copias en la última hora. Espera un poco antes de crear otra.';
  end if;
  v_data := jsonb_build_object(
    'employees', coalesce((select jsonb_agg(to_jsonb(e) order by orden) from public.employees e), '[]'),
    'codes',     coalesce((select jsonb_agg(to_jsonb(c) order by orden) from public.codes c), '[]'),
    'entries',   coalesce((select jsonb_agg(jsonb_build_object('employee_id', employee_id, 'day', day, 'code', code)) from public.entries), '[]'),
    'notes',     coalesce((select jsonb_agg(jsonb_build_object('employee_id', employee_id, 'day', day, 'text', text, 'author', author)) from public.notes), '[]'));
  insert into public.snapshots (label, created_by, auto, employees_count, entries_count, data)
  values (left(p_label, 200), case when auth.uid() is null then 'Copia programada' else public.my_name() end, v_auto,
          jsonb_array_length(v_data->'employees'), jsonb_array_length(v_data->'entries'), v_data)
  returning id into v_id;
  delete from public.snapshots where auto and id not in
    (select id from public.snapshots where auto order by id desc limit 60);
  return v_id;
end $$;

-- 2) Notas y claves: límites
create or replace function public.apply_notes(p_changes jsonb, p_label text)
returns uuid language plpgsql security definer set search_path = public as $$
declare c jsonb; v_batch uuid := gen_random_uuid(); v_people int;
begin
  if public.my_role() not in ('admin', 'editor') then
    raise exception 'No tienes permiso para modificar datos';
  end if;
  select count(distinct x->>'employee_id') into v_people from jsonb_array_elements(p_changes) x;
  if v_people > 5 and not public.is_admin_mode() then
    raise exception 'ADMIN_REQUIRED:Este cambio afecta a % personas. Los cambios a más de 5 personas a la vez requieren el modo administrador.', v_people;
  end if;
  if exists (select 1 from jsonb_array_elements(p_changes) x where length(x->>'text') > 2000) then
    raise exception 'Una nota no puede tener más de 2000 caracteres.';
  end if;
  perform set_config('app.batch_id', v_batch::text, true);
  perform set_config('app.batch_label', left(p_label, 200), true);
  for c in select * from jsonb_array_elements(p_changes) loop
    if coalesce(btrim(c->>'text'), '') = '' then
      delete from public.notes where employee_id = (c->>'employee_id')::uuid and day = (c->>'day')::date;
    else
      insert into public.notes (employee_id, day, text)
      values ((c->>'employee_id')::uuid, (c->>'day')::date, c->>'text')
      on conflict (employee_id, day) do update set text = excluded.text
      where notes.text is distinct from excluded.text;
    end if;
  end loop;
  return v_batch;
end $$;

create or replace function public.apply_entries(p_changes jsonb, p_label text)
returns uuid language plpgsql security definer set search_path = public as $$
declare c jsonb; v_batch uuid := gen_random_uuid(); v_people int;
begin
  if public.my_role() not in ('admin', 'editor') then
    raise exception 'No tienes permiso para modificar datos';
  end if;
  select count(distinct x->>'employee_id') into v_people from jsonb_array_elements(p_changes) x;
  if v_people > 5 and not public.is_admin_mode() then
    raise exception 'ADMIN_REQUIRED:Este cambio afecta a % personas. Los cambios a más de 5 personas a la vez requieren el modo administrador.', v_people;
  end if;
  perform set_config('app.batch_id', v_batch::text, true);
  perform set_config('app.batch_label', left(p_label, 200), true);
  for c in select * from jsonb_array_elements(p_changes) loop
    if c->>'code' is null or c->>'code' = '' then
      delete from public.entries where employee_id = (c->>'employee_id')::uuid and day = (c->>'day')::date;
    else
      insert into public.entries (employee_id, day, code)
      values ((c->>'employee_id')::uuid, (c->>'day')::date, c->>'code')
      on conflict (employee_id, day) do update set code = excluded.code
      where entries.code is distinct from excluded.code;
    end if;
  end loop;
  return v_batch;
end $$;

revoke execute on function public.create_snapshot(text, boolean), public.apply_notes(jsonb, text), public.apply_entries(jsonb, text) from public, anon;
grant execute on function public.create_snapshot(text, boolean), public.apply_notes(jsonb, text), public.apply_entries(jsonb, text) to authenticated;

-- 3) Presencia («conectados») solo con sesión: la app la abre como canal privado
drop policy if exists conectados_leer on realtime.messages;
create policy conectados_leer on realtime.messages for select to authenticated
  using (realtime.topic() = 'conectados' and realtime.messages.extension in ('presence', 'broadcast'));
drop policy if exists conectados_escribir on realtime.messages;
create policy conectados_escribir on realtime.messages for insert to authenticated
  with check (realtime.topic() = 'conectados' and realtime.messages.extension in ('presence', 'broadcast'));

-- 4) Sin permisos para el rol anónimo
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from anon;
-- person_key era la única abierta a PUBLIC (y por tanto a anon); solo la usan funciones internas
revoke execute on function public.person_key(text) from public, anon, authenticated;
-- Las funciones nuevas no quedan abiertas a PUBLIC por defecto: cada migración concede lo suyo
alter default privileges for role postgres in schema public revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke execute on functions from anon;
revoke all on public.admin_config from authenticated;
