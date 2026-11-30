/**
 * Opción B — los alimentos que creó el propio usuario (a mano, por foto o por chat) y todavía no se
 * validaron aparecen en SU búsqueda con la marca "Sin validar": después de SARA2 y VALIDADO, antes de
 * ANMAT, sin repetir lo que el catálogo ya trae, y sin macros para un deportista_ucc. Si la RPC falla,
 * la búsqueda del catálogo sigue igual.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createSupabaseFromMock } from './supabaseMock';

const { getUserMock } = vi.hoisted(() => ({ getUserMock: vi.fn() }));
const sb = createSupabaseFromMock();

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: getUserMock }, from: sb.from, rpc: sb.rpc }),
}));

import { searchAlimentosAction } from '@/app/alimentacion/actions';

const f = (id: number, nombre: string, fuente: string) => ({
  id_alimento: id, nombre, categoria: null, fuente, marca: null, denominacion: null,
  kcal_100g: 100, proteinas_100g: 5, grasas_100g: 2, carbs_100g: 15,
});
const creada = (id: number, nombre: string, kcal: number | null = 210) => ({
  id_pendiente: id, nombre, categoria: null, origen: 'manual',
  kcal_100g: kcal, proteinas_100g: kcal == null ? null : 9, grasas_100g: kcal == null ? null : 8, carbs_100g: kcal == null ? null : 20, pendiente: true,
});

type Campos = { nombre: boolean; marca: boolean; denominacion: boolean };

async function buscar(opts: { role?: string; catalogo?: unknown[]; marca?: unknown[]; creadas?: unknown[]; tipo?: string; campos?: Campos }) {
  sb.mockTable('profiles', { data: { role: opts.role ?? 'particular' }, error: null });
  sb.mockTable('alimentos', { data: opts.catalogo ?? [], error: null });
  sb.mockTable('alimentos', { data: opts.marca ?? [], error: null });
  sb.mockRpc('buscar_mis_alimentos_creados', { data: opts.creadas ?? [], error: null });
  return searchAlimentosAction('tarta', opts.tipo ?? 'almuerzo', opts.campos);
}

beforeEach(() => {
  sb.reset();
  getUserMock.mockReset().mockResolvedValue({ data: { user: { id: 'user-1' } } });
});

describe('searchAlimentosAction — alimentos propios sin validar', () => {
  it('llama a la RPC con el texto recortado y un tope chico', async () => {
    await buscar({});
    expect(sb.rpcLlamadas()).toEqual([{ nombre: 'buscar_mis_alimentos_creados', args: { p_query: 'tarta', p_limit: 5 } }]);
  });

  it('los muestra marcados como pendientes, con id negativo (no choca con ningún id de catálogo) y fuente PENDIENTE', async () => {
    const res = await buscar({ catalogo: [f(1, 'Tarta de manzana', 'SARA2')], creadas: [creada(77, 'Tarta de la abuela')] });
    expect(res).toHaveLength(2);
    expect(res[1]).toMatchObject({ id_alimento: -77, nombre: 'Tarta de la abuela', fuente: 'PENDIENTE', pendiente: true, kcal_100g: 210 });
    expect(res.filter((a) => a.pendiente)).toHaveLength(1);
  });

  it('ranking: después de SARA2 y VALIDADO, antes de ANMAT', async () => {
    const res = await buscar({
      catalogo: [f(1000001, 'Tarta ANMAT', 'ANMAT'), f(1, 'Tarta SARA2', 'SARA2'), f(2000001, 'Tarta validada', 'VALIDADO')],
      creadas: [creada(5, 'Tarta propia')],
    });
    expect(res.map((a) => a.nombre)).toEqual(['Tarta SARA2', 'Tarta validada', 'Tarta propia', 'Tarta ANMAT']);
  });

  it('sin resultados de catálogo, igual aparecen (es la razón de existir)', async () => {
    const res = await buscar({ creadas: [creada(5, 'Tarta propia')] });
    expect(res.map((a) => a.nombre)).toEqual(['Tarta propia']);
  });

  it('deduplica: si el catálogo ya trae el mismo nombre (sin importar mayúsculas) no se repite', async () => {
    const res = await buscar({
      catalogo: [f(2000001, 'Tarta de acelga', 'VALIDADO')],
      creadas: [creada(5, 'TARTA DE ACELGA'), creada(6, 'Tarta de zapallito')],
    });
    expect(res.map((a) => a.nombre)).toEqual(['Tarta de acelga', 'Tarta de zapallito']);
    expect(res.find((a) => a.nombre === 'Tarta de zapallito')?.pendiente).toBe(true);
  });

  it('deduplica sin distinguir tildes', async () => {
    const res = await buscar({ catalogo: [f(2000001, 'Milanesa de soja', 'VALIDADO')], creadas: [creada(5, 'Milánesa de soja')] });
    expect(res).toHaveLength(1);
    expect(res[0].pendiente).toBeUndefined();
  });

  it('el corte de 150 se aplica con los propios incluidos (no los pierde)', async () => {
    const muchos = Array.from({ length: 100 }, (_, i) => f(1000 + i, `Tarta ANMAT ${i}`, 'ANMAT'));
    const otros = Array.from({ length: 100 }, (_, i) => f(5000 + i, `Tarta marca ${i}`, 'ANMAT'));
    const res = await buscar({ catalogo: muchos, marca: otros, creadas: [creada(5, 'Tarta propia')] });
    expect(res).toHaveLength(150);
    expect(res.some((a) => a.pendiente)).toBe(true);
  });

  it('estudio a ciegas: a un deportista_ucc no le llegan macros ni de los propios sin validar', async () => {
    const res = await buscar({ role: 'deportista_ucc', catalogo: [f(1, 'Tarta SARA2', 'SARA2')], creadas: [creada(5, 'Tarta propia')] });
    for (const a of res) {
      for (const c of ['kcal_100g', 'proteinas_100g', 'grasas_100g', 'carbs_100g']) expect(a).not.toHaveProperty(c);
    }
    expect(res.find((a) => a.pendiente)).toBeDefined();
  });

  it('sin perfil/rol también falla cerrado (sin macros)', async () => {
    sb.mockTable('profiles', { data: null, error: { message: 'sin perfil' } });
    sb.mockTable('alimentos', { data: [], error: null });
    sb.mockTable('alimentos', { data: [], error: null });
    sb.mockRpc('buscar_mis_alimentos_creados', { data: [creada(5, 'Tarta propia')], error: null });
    const res = await searchAlimentosAction('tarta', 'almuerzo');
    expect(res[0]).not.toHaveProperty('kcal_100g');
  });

  it('si la RPC devuelve error, la búsqueda del catálogo no se rompe', async () => {
    sb.mockTable('profiles', { data: { role: 'particular' }, error: null });
    sb.mockTable('alimentos', { data: [f(1, 'Tarta SARA2', 'SARA2')], error: null });
    sb.mockTable('alimentos', { data: [], error: null });
    sb.mockRpc('buscar_mis_alimentos_creados', { data: null, error: { message: 'boom' } });
    const res = await searchAlimentosAction('tarta', 'almuerzo');
    expect(res.map((a) => a.nombre)).toEqual(['Tarta SARA2']);
  });

  it('si la RPC lanza una excepción, tampoco', async () => {
    sb.mockTable('profiles', { data: { role: 'particular' }, error: null });
    sb.mockTable('alimentos', { data: [f(1, 'Tarta SARA2', 'SARA2')], error: null });
    sb.mockTable('alimentos', { data: [], error: null });
    sb.rpc.mockImplementationOnce(() => { throw new Error('caída'); });
    const res = await searchAlimentosAction('tarta', 'almuerzo');
    expect(res.map((a) => a.nombre)).toEqual(['Tarta SARA2']);
  });

  it('no los busca en la pestaña de suplementos', async () => {
    await buscar({ tipo: 'suplemento', creadas: [creada(5, 'Tarta propia')] });
    expect(sb.rpcLlamadas()).toHaveLength(0);
  });

  it('ni si solo se busca por marca/denominación', async () => {
    const res = await buscar({ campos: { nombre: false, marca: true, denominacion: true }, creadas: [creada(5, 'Tarta propia')] });
    expect(sb.rpcLlamadas()).toHaveLength(0);
    expect(res.some((a) => a.pendiente)).toBe(false);
  });

  it('una consulta de menos de 2 caracteres no llama a nada; sin sesión devuelve []', async () => {
    expect(await searchAlimentosAction('t', 'almuerzo')).toEqual([]);
    getUserMock.mockResolvedValue({ data: { user: null } });
    expect(await searchAlimentosAction('tarta', 'almuerzo')).toEqual([]);
    expect(sb.rpcLlamadas()).toHaveLength(0);
  });
});
