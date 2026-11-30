/**
 * Opción B (cliente) — un resultado "Sin validar" lleva la marca, y al elegirlo NO se arma un ítem de
 * catálogo (no tiene fila en `alimentos`): abre la carga manual con su nombre, que lo anota en la misma
 * entrada de la cola.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AlimentacionClient from '@/app/alimentacion/AlimentacionClient';
import type { AlimentoOption } from '@/app/alimentacion/actions';
import { searchAlimentosAction, getAlimentosRecientesAction } from '@/app/alimentacion/actions';

vi.mock('@/lib/date', () => ({ todayAR: () => '2026-09-21', daysAgoAR: () => '2026-09-14' }));
vi.mock('@/app/alimentacion/actions', () => ({
  searchAlimentosAction: vi.fn().mockResolvedValue([]),
  getAlimentosRecientesAction: vi.fn().mockResolvedValue([]),
  addItemAction: vi.fn(),
  addManualItemAction: vi.fn(),
  deleteItemAction: vi.fn(),
  updateItemAction: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('@/app/alimentacion/AIRecognitionModal', () => ({ default: () => null }));
vi.mock('@/app/alimentacion/ChatFoodModal', () => ({ default: () => null }));
vi.mock('@/app/alimentacion/BarcodeScannerModal', () => ({ default: () => null }));

const SARA2: AlimentoOption = { id_alimento: 42, nombre: 'Tarta de verdura', categoria: null, fuente: 'SARA2', marca: null, denominacion: null };
const PROPIO: AlimentoOption = {
  id_alimento: -77, nombre: 'Tarta de la abuela', categoria: null, fuente: 'PENDIENTE', marca: null, denominacion: null, pendiente: true,
};

const porNombre = (nombre: string) => (_: string, el: Element | null) => el?.textContent === nombre;

function mount() {
  const user = userEvent.setup();
  render(<AlimentacionClient ingesta={null} tipoIngesta="almuerzo" fecha="2026-09-21" hideNutrition={false} />);
  return { user };
}

async function buscarTarta(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByRole('textbox'), 'tarta');
  await screen.findByText(porNombre(PROPIO.nombre), {}, { timeout: 1500 });
}

describe('Buscador — alimentos propios sin validar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAlimentosRecientesAction).mockResolvedValue([]);
    vi.mocked(searchAlimentosAction).mockResolvedValue([SARA2, PROPIO]);
  });

  it('muestra el badge "Sin validar" (y no "PENDIENTE") junto al aviso de que lo cargó el usuario', async () => {
    const { user } = mount();
    await buscarTarta(user);
    const filas = screen.getAllByRole('option');
    expect(filas).toHaveLength(2);
    expect(filas[1]).toHaveTextContent('Sin validar');
    expect(filas[1]).toHaveTextContent('Lo cargaste vos · pendiente de validación');
    expect(filas[1]).not.toHaveTextContent('PENDIENTE');
    expect(filas[0]).not.toHaveTextContent('Sin validar');
  });

  it('el chip "Todas" cuenta ambos; el filtro SARA2 deja afuera al propio', async () => {
    const { user } = mount();
    await buscarTarta(user);
    expect(screen.getByRole('button', { name: 'Todas (2)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'SARA2 (1)' }));
    expect(screen.getAllByRole('option')).toHaveLength(1);
  });

  it('elegirlo abre la carga manual con su nombre y NO selecciona un alimento de catálogo', async () => {
    const { user } = mount();
    await buscarTarta(user);
    await user.click(screen.getAllByRole('option')[1]);

    expect(await screen.findByText('Cargar alimento manualmente')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Ej: Tarta casera de verduras')).toHaveValue('Tarta de la abuela');
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
  });

  it('elegir uno de catálogo sigue seleccionándolo (sin abrir la carga manual)', async () => {
    const { user } = mount();
    await buscarTarta(user);
    await user.click(screen.getAllByRole('option')[0]);
    expect(screen.queryByText('Cargar alimento manualmente')).not.toBeInTheDocument();
  });
});
