/**
 * Catálogo de alimentos del panel de investigadores (/catalogo): parseo de la querystring, normalización de la
 * búsqueda, reparto de la página entre secciones y consulta por origen (con Supabase mockeado).
 */
import { describe, expect, it } from 'vitest';
import {
  PAGE_SIZE,
  buildQuery,
  consultarCatalogo,
  normalizarBusqueda,
  parseParams,
  repartirPagina,
  sanearBusqueda,
} from '@/lib/catalogoQuery';
import { createSupabaseFromMock } from './supabaseMock';

describe('parseParams', () => {
  it('por defecto: todos los orígenes, sin búsqueda, página 1', () => {
    expect(parseParams({})).toEqual({ origen: 'todos', estado: 'todos', q: '', page: 1 });
  });

  it('acepta valores válidos y descarta los inválidos', () => {
    expect(parseParams({ origen: 'usuarios', estado: 'sin_validar', q: ' flan ', page: '3' })).toEqual({
      origen: 'usuarios',
      estado: 'sin_validar',
      q: 'flan',
      page: 3,
    });
    expect(parseParams({ origen: 'hackeado', estado: 'x', page: '-4' })).toEqual({ origen: 'todos', estado: 'todos', q: '', page: 1 });
    expect(parseParams({ page: 'abc' }).page).toBe(1);
  });

  it('el estado sólo vale para "creados por usuarios"', () => {
    expect(parseParams({ origen: 'anmat', estado: 'validado' }).estado).toBe('todos');
    expect(parseParams({ estado: 'validado' }).estado).toBe('todos');
  });

  it('toma el primer valor si viene repetido y recorta la búsqueda a 100 caracteres', () => {
    expect(parseParams({ origen: ['sara2', 'anmat'] }).origen).toBe('sara2');
    expect(parseParams({ q: 'a'.repeat(300) }).q).toHaveLength(100);
  });
});

describe('buildQuery', () => {
  const base = parseParams({});

  it('omite lo que vale el valor por defecto', () => {
    expect(buildQuery(base)).toBe('');
    expect(buildQuery({ ...base, origen: 'anmat', q: 'flan', page: 2 })).toBe('?origen=anmat&q=flan&page=2');
  });

  it('el estado sólo se escribe con origen "usuarios" (si no, queda de un filtro anterior y se descarta)', () => {
    expect(buildQuery({ ...base, origen: 'usuarios', estado: 'validado' })).toBe('?origen=usuarios&estado=validado');
    expect(buildQuery({ ...base, origen: 'usuarios', estado: 'validado' }, { origen: 'sara2' })).toBe('?origen=sara2');
  });

  it('permite sobreescribir parámetros (links de paginación)', () => {
    expect(buildQuery({ ...base, q: 'flan' }, { page: 4 })).toBe('?q=flan&page=4');
  });
});

describe('normalizarBusqueda / sanearBusqueda', () => {
  it('normaliza como norm_alimento: minúsculas, sin tildes ni signos, espacios simples', () => {
    expect(normalizarBusqueda('  Maní   Tostado!! ')).toBe('mani tostado');
    expect(normalizarBusqueda('Ñoquis de Calabaza')).toBe('noquis de calabaza');
    expect(normalizarBusqueda('%%')).toBe('');
  });

  it('saneamiento: saca lo que rompe la sintaxis de .or() de PostgREST', () => {
    expect(sanearBusqueda('a,b(c)*d%_"e\\f')).toBe('a b c d e f');
    expect(sanearBusqueda('Maní  Arcor')).toBe('Maní Arcor');
  });
});

describe('repartirPagina', () => {
  it('una sola sección: el rango de la página', () => {
    expect(repartirPagina([45], 1)).toEqual([{ seccion: 0, desde: 0, cantidad: PAGE_SIZE }]);
    expect(repartirPagina([45], 3)).toEqual([{ seccion: 0, desde: 40, cantidad: 5 }]);
  });

  it('varias secciones: la página cruza el borde entre dos', () => {
    // 3 + 2 + 930 + 38000: la página 1 toma 3, 2 y 15 de la tercera; la 2 sigue en la tercera.
    const c = [3, 2, 930, 38000];
    expect(repartirPagina(c, 1)).toEqual([
      { seccion: 0, desde: 0, cantidad: 3 },
      { seccion: 1, desde: 0, cantidad: 2 },
      { seccion: 2, desde: 0, cantidad: 15 },
    ]);
    expect(repartirPagina(c, 2)).toEqual([{ seccion: 2, desde: 15, cantidad: 20 }]);
    // SARA2 termina en la fila 935 (3 + 2 + 930): la página 47 (filas 921..940) cruza a ANMAT.
    expect(repartirPagina(c, 47)).toEqual([
      { seccion: 2, desde: 915, cantidad: 15 },
      { seccion: 3, desde: 0, cantidad: 5 },
    ]);
  });

  it('salta las secciones vacías y devuelve vacío fuera de rango', () => {
    expect(repartirPagina([0, 0, 5, 0], 1)).toEqual([{ seccion: 2, desde: 0, cantidad: 5 }]);
    expect(repartirPagina([0, 0], 1)).toEqual([]);
    expect(repartirPagina([5], 2)).toEqual([]);
  });

  it('la suma de los tramos de todas las páginas cubre exactamente el total, sin repetir ni saltear', () => {
    const c = [7, 0, 41, 13];
    const total = c.reduce((a, b) => a + b, 0);
    const paginas = Math.ceil(total / PAGE_SIZE);
    const leidas = Array.from({ length: paginas }, (_, i) => repartirPagina(c, i + 1))
      .flat()
      .reduce((a, t) => a + t.cantidad, 0);
    expect(leidas).toBe(total);
  });
});

const ALIMENTO = (id: number, fuente: string, nombre: string) => ({
  id_alimento: id,
  nombre,
  categoria: 'Cereales',
  fuente,
  marca: fuente === 'ANMAT' ? 'Arcor' : null,
  denominacion: fuente === 'ANMAT' ? 'Galletitas dulces' : null,
  kcal_100g: '450.50',
  proteinas_100g: 7,
  grasas_100g: 18,
  carbs_100g: 62,
});

const COLA = (over: Record<string, unknown> = {}) => ({
  id_pendiente: 7,
  nombre_original: 'Flan casero',
  nombre_final: null,
  categoria_ia: 'postre',
  categoria_final: null,
  estado: 'pendiente',
  origen: 'ia',
  observaciones: null,
  gemini_kcal_100g: 150,
  gemini_proteinas_100g: 3,
  gemini_grasas_100g: 5,
  gemini_carbs_100g: 23,
  final_kcal_100g: null,
  final_proteinas_100g: null,
  final_grasas_100g: null,
  final_carbs_100g: null,
  id_alimento_vinculado: null,
  created_at: '2026-10-05T12:00:00Z',
  ocurrencias: 2,
  ocurrencias_manuales: 1,
  ocurrencias_chat: 0,
  usuarios_distintos: 2,
  ...over,
});

const conteo = (n: number) => ({ data: null, error: null, count: n }) as never;

describe('consultarCatalogo — un origen', () => {
  it('SARA2: filtra por fuente, ordena por nombre normalizado y pagina con range; total exacto', async () => {
    const mock = createSupabaseFromMock();
    mock.mockTable('alimentos', conteo(930));
    mock.mockTable('alimentos', { data: [ALIMENTO(1, 'SARA2', 'Arroz')], error: null });

    const r = await consultarCatalogo(mock, { origen: 'sara2', estado: 'todos', q: '', page: 2 });

    expect(r.total).toBe(930);
    expect(r.conteos).toEqual({ sara2: 930 });
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ clave: 'alimento-1', origen: 'sara2', estado: null, nombre: 'Arroz', kcal: 450.5, proteinas: 7, carbs: 62, grasas: 18 });
    expect(mock.tablasLlamadas()).toEqual(['alimentos', 'alimentos']);
    expect(mock.eqLlamados().map((x) => x.args)).toEqual([['fuente', 'SARA2'], ['fuente', 'SARA2']]);
    const f = mock.filtrosLlamados();
    expect(f.filter((x) => x.metodo === 'order').map((x) => x.args[0])).toEqual(['nombre_normalizado', 'id_alimento']);
    expect(f.find((x) => x.metodo === 'range')?.args).toEqual([PAGE_SIZE, PAGE_SIZE * 2 - 1]);
    expect(f.some((x) => x.metodo === 'or')).toBe(false);
  });

  it('ANMAT con búsqueda: nombre normalizado (sin tildes) más marca y denominación', async () => {
    const mock = createSupabaseFromMock();
    mock.mockTable('alimentos', conteo(1));
    mock.mockTable('alimentos', { data: [ALIMENTO(5, 'ANMAT', 'Galletitas')], error: null });

    const r = await consultarCatalogo(mock, { origen: 'anmat', estado: 'todos', q: 'Maní', page: 1 });

    expect(r.rows[0]).toMatchObject({ origen: 'anmat', marca: 'Arcor', denominacion: 'Galletitas dulces' });
    expect(mock.eqLlamados()[0].args).toEqual(['fuente', 'ANMAT']);
    const or = mock.filtrosLlamados().find((x) => x.metodo === 'or');
    expect(or?.args).toEqual(['nombre_normalizado.ilike.*mani*,marca.ilike.*Maní*,denominacion.ilike.*Maní*']);
  });

  it('creados por usuarios: sólo pendientes y validados (nunca descartados); sin validar muestra la estimación de la IA', async () => {
    const mock = createSupabaseFromMock();
    mock.mockTable('v_alimentos_pendientes', conteo(1));
    mock.mockTable('v_alimentos_pendientes', { data: [COLA()], error: null });

    const r = await consultarCatalogo(mock, { origen: 'usuarios', estado: 'todos', q: '', page: 1 });

    const filtro = mock.filtrosLlamados().find((x) => x.metodo === 'in');
    expect(filtro?.args).toEqual(['estado', ['pendiente', 'validado']]);
    expect(r.rows[0]).toMatchObject({
      clave: 'pendiente-7',
      origen: 'usuario',
      estado: 'sin_validar',
      nombre: 'Flan casero',
      kcal: 150,
      macrosEstimados: true,
      ocurrencias: 3,
      usuariosDistintos: 2,
      via: 'ia',
      buscarEnValidacion: 'Flan casero',
      creadoAt: '2026-10-05T12:00:00Z',
    });
  });

  it('creados por usuarios validados: valores finales, nombre final y nombre original aparte', async () => {
    const mock = createSupabaseFromMock();
    mock.mockTable('v_alimentos_pendientes', conteo(1));
    mock.mockTable('v_alimentos_pendientes', {
      data: [
        COLA({
          estado: 'validado',
          nombre_final: 'Flan de vainilla',
          categoria_final: 'Postres',
          final_kcal_100g: 140,
          final_proteinas_100g: 4,
          final_grasas_100g: 4,
          final_carbs_100g: 21,
          id_alimento_vinculado: 12,
        }),
      ],
      error: null,
    });

    const { rows } = await consultarCatalogo(mock, { origen: 'usuarios', estado: 'validado', q: 'flan', page: 1 });

    expect(mock.eqLlamados().map((x) => x.args)).toEqual([['estado', 'validado'], ['estado', 'validado']]);
    const or = mock.filtrosLlamados().find((x) => x.metodo === 'or');
    expect(or?.args).toEqual(['nombre_normalizado.ilike.*flan*,nombre_final.ilike.*flan*']);
    expect(rows[0]).toMatchObject({
      estado: 'validado',
      nombre: 'Flan de vainilla',
      nombreOriginal: 'Flan casero',
      categoria: 'Postres',
      kcal: 140,
      macrosEstimados: false,
      idAlimentoVinculado: 12,
    });
  });

  it('sin validar: el filtro "sin validar" es estado pendiente', async () => {
    const mock = createSupabaseFromMock();
    mock.mockTable('v_alimentos_pendientes', conteo(0));
    await consultarCatalogo(mock, { origen: 'usuarios', estado: 'sin_validar', q: '', page: 1 });
    expect(mock.eqLlamados()[0].args).toEqual(['estado', 'pendiente']);
  });

  it('propios: sólo activos, búsqueda sobre el nombre normalizado', async () => {
    const mock = createSupabaseFromMock();
    mock.mockTable('alimentos_propios', conteo(1));
    mock.mockTable('alimentos_propios', {
      data: [
        {
          id_alimento_propio: 3,
          nombre: 'Barrita casera',
          categoria: null,
          kcal_100g: 400,
          proteinas_100g: 10,
          grasas_100g: 12,
          carbs_100g: 60,
          fuente_dato: 'calculo_propio',
          justificacion: 'Receta del equipo',
          id_pendiente_origen: null,
          creado_por: 'u9',
          creado_at: '2026-09-01T10:00:00Z',
        },
      ],
      error: null,
    });
    mock.mockTable('profiles', { data: [{ user_id: 'u9', nombre: 'Lucía', apellido: 'Gómez' }], error: null });

    const { rows } = await consultarCatalogo(mock, { origen: 'propios', estado: 'todos', q: 'Barrita', page: 1 });

    expect(mock.eqLlamados().map((x) => x.args)).toEqual([['estado', 'activo'], ['estado', 'activo']]);
    expect(mock.filtrosLlamados().find((x) => x.metodo === 'ilike')?.args).toEqual(['nombre_normalizado', '%barrita%']);
    expect(rows[0]).toMatchObject({ origen: 'propio', creadoPor: 'Lucía Gómez', creadoAt: '2026-09-01T10:00:00Z', fuenteDato: 'calculo_propio', buscarEnValidacion: null });
  });

  it('propio que salió de una entrada de la cola: trae el nombre para el link a Validación', async () => {
    const mock = createSupabaseFromMock();
    mock.mockTable('alimentos_propios', conteo(1));
    mock.mockTable('alimentos_propios', {
      data: [{ id_alimento_propio: 4, nombre: 'Flan propio', kcal_100g: 1, proteinas_100g: 1, grasas_100g: 1, carbs_100g: 1, id_pendiente_origen: 7, creado_por: null }],
      error: null,
    });
    mock.mockTable('alimentos_pendientes_validacion', { data: [{ id_pendiente: 7, nombre_original: 'Flan casero' }], error: null });

    const { rows } = await consultarCatalogo(mock, { origen: 'propios', estado: 'todos', q: '', page: 1 });

    expect(rows[0].buscarEnValidacion).toBe('Flan casero');
    expect(rows[0].creadoPor).toBeNull();
  });

  it('error de la base: lanza con el mensaje', async () => {
    const mock = createSupabaseFromMock();
    mock.mockTable('alimentos', { data: null, error: { message: 'boom' } });
    await expect(consultarCatalogo(mock, { origen: 'sara2', estado: 'todos', q: '', page: 1 })).rejects.toThrow('No se pudo leer el catálogo: boom');
  });

  it('PGRST103 al leer (la sección se acortó): página vacía, no error', async () => {
    const mock = createSupabaseFromMock();
    mock.mockTable('alimentos', conteo(21));
    mock.mockTable('alimentos', { data: null, error: { code: 'PGRST103', message: 'range' } });
    const r = await consultarCatalogo(mock, { origen: 'sara2', estado: 'todos', q: '', page: 2 });
    expect(r).toEqual({ rows: [], total: 21, conteos: { sara2: 21 } });
  });
});

describe('consultarCatalogo — "Todos"', () => {
  function armar() {
    const mock = createSupabaseFromMock();
    // Conteos: se piden las cuatro secciones (propios, usuarios, SARA2, ANMAT).
    mock.mockTable('alimentos_propios', conteo(1));
    mock.mockTable('v_alimentos_pendientes', conteo(2));
    mock.mockTable('alimentos', conteo(930));
    mock.mockTable('alimentos', conteo(38000));
    return mock;
  }

  it('suma las cuatro secciones, pide los conteos sin leer filas y lee sólo los tramos de la página', async () => {
    const mock = armar();
    mock.mockTable('alimentos_propios', { data: [{ id_alimento_propio: 1, nombre: 'Propio', kcal_100g: 1, proteinas_100g: 1, grasas_100g: 1, carbs_100g: 1, creado_por: null, id_pendiente_origen: null }], error: null });
    mock.mockTable('v_alimentos_pendientes', { data: [COLA({ id_pendiente: 7 }), COLA({ id_pendiente: 8, nombre_original: 'Budín' })], error: null });
    mock.mockTable('alimentos', { data: Array.from({ length: 17 }, (_, i) => ALIMENTO(i + 1, 'SARA2', `Alimento ${i}`)), error: null });

    const r = await consultarCatalogo(mock, { origen: 'todos', estado: 'todos', q: '', page: 1 });

    expect(r.total).toBe(1 + 2 + 930 + 38000);
    expect(r.conteos).toEqual({ propio: 1, usuario: 2, sara2: 930, anmat: 38000 });
    // Página 1: 1 propio + 2 usuarios + 17 de SARA2; ANMAT no se lee.
    expect(r.rows.map((x) => x.origen)).toEqual(['propio', 'usuario', 'usuario', ...Array(17).fill('sara2')]);
    // (items y detecciones_guardados_items también usan range: son las consultas de "Creado por", con tope.)
    const rangos = mock.filtrosLlamados().filter((x) => x.metodo === 'range' && ['alimentos_propios', 'v_alimentos_pendientes', 'alimentos'].includes(x.tabla));
    expect(rangos.map((x) => [x.tabla, ...x.args])).toEqual([
      ['alimentos_propios', 0, 0],
      ['v_alimentos_pendientes', 0, 1],
      ['alimentos', 0, 16],
    ]);
  });

  it('página 2 sigue en SARA2 donde terminó la 1, y cruza a ANMAT en el borde', async () => {
    let mock = armar();
    mock.mockTable('alimentos', { data: [], error: null });
    await consultarCatalogo(mock, { origen: 'todos', estado: 'todos', q: '', page: 2 });
    expect(mock.filtrosLlamados().filter((x) => x.metodo === 'range').map((x) => [x.tabla, ...x.args])).toEqual([['alimentos', 17, 36]]);

    // Con 1 + 2 + 930 filas antes de ANMAT, la página 47 (filas 921..940) toma 13 de SARA2 y 7 de ANMAT.
    mock = armar();
    mock.mockTable('alimentos', { data: [], error: null });
    mock.mockTable('alimentos', { data: [], error: null });
    await consultarCatalogo(mock, { origen: 'todos', estado: 'todos', q: '', page: 47 });
    expect(mock.filtrosLlamados().filter((x) => x.metodo === 'range').map((x) => [x.tabla, ...x.args])).toEqual([
      ['alimentos', 917, 929],
      ['alimentos', 0, 6],
    ]);
  });

  it('página fuera de rango: sin filas, con el total real (la página redirige a la última)', async () => {
    const mock = armar();
    const r = await consultarCatalogo(mock, { origen: 'todos', estado: 'todos', q: '', page: 9999 });
    expect(r.rows).toEqual([]);
    expect(r.total).toBe(38933);
    expect(mock.filtrosLlamados().some((x) => x.metodo === 'range')).toBe(false);
  });

  it('la búsqueda se aplica a las cuatro secciones; los conteos filtrados dan el total', async () => {
    const mock = armar();
    await consultarCatalogo(mock, { origen: 'todos', estado: 'todos', q: 'flan', page: 9999 });
    const f = mock.filtrosLlamados();
    expect(f.filter((x) => x.metodo === 'or').map((x) => x.tabla).sort()).toEqual(['alimentos', 'alimentos', 'v_alimentos_pendientes']);
    expect(f.find((x) => x.metodo === 'ilike' && x.tabla === 'alimentos_propios')?.args).toEqual(['nombre_normalizado', '%flan%']);
  });
});

describe('consultarCatalogo — "Creado por" (sin consultas por fila)', () => {
  it('toma la carga más antigua entre ítems manuales/chat y fotos, y resuelve los nombres en UNA consulta a profiles', async () => {
    const mock = createSupabaseFromMock();
    mock.mockTable('v_alimentos_pendientes', conteo(2));
    mock.mockTable('v_alimentos_pendientes', { data: [COLA({ id_pendiente: 7 }), COLA({ id_pendiente: 8, nombre_original: 'Budín' })], error: null });
    mock.mockTable('items', {
      data: [
        { id_pendiente: 7, created_at: '2026-10-02T10:00:00Z', ingestas: { id_usuario: 'u2' } },
        { id_pendiente: 8, created_at: '2026-10-03T10:00:00Z', ingestas: [{ id_usuario: 'u2' }] },
      ],
      error: null,
    });
    mock.mockTable('detecciones_guardados_items', {
      data: [{ id_pendiente: 7, created_at: '2026-10-01T10:00:00Z', detecciones_guardados: { id_usuario: 'u1' } }],
      error: null,
    });
    mock.mockTable('profiles', {
      data: [
        { user_id: 'u1', nombre: 'Ana', apellido: 'Lopez' },
        { user_id: 'u2', nombre: 'Beto', apellido: 'Paz' },
      ],
      error: null,
    });

    const { rows } = await consultarCatalogo(mock, { origen: 'usuarios', estado: 'todos', q: '', page: 1 });

    expect(rows[0]).toMatchObject({ creadoPor: 'Ana Lopez', creadoAt: '2026-10-01T10:00:00Z' });
    expect(rows[1]).toMatchObject({ creadoPor: 'Beto Paz', creadoAt: '2026-10-03T10:00:00Z' });
    // Una consulta por tabla para toda la página.
    const llamadas = mock.tablasLlamadas();
    for (const t of ['items', 'detecciones_guardados_items', 'profiles']) expect(llamadas.filter((x) => x === t)).toHaveLength(1);
    expect(mock.filtrosLlamados().find((x) => x.tabla === 'items' && x.metodo === 'in')?.args).toEqual(['id_pendiente', [7, 8]]);
  });

  it('sin ninguna carga (ítems borrados): queda sin autor y con la fecha de alta en la cola', async () => {
    const mock = createSupabaseFromMock();
    mock.mockTable('v_alimentos_pendientes', conteo(1));
    mock.mockTable('v_alimentos_pendientes', { data: [COLA()], error: null });
    mock.mockTable('items', { data: [], error: null });
    mock.mockTable('detecciones_guardados_items', { data: [], error: null });

    const { rows } = await consultarCatalogo(mock, { origen: 'usuarios', estado: 'todos', q: '', page: 1 });

    expect(rows[0]).toMatchObject({ creadoPor: null, creadoAt: '2026-10-05T12:00:00Z' });
    expect(mock.tablasLlamadas()).not.toContain('profiles');
  });

  it('SARA2 y ANMAT no consultan items, ingestas ni profiles', async () => {
    const mock = createSupabaseFromMock();
    mock.mockTable('alimentos', conteo(1));
    mock.mockTable('alimentos', { data: [ALIMENTO(1, 'SARA2', 'Arroz')], error: null });
    await consultarCatalogo(mock, { origen: 'sara2', estado: 'todos', q: '', page: 1 });
    expect(mock.tablasLlamadas()).toEqual(['alimentos', 'alimentos']);
  });
});
