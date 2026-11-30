/**
 * Pantalla /catalogo (panel de investigadores): listado, filtros por origen y búsqueda, paginación,
 * estados vacío y de error, y detalle en modal con el link a Validación.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const replaceMock = vi.hoisted(() => vi.fn());
const refreshMock = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: refreshMock, push: vi.fn(), replace: replaceMock }) }));

import CatalogoClient from '@/app/(researcher)/catalogo/CatalogoClient';
import { parseParams, type CatalogoItem } from '@/lib/catalogoQuery';

const BASE: CatalogoItem = {
  clave: 'alimento-1',
  origen: 'sara2',
  estado: null,
  nombre: 'Arroz blanco',
  marca: null,
  denominacion: null,
  categoria: 'Cereales',
  kcal: 130,
  proteinas: 2.7,
  carbs: 28,
  grasas: 0.3,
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
};

const ANMAT: CatalogoItem = {
  ...BASE,
  clave: 'alimento-2',
  origen: 'anmat',
  nombre: 'Galletitas de agua',
  marca: 'Arcor',
  denominacion: 'Galletitas tipo agua',
  kcal: 420,
};

const SIN_VALIDAR: CatalogoItem = {
  ...BASE,
  clave: 'pendiente-7',
  origen: 'usuario',
  estado: 'sin_validar',
  nombre: 'Flan casero',
  categoria: 'postre',
  kcal: 150,
  macrosEstimados: true,
  creadoPor: 'Ana Lopez',
  creadoAt: '2026-10-05T12:00:00Z',
  via: 'ia',
  ocurrencias: 3,
  usuariosDistintos: 2,
  buscarEnValidacion: 'Flan casero',
};

const VALIDADO: CatalogoItem = {
  ...SIN_VALIDAR,
  clave: 'pendiente-8',
  estado: 'validado',
  nombre: 'Budín de pan',
  nombreOriginal: 'Budín',
  macrosEstimados: false,
  idAlimentoVinculado: 12,
  buscarEnValidacion: 'Budín',
};

const PROPIO: CatalogoItem = {
  ...BASE,
  clave: 'propio-3',
  origen: 'propio',
  nombre: 'Barrita casera',
  categoria: null,
  creadoPor: 'Lucía Gómez',
  creadoAt: '2026-09-01T10:00:00Z',
  fuenteDato: 'calculo_propio',
  justificacion: 'Receta del equipo',
  buscarEnValidacion: null,
};

const TODOS = [PROPIO, SIN_VALIDAR, VALIDADO, BASE, ANMAT];
const CONTEOS = { propio: 1, usuario: 2, sara2: 930, anmat: 38000 };

function renderCliente(over: Partial<React.ComponentProps<typeof CatalogoClient>> = {}) {
  return render(<CatalogoClient rows={TODOS} total={38933} conteos={CONTEOS} params={parseParams({})} {...over} />);
}

describe('CatalogoClient — listado', () => {
  it('muestra nombre, marca/denominación, categoría, origen y valores por 100 g de cada alimento', () => {
    renderCliente();
    const anmat = screen.getByRole('listitem', { name: 'Galletitas de agua' });
    expect(within(anmat).getByText('Arcor · Galletitas tipo agua')).toBeInTheDocument();
    expect(within(anmat).getByText('ANMAT')).toBeInTheDocument();
    expect(within(anmat).getByText('420')).toBeInTheDocument();

    const sara = screen.getByRole('listitem', { name: 'Arroz blanco' });
    expect(within(sara).getByText('SARA2')).toBeInTheDocument();
    expect(within(sara).getByText('Cereales')).toBeInTheDocument();
    expect(within(sara).getByText('2,7')).toBeInTheDocument(); // coma decimal es-AR
    expect(within(sara).getByText('0,3')).toBeInTheDocument();
    expect(within(sara).queryByText(/Validado|Sin validar/)).not.toBeInTheDocument();
  });

  it('los creados por usuarios llevan badge de estado y "Creado por" con la fecha; los sin validar marcan valores estimados', () => {
    renderCliente();
    const sin = screen.getByRole('listitem', { name: 'Flan casero' });
    expect(within(sin).getByText('Creado por usuario')).toBeInTheDocument();
    expect(within(sin).getByText('Sin validar')).toBeInTheDocument();
    expect(within(sin).getByText(/Creado por Ana Lopez · 5\/10\/2026/)).toBeInTheDocument();
    expect(within(sin).getByTitle('Estimado por la IA, sin validar')).toBeInTheDocument();
    expect(screen.getByText(/Valores por 100 g estimados por la IA/)).toBeInTheDocument();

    const val = screen.getByRole('listitem', { name: 'Budín de pan' });
    expect(within(val).getByText('Validado')).toBeInTheDocument();
    expect(within(val).queryByTitle('Estimado por la IA, sin validar')).not.toBeInTheDocument();

    const propio = screen.getByRole('listitem', { name: 'Barrita casera' });
    expect(within(propio).getByText('Propio')).toBeInTheDocument();
    expect(within(propio).getByText(/Creado por Lucía Gómez · 1\/9\/2026/)).toBeInTheDocument();
  });

  it('un valor faltante se muestra como "—"', () => {
    renderCliente({ rows: [{ ...BASE, kcal: null, grasas: null }], total: 1 });
    expect(within(screen.getByRole('listitem')).getAllByText('—')).toHaveLength(2);
  });

  it('en "Todos" muestra cuántos hay en cada origen; en un origen puntual, no', () => {
    const { unmount } = renderCliente();
    expect(screen.getByLabelText('Alimentos por origen')).toHaveTextContent('Propio 1 · Creados por usuarios 2 · SARA2 930 · ANMAT 38.000');
    expect(screen.getByText(/38\.933 alimentos\./)).toBeInTheDocument();
    unmount();
    renderCliente({ params: parseParams({ origen: 'anmat' }), conteos: { anmat: 38000 }, total: 38000 });
    expect(screen.queryByLabelText('Alimentos por origen')).not.toBeInTheDocument();
  });

  it('tiene encabezado estándar con el botón de ayuda', () => {
    renderCliente();
    expect(screen.getByRole('heading', { level: 1, name: 'Catálogo de alimentos' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ayuda sobre esta pantalla' })).toBeInTheDocument();
  });
});

describe('CatalogoClient — estados vacío y de error', () => {
  beforeEach(() => replaceMock.mockClear());

  it('sin filas ni filtros: mensaje vacío sin "Limpiar filtros"', () => {
    renderCliente({ rows: [], total: 0, conteos: { propio: 0, usuario: 0, sara2: 0, anmat: 0 } });
    expect(screen.getByText('No hay alimentos.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Limpiar filtros' })).not.toBeInTheDocument();
  });

  it('con búsqueda y origen: lo dice y ofrece limpiar los filtros', async () => {
    renderCliente({ rows: [], total: 0, params: parseParams({ origen: 'sara2', q: 'zzz' }) });
    expect(screen.getByText('No hay alimentos de SARA2 que coincidan con “zzz”.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    expect(replaceMock).toHaveBeenCalledWith('/catalogo', { scroll: false });
  });

  it('creados por usuarios sin validar y sin resultados', () => {
    renderCliente({ rows: [], total: 0, params: parseParams({ origen: 'usuarios', estado: 'sin_validar' }) });
    expect(screen.getByText('No hay alimentos creados por usuarios sin validar.')).toBeInTheDocument();
  });

  it('error de lectura: alerta con "Reintentar" que vuelve a pedir la página; no muestra la lista ni el total', async () => {
    refreshMock.mockClear();
    renderCliente({ rows: [], total: 0, error: true });
    const alerta = screen.getByRole('alert');
    expect(within(alerta).getByText('No pudimos cargar el catálogo.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByText(/0 alimentos/)).not.toBeInTheDocument();
    await userEvent.click(within(alerta).getByRole('button', { name: 'Reintentar' }));
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });
});

describe('CatalogoClient — filtros (misma barra que Validación)', () => {
  beforeEach(() => replaceMock.mockClear());
  afterEach(() => vi.useRealTimers());

  it('origen y búsqueda vienen precargados desde la querystring', () => {
    renderCliente({ params: parseParams({ origen: 'anmat', q: 'arcor' }) });
    const barra = screen.getByRole('search', { name: 'Filtros' });
    expect(screen.getByLabelText('Origen')).toHaveValue('anmat');
    expect(screen.getByLabelText('Buscar por nombre, marca o denominación')).toHaveValue('arcor');
    expect(barra).toContainElement(screen.getByLabelText('Origen'));
  });

  it.each([
    ['sara2', '/catalogo?origen=sara2'],
    ['anmat', '/catalogo?origen=anmat'],
    ['usuarios', '/catalogo?origen=usuarios'],
    ['propios', '/catalogo?origen=propios'],
    ['todos', '/catalogo'],
  ])('elegir el origen %s reescribe la URL', (origen, url) => {
    renderCliente({ params: parseParams({ origen: origen === 'todos' ? 'sara2' : undefined }) });
    fireEvent.change(screen.getByLabelText('Origen'), { target: { value: origen } });
    expect(replaceMock).toHaveBeenCalledWith(url, { scroll: false });
  });

  it('cambiar de origen vuelve a la página 1 y conserva la búsqueda', () => {
    renderCliente({ params: parseParams({ q: 'flan', page: '3' }) });
    fireEvent.change(screen.getByLabelText('Origen'), { target: { value: 'usuarios' } });
    expect(replaceMock).toHaveBeenCalledWith('/catalogo?origen=usuarios&q=flan', { scroll: false });
  });

  it('el filtro de estado aparece sólo con "Creados por usuarios"', () => {
    const { unmount } = renderCliente();
    expect(screen.queryByLabelText('Estado')).not.toBeInTheDocument();
    unmount();
    renderCliente({ params: parseParams({ origen: 'usuarios', estado: 'validado' }) });
    expect(screen.getByLabelText('Estado')).toHaveValue('validado');
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'sin_validar' } });
    expect(replaceMock).toHaveBeenCalledWith('/catalogo?origen=usuarios&estado=sin_validar', { scroll: false });
  });

  it('al salir de "usuarios" se descarta el estado de la URL', () => {
    renderCliente({ params: parseParams({ origen: 'usuarios', estado: 'validado' }) });
    fireEvent.change(screen.getByLabelText('Origen'), { target: { value: 'sara2' } });
    expect(replaceMock).toHaveBeenCalledWith('/catalogo?origen=sara2', { scroll: false });
  });

  it('la búsqueda espera ~300 ms antes de tocar la URL', () => {
    vi.useFakeTimers();
    renderCliente();
    const campo = screen.getByLabelText('Buscar por nombre, marca o denominación');
    fireEvent.change(campo, { target: { value: 'fl' } });
    fireEvent.change(campo, { target: { value: 'flan' } });
    act(() => void vi.advanceTimersByTime(299));
    expect(replaceMock).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(replaceMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenCalledWith('/catalogo?q=flan', { scroll: false });
  });

  it('"Limpiar" sólo aparece con filtros distintos de los de por defecto y vuelve a ellos', async () => {
    const { unmount } = renderCliente();
    expect(screen.queryByRole('button', { name: 'Limpiar' })).not.toBeInTheDocument();
    unmount();
    renderCliente({ params: parseParams({ origen: 'propios', q: 'barra' }) });
    await userEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
    expect(replaceMock).toHaveBeenCalledWith('/catalogo', { scroll: false });
  });
});

describe('CatalogoClient — paginación', () => {
  it('con una sola página no hay navegación', () => {
    renderCliente({ total: 5 });
    expect(screen.queryByRole('navigation', { name: 'Paginación' })).not.toBeInTheDocument();
  });

  it('primera página: "Siguiente" conserva los filtros; no hay "Anterior"', () => {
    renderCliente({ total: 45, params: parseParams({ origen: 'sara2', q: 'arroz' }) });
    const nav = screen.getByRole('navigation', { name: 'Paginación' });
    expect(within(nav).getByText('Página 1 de 3')).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Siguiente' })).toHaveAttribute('href', '/catalogo?origen=sara2&q=arroz&page=2');
    expect(within(nav).queryByRole('link', { name: 'Anterior' })).not.toBeInTheDocument();
  });

  it('página del medio: Anterior y Siguiente; última: sólo Anterior (página 1 sin ?page)', () => {
    const { unmount } = renderCliente({ total: 45, params: parseParams({ page: '2' }) });
    const nav = screen.getByRole('navigation', { name: 'Paginación' });
    expect(within(nav).getByRole('link', { name: 'Anterior' })).toHaveAttribute('href', '/catalogo');
    expect(within(nav).getByRole('link', { name: 'Siguiente' })).toHaveAttribute('href', '/catalogo?page=3');
    unmount();
    renderCliente({ total: 45, params: parseParams({ page: '3' }) });
    const nav3 = screen.getByRole('navigation', { name: 'Paginación' });
    expect(within(nav3).queryByRole('link', { name: 'Siguiente' })).not.toBeInTheDocument();
    expect(within(nav3).getByText('Página 3 de 3')).toBeInTheDocument();
  });
});

describe('CatalogoClient — detalle', () => {
  it('abre el modal con todos los valores y se cierra con "Cerrar"', async () => {
    renderCliente();
    await userEvent.click(screen.getByRole('button', { name: 'Ver detalle de Galletitas de agua' }));
    const dialogo = screen.getByRole('dialog', { name: 'Galletitas de agua' });
    expect(within(dialogo).getByText('Marca')).toBeInTheDocument();
    expect(within(dialogo).getByText('Arcor')).toBeInTheDocument();
    expect(within(dialogo).getByText('Galletitas tipo agua', { selector: 'dd' })).toBeInTheDocument();
    const valores = within(dialogo).getByRole('region', { name: 'Valores por 100 g' });
    expect(valores).toHaveTextContent('Energía420kcal');
    expect(valores).toHaveTextContent('Proteínas2,7g');
    expect(valores).toHaveTextContent('Carbohidratos28g');
    expect(valores).toHaveTextContent('Grasas0,3g');
    // SARA2/ANMAT no son entradas de la cola: sin link a Validación.
    expect(within(dialogo).queryByRole('link', { name: 'Ver en Validación' })).not.toBeInTheDocument();
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('un creado por usuario sin validar: avisa que los valores son estimados y linkea a Validación', async () => {
    renderCliente();
    await userEvent.click(screen.getByRole('button', { name: 'Ver detalle de Flan casero' }));
    const dialogo = screen.getByRole('dialog', { name: 'Flan casero' });
    expect(within(dialogo).getByText(/estimados por la IA, todavía sin validar/)).toBeInTheDocument();
    expect(within(dialogo).getByText('Foto con IA')).toBeInTheDocument();
    expect(within(dialogo).getByText('Ana Lopez · 5/10/2026')).toBeInTheDocument();
    expect(within(dialogo).getByText('3 veces · 2 usuarios')).toBeInTheDocument();
    expect(within(dialogo).getByRole('link', { name: 'Ver en Validación' })).toHaveAttribute('href', '/validacion?estado=todos&q=Flan+casero');
  });

  it('un validado: muestra el nombre con el que se registró, el vínculo al catálogo y linkea con el nombre original', async () => {
    renderCliente();
    await userEvent.click(screen.getByRole('button', { name: 'Ver detalle de Budín de pan' }));
    const dialogo = screen.getByRole('dialog', { name: 'Budín de pan' });
    expect(within(dialogo).getByText('Budín', { selector: 'dd' })).toBeInTheDocument();
    expect(within(dialogo).getByText('Alimento n.º 12')).toBeInTheDocument();
    expect(within(dialogo).queryByText(/todavía sin validar/)).not.toBeInTheDocument();
    expect(within(dialogo).getByRole('link', { name: 'Ver en Validación' })).toHaveAttribute('href', '/validacion?estado=todos&q=Bud%C3%ADn');
  });

  it('un propio: fuente del dato, justificación y quién lo creó; sin link si no salió de la cola', async () => {
    renderCliente();
    await userEvent.click(screen.getByRole('button', { name: 'Ver detalle de Barrita casera' }));
    const dialogo = screen.getByRole('dialog', { name: 'Barrita casera' });
    expect(within(dialogo).getByText('Cálculo propio')).toBeInTheDocument();
    expect(within(dialogo).getByText('Receta del equipo')).toBeInTheDocument();
    expect(within(dialogo).getByText('Lucía Gómez · 1/9/2026')).toBeInTheDocument();
    expect(within(dialogo).queryByRole('link', { name: 'Ver en Validación' })).not.toBeInTheDocument();
  });
});
