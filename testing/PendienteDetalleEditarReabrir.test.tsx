/**
 * Editar un alimento validado y reabrir uno descartado desde el detalle de /validacion:
 * "Editar" solo en validados (con valores propios), "Reabrir" solo en descartados, formulario
 * precargado, confirmación (con el aviso de los alimentos armados con este) y errores.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/app/(researcher)/validacion/actions', () => ({
  getPendienteDetalleAction: vi.fn(),
  buscarAlimentosPropiosAction: vi.fn(),
  verificarAlimentoPropioAction: vi.fn(),
  validarComoPropioAction: vi.fn(),
  retirarAlimentoPropioAction: vi.fn(),
  modificarPendienteAction: vi.fn(),
  validarPendienteAction: vi.fn(),
  descartarPendienteAction: vi.fn(),
  editarValidadoAction: vi.fn(),
  reabrirPendienteAction: vi.fn(),
}));
vi.mock('@/app/alimentacion/actions', () => ({ searchAlimentosAction: vi.fn() }));

import PendienteDetalle from '@/app/(researcher)/validacion/PendienteDetalle';
import {
  editarValidadoAction,
  getPendienteDetalleAction,
  reabrirPendienteAction,
  type PendienteDetalleResultado,
  type PropioInfo,
} from '@/app/(researcher)/validacion/actions';
import { OCURRENCIA, PENDIENTE } from './fixtures/validacion';

const VALIDADO = {
  estado: 'validado' as const,
  nombre_final: 'Flan casero',
  categoria_final: 'postres',
  final_kcal_100g: 160,
  final_proteinas_100g: 4,
  final_grasas_100g: 6,
  final_carbs_100g: 22,
  observaciones: 'revisado',
  resuelto_at: '2026-10-07T12:00:00Z',
};
const DESCARTADO = { estado: 'descartado' as const, resuelto_at: '2026-10-07T12:00:00Z' };
const PROPIO: PropioInfo = { id: 9, estado: 'activo', fuenteDato: 'etiqueta_producto', justificacion: 'Etiqueta del envase.', motivoRetiro: null };

const detalle = (over: Partial<typeof PENDIENTE> = {}, propio: PropioInfo | null = null): PendienteDetalleResultado => ({
  ok: true,
  pendiente: { ...PENDIENTE, ...over },
  ocurrencias: [OCURRENCIA],
  totalOcurrencias: 2,
  propio,
});

async function abrir(over: Partial<typeof PENDIENTE> = {}, propio: PropioInfo | null = null) {
  vi.mocked(getPendienteDetalleAction).mockResolvedValue(detalle(over, propio));
  const onClose = vi.fn();
  const onResuelto = vi.fn();
  const onGuardado = vi.fn();
  const user = userEvent.setup();
  render(<PendienteDetalle idPendiente={5} onClose={onClose} onResuelto={onResuelto} onGuardado={onGuardado} />);
  await screen.findByLabelText('Nombre');
  return { user, onClose, onResuelto, onGuardado };
}

const boton = (nombre: string) => screen.getByRole('button', { name: nombre });
const sinBoton = (nombre: string) => expect(screen.queryByRole('button', { name: nombre })).not.toBeInTheDocument();

beforeEach(() => {
  vi.mocked(getPendienteDetalleAction).mockReset();
  vi.mocked(editarValidadoAction)
    .mockReset()
    .mockResolvedValue({ ok: true, itemsAfectados: 4, composicionesConIngrediente: 0, propioActualizado: false });
  vi.mocked(reabrirPendienteAction).mockReset().mockResolvedValue({ ok: true, itemsAfectados: 2 });
});

describe('PendienteDetalle — visibilidad de Editar y Reabrir', () => {
  it('Editar aparece solo en un alimento validado (y no hay Reabrir)', async () => {
    await abrir(VALIDADO);
    expect(boton('Editar')).toBeEnabled();
    sinBoton('Reabrir');
    sinBoton('Validar');
    sinBoton('Descartar');
  });

  it('Reabrir aparece solo en un alimento descartado (y no hay Editar)', async () => {
    await abrir(DESCARTADO);
    expect(boton('Reabrir')).toBeEnabled();
    sinBoton('Editar');
  });

  it('un alimento pendiente no muestra ni Editar ni Reabrir', async () => {
    await abrir();
    sinBoton('Editar');
    sinBoton('Reabrir');
    expect(boton('Validar')).toBeInTheDocument();
  });

  it('un validado vinculado a un alimento del catálogo no se edita: lo explica y no muestra Editar', async () => {
    await abrir({ ...VALIDADO, id_alimento_vinculado: 31 });
    sinBoton('Editar');
    expect(screen.getByRole('note')).toHaveTextContent('Se validó vinculado a un alimento del catálogo');
  });

  it('sigue siendo solo lectura hasta apretar Editar', async () => {
    await abrir(VALIDADO);
    expect(screen.getByLabelText('Nombre')).toBeDisabled();
    expect(screen.getByText(/Solo lectura/)).toBeInTheDocument();
  });
});

describe('PendienteDetalle — editar un validado', () => {
  it('abre el formulario precargado con los valores actuales (nombre, categoría, observaciones, 4 valores)', async () => {
    const { user } = await abrir(VALIDADO);
    await user.click(boton('Editar'));

    expect(screen.getByLabelText('Nombre')).toBeEnabled();
    expect(screen.getByLabelText('Nombre')).toHaveValue('Flan casero');
    expect(screen.getByLabelText('Energía en kcal por 100 g')).toHaveValue(160);
    expect(screen.getByLabelText('Proteínas en gramos por 100 g')).toHaveValue(4);
    expect(screen.getByLabelText('Grasas en gramos por 100 g')).toHaveValue(6);
    expect(screen.getByLabelText('Carbohidratos en gramos por 100 g')).toHaveValue(22);
    expect(screen.getByText(/Estás editando un alimento/)).toBeInTheDocument();
    // sin métodos de carga ni la opción de crear un propio: solo se editan los valores
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.queryByText('Agregar este alimento al catálogo propio')).not.toBeInTheDocument();
    sinBoton('Editar');
    expect(boton('Guardar cambios')).toBeDisabled(); // sin cambios todavía
    expect(screen.getByText('Todavía no cambiaste nada')).toBeInTheDocument();
  });

  it('categoría y observaciones precargadas en "Más datos"', async () => {
    const { user } = await abrir(VALIDADO);
    await user.click(boton('Editar'));
    await user.click(screen.getByRole('button', { name: /Más datos/ }));
    expect(screen.getByLabelText('Categoría')).toHaveValue('postres');
    expect(screen.getByLabelText('Observaciones')).toHaveValue('revisado');
  });

  it('pide confirmación (con el aviso de los alimentos armados con este) antes de guardar', async () => {
    const { user } = await abrir(VALIDADO);
    await user.click(boton('Editar'));
    const kcal = screen.getByLabelText('Energía en kcal por 100 g');
    await user.clear(kcal);
    await user.type(kcal, '175');
    await user.click(boton('Guardar cambios'));

    const dialogo = screen.getByRole('alertdialog', { name: 'Confirmar edición' });
    expect(dialogo).toHaveTextContent('todos los ítems del diario que usaron este alimento');
    expect(dialogo).toHaveTextContent('también de días anteriores');
    expect(dialogo).toHaveTextContent('Los alimentos propios armados con este como ingrediente conservan los valores anteriores');
    expect(editarValidadoAction).not.toHaveBeenCalled();

    await user.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(editarValidadoAction).not.toHaveBeenCalled();
  });

  it('al confirmar llama a la acción con los valores nuevos, avisa, refresca el listado y vuelve a solo lectura', async () => {
    vi.mocked(editarValidadoAction).mockResolvedValue({ ok: true, itemsAfectados: 4, composicionesConIngrediente: 2, propioActualizado: true });
    const { user, onGuardado, onResuelto } = await abrir(VALIDADO, PROPIO);
    await user.click(boton('Editar'));
    const kcal = screen.getByLabelText('Energía en kcal por 100 g');
    await user.clear(kcal);
    await user.type(kcal, '175');
    await user.clear(screen.getByLabelText('Nombre'));
    await user.type(screen.getByLabelText('Nombre'), 'Flan de la casa');
    // el servidor devuelve lo guardado al releer el detalle
    vi.mocked(getPendienteDetalleAction).mockResolvedValue(detalle({ ...VALIDADO, nombre_final: 'Flan de la casa', final_kcal_100g: 175 }, PROPIO));

    await user.click(boton('Guardar cambios'));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Confirmar' }));

    expect(editarValidadoAction).toHaveBeenCalledWith({
      id: 5, nombre: 'Flan de la casa', categoria: 'postres', observaciones: 'revisado',
      kcal: 175, proteinas: 4, grasas: 6, carbs: 22,
    });
    const aviso = await screen.findByRole('status', { name: '' });
    expect(aviso).toHaveTextContent('Se actualizaron 4 ítems del diario y el alimento propio');
    expect(aviso).toHaveTextContent('Los alimentos propios armados con este como ingrediente conservan los valores anteriores (2 lo usan como ingrediente)');
    expect(onGuardado).toHaveBeenCalledTimes(1);
    expect(onResuelto).not.toHaveBeenCalled();
    expect(await screen.findByLabelText('Nombre')).toBeDisabled();
    expect(screen.getByLabelText('Nombre')).toHaveValue('Flan de la casa');
    expect(boton('Editar')).toBeInTheDocument();
  });

  it('sin composiciones afectadas el aviso no cuenta ninguna', async () => {
    const { user } = await abrir(VALIDADO);
    await user.click(boton('Editar'));
    const kcal = screen.getByLabelText('Energía en kcal por 100 g');
    await user.clear(kcal);
    await user.type(kcal, '170');
    await user.click(boton('Guardar cambios'));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Confirmar' }));
    const aviso = await screen.findByRole('status', { name: '' });
    expect(aviso).toHaveTextContent('conservan los valores anteriores.');
    expect(aviso).not.toHaveTextContent('lo usa');
  });

  it('no deja guardar con un valor vacío y lo explica', async () => {
    const { user } = await abrir(VALIDADO);
    await user.click(boton('Editar'));
    await user.clear(screen.getByLabelText('Grasas en gramos por 100 g'));
    expect(boton('Guardar cambios')).toBeDisabled();
    expect(screen.getByText('Completá los 4 valores')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Nombre'));
    expect(screen.getByText('Poné un nombre al alimento')).toBeInTheDocument();
    expect(boton('Guardar cambios')).toBeDisabled();
  });

  it('si el servidor rechaza la edición muestra el error y se queda editando', async () => {
    vi.mocked(editarValidadoAction).mockResolvedValue({ error: 'Ya hay otro alimento validado con ese nombre. Elegí otro nombre.' });
    const { user, onGuardado } = await abrir(VALIDADO);
    await user.click(boton('Editar'));
    const kcal = screen.getByLabelText('Energía en kcal por 100 g');
    await user.clear(kcal);
    await user.type(kcal, '170');
    await user.click(boton('Guardar cambios'));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Confirmar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Ya hay otro alimento validado con ese nombre');
    expect(onGuardado).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Nombre')).toBeEnabled();
    expect(boton('Guardar cambios')).toBeInTheDocument();
  });

  it('Cancelar descarta los cambios y vuelve a solo lectura con los valores guardados', async () => {
    const { user } = await abrir(VALIDADO);
    await user.click(boton('Editar'));
    await user.clear(screen.getByLabelText('Nombre'));
    await user.type(screen.getByLabelText('Nombre'), 'Otra cosa');
    await user.click(boton('Cancelar'));

    expect(editarValidadoAction).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Nombre')).toBeDisabled();
    expect(screen.getByLabelText('Nombre')).toHaveValue('Flan casero');
    expect(boton('Editar')).toBeInTheDocument();
  });
});

describe('PendienteDetalle — reabrir un descartado', () => {
  it('pide confirmación con un motivo opcional antes de reabrir', async () => {
    const { user } = await abrir(DESCARTADO);
    await user.click(boton('Reabrir'));

    const dialogo = screen.getByRole('alertdialog', { name: 'Confirmar reapertura' });
    expect(dialogo).toHaveTextContent('vuelve a Pendientes');
    expect(within(dialogo).getByLabelText('Motivo (opcional)')).toBeInTheDocument();
    expect(reabrirPendienteAction).not.toHaveBeenCalled();

    await user.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(reabrirPendienteAction).not.toHaveBeenCalled();
  });

  it('confirmar llama a la acción con el motivo, cierra y refresca el listado', async () => {
    const { user, onResuelto } = await abrir(DESCARTADO);
    await user.click(boton('Reabrir'));
    await user.type(screen.getByLabelText('Motivo (opcional)'), 'Era comida, lo descarté sin querer');
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Confirmar' }));

    expect(reabrirPendienteAction).toHaveBeenCalledWith({ id: 5, motivo: 'Era comida, lo descarté sin querer' });
    expect(onResuelto).toHaveBeenCalledTimes(1);
  });

  it('sin motivo manda null', async () => {
    const { user } = await abrir(DESCARTADO);
    await user.click(boton('Reabrir'));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Confirmar' }));
    expect(reabrirPendienteAction).toHaveBeenCalledWith({ id: 5, motivo: null });
  });

  it('si el servidor rechaza la reapertura muestra el error y no cierra', async () => {
    vi.mocked(reabrirPendienteAction).mockResolvedValue({
      error: 'Este alimento cambió de estado (lo resolvió o reabrió otro investigador). Actualizá la lista.',
    });
    const { user, onResuelto } = await abrir(DESCARTADO);
    await user.click(boton('Reabrir'));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Confirmar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('cambió de estado');
    expect(onResuelto).not.toHaveBeenCalled();
  });
});
