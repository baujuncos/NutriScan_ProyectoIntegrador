import { desdeTabla, type FromClient, type QueryLike } from './supabaseQuery';

/**
 * Catálogo de alimentos del panel de investigadores (`/catalogo`): consulta de solo lectura de lo que ven
 * los deportistas — SARA2 y ANMAT (tabla `alimentos`) más los alimentos que ellos mismos crearon (la cola
 * de validación, estados pendiente y validado) y los "propios" que cargó el equipo.
 *
 * Todo vive en la querystring (filtros sin JS y paginación con `<a href>`), igual que `/validacion`.
 *
 * Paginación de "Todos": no se carga ni se mezcla en memoria el catálogo entero (ANMAT tiene ~38 mil filas).
 * Las cuatro fuentes se tratan como secciones consecutivas de UNA lista (propios, creados por usuarios,
 * SARA2 y ANMAT), cada una ordenada por nombre. Se cuentan las cuatro con consultas `head` baratas, se
 * calcula qué tramo de la lista cae en la página pedida (`repartirPagina`) y sólo se leen esos tramos:
 * como mucho dos o tres consultas con `range`, y el total y la cantidad de páginas son exactos.
 */

export const PAGE_SIZE = 20;

export const ORIGENES = ['todos', 'sara2', 'anmat', 'usuarios', 'propios'] as const;
export type OrigenFiltro = (typeof ORIGENES)[number];

export const ESTADOS_USUARIO = ['todos', 'validado', 'sin_validar'] as const;
export type EstadoUsuarioFiltro = (typeof ESTADOS_USUARIO)[number];

export interface CatalogoParams {
  origen: OrigenFiltro;
  /** Sólo aplica con origen "usuarios": validados, sin validar o ambos. */
  estado: EstadoUsuarioFiltro;
  q: string;
  page: number;
}

const DEFAULTS: CatalogoParams = { origen: 'todos', estado: 'todos', q: '', page: 1 };

type SearchParams = Record<string, string | string[] | undefined>;

const primero = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

/** Normaliza la querystring: lo inválido cae al valor por defecto. */
export function parseParams(sp: SearchParams): CatalogoParams {
  const origenCrudo = primero(sp.origen) ?? '';
  const origen = (ORIGENES as readonly string[]).includes(origenCrudo) ? (origenCrudo as OrigenFiltro) : DEFAULTS.origen;
  const estadoCrudo = primero(sp.estado) ?? '';
  const estado = (ESTADOS_USUARIO as readonly string[]).includes(estadoCrudo) ? (estadoCrudo as EstadoUsuarioFiltro) : DEFAULTS.estado;
  const page = Number.parseInt(primero(sp.page) ?? '', 10);
  return {
    origen,
    // El estado sólo tiene sentido para los creados por usuarios.
    estado: origen === 'usuarios' ? estado : DEFAULTS.estado,
    q: (primero(sp.q) ?? '').trim().slice(0, 100),
    page: Number.isFinite(page) && page >= 1 ? page : DEFAULTS.page,
  };
}

/** Querystring (con `?`, o vacía) omitiendo lo que vale el default. */
export function buildQuery(params: CatalogoParams, overrides: Partial<CatalogoParams> = {}): string {
  const p = { ...params, ...overrides };
  const qs = new URLSearchParams();
  if (p.origen !== DEFAULTS.origen) qs.set('origen', p.origen);
  if (p.origen === 'usuarios' && p.estado !== DEFAULTS.estado) qs.set('estado', p.estado);
  if (p.q) qs.set('q', p.q);
  if (p.page !== DEFAULTS.page) qs.set('page', String(p.page));
  const s = qs.toString();
  return s ? `?${s}` : '';
}

/**
 * Espejo en TypeScript de `public.norm_alimento` (minúsculas, sin tildes, sólo a-z0-9 y espacios simples):
 * con eso se compara contra `nombre_normalizado`, así "Maní" encuentra "mani" y viceversa.
 */
export function normalizarBusqueda(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/ +/g, ' ')
    .trim();
}

/** Texto para `marca`/`denominacion`/`nombre_final` (sin columna normalizada): sin lo que rompe la sintaxis de `.or()`. */
export function sanearBusqueda(texto: string): string {
  return texto.replace(/[*,\\()%_"]/g, ' ').replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Forma de cada fila del catálogo
// ---------------------------------------------------------------------------

export type OrigenFila = 'sara2' | 'anmat' | 'usuario' | 'propio';
export type EstadoFila = 'validado' | 'sin_validar';

export interface CatalogoItem {
  /** Clave única para React (`alimento-12`, `pendiente-5`, `propio-3`). */
  clave: string;
  origen: OrigenFila;
  /** Sólo para los creados por usuarios; null en SARA2, ANMAT y propios. */
  estado: EstadoFila | null;
  nombre: string;
  marca: string | null;
  denominacion: string | null;
  categoria: string | null;
  /** Por 100 g. */
  kcal: number | null;
  proteinas: number | null;
  carbs: number | null;
  grasas: number | null;
  /** Los valores son la estimación de la IA (todavía nadie los validó). */
  macrosEstimados: boolean;
  /** Nombre y apellido de quien lo creó, y cuándo (sólo creados por usuarios y propios). */
  creadoPor: string | null;
  creadoAt: string | null;
  /** Creados por usuarios: nombre con el que se registró originalmente (si cambió al validar). */
  nombreOriginal: string | null;
  via: 'ia' | 'manual' | 'chat' | null;
  ocurrencias: number | null;
  usuariosDistintos: number | null;
  observaciones: string | null;
  /** Vinculado a un alimento del catálogo (no creó uno nuevo). */
  idAlimentoVinculado: number | null;
  /** Propios. */
  fuenteDato: string | null;
  justificacion: string | null;
  /** Texto para buscar la entrada en /validacion (null si no hay entrada de la cola asociada). */
  buscarEnValidacion: string | null;
}

export interface CatalogoResultado {
  rows: CatalogoItem[];
  total: number;
  /** Cuántos hay en cada sección (útil en "Todos"); sólo trae las secciones consultadas. */
  conteos: Partial<Record<OrigenFila, number>>;
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const itemBase = (): Omit<CatalogoItem, 'clave' | 'origen' | 'nombre'> => ({
  estado: null,
  marca: null,
  denominacion: null,
  categoria: null,
  kcal: null,
  proteinas: null,
  carbs: null,
  grasas: null,
  macrosEstimados: false,
  creadoPor: null,
  creadoAt: null,
  nombreOriginal: null,
  via: null,
  ocurrencias: null,
  usuariosDistintos: null,
  observaciones: null,
  idAlimentoVinculado: null,
  fuenteDato: null,
  justificacion: null,
  buscarEnValidacion: null,
});

// ---------------------------------------------------------------------------
// Secciones (una por tabla)
// ---------------------------------------------------------------------------

interface Busqueda {
  /** `q` normalizada como `norm_alimento` ('' si no quedó nada útil). */
  norm: string;
  /** `q` sin caracteres de sintaxis, para las columnas sin versión normalizada. */
  raw: string;
}

/** Fila ya mapeada, con lo que hace falta para completar "Creado por" (y que no se muestra tal cual). */
interface FilaLeida {
  item: CatalogoItem;
  /** Creados por usuarios: id de la entrada de la cola (para buscar quién la cargó primero). */
  idPendiente: number | null;
  /** Propios: quién lo creó y de qué entrada de la cola salió. */
  autorId: string | null;
  idPendienteOrigen: number | null;
}

interface Seccion {
  origen: OrigenFila;
  tabla: string;
  columnas: string;
  /** Columnas del orden (todas ascendentes); la primera también sirve para el conteo. */
  orden: string[];
  filtrar: (query: QueryLike) => QueryLike;
  mapear: (fila: Record<string, unknown>) => FilaLeida;
}

const COLUMNAS_ALIMENTO = 'id_alimento, nombre, categoria, fuente, marca, denominacion, kcal_100g, proteinas_100g, grasas_100g, carbs_100g';

const COLUMNAS_COLA =
  'id_pendiente, nombre_original, nombre_final, categoria_ia, categoria_final, estado, origen, observaciones, ' +
  'gemini_kcal_100g, gemini_proteinas_100g, gemini_grasas_100g, gemini_carbs_100g, ' +
  'final_kcal_100g, final_proteinas_100g, final_grasas_100g, final_carbs_100g, ' +
  'id_alimento_vinculado, created_at, ocurrencias, ocurrencias_manuales, ocurrencias_chat, usuarios_distintos';

const COLUMNAS_PROPIOS =
  'id_alimento_propio, nombre, categoria, kcal_100g, proteinas_100g, grasas_100g, carbs_100g, fuente_dato, justificacion, ' +
  'id_pendiente_origen, creado_por, creado_at';

const SIN_AUTOR = { idPendiente: null, autorId: null, idPendienteOrigen: null };

function seccionAlimentos(origen: 'sara2' | 'anmat', b: Busqueda): Seccion {
  const fuente = origen === 'sara2' ? 'SARA2' : 'ANMAT';
  return {
    origen,
    tabla: 'alimentos',
    columnas: COLUMNAS_ALIMENTO,
    orden: ['nombre_normalizado', 'id_alimento'],
    filtrar: (query) => {
      const q = query.eq('fuente', fuente);
      // Mismo criterio que el buscador de los deportistas: nombre, marca y denominación (SARA2 no tiene las dos últimas).
      const partes = [
        b.norm && `nombre_normalizado.ilike.*${b.norm}*`,
        b.raw && `marca.ilike.*${b.raw}*`,
        b.raw && `denominacion.ilike.*${b.raw}*`,
      ].filter(Boolean);
      return partes.length > 0 ? q.or(partes.join(',')) : q;
    },
    mapear: (f) => ({
      ...SIN_AUTOR,
      item: {
        ...itemBase(),
        clave: `alimento-${f.id_alimento}`,
        origen,
        nombre: String(f.nombre ?? ''),
        marca: (f.marca as string | null) ?? null,
        denominacion: (f.denominacion as string | null) ?? null,
        categoria: (f.categoria as string | null) ?? null,
        kcal: num(f.kcal_100g),
        proteinas: num(f.proteinas_100g),
        carbs: num(f.carbs_100g),
        grasas: num(f.grasas_100g),
      },
    }),
  };
}

function seccionUsuarios(estado: EstadoUsuarioFiltro, b: Busqueda): Seccion {
  return {
    origen: 'usuario',
    tabla: 'v_alimentos_pendientes',
    columnas: COLUMNAS_COLA,
    // El orden por nombre usa el nombre con el que se registró (`nombre_normalizado` es el del original).
    orden: ['nombre_normalizado', 'id_pendiente'],
    filtrar: (query) => {
      // Los descartados no son parte del catálogo.
      let q: QueryLike;
      if (estado === 'validado') q = query.eq('estado', 'validado');
      else if (estado === 'sin_validar') q = query.eq('estado', 'pendiente');
      else q = query.in('estado', ['pendiente', 'validado']);
      const partes = [b.norm && `nombre_normalizado.ilike.*${b.norm}*`, b.raw && `nombre_final.ilike.*${b.raw}*`].filter(Boolean);
      return partes.length > 0 ? q.or(partes.join(',')) : q;
    },
    mapear: (f) => {
      const validado = f.estado === 'validado';
      // Validado: valores finales. Sin validar: el borrador del investigador si hay, y si no la estimación de la IA.
      const pref = validado || f.final_kcal_100g != null ? 'final' : 'gemini';
      const nombreOriginal = String(f.nombre_original ?? '');
      const nombre = (f.nombre_final as string | null) ?? nombreOriginal;
      const item: CatalogoItem = {
        ...itemBase(),
        clave: `pendiente-${f.id_pendiente}`,
        origen: 'usuario',
        estado: validado ? 'validado' : 'sin_validar',
        nombre,
        categoria: ((f.categoria_final as string | null) ?? (f.categoria_ia as string | null)) || null,
        kcal: num(f[`${pref}_kcal_100g`]),
        proteinas: num(f[`${pref}_proteinas_100g`]),
        carbs: num(f[`${pref}_carbs_100g`]),
        grasas: num(f[`${pref}_grasas_100g`]),
        macrosEstimados: !validado && f[`${pref}_kcal_100g`] != null,
        // Hasta saber quién lo cargó primero, la fecha es la de alta en la cola.
        creadoAt: (f.created_at as string | null) ?? null,
        nombreOriginal: nombre !== nombreOriginal ? nombreOriginal : null,
        via: (f.origen as CatalogoItem['via']) ?? null,
        ocurrencias: (num(f.ocurrencias) ?? 0) + (num(f.ocurrencias_manuales) ?? 0) + (num(f.ocurrencias_chat) ?? 0),
        usuariosDistintos: num(f.usuarios_distintos),
        observaciones: (f.observaciones as string | null) ?? null,
        idAlimentoVinculado: num(f.id_alimento_vinculado),
        buscarEnValidacion: nombreOriginal,
      };
      return { item, idPendiente: num(f.id_pendiente), autorId: null, idPendienteOrigen: null };
    },
  };
}

function seccionPropios(b: Busqueda): Seccion {
  return {
    origen: 'propio',
    tabla: 'alimentos_propios',
    columnas: COLUMNAS_PROPIOS,
    orden: ['nombre_normalizado', 'id_alimento_propio'],
    filtrar: (query) => {
      const q = query.eq('estado', 'activo');
      return b.norm ? q.ilike('nombre_normalizado', `%${b.norm}%`) : q;
    },
    mapear: (f) => ({
      idPendiente: null,
      autorId: (f.creado_por as string | null) ?? null,
      idPendienteOrigen: num(f.id_pendiente_origen),
      item: {
        ...itemBase(),
        clave: `propio-${f.id_alimento_propio}`,
        origen: 'propio',
        nombre: String(f.nombre ?? ''),
        categoria: (f.categoria as string | null) ?? null,
        kcal: num(f.kcal_100g),
        proteinas: num(f.proteinas_100g),
        carbs: num(f.carbs_100g),
        grasas: num(f.grasas_100g),
        creadoAt: (f.creado_at as string | null) ?? null,
        fuenteDato: (f.fuente_dato as string | null) ?? null,
        justificacion: (f.justificacion as string | null) ?? null,
      },
    }),
  };
}

/** Orden de las secciones en "Todos": lo que cargó el equipo y los usuarios primero, después SARA2 y ANMAT. */
function seccionesDe(params: CatalogoParams): Seccion[] {
  const b: Busqueda = { norm: normalizarBusqueda(params.q), raw: sanearBusqueda(params.q) };
  switch (params.origen) {
    case 'sara2':
      return [seccionAlimentos('sara2', b)];
    case 'anmat':
      return [seccionAlimentos('anmat', b)];
    case 'usuarios':
      return [seccionUsuarios(params.estado, b)];
    case 'propios':
      return [seccionPropios(b)];
    default:
      return [seccionPropios(b), seccionUsuarios('todos', b), seccionAlimentos('sara2', b), seccionAlimentos('anmat', b)];
  }
}

// ---------------------------------------------------------------------------
// Paginación por tramos
// ---------------------------------------------------------------------------

export interface Tramo {
  /** Índice de la sección (en el orden de `conteos`). */
  seccion: number;
  /** Primera fila a leer dentro de la sección (0-based). */
  desde: number;
  /** Cuántas filas leer. */
  cantidad: number;
}

/**
 * Dadas las cantidades de cada sección (listas consecutivas) y la página pedida, qué tramo de cada sección
 * hay que leer. Página fuera de rango → sin tramos.
 */
export function repartirPagina(conteos: number[], page: number, pageSize = PAGE_SIZE): Tramo[] {
  const inicio = (page - 1) * pageSize;
  const fin = inicio + pageSize;
  const tramos: Tramo[] = [];
  let acumulado = 0;
  conteos.forEach((cantidad, seccion) => {
    const desde = Math.max(inicio, acumulado);
    const hasta = Math.min(fin, acumulado + cantidad);
    if (hasta > desde) tramos.push({ seccion, desde: desde - acumulado, cantidad: hasta - desde });
    acumulado += cantidad;
  });
  return tramos;
}

async function contar(client: FromClient, s: Seccion): Promise<number> {
  const { count, error } = await s.filtrar(desdeTabla(client, s.tabla).select(s.orden[0], { count: 'exact', head: true }));
  if (error) throw new Error(`No se pudo leer el catálogo: ${error.message}`);
  return count ?? 0;
}

async function leer(client: FromClient, s: Seccion, tramo: Tramo): Promise<FilaLeida[]> {
  let query = s.filtrar(desdeTabla(client, s.tabla).select(s.columnas));
  for (const col of s.orden) query = query.order(col, { ascending: true });
  const { data, error } = await query.range(tramo.desde, tramo.desde + tramo.cantidad - 1);
  if (error) {
    // La sección se acortó entre el conteo y la lectura: la página queda más corta, no es un error.
    if (error.code === 'PGRST103') return [];
    throw new Error(`No se pudo leer el catálogo: ${error.message}`);
  }
  return ((data ?? []) as Record<string, unknown>[]).map(s.mapear);
}

// ---------------------------------------------------------------------------
// "Creado por"
// ---------------------------------------------------------------------------

type Embebido = { id_usuario?: string } | Array<{ id_usuario?: string }> | null;

const idUsuarioDe = (e: Embebido | undefined): string | null => (Array.isArray(e) ? e[0]?.id_usuario : e?.id_usuario) ?? null;

/** Tope de filas por consulta de "quién lo cargó primero": con el orden ascendente alcanza para las 20 de la página. */
const TOPE_OCURRENCIAS = 1000;

interface Carga {
  usuario: string;
  fecha: string;
}

/** Primera carga de cada entrada de la cola: manual o chat (`items`) y por foto (`detecciones_guardados_items`). */
async function primerasCargas(client: FromClient, ids: number[]): Promise<Map<number, Carga>> {
  const primeras = new Map<number, Carga>();
  if (ids.length === 0) return primeras;
  // Fallar acá no rompe el listado: esas filas quedan sin "Creado por".
  const [manuales, fotos] = await Promise.all([
    desdeTabla(client, 'items')
      .select('id_pendiente, created_at, ingestas!inner(id_usuario)')
      .in('id_pendiente', ids)
      .order('created_at', { ascending: true })
      .range(0, TOPE_OCURRENCIAS - 1),
    desdeTabla(client, 'detecciones_guardados_items')
      .select('id_pendiente, created_at, detecciones_guardados!inner(id_usuario)')
      .in('id_pendiente', ids)
      .order('created_at', { ascending: true })
      .range(0, TOPE_OCURRENCIAS - 1),
  ]);
  const cargas = [
    ...((manuales.data ?? []) as Array<{ id_pendiente: number; created_at: string; ingestas: Embebido }>).map((c) => ({
      id: c.id_pendiente,
      fecha: c.created_at,
      usuario: idUsuarioDe(c.ingestas),
    })),
    ...((fotos.data ?? []) as Array<{ id_pendiente: number; created_at: string; detecciones_guardados: Embebido }>).map((c) => ({
      id: c.id_pendiente,
      fecha: c.created_at,
      usuario: idUsuarioDe(c.detecciones_guardados),
    })),
  ];
  for (const c of cargas) {
    const actual = primeras.get(c.id);
    if (c.usuario && (!actual || c.fecha < actual.fecha)) primeras.set(c.id, { usuario: c.usuario, fecha: c.fecha });
  }
  return primeras;
}

/** Nombre original de las entradas de la cola de las que salieron los propios (para el link a Validación). */
async function nombresDeCola(client: FromClient, ids: number[]): Promise<Map<number, string>> {
  const nombres = new Map<number, string>();
  if (ids.length === 0) return nombres;
  const { data } = await desdeTabla(client, 'alimentos_pendientes_validacion').select('id_pendiente, nombre_original').in('id_pendiente', ids);
  for (const p of (data ?? []) as Array<{ id_pendiente: number; nombre_original: string }>) nombres.set(p.id_pendiente, p.nombre_original);
  return nombres;
}

/**
 * Completa "Creado por" y el link a Validación de la página, con una consulta por tabla para TODA la página
 * (nunca una por alimento). La cola no guarda al autor: para los creados por usuarios se toma el primer ítem
 * que los usó; para los propios, `creado_por`. Los nombres salen de `profiles` (los investigadores ya
 * tienen lectura sobre `profiles`, `items` e `ingestas`).
 */
async function completarCreadores(client: FromClient, filas: FilaLeida[]): Promise<CatalogoItem[]> {
  const [primeras, nombresOrigen] = await Promise.all([
    primerasCargas(client, filas.map((f) => f.idPendiente).filter((x): x is number => x !== null)),
    nombresDeCola(client, filas.map((f) => f.idPendienteOrigen).filter((x): x is number => x !== null)),
  ]);

  const idsUsuarios = [...new Set([...[...primeras.values()].map((p) => p.usuario), ...filas.map((f) => f.autorId).filter((x): x is string => !!x)])];
  const nombres = new Map<string, string>();
  if (idsUsuarios.length > 0) {
    const { data } = await desdeTabla(client, 'profiles').select('user_id, nombre, apellido').in('user_id', idsUsuarios);
    for (const p of (data ?? []) as Array<{ user_id: string; nombre: string; apellido: string }>) {
      nombres.set(p.user_id, `${p.nombre} ${p.apellido}`.trim());
    }
  }

  return filas.map(({ item, idPendiente, autorId, idPendienteOrigen }) => {
    if (idPendiente !== null) {
      const p = primeras.get(idPendiente);
      return p ? { ...item, creadoPor: nombres.get(p.usuario) ?? null, creadoAt: p.fecha } : item;
    }
    if (autorId !== null || idPendienteOrigen !== null) {
      return {
        ...item,
        creadoPor: (autorId && nombres.get(autorId)) || null,
        buscarEnValidacion: (idPendienteOrigen !== null && nombresOrigen.get(idPendienteOrigen)) || null,
      };
    }
    return item;
  });
}

// ---------------------------------------------------------------------------
// Consulta
// ---------------------------------------------------------------------------

/** Una página del catálogo según el origen elegido (ver la nota de paginación arriba). */
export async function consultarCatalogo(client: FromClient, params: CatalogoParams): Promise<CatalogoResultado> {
  const secciones = seccionesDe(params);
  const cantidades = await Promise.all(secciones.map((s) => contar(client, s)));
  const total = cantidades.reduce((a, b) => a + b, 0);
  const conteos: CatalogoResultado['conteos'] = {};
  secciones.forEach((s, i) => (conteos[s.origen] = cantidades[i]));

  const tramos = repartirPagina(cantidades, params.page);
  const leidas = (await Promise.all(tramos.map((t) => leer(client, secciones[t.seccion], t)))).flat();
  return { rows: await completarCreadores(client, leidas), total, conteos };
}
