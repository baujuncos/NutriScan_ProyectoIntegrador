/**
 * /catalogo (página de servidor) con Supabase mockeado: cada origen consulta lo que corresponde, la búsqueda
 * y la paginación llegan a la consulta, la página fuera de rango redirige a la última y un error de lectura
 * se muestra como estado de error (sin romper la pantalla).
 *
 * El guard de rol NO está en la página: vive en `(researcher)/layout.tsx` y lo cubre `ResearcherLayout.test.tsx`
 * (sin sesión → /login, deportista_ucc y particular → /home). Acá se verifica que la página tampoco
 * consulta datos de usuarios ni `profiles` cuando el origen no los necesita.
 */
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseFromMock } from './supabaseMock';

const { redirectMock } = vi.hoisted(() => ({
  redirectMock: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));
const db = createSupabaseFromMock();

vi.mock('next/navigation', () => ({
  redirect: redirectMock,
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ from: db.from }) }));

import CatalogoPage from '@/app/(researcher)/catalogo/page';

const conteo = (n: number) => ({ data: null, error: null, count: n }) as never;

const pagina = async (sp: Record<string, string | string[] | undefined> = {}) =>
  render(await CatalogoPage({ searchParams: Promise.resolve(sp) }));

const ALIMENTO = (id: number, fuente: string, nombre: string) => ({
  id_alimento: id,
  nombre,
  categoria: 'Cereales',
  fuente,
  marca: fuente === 'ANMAT' ? 'Arcor' : null,
  denominacion: null,
  kcal_100g: 100,
  proteinas_100g: 1,
  grasas_100g: 2,
  carbs_100g: 3,
});

beforeEach(() => {
  db.reset();
  redirectMock.mockClear();
});

describe('CatalogoPage — por origen', () => {
  it('SARA2: lista los de la fuente SARA2', async () => {
    db.mockTable('alimentos', conteo(1));
    db.mockTable('alimentos', { data: [ALIMENTO(1, 'SARA2', 'Arroz blanco')], error: null });
    await pagina({ origen: 'sara2' });
    const fila = screen.getByRole('listitem', { name: 'Arroz blanco' });
    expect(within(fila).getByText('SARA2')).toBeInTheDocument();
    expect(db.eqLlamados().every((x) => x.tabla === 'alimentos' && x.args[1] === 'SARA2')).toBe(true);
  });

  it('ANMAT: lista los de la fuente ANMAT con su marca', async () => {
    db.mockTable('alimentos', conteo(1));
    db.mockTable('alimentos', { data: [ALIMENTO(2, 'ANMAT', 'Galletitas')], error: null });
    await pagina({ origen: 'anmat' });
    const fila = screen.getByRole('listitem', { name: 'Galletitas' });
    expect(within(fila).getByText('ANMAT')).toBeInTheDocument();
    expect(within(fila).getByText('Arcor')).toBeInTheDocument();
    expect(db.eqLlamados()[0].args).toEqual(['fuente', 'ANMAT']);
  });

  it('Creados por usuarios: pendientes y validados, con el creador resuelto', async () => {
    db.mockTable('v_alimentos_pendientes', conteo(2));
    db.mockTable('v_alimentos_pendientes', {
      data: [
        { id_pendiente: 7, nombre_original: 'Flan casero', estado: 'pendiente', origen: 'manual', gemini_kcal_100g: 150, created_at: '2026-10-05T12:00:00Z', ocurrencias: 0, ocurrencias_manuales: 1, ocurrencias_chat: 0, usuarios_distintos: 1 },
        { id_pendiente: 8, nombre_original: 'Budín', nombre_final: 'Budín de pan', estado: 'validado', origen: 'ia', final_kcal_100g: 300, created_at: '2026-10-06T12:00:00Z', ocurrencias: 1, ocurrencias_manuales: 0, ocurrencias_chat: 0, usuarios_distintos: 1 },
      ],
      error: null,
    });
    db.mockTable('items', { data: [{ id_pendiente: 7, created_at: '2026-10-05T11:00:00Z', ingestas: { id_usuario: 'u1' } }], error: null });
    db.mockTable('detecciones_guardados_items', { data: [{ id_pendiente: 8, created_at: '2026-10-06T11:00:00Z', detecciones_guardados: { id_usuario: 'u1' } }], error: null });
    db.mockTable('profiles', { data: [{ user_id: 'u1', nombre: 'Ana', apellido: 'Lopez' }], error: null });

    await pagina({ origen: 'usuarios' });

    expect(within(screen.getByRole('listitem', { name: 'Flan casero' })).getByText('Sin validar')).toBeInTheDocument();
    const validado = screen.getByRole('listitem', { name: 'Budín de pan' });
    expect(within(validado).getByText('Validado')).toBeInTheDocument();
    expect(within(validado).getByText(/Creado por Ana Lopez/)).toBeInTheDocument();
    expect(db.filtrosLlamados().find((x) => x.metodo === 'in' && x.tabla === 'v_alimentos_pendientes')?.args).toEqual(['estado', ['pendiente', 'validado']]);
  });

  it('Propios: sólo los activos', async () => {
    db.mockTable('alimentos_propios', conteo(1));
    db.mockTable('alimentos_propios', {
      data: [{ id_alimento_propio: 3, nombre: 'Barrita casera', kcal_100g: 400, proteinas_100g: 10, grasas_100g: 12, carbs_100g: 60, creado_por: 'u9', creado_at: '2026-09-01T10:00:00Z', id_pendiente_origen: null }],
      error: null,
    });
    db.mockTable('profiles', { data: [{ user_id: 'u9', nombre: 'Lucía', apellido: 'Gómez' }], error: null });
    await pagina({ origen: 'propios' });
    expect(within(screen.getByRole('listitem', { name: 'Barrita casera' })).getByText(/Creado por Lucía Gómez/)).toBeInTheDocument();
    expect(db.eqLlamados()[0].args).toEqual(['estado', 'activo']);
  });

  it('Todos (por defecto): propios, creados por usuarios, SARA2 y ANMAT en ese orden, con el conteo de cada uno', async () => {
    db.mockTable('alimentos_propios', conteo(0));
    db.mockTable('v_alimentos_pendientes', conteo(1));
    db.mockTable('alimentos', conteo(2));
    db.mockTable('alimentos', conteo(3));
    db.mockTable('v_alimentos_pendientes', {
      data: [{ id_pendiente: 7, nombre_original: 'Flan casero', estado: 'pendiente', origen: 'ia', gemini_kcal_100g: 150, created_at: '2026-10-05T12:00:00Z', ocurrencias: 1 }],
      error: null,
    });
    db.mockTable('alimentos', { data: [ALIMENTO(1, 'SARA2', 'Arroz'), ALIMENTO(2, 'SARA2', 'Avena')], error: null });
    db.mockTable('alimentos', { data: [ALIMENTO(3, 'ANMAT', 'Galletitas')], error: null });

    await pagina();

    expect(screen.getAllByRole('listitem').map((li) => li.getAttribute('aria-label'))).toEqual(['Flan casero', 'Arroz', 'Avena', 'Galletitas']);
    expect(screen.getByLabelText('Alimentos por origen')).toHaveTextContent('Propio 0 · Creados por usuarios 1 · SARA2 2 · ANMAT 3');
    expect(screen.getByText(/6 alimentos\./)).toBeInTheDocument();
  });
});

describe('CatalogoPage — búsqueda, paginación y errores', () => {
  it('la búsqueda llega a la consulta ya normalizada (sin tildes ni mayúsculas)', async () => {
    db.mockTable('alimentos', conteo(0));
    await pagina({ origen: 'sara2', q: 'Maní' });
    expect(db.filtrosLlamados().find((x) => x.metodo === 'or')?.args[0]).toContain('nombre_normalizado.ilike.*mani*');
    expect(screen.getByText('No hay alimentos de SARA2 que coincidan con “Maní”.')).toBeInTheDocument();
  });

  it('la página pedida se traduce al rango de la consulta', async () => {
    db.mockTable('alimentos', conteo(100));
    db.mockTable('alimentos', { data: [ALIMENTO(41, 'SARA2', 'Zapallo')], error: null });
    await pagina({ origen: 'sara2', page: '3' });
    expect(db.filtrosLlamados().find((x) => x.metodo === 'range')?.args).toEqual([40, 59]);
    expect(screen.getByText('Página 3 de 5')).toBeInTheDocument();
  });

  it('página que ya no existe: redirige a la última válida conservando los filtros', async () => {
    db.mockTable('alimentos', conteo(21));
    await expect(pagina({ origen: 'sara2', q: 'a', page: '9' })).rejects.toThrow('REDIRECT:/catalogo?origen=sara2&q=a&page=2');
  });

  it('sin resultados: estado vacío', async () => {
    db.mockTable('alimentos_propios', conteo(0));
    await pagina({ origen: 'propios' });
    expect(screen.getByText('No hay alimentos propios.')).toBeInTheDocument();
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('error de la base: muestra el estado de error, no tira la pantalla ni filtra el detalle del error', async () => {
    const consola = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.mockTable('alimentos', { data: null, error: { message: 'relation "x" does not exist' } });
    await pagina({ origen: 'sara2' });
    const alerta = screen.getByRole('alert');
    expect(within(alerta).getByText('No pudimos cargar el catálogo.')).toBeInTheDocument();
    expect(screen.queryByText(/relation/)).not.toBeInTheDocument();
    expect(consola).toHaveBeenCalled();
    consola.mockRestore();
  });

  it('SARA2 y ANMAT no consultan datos de usuarios (profiles, items, ingestas)', async () => {
    db.mockTable('alimentos', conteo(1));
    db.mockTable('alimentos', { data: [ALIMENTO(1, 'SARA2', 'Arroz')], error: null });
    await pagina({ origen: 'sara2' });
    expect(db.tablasLlamadas().every((t) => t === 'alimentos')).toBe(true);
  });
});
