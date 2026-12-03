-- =====================================================================
-- Sincronización de FILAS del Excel (personas): altas de técnicos nuevos,
-- cambios en sus datos y bajas (se ocultan: activo = false; se conservan sus
-- marcas y el historial). Como sync_excel: solo el rol administrador (el PC que
-- vigila el Excel), sin necesidad del modo administrador, que caduca a las 4 h.
-- Nunca cambia siglas, orden ni notas de una ficha existente (son de la app).
-- =====================================================================
create or replace function public.sync_excel_people(p_people jsonb, p_label text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() <> 'admin' then
    raise exception 'Solo un usuario administrador puede sincronizar con el Excel';
  end if;
  if jsonb_typeof(p_people) <> 'array' or jsonb_array_length(p_people) > 500 then
    raise exception 'Lista de personas no válida';
  end if;
  perform set_config('app.batch_id', gen_random_uuid()::text, true);
  perform set_config('app.batch_label', left(p_label, 200), true);
  insert into public.employees
  select * from jsonb_populate_recordset(null::public.employees, p_people)
  on conflict (id) do update set
    telefono = excluded.telefono, extension = excluded.extension, almacen = excluded.almacen,
    team_leader = excluded.team_leader, equipo = excluded.equipo, zona = excluded.zona,
    guardias = excluded.guardias, sede = excluded.sede, dias_vacaciones = excluded.dias_vacaciones,
    vp_pendientes = excluded.vp_pendientes, dias_lh = excluded.dias_lh, activo = excluded.activo;
end $$;

revoke execute on function public.sync_excel_people(jsonb, text) from public, anon;
grant execute on function public.sync_excel_people(jsonb, text) to authenticated;
