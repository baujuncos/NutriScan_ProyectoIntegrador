-- ============================================================
-- Prueba de la migración 025 (editar validado, reabrir descartado y alimentos creados
-- buscables) para un proyecto/base DE PRUEBA. NUNCA correr contra producción.
-- Todo corre dentro de una transacción que termina en ROLLBACK: no deja datos.
-- Falla (RAISE EXCEPTION) en el primer caso que no se cumple; si llega al final
-- imprime "TODOS LOS CASOS OK".
-- Requiere el esquema base + 013–021 + 025 aplicados. Crea usuarios en auth.users: en
-- Supabase real esa tabla puede tener columnas/triggers extra; ajustar el insert si hace falta.
-- Los constraint triggers diferidos se fuerzan a inmediatos (set constraints all immediate)
-- para ver su efecto sin commitear.
-- Uso: psql "$DATABASE_URL" -f supabase/tests/025_validacion_editar_reabrir.test.sql
-- ============================================================
begin;

create or replace function pg_temp.chk(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FALLÓ: %', msg; end if;
  raise notice 'ok  - %', msg;
end $$;

-- Ejecuta `sql` como `uid` con rol `authenticated`. Devuelve 'OK' o el mensaje del error.
create or replace function pg_temp.err(uid text, sql text) returns text language plpgsql as $$
declare r text := 'OK';
begin
  perform set_config('request.jwt.claim.sub', uid, true);
  execute 'set local role authenticated';
  begin
    execute sql;
  exception when others then
    r := sqlerrm;
  end;
  reset role;
  return r;
end $$;

-- Ejecuta una consulta que devuelve UN entero como `uid` con rol `authenticated`.
create or replace function pg_temp.n(uid text, sql text) returns bigint language plpgsql as $$
declare r bigint;
begin
  perform set_config('request.jwt.claim.sub', uid, true);
  execute 'set local role authenticated';
  execute sql into r;
  reset role;
  return r;
end $$;

grant usage on schema pg_temp to authenticated, anon;
grant usage on all sequences in schema public to authenticated;

-- Usuarios: a1 = investigador, a3 = deportista_ucc, a4 = particular, a5 = otro particular.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'inv@test.local'),
  ('00000000-0000-0000-0000-0000000000a3', 'dep@test.local'),
  ('00000000-0000-0000-0000-0000000000a4', 'par@test.local'),
  ('00000000-0000-0000-0000-0000000000a5', 'par2@test.local');
insert into public.profiles (user_id, nombre, apellido, email, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'Inv', 'Test', 'inv@test.local', 'investigador'),
  ('00000000-0000-0000-0000-0000000000a3', 'Dep', 'Test', 'dep@test.local', 'deportista_ucc'),
  ('00000000-0000-0000-0000-0000000000a4', 'Par', 'Test', 'par@test.local', 'particular'),
  ('00000000-0000-0000-0000-0000000000a5', 'Par2', 'Test', 'par2@test.local', 'particular');

-- Un alimento SARA2 para los casos "vinculado".
insert into public.alimentos (id_alimento, nombre, categoria, fuente, kcal_100g, proteinas_100g, grasas_100g, carbs_100g)
values (9000001, 'Alimento sara test', null, 'SARA2', 100, 5, 2, 15);

insert into public.ingestas (id_usuario, fecha, tipo) values
  ('00000000-0000-0000-0000-0000000000a4', '2026-11-20', 'almuerzo'),
  ('00000000-0000-0000-0000-0000000000a3', '2026-11-20', 'almuerzo'),
  ('00000000-0000-0000-0000-0000000000a5', '2026-11-20', 'almuerzo');

set constraints all immediate;

-- ───────── A. la auditoría admite las acciones nuevas ─────────
select pg_temp.chk(pg_get_constraintdef(oid) like '%editar_validado%' and pg_get_constraintdef(oid) like '%reabrir%'
                   and pg_get_constraintdef(oid) like '%resolver_manuales%',
  'A: el check de auditoría incluye editar_validado y reabrir sin perder las anteriores')
from pg_constraint where conname = 'alimentos_pendientes_auditoria_accion_check';

-- ───────── B. validar una entrada manual crea la fila VALIDADO y completa el ítem ─────────
insert into public.alimentos_pendientes_validacion (id_pendiente, nombre_original, nombre_normalizado, origen)
values (9001, 'Tarta test', public.norm_alimento('Tarta test'), 'manual');
insert into public.items (id_ingesta, nombre_manual, tipo_item, cantidad, origen_macros, id_pendiente)
select id_ingesta, 'Tarta test', 'solido', 200, 'pendiente', 9001
from public.ingestas where id_usuario = '00000000-0000-0000-0000-0000000000a4' and fecha = '2026-11-20';

-- B1: antes de validar, el creador la encuentra y los demás no.
select pg_temp.chk(pg_temp.n('00000000-0000-0000-0000-0000000000a4', $q$select count(*) from public.buscar_mis_alimentos_creados('tarta', 10)$q$) = 1,
  'B1: el creador encuentra su alimento pendiente');
select pg_temp.chk(pg_temp.n('00000000-0000-0000-0000-0000000000a5', $q$select count(*) from public.buscar_mis_alimentos_creados('tarta', 10)$q$) = 0,
  'B1: otro usuario NO lo encuentra');
select pg_temp.chk(pg_temp.n('00000000-0000-0000-0000-0000000000a4', $q$select count(*) from public.buscar_mis_alimentos_creados('t', 10)$q$) = 0,
  'B1: con menos de 2 caracteres no devuelve nada');

select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1',
  $q$select public.pendiente_validar(9001, 'Tarta test', null, 200, 10, 8, 20, null, null, null)$q$) = 'OK',
  'B2: el investigador valida la entrada manual');

select pg_temp.chk((select count(*) from public.alimentos where fuente = 'VALIDADO' and nombre = 'Tarta test') = 1,
  'B3: existe UNA fila VALIDADO con ese nombre');
select pg_temp.chk((select c.id_alimento_catalogo = a.id_alimento
                    from public.alimentos_pendientes_validacion c, public.alimentos a
                    where c.id_pendiente = 9001 and a.fuente = 'VALIDADO' and a.nombre = 'Tarta test'),
  'B3: la entrada apunta a su fila VALIDADO (id_alimento_catalogo)');
select pg_temp.chk((select origen_macros = 'validado' and kcal = 400 from public.items where id_pendiente = 9001),
  'B4: el ítem manual quedó validado y recalculado (200 g * 200 kcal / 100 = 400)');
select pg_temp.chk(pg_temp.n('00000000-0000-0000-0000-0000000000a4', $q$select count(*) from public.buscar_mis_alimentos_creados('tarta', 10)$q$) = 0,
  'B5: ya validado, sale del buscador de pendientes (ahora lo trae el catálogo)');
select pg_temp.chk(pg_temp.n('00000000-0000-0000-0000-0000000000a5', $q$select count(*) from public.alimentos where nombre = 'Tarta test'$q$) = 1,
  'B5: cualquier usuario autenticado lo encuentra en alimentos');

-- ───────── C. foto (deportista) validada como propio: también crea la fila VALIDADO ─────────
insert into public.detecciones_ia (id_deteccion, id_usuario, prompt_version, modelo, vajilla_tipo, vajilla_diametro_cm, angulo_captura_grados, total_estimated_weight_grams)
values (9100, '00000000-0000-0000-0000-0000000000a3', 'v', 'm', 'plato_playo', 26, 45, 300);
insert into public.detecciones_guardados (id_guardado, id_usuario, id_deteccion, tipo_comida)
values (9100, '00000000-0000-0000-0000-0000000000a3', 9100, 'almuerzo');
insert into public.alimentos_pendientes_validacion (id_pendiente, nombre_original, nombre_normalizado, origen,
  gemini_kcal_100g, gemini_proteinas_100g, gemini_grasas_100g, gemini_carbs_100g)
values (9002, 'Milanesa foto', public.norm_alimento('Milanesa foto'), 'ia', 250, 20, 12, 15);
insert into public.detecciones_guardados_items (id_guardado_item, id_guardado, name, category, grams, origin, id_pendiente, origen_macros, kcal_100g, proteinas_100g, grasas_100g, carbs_100g)
values (9100, 9100, 'Milanesa foto', 'carne', 150, 'ai', 9002, 'pendiente', 250, 20, 12, 15);
insert into public.items (id_ingesta, nombre_manual, tipo_item, cantidad, origen_macros, id_guardado_item, kcal_100g, proteinas_100g, grasas_100g, carbs_100g)
select id_ingesta, 'Milanesa foto', 'solido', 150, 'pendiente', 9100, 250, 20, 12, 15
from public.ingestas where id_usuario = '00000000-0000-0000-0000-0000000000a3' and fecha = '2026-11-20';

-- C1: el deportista la encuentra pero SIN macros (estudio a ciegas).
select pg_temp.chk(pg_temp.n('00000000-0000-0000-0000-0000000000a3', $q$select count(*) from public.buscar_mis_alimentos_creados('milanesa', 10)$q$) = 1
                   and pg_temp.n('00000000-0000-0000-0000-0000000000a3', $q$select count(kcal_100g) from public.buscar_mis_alimentos_creados('milanesa', 10)$q$) = 0,
  'C1: el deportista encuentra su alimento pendiente de foto, sin macros');

select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1',
  $q$select public.pendiente_validar_como_propio(9002, 'Milanesa foto', null, 260, 21, 13, 16, null,
      jsonb_build_object('fuente_dato', 'otra', 'justificacion', 'Justificación de prueba larga',
        'confirmaciones', jsonb_build_object('revise_fuente', true, 'valores_por_100g', true, 'busque_existente', true)))$q$) = 'OK',
  'C2: validar como propio (RPC existente) sigue andando');
select pg_temp.chk((select id_alimento_propio is not null and id_alimento_catalogo is not null from public.alimentos_pendientes_validacion where id_pendiente = 9002),
  'C3: la entrada validada como propio TAMBIÉN tiene fila VALIDADO (antes no la tenía)');

-- ───────── D. vinculada a un alimento existente: NO crea duplicado ─────────
insert into public.alimentos_pendientes_validacion (id_pendiente, nombre_original, nombre_normalizado, origen)
values (9003, 'Vinculada test', public.norm_alimento('Vinculada test'), 'manual');
select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1',
  $q$select public.pendiente_validar(9003, 'Vinculada test', null, null, null, null, null, null, 9000001, null)$q$) = 'OK',
  'D1: validar vinculando a un alimento SARA2');
select pg_temp.chk((select id_alimento_catalogo is null and id_alimento_vinculado = 9000001 from public.alimentos_pendientes_validacion where id_pendiente = 9003)
                   and (select count(*) from public.alimentos where nombre = 'Vinculada test') = 0,
  'D2: no se creó fila VALIDADO para la entrada vinculada');
select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1',
  $q$select public.pendiente_editar_validado(9003, 'Vinculada test', null, 1, 1, 1, 1, null)$q$) = 'VINCULADO',
  'D3: editar una entrada vinculada se rechaza (VINCULADO)');

-- ───────── E. editar un validado propaga a todos lados ─────────
-- Ítem extra que eligió la fila VALIDADO desde el buscador (id_alimento) — usuario a5.
insert into public.items (id_ingesta, id_alimento, tipo_item, cantidad)
select i.id_ingesta, a.id_alimento, 'solido', 50
from public.ingestas i, public.alimentos a
where i.id_usuario = '00000000-0000-0000-0000-0000000000a5' and i.fecha = '2026-11-20'
  and a.fuente = 'VALIDADO' and a.nombre = 'Tarta test';

select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a4',
  $q$select public.pendiente_editar_validado(9001, 'Tarta test', null, 300, 12, 10, 30, null)$q$) like '%FORBIDDEN%',
  'E0: un particular no puede editar (FORBIDDEN)');
select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1',
  $q$select public.pendiente_editar_validado(9001, 'Tarta test', null, -1, 12, 10, 30, null)$q$) = 'INVALID',
  'E1: un valor negativo se rechaza (INVALID)');
select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1',
  $q$select public.pendiente_editar_validado(999999, 'X', null, 1, 1, 1, 1, null)$q$) = 'NOT_FOUND',
  'E1: entrada inexistente (NOT_FOUND)');
insert into public.alimentos_pendientes_validacion (id_pendiente, nombre_original, nombre_normalizado, origen)
values (9004, 'Todavía pendiente', public.norm_alimento('Todavía pendiente'), 'manual');
select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1',
  $q$select public.pendiente_editar_validado(9004, 'Todavía pendiente', null, 1, 1, 1, 1, null)$q$) = 'NO_VALIDADO',
  'E1: una entrada pendiente no se puede editar (NO_VALIDADO)');

select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1',
  $q$select public.pendiente_editar_validado(9001, 'Tarta test v2', 'Tartas', 300, 12, 10, 30, 'ajustado')$q$) = 'OK',
  'E2: el investigador edita el alimento validado');
select pg_temp.chk((select nombre = 'Tarta test v2' and categoria = 'Tartas' and kcal_100g = 300 and proteinas_100g = 12 and grasas_100g = 10 and carbs_100g = 30
                    from public.alimentos where id_alimento = (select id_alimento_catalogo from public.alimentos_pendientes_validacion where id_pendiente = 9001)),
  'E3: la fila VALIDADO de alimentos tiene los valores nuevos');
select pg_temp.chk((select nombre_final = 'Tarta test v2' and final_kcal_100g = 300 and final_proteinas_100g = 12 and observaciones = 'ajustado'
                           and composicion ->> 'modo' = 'manual'
                    from public.alimentos_pendientes_validacion where id_pendiente = 9001),
  'E3: la cola quedó con los valores nuevos');
select pg_temp.chk((select kcal = 600 and kcal_100g = 300 and proteinas_g = 24 from public.items where id_pendiente = 9001),
  'E4: el ítem con snapshot (id_pendiente) se recalculó: 200 g * 300 / 100 = 600');
select pg_temp.chk((select i.kcal_total = 600 from public.ingestas i where i.id_usuario = '00000000-0000-0000-0000-0000000000a4' and i.fecha = '2026-11-20'),
  'E4: el total de la ingesta se recalculó');
select pg_temp.chk((select it.kcal = 150 and g.kcal_total = 150
                    from public.items it join public.ingestas g on g.id_ingesta = it.id_ingesta
                    where g.id_usuario = '00000000-0000-0000-0000-0000000000a5' and g.fecha = '2026-11-20'),
  'E5: el ítem que apunta a la fila VALIDADO por id_alimento se recalculó: 50 g * 300 / 100 = 150');
select pg_temp.chk((select count(*) = 1 and bool_and(items_afectados = 2) from public.alimentos_pendientes_auditoria where id_pendiente = 9001 and accion = 'editar_validado'),
  'E6: auditoría editar_validado con 2 ítems afectados');
select pg_temp.chk((select antes ->> 'final_kcal_100g' = '200.00' and despues ->> 'final_kcal_100g' = '300.00'
                    from public.alimentos_pendientes_auditoria where id_pendiente = 9001 and accion = 'editar_validado'),
  'E6: la auditoría guarda antes y después');

-- E7: editar el propio (9002) actualiza alimentos_propios, el VALIDADO y el ítem de foto.
select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1',
  $q$select public.pendiente_editar_validado(9002, 'Milanesa foto', null, 280, 22, 14, 17, null)$q$) = 'OK',
  'E7: editar un validado como propio');
select pg_temp.chk((select kcal_100g = 280 from public.alimentos_propios where id_pendiente_origen = 9002),
  'E7: el alimento propio se actualizó');
select pg_temp.chk((select kcal = 420 and origen_macros = 'validado' from public.items where id_guardado_item = 9100),
  'E7: el ítem de foto (id_guardado_item) se recalculó: 150 g * 280 / 100 = 420');
select pg_temp.chk((select kcal_100g = 250 from public.detecciones_guardados_items where id_guardado_item = 9100),
  'E7: el log detecciones_guardados_items NO se modifica (inmutable)');
select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1',
  $q$select public.pendiente_editar_validado(9002, 'Milanesa foto', null, 950, 22, 14, 17, null)$q$) = 'PROPIO_RANGO',
  'E8: más de 900 kcal no entra en un alimento propio (PROPIO_RANGO)');

-- E9: renombrar a un nombre de otra fila VALIDADO se rechaza.
select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1',
  $q$select public.pendiente_editar_validado(9002, 'Tarta test v2', null, 280, 22, 14, 17, null)$q$) = 'NOMBRE_DUPLICADO',
  'E9: no se puede renombrar a un nombre de otra fila VALIDADO (NOMBRE_DUPLICADO)');

-- ───────── F. reabrir un descartado ─────────
-- F1: manual y foto descartados.
insert into public.alimentos_pendientes_validacion (id_pendiente, nombre_original, nombre_normalizado, origen,
  gemini_kcal_100g, gemini_proteinas_100g, gemini_grasas_100g, gemini_carbs_100g)
values (9005, 'Descartable foto', public.norm_alimento('Descartable foto'), 'ia', 90, 3, 2, 15),
       (9006, 'Descartable manual', public.norm_alimento('Descartable manual'), 'manual', null, null, null, null);
insert into public.detecciones_guardados_items (id_guardado_item, id_guardado, name, category, grams, origin, id_pendiente, origen_macros, kcal_100g, proteinas_100g, grasas_100g, carbs_100g)
values (9101, 9100, 'Descartable foto', 'x', 100, 'ai', 9005, 'pendiente', 90, 3, 2, 15);
insert into public.items (id_ingesta, nombre_manual, tipo_item, cantidad, origen_macros, id_guardado_item, kcal_100g, proteinas_100g, grasas_100g, carbs_100g)
select id_ingesta, 'Descartable foto', 'solido', 100, 'pendiente', 9101, 90, 3, 2, 15
from public.ingestas where id_usuario = '00000000-0000-0000-0000-0000000000a3' and fecha = '2026-11-20';
insert into public.items (id_ingesta, nombre_manual, tipo_item, cantidad, origen_macros, id_pendiente)
select id_ingesta, 'Descartable manual', 'solido', 100, 'pendiente', 9006
from public.ingestas where id_usuario = '00000000-0000-0000-0000-0000000000a4' and fecha = '2026-11-20';

select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1', $q$select public.pendiente_descartar(9005, 'no es comida')$q$) = 'OK'
                   and pg_temp.err('00000000-0000-0000-0000-0000000000a1', $q$select public.pendiente_descartar(9006, 'no es comida')$q$) = 'OK',
  'F1: se descartan las dos entradas');
select pg_temp.chk((select count(*) = 2 and bool_and(origen_macros = 'descartado' and kcal = 0) from public.items where id_guardado_item = 9101 or id_pendiente = 9006),
  'F1: los ítems quedaron descartados y en 0');

select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a4', $q$select public.pendiente_reabrir(9005, null)$q$) like '%FORBIDDEN%',
  'F2: un particular no puede reabrir (FORBIDDEN)');
select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1', $q$select public.pendiente_reabrir(9001, null)$q$) = 'ESTADO_INVALIDO',
  'F2: un validado no se puede reabrir (ESTADO_INVALIDO)');
select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1', $q$select public.pendiente_reabrir(9004, null)$q$) = 'ESTADO_INVALIDO',
  'F2: un pendiente no se puede reabrir (ESTADO_INVALIDO)');
select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1', $q$select public.pendiente_reabrir(999999, null)$q$) = 'NOT_FOUND',
  'F2: entrada inexistente (NOT_FOUND)');

select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1', $q$select public.pendiente_reabrir(9005, 'fue un error')$q$) = 'OK'
                   and pg_temp.err('00000000-0000-0000-0000-0000000000a1', $q$select public.pendiente_reabrir(9006, null)$q$) = 'OK',
  'F3: se reabren las dos entradas');
select pg_temp.chk((select estado = 'pendiente' and resuelto_por is null and resuelto_at is null from public.alimentos_pendientes_validacion where id_pendiente = 9005),
  'F3: la entrada vuelve a pendiente y se limpia el resuelto_por/resuelto_at');
select pg_temp.chk((select origen_macros = 'pendiente' and kcal_100g = 90 and proteinas_100g = 3 and kcal = 90 from public.items where id_guardado_item = 9101),
  'F4: el ítem de foto vuelve a pendiente con los valores de Gemini de la cola');
select pg_temp.chk((select origen_macros = 'pendiente' and kcal_100g is null and kcal = 0 from public.items where id_pendiente = 9006),
  'F4: el ítem manual vuelve a pendiente con snapshot NULL');
select pg_temp.chk((select despues ->> 'motivo_reapertura' = 'fue un error' and items_afectados = 1 from public.alimentos_pendientes_auditoria where id_pendiente = 9005 and accion = 'reabrir'),
  'F5: auditoría reabrir con el motivo y los ítems afectados');
-- Tras reabrir, el ciclo normal sigue: se puede validar.
select pg_temp.chk(pg_temp.err('00000000-0000-0000-0000-0000000000a1',
  $q$select public.pendiente_validar(9006, 'Descartable manual', null, 100, 5, 2, 15, null, null, null)$q$) = 'OK',
  'F6: una entrada reabierta se puede validar de nuevo');

-- ───────── G. permisos ─────────
select pg_temp.chk(not has_function_privilege('anon', 'public.buscar_mis_alimentos_creados(text, integer)', 'execute'),
  'G: anon no ejecuta buscar_mis_alimentos_creados');
select pg_temp.chk(has_function_privilege('authenticated', 'public.buscar_mis_alimentos_creados(text, integer)', 'execute'),
  'G: authenticated ejecuta buscar_mis_alimentos_creados');
select pg_temp.chk(not has_function_privilege('authenticated', 'public.pendiente_asegurar_alimento_validado(bigint)', 'execute'),
  'G: la función interna no se otorga a authenticated');
select pg_temp.chk(not has_function_privilege('anon', 'public.pendiente_editar_validado(bigint, text, text, numeric, numeric, numeric, numeric, text)', 'execute')
                   and not has_function_privilege('anon', 'public.pendiente_reabrir(bigint, text)', 'execute'),
  'G: anon no ejecuta editar/reabrir');

-- ───────── H. idempotencia del backfill ─────────
-- Una entrada validada sin vínculo (simula una anterior a la 025) se completa al correr de nuevo el bloque.
insert into public.alimentos_pendientes_validacion (id_pendiente, nombre_original, nombre_normalizado, origen, estado,
  final_kcal_100g, final_proteinas_100g, final_grasas_100g, final_carbs_100g, nombre_final)
values (9007, 'Antigua validada', public.norm_alimento('Antigua validada'), 'ia', 'validado', 120, 4, 3, 18, 'Antigua validada');
select pg_temp.chk((select (public.pendiente_asegurar_alimento_validado(9007) ->> 'creada')::boolean), 'H1: primera vez crea la fila VALIDADO');
select pg_temp.chk(not (select (public.pendiente_asegurar_alimento_validado(9007) ->> 'creada')::boolean), 'H1: segunda vez no crea otra');
select pg_temp.chk((select count(*) from public.alimentos where fuente = 'VALIDADO' and nombre = 'Antigua validada') = 1, 'H1: hay una sola fila');

select 'TODOS LOS CASOS OK' as resultado;
rollback;
