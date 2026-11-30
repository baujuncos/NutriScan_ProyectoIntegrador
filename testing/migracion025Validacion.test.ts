/**
 * Migración 025 — editar un validado, reabrir un descartado y alimentos creados buscables.
 *
 * OJO: no ejecuta SQL (no hay Postgres en el entorno de tests). Lee el texto de la migración y
 * atrapa que alguien afloje un permiso, rompa el orden de locks, pierda la idempotencia o deje de
 * proteger el backfill. El comportamiento real se prueba con supabase/tests/025_validacion_editar_reabrir.test.sql
 * contra una base DESCARTABLE.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const leer = (...partes: string[]) => readFileSync(path.resolve(__dirname, '..', ...partes), 'utf8').replace(/\r\n/g, '\n');
const sql025 = leer('supabase', '025_validacion_editar_reabrir_alimentos.sql');
const consolidado = leer('supabase', 'schema_consolidado.sql');
const sqlPrueba = leer('supabase', 'tests', '025_validacion_editar_reabrir.test.sql');

/** Sin comentarios SQL y con espacios colapsados. */
const normalizar = (s: string) => s.replace(/--.*$/gm, '').replace(/\s+/g, ' ').trim();

/** Función completa (del `create or replace function` al `$$;` de cierre), normalizada. */
function funcion(nombre: string, sql = sql025): string {
  const ini = sql.indexOf(`create or replace function public.${nombre}(`);
  expect(ini, `no se encontró ${nombre}`).toBeGreaterThan(-1);
  return normalizar(sql.slice(ini, sql.indexOf('\n$$;', ini) + 4));
}

const editar = funcion('pendiente_editar_validado');
const reabrir = funcion('pendiente_reabrir');
const buscar = funcion('buscar_mis_alimentos_creados');
const asegurar = funcion('pendiente_asegurar_alimento_validado');
const trigger = funcion('pendiente_resolver_items_manuales');
const todo = normalizar(sql025);

describe('025 — archivo suelto y consolidado', () => {
  it('schema_consolidado.sql termina con la misma sección 025 (sin begin/commit)', () => {
    const seccion = sql025.slice(sql025.indexOf('-- 025 —')).replace(/\ncommit;\s*$/, '\n');
    const delConsolidado = consolidado.slice(consolidado.indexOf('-- 025 —'));
    expect(normalizar(delConsolidado)).toBe(normalizar(seccion));
    expect(consolidado.match(/-- 025 —/g)).toHaveLength(1);
  });

  it('el archivo suelto va en una transacción', () => {
    expect(sql025.trimStart().startsWith('begin;')).toBe(true);
    expect(sql025.trimEnd().endsWith('commit;')).toBe(true);
  });

  it('el encabezado documenta qué hace, permisos, riesgos y reversión', () => {
    const cabecera = sql025.slice(0, sql025.indexOf('alter table'));
    for (const palabra of ['Qué agrega', 'Permisos', 'Riesgos', 'Reversión', 'BACKFILL', 'ADITIVO e idempotente']) {
      expect(cabecera).toContain(palabra);
    }
  });

  it('solo crea/reemplaza las funciones esperadas (no toca pendiente_validar ni el resto de la cola)', () => {
    const nombres = [...sql025.matchAll(/create or replace function public\.(\w+)\(/g)].map((m) => m[1]).sort();
    expect(nombres).toEqual(
      [
        'buscar_mis_alimentos_creados',
        'pendiente_asegurar_alimento_validado',
        'pendiente_editar_validado',
        'pendiente_reabrir',
        'pendiente_resolver_items_manuales',
      ].sort(),
    );
    expect(todo).not.toContain('drop function');
    expect(todo).not.toMatch(/drop (table|column)/);
  });
});

describe('025 — idempotencia y aditividad', () => {
  it('la columna nueva es nullable, aditiva, con FK on delete set null e índice parcial', () => {
    expect(todo).toContain('add column if not exists id_alimento_catalogo integer;');
    expect(todo).toContain('drop constraint if exists alimentos_pendientes_validacion_id_alimento_catalogo_fkey');
    expect(todo).toContain('foreign key (id_alimento_catalogo) references public.alimentos(id_alimento) on delete set null');
    expect(todo).toContain('create index if not exists idx_pendientes_alimento_catalogo');
    expect(todo).toContain('where id_alimento_catalogo is not null');
    expect(todo).not.toMatch(/id_alimento_catalogo integer not null/);
  });

  it('la auditoría admite editar_validado y reabrir conservando las acciones anteriores (drop + add del check)', () => {
    expect(todo).toContain('drop constraint if exists alimentos_pendientes_auditoria_accion_check');
    expect(todo).toContain(
      "check (accion in ('modificar', 'validar', 'descartar', 'crear_propio', 'retirar_propio', 'resolver_manuales', 'editar_validado', 'reabrir'))",
    );
  });

  it('el trigger se recrea con drop trigger if exists y el mismo evento, WHEN y diferido que la 020', () => {
    expect(todo).toContain('drop trigger if exists alimentos_pendientes_resolver_manuales on public.alimentos_pendientes_validacion;');
    expect(todo).toContain(
      "create constraint trigger alimentos_pendientes_resolver_manuales after update on public.alimentos_pendientes_validacion deferrable initially deferred for each row when (old.estado is distinct from new.estado and new.estado in ('validado', 'descartado')) execute function public.pendiente_resolver_items_manuales();",
    );
  });
});

describe('025 — pendiente_asegurar_alimento_validado (interna)', () => {
  it('es security definer con search_path fijo y NO se otorga a ningún rol de la API', () => {
    expect(asegurar).toContain('security definer set search_path = \'\'');
    expect(todo).toContain('revoke all on function public.pendiente_asegurar_alimento_validado(bigint) from public, anon, authenticated;');
    expect(todo).not.toMatch(/grant execute on function public\.pendiente_asegurar_alimento_validado/);
  });

  it('inserta solo si no existe ya una fila VALIDADO con ese nombre normalizado (NOT EXISTS) y bajo advisory lock', () => {
    expect(asegurar).toContain("perform pg_advisory_xact_lock(hashtext('alimentos_validado:' || v_norm))");
    expect(asegurar).toMatch(/insert into public\.alimentos \(id_alimento, nombre, categoria, fuente, kcal_100g, proteinas_100g, grasas_100g, carbs_100g\) select nextval\('public\.alimentos_validados_seq'\)/);
    expect(asegurar).toMatch(/where not exists \( select 1 from public\.alimentos a where a\.fuente = 'VALIDADO' and a\.nombre_normalizado = v_norm \)/);
  });

  it('no crea nada para entradas vinculadas a un alimento existente, no validadas o sin los 4 valores', () => {
    expect(asegurar).toContain("v_cola.estado <> 'validado'");
    expect(asegurar).toContain('v_cola.id_alimento_vinculado is not null');
    expect(asegurar).toContain('num_nulls(v_cola.final_kcal_100g, v_cola.final_proteinas_100g, v_cola.final_grasas_100g, v_cola.final_carbs_100g) > 0');
  });

  it('anota el vínculo en id_alimento_catalogo y NO escribe id_alimento_vinculado', () => {
    expect(asegurar).toContain('set id_alimento_catalogo = v_id_alim');
    expect(asegurar).not.toMatch(/set id_alimento_vinculado/);
  });
});

describe('025 — trigger: la fila VALIDADO se asegura en toda validación', () => {
  it('sigue siendo security definer y revoca la ejecución directa', () => {
    expect(trigger).toContain("security definer set search_path = ''");
    expect(todo).toContain('revoke all on function public.pendiente_resolver_items_manuales() from public, anon, authenticated;');
  });

  it("la rama 'validado' llama al helper SIN la condición vieja (id_alimento_propio is null) ni exigir ítems", () => {
    expect(trigger).toContain('v_res := public.pendiente_asegurar_alimento_validado(v_cola.id_pendiente)');
    expect(trigger).not.toContain('id_alimento_propio is null');
    // El `if not exists (items)` queda solo en la rama descartado (antes de validado no hay otro).
    const ramaValidado = trigger.slice(trigger.indexOf('else if num_nulls(v_cola.final_kcal_100g'));
    expect(ramaValidado).toContain('pendiente_asegurar_alimento_validado');
    expect(ramaValidado.indexOf('pendiente_asegurar_alimento_validado')).toBeLessThan(ramaValidado.indexOf('from public.items'));
  });

  it("la resolución de los ítems manuales solo toca los 'pendiente' (nunca id_alimento ni nombre_manual)", () => {
    expect(trigger).toContain("origen_macros = 'validado' where it.id_pendiente = v_cola.id_pendiente and it.origen_macros = 'pendiente'");
    expect(trigger).not.toMatch(/set (id_alimento|nombre_manual)/);
  });
});

describe('025 — backfill', () => {
  const inicio = sql025.indexOf('do $$');
  const bloque = normalizar(sql025.slice(inicio, sql025.indexOf('$$;', inicio) + 3));

  it('recorre solo entradas validadas, sin vínculo a un existente ni vínculo ya anotado, con los 4 valores', () => {
    expect(bloque).toContain("c.estado = 'validado'");
    expect(bloque).toContain('c.id_alimento_vinculado is null');
    expect(bloque).toContain('c.id_alimento_catalogo is null');
    expect(bloque).toContain('num_nonnulls(c.final_kcal_100g, c.final_proteinas_100g, c.final_grasas_100g, c.final_carbs_100g) = 4');
  });

  it('inserta a través del helper (cuyo INSERT está protegido por NOT EXISTS) y no escribe directo en alimentos', () => {
    expect(bloque).toContain('perform public.pendiente_asegurar_alimento_validado(v_id)');
    expect(bloque).not.toContain('insert into');
    expect(bloque).not.toMatch(/(update|delete)/);
  });

  it('el backfill documenta qué inserta', () => {
    expect(sql025).toContain('Qué inserta: una fila en `alimentos`');
    expect(sql025).toContain('NOT EXISTS');
  });
});

describe('025 — pendiente_editar_validado', () => {
  it('chequea el rol dentro de la RPC y es security definer con search_path fijo', () => {
    expect(editar).toContain("if coalesce(public.get_my_role() in ('investigador', 'administrador'), false) is false then raise exception 'FORBIDDEN'");
    expect(editar).toContain("security definer set search_path = ''");
  });

  it('se otorga solo a authenticated (revoke a public, anon y authenticated primero)', () => {
    const firma = 'public.pendiente_editar_validado(bigint, text, text, numeric, numeric, numeric, numeric, text)';
    expect(todo).toContain(`revoke all on function ${firma} from public, anon, authenticated;`);
    expect(todo).toContain(`grant execute on function ${firma} to authenticated;`);
  });

  it('bloquea la fila de la cola con for update y rechaza lo que no esté validado o esté vinculado', () => {
    expect(editar).toMatch(/from public\.alimentos_pendientes_validacion c where c\.id_pendiente = p_id for update/);
    expect(editar).toContain("if v_antes.estado <> 'validado' then raise exception 'NO_VALIDADO'");
    expect(editar).toContain("if v_antes.id_alimento_vinculado is not null then raise exception 'VINCULADO'");
    expect(editar).toContain("raise exception 'NOT_FOUND'");
  });

  it('valida las entradas como pendiente_validar: nombre normalizable y los 4 valores >= 0', () => {
    expect(editar).toContain("raise exception 'INVALID' using detail = 'p_nombre'");
    expect(editar).toContain('num_nulls(p_kcal, p_prot, p_grasas, p_carbs) > 0 or least(p_kcal, p_prot, p_grasas, p_carbs) < 0');
  });

  it('orden de locks: cola (for update) -> ítems por id_item -> ingestas por id_ingesta, y recién después se actualizan los ítems', () => {
    const iCola = editar.indexOf('where c.id_pendiente = p_id for update');
    const iItems = editar.indexOf('from public.items it where it.id_item = any (v_ids) order by it.id_item for update');
    const iIngestas = editar.indexOf('from public.ingestas g where g.id_ingesta in (select it.id_ingesta from public.items it where it.id_item = any (v_ids)) order by g.id_ingesta for update');
    const iUpdItems = editar.indexOf('update public.items it set kcal_100g = p_kcal');
    expect(iCola).toBeGreaterThan(-1);
    expect(iItems).toBeGreaterThan(iCola);
    expect(iIngestas).toBeGreaterThan(iItems);
    expect(iUpdItems).toBeGreaterThan(iIngestas);
  });

  it('propaga a la fila VALIDADO, al propio activo y a los dos tipos de ítems (snapshot y id_alimento)', () => {
    expect(editar).toMatch(/update public\.alimentos a set nombre = v_nombre, categoria = v_categoria, kcal_100g = p_kcal.* where a\.id_alimento = v_cat/);
    expect(editar).toMatch(/update public\.alimentos_propios p set nombre = v_nombre.* where p\.id_alimento_propio = v_antes\.id_alimento_propio/);
    // snapshots: por id_pendiente (manual/chat) y por id_guardado_item (foto), solo origen 'validado' sin id_alimento
    expect(editar).toContain('it.id_pendiente = p_id or it.id_guardado_item in (select gi.id_guardado_item from public.detecciones_guardados_items gi where gi.id_pendiente = p_id)');
    expect(editar).toContain("it.id_alimento is null and it.origen_macros = 'validado'");
    // los que leen el catálogo: id_alimento en el SET (mismo valor) para disparar calculate_item_nutrients
    expect(editar).toContain('set id_alimento = it.id_alimento where it.id_item = any (v_ids) and it.id_alimento = v_cat');
  });

  it('NO modifica los logs inmutables ni las composiciones de otros alimentos', () => {
    expect(editar).not.toMatch(/update public\.detecciones_guardados_items/);
    expect(editar).not.toMatch(/update public\.chat_ia_registros_items/);
    expect(editar).not.toMatch(/update public\.alimentos_propios p set composicion/);
    expect(editar).toContain("c.composicion @> jsonb_build_object('componentes'"); // solo las cuenta
  });

  it('rechaza renombrar a otra fila VALIDADO y valida los topes del propio', () => {
    expect(editar).toContain("raise exception 'NOMBRE_DUPLICADO'");
    expect(editar).toContain("raise exception 'PROPIO_RANGO'");
    expect(editar).toContain("raise exception 'PROPIO_DUPLICADO'");
  });

  it("audita con la acción 'editar_validado' con antes/después y la cantidad de ítems", () => {
    expect(editar).toMatch(/insert into public\.alimentos_pendientes_auditoria \(id_pendiente, accion, id_usuario, antes, despues, items_afectados\) values \( p_id, 'editar_validado', auth\.uid\(\), to_jsonb\(v_antes\), to_jsonb\(v_despues\)/);
  });
});

describe('025 — pendiente_reabrir', () => {
  it('rol dentro de la RPC, security definer, for update y solo reabre descartados', () => {
    expect(reabrir).toContain("if coalesce(public.get_my_role() in ('investigador', 'administrador'), false) is false then raise exception 'FORBIDDEN'");
    expect(reabrir).toContain("security definer set search_path = ''");
    expect(reabrir).toMatch(/where c\.id_pendiente = p_id for update/);
    expect(reabrir).toContain("if v_antes.estado <> 'descartado' then raise exception 'ESTADO_INVALIDO'");
  });

  it('se otorga solo a authenticated', () => {
    expect(todo).toContain('revoke all on function public.pendiente_reabrir(bigint, text) from public, anon, authenticated;');
    expect(todo).toContain('grant execute on function public.pendiente_reabrir(bigint, text) to authenticated;');
  });

  it('vuelve la entrada a pendiente y limpia resuelto_por / resuelto_at', () => {
    expect(reabrir).toContain("set estado = 'pendiente', resuelto_por = null, resuelto_at = null");
  });

  it("revierte los ítems 'descartado' a 'pendiente': foto/chat con los valores de Gemini de la cola, manual con snapshot NULL", () => {
    expect(reabrir).toContain('set kcal_100g = v_despues.gemini_kcal_100g, proteinas_100g = v_despues.gemini_proteinas_100g, grasas_100g = v_despues.gemini_grasas_100g, carbs_100g = v_despues.gemini_carbs_100g, origen_macros = \'pendiente\'');
    expect(reabrir).toContain('set kcal_100g = null, proteinas_100g = null, grasas_100g = null, carbs_100g = null, origen_macros = \'pendiente\'');
    expect(reabrir).toContain("exists (select 1 from public.chat_ia_registros_items ci where ci.id_item = it.id_item)");
    // El de foto/chat va ANTES que el manual (el manual toma lo que quede en 'descartado').
    expect(reabrir.indexOf('gemini_kcal_100g')).toBeLessThan(reabrir.indexOf('set kcal_100g = null'));
  });

  it('nunca toca ítems que no estén descartados', () => {
    expect((reabrir.match(/it\.origen_macros = 'descartado'/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(reabrir).not.toContain("origen_macros = 'validado'");
  });

  it('orden de locks: cola -> ítems -> ingestas, antes de actualizar ítems', () => {
    const iCola = reabrir.indexOf('where c.id_pendiente = p_id for update');
    const iItems = reabrir.indexOf('where it.id_item = any (v_ids) order by it.id_item for update');
    const iIngestas = reabrir.indexOf('order by g.id_ingesta for update');
    const iUpd = reabrir.indexOf('update public.items it');
    expect(iItems).toBeGreaterThan(iCola);
    expect(iIngestas).toBeGreaterThan(iItems);
    expect(iUpd).toBeGreaterThan(iIngestas);
  });

  it("audita 'reabrir' con el motivo opcional", () => {
    expect(reabrir).toMatch(/values \( p_id, 'reabrir', auth\.uid\(\), to_jsonb\(v_antes\), to_jsonb\(v_despues\) \|\| jsonb_build_object\('motivo_reapertura', v_motivo\)/);
  });
});

describe('025 — buscar_mis_alimentos_creados', () => {
  it('es security definer con search_path vacío; solo authenticated (no anon)', () => {
    expect(buscar).toContain("security definer set search_path = ''");
    expect(todo).toContain('revoke all on function public.buscar_mis_alimentos_creados(text, integer) from public, anon, authenticated;');
    expect(todo).toContain('grant execute on function public.buscar_mis_alimentos_creados(text, integer) to authenticated;');
  });

  it('solo ve lo propio: usa auth.uid() y exige sesión', () => {
    expect(buscar).toContain('auth.uid() as uid');
    expect(buscar).toContain('params.uid is not null');
    expect(buscar).toContain('g.id_usuario = params.uid');
    expect(buscar).toContain('dg.id_usuario = params.uid');
  });

  it('los tres caminos de creación: manual y chat (items.id_pendiente) y foto (detecciones_guardados_items.id_pendiente)', () => {
    expect(buscar).toContain('from public.items it join public.ingestas g on g.id_ingesta = it.id_ingesta where it.id_pendiente = c.id_pendiente');
    expect(buscar).toContain('from public.detecciones_guardados_items gi join public.detecciones_guardados dg on dg.id_guardado = gi.id_guardado where gi.id_pendiente = c.id_pendiente');
  });

  it('solo pendientes, excluye lo que ya está en alimentos y normaliza con norm_alimento', () => {
    expect(buscar).toContain("c.estado = 'pendiente'");
    expect(buscar).toContain('not exists ( select 1 from public.alimentos a where a.nombre_normalizado = c.nombre_normalizado )');
    expect(buscar).toContain('public.norm_alimento(p_query) as q');
    expect(buscar).toContain("c.nombre_normalizado like '%' || params.q || '%'");
    expect(buscar).toContain('length(params.q) >= 2');
  });

  it('estudio a ciegas: un deportista_ucc recibe los macros en NULL', () => {
    expect((buscar.match(/case when params\.rol = 'deportista_ucc' then null else c\.gemini_\w+ end/g) ?? []).length).toBe(4);
  });

  it('acota el límite', () => {
    expect(buscar).toContain('limit least(greatest(coalesce(p_limit, 10), 1), 25)');
  });
});

describe('025 — prueba manual', () => {
  it('termina en ROLLBACK y cubre los casos clave', () => {
    expect(sqlPrueba.trimEnd().endsWith('rollback;')).toBe(true);
    expect(sqlPrueba).toContain("select 'TODOS LOS CASOS OK'");
    for (const caso of ['pendiente_editar_validado', 'pendiente_reabrir', 'buscar_mis_alimentos_creados', 'pendiente_asegurar_alimento_validado', 'NO_VALIDADO', 'VINCULADO', 'NOMBRE_DUPLICADO', 'PROPIO_RANGO']) {
      expect(sqlPrueba).toContain(caso);
    }
  });
});
