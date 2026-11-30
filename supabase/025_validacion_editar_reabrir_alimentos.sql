begin;

-- ============================================================
-- 025 — Validación: editar un alimento validado, reabrir un descartado y que los
-- alimentos creados por los usuarios se puedan buscar en el catálogo
--
-- Qué agrega (todo ADITIVO e idempotente; ninguna función de 013–021 pierde su cuerpo
-- salvo pendiente_resolver_items_manuales, que se reemplaza — ver "Trigger"):
--
--   1) alimentos_pendientes_validacion.id_alimento_catalogo (nullable, FK a alimentos,
--      on delete set null): la fila fuente = 'VALIDADO' de `alimentos` que representa a una
--      entrada validada. Es lo que permite que "Editar" encuentre y propague a la fila que
--      ven los usuarios en el buscador. Se eligió una columna NUEVA y no id_alimento_vinculado
--      porque esta última significa "se validó VINCULADA a un alimento existente" y
--      registrar_guardado_deteccion / registrar_item_manual / chat_encolar_item la leen para
--      darle a las próximas cargas el id_alimento del catálogo: escribirla cambiaría cómo se
--      tratan esas cargas (ver el encabezado de la 020, "NO se escribe id_alimento_vinculado").
--      Las entradas con id_alimento_vinculado NO tienen id_alimento_catalogo: no hay fila
--      propia que editar (los valores son los del alimento vinculado) y no se duplica nada.
--
--   2) pendiente_asegurar_alimento_validado(p_id): interna (sin permisos para los roles de la
--      API). Inserta —o reutiliza por nombre normalizado— la fila VALIDADO de una entrada
--      validada y anota su id en id_alimento_catalogo. La usan el trigger, el backfill y
--      pendiente_editar_validado. Misma regla que la 020: id de alimentos_validados_seq,
--      advisory lock por nombre, INSERT ... WHERE NOT EXISTS.
--
--   3) Trigger pendiente_resolver_items_manuales (se reemplaza con CREATE OR REPLACE; el
--      trigger alimentos_pendientes_resolver_manuales sigue siendo el mismo objeto). Cambia
--      UNA cosa: antes la fila VALIDADO se creaba solo si la entrada tenía ítems manuales/de
--      chat, no estaba vinculada y no era un propio. Ahora se asegura SIEMPRE que una entrada
--      pasa a 'validado' (de cualquier origen: ia, manual o chat; con o sin ítems; propia o
--      no), salvo que esté vinculada a un alimento existente (ahí no se crea un duplicado).
--      La resolución de los ítems manuales/de chat y el descarte quedan como estaban.
--
--   4) BACKFILL (al final de la sección de datos): para cada entrada ya 'validado' sin
--      id_alimento_vinculado ni id_alimento_catalogo y con los 4 valores finales, se asegura
--      su fila VALIDADO. Inserta SOLO si no existe ya una fila fuente = 'VALIDADO' con el mismo
--      nombre normalizado (NOT EXISTS); si existe (p. ej. la creó la 020 para un ítem manual)
--      se REUTILIZA sin tocar sus valores y solo se anota el vínculo. No toca ítems, ingestas,
--      alimentos SARA2/ANMAT ni alimentos_propios. Es re-ejecutable: una segunda corrida no
--      encuentra entradas sin vínculo y no hace nada.
--
--   5) pendiente_editar_validado(...): edita nombre, categoría, observaciones y los 4 valores
--      por 100 g de una entrada 'validado' y propaga en UNA transacción a:
--        * la fila VALIDADO de `alimentos` (la que buscan los usuarios);
--        * el alimento propio activo, si se validó como propio;
--        * los ítems del diario con snapshot (id_alimento null, origen_macros 'validado')
--          vinculados por items.id_pendiente (manuales y de chat) o por
--          items.id_guardado_item -> detecciones_guardados_items.id_pendiente (foto);
--        * los ítems que apuntan a la fila VALIDADO por id_alimento (los que el usuario eligió
--          después desde el buscador): se toca id_alimento (mismo valor) para que el trigger
--          calculate_item_nutrients, que lee el catálogo, los recalcule.
--      Los triggers existentes recalculan el ítem y los totales de la ingesta. Los diarios
--      pasados CAMBIAN retroactivamente (decisión del dueño).
--      NO toca: detecciones_guardados_items ni chat_ia_registros_items (son logs inmutables de
--      lo que se vio al guardar; el estado vivo sale de la cola) ni los alimentos armados con
--      este como ingrediente (composicion jsonb conserva los valores anteriores; la RPC
--      devuelve cuántos son para avisarlo en la pantalla). Audita 'editar_validado'.
--
--   6) pendiente_reabrir(p_id, p_motivo): un descartado vuelve a 'pendiente' (se limpian
--      resuelto_por/resuelto_at) y sus ítems 'descartado' vuelven a 'pendiente' con el mismo
--      snapshot que dejan registrar_guardado_deteccion / chat_encolar_item (valores de Gemini
--      de la cola; NULL si no hay) o registrar_item_manual (NULL). Audita 'reabrir'. NO se
--      puede reabrir un 'validado' (para eso está Editar).
--
--   7) buscar_mis_alimentos_creados(p_query, p_limit): devuelve SOLO las entradas PENDIENTES
--      cuyos ítems son del propio usuario (auth.uid()), para que quien creó un alimento lo
--      encuentre en el buscador antes de que lo valide un investigador. Excluye las que ya
--      tienen una fila en `alimentos` con ese nombre normalizado (ya salen del catálogo).
--      A un deportista_ucc le devuelve los macros en NULL (estudio a ciegas).
--
--   8) La auditoría admite 'editar_validado' y 'reabrir' (drop + add del check, como 019/020).
--
-- Permisos: pendiente_editar_validado y pendiente_reabrir chequean get_my_role() en
-- investigador/administrador y se otorgan a `authenticated` (igual que pendiente_validar).
-- buscar_mis_alimentos_creados es para cualquier `authenticated` pero solo ve lo propio
-- (auth.uid() adentro). pendiente_asegurar_alimento_validado no se otorga a nadie.
--
-- Orden de locks (igual que el resto de las RPCs): fila de cola -> ítems (por id_item) ->
-- ingestas (por id_ingesta). Los alimentos/propios se escriben ANTES de tomar ítems.
--
-- Riesgos:
--   * Editar/propagar actualiza ítems en lote: cada fila dispara los triggers de ítems y de
--     ingestas. Un alimento usado en miles de ítems tarda segundos.
--   * Si dos entradas validadas tienen el mismo nombre final normalizado comparten UNA fila
--     VALIDADO (regla de la 020: se reutiliza sin pisar valores). Editar una de ellas cambia
--     la fila compartida. Ver la consulta de diagnóstico del PR para detectarlas.
--   * Editar renombra la fila VALIDADO: si el nuevo nombre coincide con otra fila VALIDADO
--     distinta, se rechaza (NOMBRE_DUPLICADO).
--   * El backfill crea filas en `alimentos` (fuente = 'VALIDADO') para entradas que hoy no
--     las tienen, incluidos los alimentos validados como propios: pasan a ser visibles para
--     todos los usuarios (decisión del dueño). Un re-seed de `alimentos` con TRUNCATE las
--     borraría (ver 020).
--
-- Reversión (los datos creados quedan; no se borra nada automáticamente):
--   drop function if exists public.buscar_mis_alimentos_creados(text, integer);
--   drop function if exists public.pendiente_reabrir(bigint, text);
--   drop function if exists public.pendiente_editar_validado(bigint, text, text, numeric, numeric, numeric, numeric, text);
--   -- Restaurar el trigger de la 020: volver a correr el CREATE OR REPLACE de
--   -- pendiente_resolver_items_manuales de supabase/020_alimento_personalizado_cola_nut192.sql.
--   drop function if exists public.pendiente_asegurar_alimento_validado(bigint);
--   -- Los VALIDADO creados por el backfill se identifican con:
--   --   select id_alimento_catalogo from public.alimentos_pendientes_validacion;
--   -- Si ya hay auditoría 'editar_validado'/'reabrir', borrarla o conservar el check de esta
--   -- migración antes de volver al de la 020.
--   alter table public.alimentos_pendientes_validacion drop column if exists id_alimento_catalogo;
-- ============================================================

-- ------------------------------------------------------------
-- 1) Columna id_alimento_catalogo
-- ------------------------------------------------------------

alter table public.alimentos_pendientes_validacion
  add column if not exists id_alimento_catalogo integer;

alter table public.alimentos_pendientes_validacion
  drop constraint if exists alimentos_pendientes_validacion_id_alimento_catalogo_fkey;
alter table public.alimentos_pendientes_validacion
  add constraint alimentos_pendientes_validacion_id_alimento_catalogo_fkey
    foreign key (id_alimento_catalogo) references public.alimentos(id_alimento) on delete set null;

create index if not exists idx_pendientes_alimento_catalogo
  on public.alimentos_pendientes_validacion (id_alimento_catalogo) where id_alimento_catalogo is not null;

-- ------------------------------------------------------------
-- 8) Auditoría: acciones nuevas
-- ------------------------------------------------------------

alter table public.alimentos_pendientes_auditoria
  drop constraint if exists alimentos_pendientes_auditoria_accion_check;
alter table public.alimentos_pendientes_auditoria
  add constraint alimentos_pendientes_auditoria_accion_check
  check (accion in ('modificar', 'validar', 'descartar', 'crear_propio', 'retirar_propio', 'resolver_manuales', 'editar_validado', 'reabrir'));

-- ------------------------------------------------------------
-- 2) pendiente_asegurar_alimento_validado: fila VALIDADO de una entrada validada
--
-- Interna: sin permisos para anon/authenticated (la llaman el trigger, el backfill y
-- pendiente_editar_validado, todas definer o corridas por el dueño). No valida el rol.
-- Devuelve {id_alimento, creada}; id_alimento null si no corresponde (la entrada no está
-- validada, está vinculada a un alimento existente, no tiene los 4 valores o su nombre no
-- se puede normalizar).
-- ------------------------------------------------------------

create or replace function public.pendiente_asegurar_alimento_validado(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cola    public.alimentos_pendientes_validacion%rowtype;
  v_nombre  text;
  v_norm    text;
  v_id_alim integer := null;
  v_creada  boolean := false;
begin
  select * into v_cola
  from public.alimentos_pendientes_validacion c
  where c.id_pendiente = p_id;

  if not found
     or v_cola.estado <> 'validado'
     or v_cola.id_alimento_vinculado is not null
     or num_nulls(v_cola.final_kcal_100g, v_cola.final_proteinas_100g, v_cola.final_grasas_100g, v_cola.final_carbs_100g) > 0 then
    return jsonb_build_object('id_alimento', null, 'creada', false);
  end if;

  if v_cola.id_alimento_catalogo is not null then
    return jsonb_build_object('id_alimento', v_cola.id_alimento_catalogo, 'creada', false);
  end if;

  v_nombre := coalesce(nullif(btrim(v_cola.nombre_final), ''), v_cola.nombre_original);
  v_norm := public.norm_alimento(v_nombre);
  if v_norm is null then
    return jsonb_build_object('id_alimento', null, 'creada', false);
  end if;

  -- Dos entradas que se validan a la vez con el mismo nombre final no duplican la fila.
  perform pg_advisory_xact_lock(hashtext('alimentos_validado:' || v_norm));

  insert into public.alimentos (id_alimento, nombre, categoria, fuente, kcal_100g, proteinas_100g, grasas_100g, carbs_100g)
  select nextval('public.alimentos_validados_seq'), v_nombre, nullif(btrim(v_cola.categoria_final), ''), 'VALIDADO',
         v_cola.final_kcal_100g, v_cola.final_proteinas_100g, v_cola.final_grasas_100g, v_cola.final_carbs_100g
  where not exists (
    select 1 from public.alimentos a
    where a.fuente = 'VALIDADO' and a.nombre_normalizado = v_norm
  )
  returning id_alimento into v_id_alim;

  if v_id_alim is null then
    -- Ya existía (misma regla que la 020): se reutiliza tal cual, sin pisar sus valores.
    select a.id_alimento into v_id_alim
    from public.alimentos a
    where a.fuente = 'VALIDADO' and a.nombre_normalizado = v_norm
    order by a.id_alimento
    limit 1;
  else
    v_creada := true;
  end if;

  update public.alimentos_pendientes_validacion c
  set id_alimento_catalogo = v_id_alim
  where c.id_pendiente = p_id;

  return jsonb_build_object('id_alimento', v_id_alim, 'creada', v_creada);
end;
$$;

revoke all on function public.pendiente_asegurar_alimento_validado(bigint) from public, anon, authenticated;

-- ------------------------------------------------------------
-- 3) Trigger: la fila VALIDADO se asegura en CUALQUIER validación
--
-- Mismo cuerpo que la 020 salvo la rama 'validado': la fila VALIDADO ya no depende de que haya
-- ítems manuales/de chat ni de que la entrada no sea un propio (ver pendiente_asegurar_alimento_validado).
-- La rama 'descartado' y la resolución de los ítems manuales no cambian. El trigger sigue siendo
-- diferido (al commit): lee el estado FINAL de la fila, incluido id_alimento_propio.
-- ------------------------------------------------------------

create or replace function public.pendiente_resolver_items_manuales()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cola    public.alimentos_pendientes_validacion%rowtype;
  v_res     jsonb;
  v_id_alim integer := null;
  v_creada  boolean := false;
  v_n       integer := 0;
begin
  select * into v_cola
  from public.alimentos_pendientes_validacion c
  where c.id_pendiente = new.id_pendiente;
  if not found or v_cola.estado not in ('validado', 'descartado') then
    return null;
  end if;

  if v_cola.estado = 'descartado' then
    -- Solo entradas con ítems manuales/de chat; las de IA puras no pasan de acá.
    if not exists (select 1 from public.items it where it.id_pendiente = v_cola.id_pendiente) then
      return null;
    end if;

    perform 1 from public.items it
    where it.id_pendiente = v_cola.id_pendiente and it.origen_macros = 'pendiente'
    order by it.id_item
    for update;
    perform 1 from public.ingestas g
    where g.id_ingesta in (
      select it.id_ingesta from public.items it
      where it.id_pendiente = v_cola.id_pendiente and it.origen_macros = 'pendiente'
    )
    order by g.id_ingesta
    for update;

    update public.items it
    set origen_macros = 'descartado'
    where it.id_pendiente = v_cola.id_pendiente and it.origen_macros = 'pendiente';
    get diagnostics v_n = row_count;
  else
    -- Una validación sin los 4 valores no es posible (la RPC lo exige); por las dudas, no se inventa nada.
    if num_nulls(v_cola.final_kcal_100g, v_cola.final_proteinas_100g, v_cola.final_grasas_100g, v_cola.final_carbs_100g) > 0 then
      return null;
    end if;

    -- Fila VALIDADO para el buscador (cualquier origen, propia o no; no si está vinculada a un existente).
    v_res := public.pendiente_asegurar_alimento_validado(v_cola.id_pendiente);
    v_id_alim := (v_res ->> 'id_alimento')::integer;
    v_creada := coalesce((v_res ->> 'creada')::boolean, false);

    if exists (select 1 from public.items it where it.id_pendiente = v_cola.id_pendiente and it.origen_macros = 'pendiente') then
      perform 1 from public.items it
      where it.id_pendiente = v_cola.id_pendiente and it.origen_macros = 'pendiente'
      order by it.id_item
      for update;
      perform 1 from public.ingestas g
      where g.id_ingesta in (
        select it.id_ingesta from public.items it
        where it.id_pendiente = v_cola.id_pendiente and it.origen_macros = 'pendiente'
      )
      order by g.id_ingesta
      for update;

      -- Solo ítems pendientes; id_alimento y nombre_manual no se tocan. El trigger de items
      -- recalcula con SU cantidad y el de ingestas ajusta los totales.
      update public.items it
      set kcal_100g = v_cola.final_kcal_100g,
          proteinas_100g = v_cola.final_proteinas_100g,
          grasas_100g = v_cola.final_grasas_100g,
          carbs_100g = v_cola.final_carbs_100g,
          origen_macros = 'validado'
      where it.id_pendiente = v_cola.id_pendiente and it.origen_macros = 'pendiente';
      get diagnostics v_n = row_count;
    end if;
  end if;

  if v_n > 0 or v_creada then
    insert into public.alimentos_pendientes_auditoria (id_pendiente, accion, id_usuario, antes, despues, items_afectados)
    values (
      v_cola.id_pendiente, 'resolver_manuales', auth.uid(),
      jsonb_build_object('estado', 'pendiente'),
      jsonb_build_object('estado', v_cola.estado, 'id_alimento_validado', v_id_alim, 'alimento_creado', v_creada),
      v_n
    );
  end if;

  return null;
end;
$$;

revoke all on function public.pendiente_resolver_items_manuales() from public, anon, authenticated;

-- Se recrea igual que en la 020 para que la sección sea re-ejecutable (mismo evento y mismo WHEN).
drop trigger if exists alimentos_pendientes_resolver_manuales on public.alimentos_pendientes_validacion;
create constraint trigger alimentos_pendientes_resolver_manuales
  after update on public.alimentos_pendientes_validacion
  deferrable initially deferred
  for each row
  when (old.estado is distinct from new.estado and new.estado in ('validado', 'descartado'))
  execute function public.pendiente_resolver_items_manuales();

-- ------------------------------------------------------------
-- 4) Backfill: entradas ya validadas sin fila VALIDADO
--
-- Qué inserta: una fila en `alimentos` (fuente = 'VALIDADO', id de alimentos_validados_seq) por
-- cada nombre normalizado de entrada validada que todavía no tenga una, y anota en cada entrada
-- su id_alimento_catalogo. NOT EXISTS está dentro de pendiente_asegurar_alimento_validado.
-- Se omiten las entradas vinculadas a un alimento existente (id_alimento_vinculado) y las que
-- no tienen los 4 valores finales.
-- ------------------------------------------------------------

do $$
declare
  v_id bigint;
begin
  for v_id in
    select c.id_pendiente
    from public.alimentos_pendientes_validacion c
    where c.estado = 'validado'
      and c.id_alimento_vinculado is null
      and c.id_alimento_catalogo is null
      and num_nonnulls(c.final_kcal_100g, c.final_proteinas_100g, c.final_grasas_100g, c.final_carbs_100g) = 4
    order by c.id_pendiente
  loop
    perform public.pendiente_asegurar_alimento_validado(v_id);
  end loop;
end
$$;

-- ------------------------------------------------------------
-- 5) pendiente_editar_validado
--
-- Errores (message): FORBIDDEN, INVALID (nombre o valores), NOT_FOUND, NO_VALIDADO (la entrada no
-- está 'validado'), VINCULADO (vinculada a un alimento existente: no hay valores propios que
-- editar), NOMBRE_DUPLICADO (otra fila VALIDADO ya se llama así), PROPIO_RANGO (los valores
-- exceden el rango de un alimento propio), PROPIO_DUPLICADO (otro propio activo con ese nombre).
-- Devuelve {items_afectados, id_alimento, propio_actualizado, composiciones_con_ingrediente}.
-- ------------------------------------------------------------

create or replace function public.pendiente_editar_validado(
  p_id bigint,
  p_nombre text,
  p_categoria text,
  p_kcal numeric,
  p_prot numeric,
  p_grasas numeric,
  p_carbs numeric,
  p_observaciones text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_antes     public.alimentos_pendientes_validacion%rowtype;
  v_despues   public.alimentos_pendientes_validacion%rowtype;
  v_nombre    text := nullif(btrim(p_nombre), '');
  v_norm      text := public.norm_alimento(p_nombre);
  v_categoria text := nullif(btrim(p_categoria), '');
  v_cat       integer;
  v_propio    boolean := false;
  v_ids       bigint[];
  v_n         integer := 0;
  v_n2        integer := 0;
  v_comp      integer := 0;
begin
  if coalesce(public.get_my_role() in ('investigador', 'administrador'), false) is false then
    raise exception 'FORBIDDEN';
  end if;

  if v_nombre is null or v_norm is null then
    raise exception 'INVALID' using detail = 'p_nombre';
  end if;
  if num_nulls(p_kcal, p_prot, p_grasas, p_carbs) > 0 or least(p_kcal, p_prot, p_grasas, p_carbs) < 0 then
    raise exception 'INVALID' using detail = 'Los 4 valores por 100 g son obligatorios y >= 0.';
  end if;
  if greatest(p_kcal, p_prot, p_grasas, p_carbs) > 100000 then
    raise exception 'INVALID' using detail = 'Valor fuera de rango.';
  end if;

  select * into v_antes
  from public.alimentos_pendientes_validacion c
  where c.id_pendiente = p_id
  for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  if v_antes.estado <> 'validado' then
    raise exception 'NO_VALIDADO';
  end if;
  if v_antes.id_alimento_vinculado is not null then
    raise exception 'VINCULADO' using detail = v_antes.id_alimento_vinculado::text;
  end if;

  -- Fila VALIDADO de la entrada (la crea si por algún motivo no estaba; no-op si ya hay).
  v_cat := (public.pendiente_asegurar_alimento_validado(p_id) ->> 'id_alimento')::integer;

  if v_cat is not null and exists (
    select 1 from public.alimentos a
    where a.fuente = 'VALIDADO' and a.nombre_normalizado = v_norm and a.id_alimento <> v_cat
  ) then
    raise exception 'NOMBRE_DUPLICADO';
  end if;

  -- Propio activo (si se validó como propio y no se retiró): mismos topes que alimentos_propios.
  if v_antes.id_alimento_propio is not null and exists (
    select 1 from public.alimentos_propios p
    where p.id_alimento_propio = v_antes.id_alimento_propio and p.estado = 'activo'
  ) then
    if p_kcal > 900 or greatest(p_prot, p_grasas, p_carbs) > 100 or p_prot + p_grasas + p_carbs > 105 then
      raise exception 'PROPIO_RANGO';
    end if;
    v_propio := true;
  end if;

  -- La composición guardada ya no describe los valores: pasan a ser cargados a mano.
  update public.alimentos_pendientes_validacion c
  set nombre_final = v_nombre,
      categoria_final = v_categoria,
      final_kcal_100g = p_kcal,
      final_proteinas_100g = p_prot,
      final_grasas_100g = p_grasas,
      final_carbs_100g = p_carbs,
      observaciones = p_observaciones,
      composicion = jsonb_build_object('modo', 'manual', 'id_guardado_item', null, 'gramos_foto', null, 'componentes', '[]'::jsonb)
  where c.id_pendiente = p_id
  returning * into v_despues;

  if v_cat is not null then
    update public.alimentos a
    set nombre = v_nombre,
        categoria = v_categoria,
        kcal_100g = p_kcal,
        proteinas_100g = p_prot,
        grasas_100g = p_grasas,
        carbs_100g = p_carbs
    where a.id_alimento = v_cat;
  end if;

  if v_propio then
    begin
      update public.alimentos_propios p
      set nombre = v_nombre,
          categoria = v_categoria,
          kcal_100g = p_kcal,
          proteinas_100g = p_prot,
          grasas_100g = p_grasas,
          carbs_100g = p_carbs
      where p.id_alimento_propio = v_antes.id_alimento_propio;
    exception when unique_violation then
      raise exception 'PROPIO_DUPLICADO';
    end;
  end if;

  -- Ítems a refrescar: snapshots de ESTA entrada (manual/chat por id_pendiente, foto por
  -- id_guardado_item) con origen 'validado', y los que apuntan a la fila VALIDADO por id_alimento.
  select coalesce(array_agg(x.id_item order by x.id_item), '{}')
  into v_ids
  from (
    select it.id_item
    from public.items it
    where it.id_alimento is null
      and it.origen_macros = 'validado'
      and (
        it.id_pendiente = p_id
        or it.id_guardado_item in (select gi.id_guardado_item from public.detecciones_guardados_items gi where gi.id_pendiente = p_id)
      )
    union
    select it.id_item
    from public.items it
    where v_cat is not null and it.id_alimento = v_cat
  ) x;

  -- Locks en orden: fila de cola (arriba) -> ítems -> ingestas.
  perform 1 from public.items it
  where it.id_item = any (v_ids)
  order by it.id_item
  for update;
  perform 1 from public.ingestas g
  where g.id_ingesta in (select it.id_ingesta from public.items it where it.id_item = any (v_ids))
  order by g.id_ingesta
  for update;

  -- Snapshots: el trigger de items recalcula con SU cantidad y el de ingestas ajusta los totales.
  update public.items it
  set kcal_100g = p_kcal,
      proteinas_100g = p_prot,
      grasas_100g = p_grasas,
      carbs_100g = p_carbs,
      origen_macros = 'validado'
  where it.id_item = any (v_ids)
    and it.id_alimento is null
    and it.origen_macros = 'validado';
  get diagnostics v_n = row_count;

  -- Ítems que leen el catálogo: id_alimento aparece en el SET (mismo valor) para que
  -- calculate_item_nutrients (update of id_alimento, ...) los recalcule con la fila ya editada.
  if v_cat is not null then
    update public.items it
    set id_alimento = it.id_alimento
    where it.id_item = any (v_ids)
      and it.id_alimento = v_cat;
    get diagnostics v_n2 = row_count;
  end if;

  -- Alimentos armados con este como ingrediente: NO se recalculan; solo se cuentan para avisar.
  select
    (select count(*) from public.alimentos_pendientes_validacion c
     where c.id_pendiente <> p_id
       and v_cat is not null
       and c.composicion @> jsonb_build_object('componentes', jsonb_build_array(jsonb_build_object('origen', 'catalogo', 'id', v_cat))))
    + (select count(*) from public.alimentos_propios p
       where v_cat is not null
         and p.composicion @> jsonb_build_object('componentes', jsonb_build_array(jsonb_build_object('origen', 'catalogo', 'id', v_cat))))
    + (select count(*) from public.alimentos_pendientes_validacion c
       where v_antes.id_alimento_propio is not null
         and c.id_pendiente <> p_id
         and c.composicion @> jsonb_build_object('componentes', jsonb_build_array(jsonb_build_object('origen', 'propio', 'id', v_antes.id_alimento_propio))))
  into v_comp;

  insert into public.alimentos_pendientes_auditoria (id_pendiente, accion, id_usuario, antes, despues, items_afectados)
  values (
    p_id, 'editar_validado', auth.uid(), to_jsonb(v_antes),
    to_jsonb(v_despues) || jsonb_build_object('id_alimento_catalogo', v_cat, 'propio_actualizado', v_propio),
    v_n + v_n2
  );

  return jsonb_build_object(
    'items_afectados', v_n + v_n2,
    'id_alimento', v_cat,
    'propio_actualizado', v_propio,
    'composiciones_con_ingrediente', v_comp
  );
end;
$$;

revoke all on function public.pendiente_editar_validado(bigint, text, text, numeric, numeric, numeric, numeric, text)
  from public, anon, authenticated;
grant execute on function public.pendiente_editar_validado(bigint, text, text, numeric, numeric, numeric, numeric, text)
  to authenticated;

-- ------------------------------------------------------------
-- 6) pendiente_reabrir
--
-- Errores (message): FORBIDDEN, NOT_FOUND, ESTADO_INVALIDO (no está 'descartado'), INVALID
-- (motivo de más de 1000 caracteres). El motivo es opcional y queda en la auditoría
-- (despues.motivo_reapertura); `observaciones` conserva el motivo del descarte.
-- Los ítems 'descartado' vinculados vuelven a 'pendiente' con el snapshot que corresponde a
-- cómo se crearon: foto y chat -> valores de Gemini de la cola (NULL si no tiene);
-- manual -> NULL.
-- ------------------------------------------------------------

create or replace function public.pendiente_reabrir(p_id bigint, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_antes   public.alimentos_pendientes_validacion%rowtype;
  v_despues public.alimentos_pendientes_validacion%rowtype;
  v_motivo  text := nullif(btrim(p_motivo), '');
  v_ids     bigint[];
  v_n       integer := 0;
  v_n2      integer := 0;
begin
  if coalesce(public.get_my_role() in ('investigador', 'administrador'), false) is false then
    raise exception 'FORBIDDEN';
  end if;
  if v_motivo is not null and length(v_motivo) > 1000 then
    raise exception 'INVALID' using detail = 'p_motivo';
  end if;

  select * into v_antes
  from public.alimentos_pendientes_validacion c
  where c.id_pendiente = p_id
  for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  if v_antes.estado <> 'descartado' then
    raise exception 'ESTADO_INVALIDO';
  end if;

  update public.alimentos_pendientes_validacion c
  set estado = 'pendiente',
      resuelto_por = null,
      resuelto_at = null
  where c.id_pendiente = p_id
  returning * into v_despues;

  select coalesce(array_agg(it.id_item order by it.id_item), '{}')
  into v_ids
  from public.items it
  where it.origen_macros = 'descartado'
    and (
      it.id_pendiente = p_id
      or it.id_guardado_item in (select gi.id_guardado_item from public.detecciones_guardados_items gi where gi.id_pendiente = p_id)
    );

  -- Locks en orden: fila de cola (arriba) -> ítems -> ingestas.
  perform 1 from public.items it
  where it.id_item = any (v_ids)
  order by it.id_item
  for update;
  perform 1 from public.ingestas g
  where g.id_ingesta in (select it.id_ingesta from public.items it where it.id_item = any (v_ids))
  order by g.id_ingesta
  for update;

  -- Foto y chat: como registrar_guardado_deteccion / chat_encolar_item con la cola pendiente
  -- (snapshot = valores de Gemini de la cola; NULL si no los tiene).
  update public.items it
  set kcal_100g = v_despues.gemini_kcal_100g,
      proteinas_100g = v_despues.gemini_proteinas_100g,
      grasas_100g = v_despues.gemini_grasas_100g,
      carbs_100g = v_despues.gemini_carbs_100g,
      origen_macros = 'pendiente'
  where it.id_item = any (v_ids)
    and it.origen_macros = 'descartado'
    and (
      it.id_guardado_item in (select gi.id_guardado_item from public.detecciones_guardados_items gi where gi.id_pendiente = p_id)
      or exists (select 1 from public.chat_ia_registros_items ci where ci.id_item = it.id_item)
    );
  get diagnostics v_n = row_count;

  -- Manual: como registrar_item_manual (snapshot NULL). Los de foto/chat ya salieron de 'descartado'.
  update public.items it
  set kcal_100g = null,
      proteinas_100g = null,
      grasas_100g = null,
      carbs_100g = null,
      origen_macros = 'pendiente'
  where it.id_item = any (v_ids)
    and it.origen_macros = 'descartado';
  get diagnostics v_n2 = row_count;

  insert into public.alimentos_pendientes_auditoria (id_pendiente, accion, id_usuario, antes, despues, items_afectados)
  values (
    p_id, 'reabrir', auth.uid(), to_jsonb(v_antes),
    to_jsonb(v_despues) || jsonb_build_object('motivo_reapertura', v_motivo),
    v_n + v_n2
  );

  return jsonb_build_object('items_afectados', v_n + v_n2);
end;
$$;

revoke all on function public.pendiente_reabrir(bigint, text) from public, anon, authenticated;
grant execute on function public.pendiente_reabrir(bigint, text) to authenticated;

-- ------------------------------------------------------------
-- 7) buscar_mis_alimentos_creados: lo que YO creé y todavía no se validó
--
-- Cualquier `authenticated`, pero solo ve entradas PENDIENTES en las que tiene un ítem propio:
--   * manual y chat: items.id_pendiente -> ingestas.id_usuario = auth.uid();
--   * foto: detecciones_guardados_items.id_pendiente -> detecciones_guardados.id_usuario.
-- (El ítem manual/de chat deja de contar si el usuario lo borra: items.id_pendiente es
-- on delete set null.) Coincidencia por nombre normalizado (norm_alimento, única fuente de
-- verdad: el texto de búsqueda llega ya normalizado a LIKE sin comodines posibles). Excluye
-- las entradas cuyo nombre normalizado ya está en `alimentos` (ya salen del catálogo).
-- Un deportista_ucc recibe los macros en NULL (estudio a ciegas), igual que el buscador.
-- Los particulares NO encolan lo que reconocen por foto (013, D12): esas no aparecen.
-- ------------------------------------------------------------

create or replace function public.buscar_mis_alimentos_creados(p_query text, p_limit integer default 10)
returns table (
  id_pendiente   bigint,
  nombre         text,
  categoria      text,
  origen         text,
  kcal_100g      numeric,
  proteinas_100g numeric,
  grasas_100g    numeric,
  carbs_100g     numeric,
  pendiente      boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with params as (
    select auth.uid() as uid,
           public.norm_alimento(p_query) as q,
           (select pr.role from public.profiles pr where pr.user_id = auth.uid()) as rol
  )
  select c.id_pendiente,
         c.nombre_original,
         c.categoria_ia,
         c.origen,
         case when params.rol = 'deportista_ucc' then null else c.gemini_kcal_100g end,
         case when params.rol = 'deportista_ucc' then null else c.gemini_proteinas_100g end,
         case when params.rol = 'deportista_ucc' then null else c.gemini_grasas_100g end,
         case when params.rol = 'deportista_ucc' then null else c.gemini_carbs_100g end,
         true
  from public.alimentos_pendientes_validacion c
  cross join params
  where params.uid is not null
    and params.q is not null
    and length(params.q) >= 2
    and c.estado = 'pendiente'
    and c.nombre_normalizado like '%' || params.q || '%'
    and not exists (
      select 1 from public.alimentos a where a.nombre_normalizado = c.nombre_normalizado
    )
    and (
      exists (
        select 1
        from public.items it
        join public.ingestas g on g.id_ingesta = it.id_ingesta
        where it.id_pendiente = c.id_pendiente and g.id_usuario = params.uid
      )
      or exists (
        select 1
        from public.detecciones_guardados_items gi
        join public.detecciones_guardados dg on dg.id_guardado = gi.id_guardado
        where gi.id_pendiente = c.id_pendiente and dg.id_usuario = params.uid
      )
    )
  order by (c.nombre_normalizado = params.q) desc, length(c.nombre_normalizado), c.nombre_original
  limit least(greatest(coalesce(p_limit, 10), 1), 25)
$$;

revoke all on function public.buscar_mis_alimentos_creados(text, integer) from public, anon, authenticated;
grant execute on function public.buscar_mis_alimentos_creados(text, integer) to authenticated;

commit;
