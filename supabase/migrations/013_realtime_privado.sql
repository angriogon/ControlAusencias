-- =====================================================================
-- Tiempo real solo con sesión: el canal «cambios» (avisos de cambios en el
-- calendario) también pasa a privado. Con esto se puede desactivar en Supabase
-- «Realtime → Settings → Allow public access» y ningún canal queda abierto a
-- quien no haya iniciado sesión. (El contenido de «cambios» ya lo filtraba RLS.)
-- =====================================================================
drop policy if exists cambios_leer on realtime.messages;
create policy cambios_leer on realtime.messages for select to authenticated
  using (realtime.topic() = 'cambios');
