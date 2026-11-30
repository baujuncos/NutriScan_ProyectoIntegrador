/**
 * Editar un alimento validado y reabrir uno descartado — acciones del investigador (`/validacion`):
 * re-verificación de rol, validación de argumentos, armado de la RPC, mapeo de errores y
 * revalidatePath. La propagación (alimentos, propios, ítems, auditoría) vive en SQL: ver
 * supabase/tests/025_validacion_editar_reabrir.test.sql.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createSupabaseFromMock } from './supabaseMock';

const { getUserMock, revalidatePathMock } = vi.hoisted(() => ({ getUserMock: vi.fn(), revalidatePathMock: vi.fn() }));
const sb = createSupabaseFromMock();

vi.mock('next/cache', () => ({ revalidatePath: revalidatePathMock }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: getUserMock }, from: sb.from, rpc: sb.rpc, storage: sb.storage }),
}));

import { editarValidadoAction, reabrirPendienteAction } from '@/app/(researcher)/validacion/actions';

const FORM = { id: 7, nombre: ' Tarta de acelga ', categoria: 'tarta', kcal: 180, proteinas: 6, grasas: 9, carbs: 18, observaciones: 'ajuste' };

function comoRol(role: string | null) {
  getUserMock.mockResolvedValue({ data: { user: { id: 'inv-1' } } });
  sb.mockTable('profiles', { data: role ? { role } : null, error: null });
}

beforeEach(() => {
  sb.reset();
  getUserMock.mockReset();
  revalidatePathMock.mockReset();
});

describe('editarValidadoAction', () => {
  it.each(['investigador', 'administrador'])('%s: llama a pendiente_editar_validado con los argumentos y devuelve el resumen', async (rol) => {
    comoRol(rol);
    sb.mockRpc('pendiente_editar_validado', {
      data: { items_afectados: 5, id_alimento: 2000001, propio_actualizado: true, composiciones_con_ingrediente: 2 },
      error: null,
    });
    expect(await editarValidadoAction(FORM)).toEqual({ ok: true, itemsAfectados: 5, composicionesConIngrediente: 2, propioActualizado: true });
    expect(sb.rpcLlamadas()).toEqual([
      {
        nombre: 'pendiente_editar_validado',
        args: { p_id: 7, p_nombre: 'Tarta de acelga', p_categoria: 'tarta', p_kcal: 180, p_prot: 6, p_grasas: 9, p_carbs: 18, p_observaciones: 'ajuste' },
      },
    ]);
  });

  it('revalida /validacion y /alimentacion (los diarios pasados cambian)', async () => {
    comoRol('investigador');
    sb.mockRpc('pendiente_editar_validado', { data: { items_afectados: 0 }, error: null });
    await editarValidadoAction(FORM);
    expect(revalidatePathMock).toHaveBeenCalledWith('/validacion');
    expect(revalidatePathMock).toHaveBeenCalledWith('/alimentacion');
  });

  it('categoría y observaciones vacías viajan como null; una respuesta sin datos da ceros', async () => {
    comoRol('investigador');
    sb.mockRpc('pendiente_editar_validado', { data: null, error: null });
    expect(await editarValidadoAction({ ...FORM, categoria: '  ', observaciones: undefined })).toEqual({
      ok: true, itemsAfectados: 0, composicionesConIngrediente: 0, propioActualizado: false,
    });
    expect(sb.rpcLlamadas()[0].args).toMatchObject({ p_categoria: null, p_observaciones: null });
  });

  it('sin sesión → No autenticado, sin llamar a la RPC ni revalidar', async () => {
    getUserMock.mockResolvedValue({ data: { user: null } });
    expect(await editarValidadoAction(FORM)).toEqual({ error: 'No autenticado' });
    expect(sb.rpcLlamadas()).toHaveLength(0);
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it.each(['deportista_ucc', 'particular', null])('rol %s → Acceso denegado sin llamar a la RPC', async (rol) => {
    comoRol(rol);
    expect(await editarValidadoAction(FORM)).toEqual({ error: 'Acceso denegado' });
    expect(sb.rpcLlamadas()).toHaveLength(0);
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it.each([
    ['nombre vacío', { ...FORM, nombre: '   ' }],
    ['kcal negativa', { ...FORM, kcal: -1 }],
    ['NaN', { ...FORM, grasas: Number.NaN }],
    ['valor faltante', { ...FORM, proteinas: null }],
    ['valor fuera de rango', { ...FORM, carbs: 100_001 }],
    ['id no entero', { ...FORM, id: 1.5 }],
  ])('argumentos inválidos (%s) no llaman a la RPC', async (_caso, input) => {
    comoRol('investigador');
    const r = await editarValidadoAction(input as never);
    expect('error' in r).toBe(true);
    expect(sb.rpcLlamadas()).toHaveLength(0);
  });

  it.each([
    ['NO_VALIDADO', 'Solo se pueden editar los alimentos validados. Actualizá la lista.'],
    ['VINCULADO', 'Este alimento se validó vinculándolo a uno del catálogo: sus valores son los del catálogo y no se editan acá.'],
    ['NOMBRE_DUPLICADO', 'Ya hay otro alimento validado con ese nombre. Elegí otro nombre.'],
    ['PROPIO_RANGO', 'Los valores no entran en un alimento propio (hasta 900 kcal; cada macro hasta 100 g y la suma hasta 105 g).'],
    ['PROPIO_DUPLICADO', 'Otro investigador acaba de crear un alimento con ese nombre. Usalo desde "Del catálogo".'],
    ['NOT_FOUND', 'El alimento pendiente no existe'],
    ['FORBIDDEN', 'Acceso denegado'],
    ['INVALID', 'Datos inválidos'],
  ])('error de la RPC %s se traduce y no revalida', async (codigo, mensaje) => {
    comoRol('investigador');
    sb.mockRpc('pendiente_editar_validado', { data: null, error: { message: codigo, details: null } });
    expect(await editarValidadoAction(FORM)).toEqual({ error: mensaje });
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });
});

describe('reabrirPendienteAction', () => {
  it.each(['investigador', 'administrador'])('%s: llama a pendiente_reabrir con el motivo', async (rol) => {
    comoRol(rol);
    sb.mockRpc('pendiente_reabrir', { data: { items_afectados: 3 }, error: null });
    expect(await reabrirPendienteAction({ id: 9, motivo: ' fue un error ' })).toEqual({ ok: true, itemsAfectados: 3 });
    expect(sb.rpcLlamadas()).toEqual([{ nombre: 'pendiente_reabrir', args: { p_id: 9, p_motivo: 'fue un error' } }]);
  });

  it('el motivo es opcional: sin motivo viaja null', async () => {
    comoRol('investigador');
    sb.mockRpc('pendiente_reabrir', { data: { items_afectados: 0 }, error: null });
    await reabrirPendienteAction({ id: 9 });
    expect(sb.rpcLlamadas()[0].args).toEqual({ p_id: 9, p_motivo: null });
  });

  it('revalida /validacion y /alimentacion', async () => {
    comoRol('investigador');
    sb.mockRpc('pendiente_reabrir', { data: { items_afectados: 1 }, error: null });
    await reabrirPendienteAction({ id: 9 });
    expect(revalidatePathMock).toHaveBeenCalledWith('/validacion');
    expect(revalidatePathMock).toHaveBeenCalledWith('/alimentacion');
  });

  it.each(['deportista_ucc', 'particular', null])('rol %s → Acceso denegado sin llamar a la RPC', async (rol) => {
    comoRol(rol);
    expect(await reabrirPendienteAction({ id: 9 })).toEqual({ error: 'Acceso denegado' });
    expect(sb.rpcLlamadas()).toHaveLength(0);
  });

  it('sin sesión → No autenticado', async () => {
    getUserMock.mockResolvedValue({ data: { user: null } });
    expect(await reabrirPendienteAction({ id: 9 })).toEqual({ error: 'No autenticado' });
    expect(sb.rpcLlamadas()).toHaveLength(0);
  });

  it.each([
    ['id inválido', { id: 0 }],
    ['motivo de más de 1000 caracteres', { id: 9, motivo: 'x'.repeat(1001) }],
  ])('%s no llama a la RPC', async (_caso, input) => {
    comoRol('investigador');
    expect('error' in (await reabrirPendienteAction(input))).toBe(true);
    expect(sb.rpcLlamadas()).toHaveLength(0);
  });

  it('ESTADO_INVALIDO (no estaba descartado) → mensaje de cambio de estado, sin revalidar', async () => {
    comoRol('investigador');
    sb.mockRpc('pendiente_reabrir', { data: null, error: { message: 'ESTADO_INVALIDO', details: null } });
    expect(await reabrirPendienteAction({ id: 9 })).toEqual({
      error: 'Este alimento cambió de estado (lo resolvió o reabrió otro investigador). Actualizá la lista.',
    });
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it('nunca borra ítems: solo llama a la RPC', async () => {
    comoRol('investigador');
    sb.mockRpc('pendiente_reabrir', { data: { items_afectados: 2 }, error: null });
    await reabrirPendienteAction({ id: 9 });
    expect(sb.tablasLlamadas()).not.toContain('items');
    expect(sb.filtrosLlamados().some((f) => f.metodo === 'delete')).toBe(false);
  });
});
