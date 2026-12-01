/**
 * Feedback de carga: que un clic que tarda nunca "parezca no hacer nada".
 *  - SubmitButton: se deshabilita y muestra la ruedita mientras la server action corre (evita el doble envío).
 *  - NavProgress: barra al navegar (tras 120 ms) y ruedita si la espera pasa de 900 ms.
 * Particiones de NavProgress: navegación interna / mismo destino / enlace externo / clic con modificador /
 * target="_blank" / la ruta cambia (termina) / nunca cambia (red de seguridad a los 15 s).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

let pathname = '/home';
let search = '';
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(search),
}));

import SubmitButton from '@/components/ui/SubmitButton';
import Spinner from '@/components/ui/Spinner';
import NavProgress from '@/components/NavProgress';

describe('Spinner', () => {
  it('es decorativo por defecto y expone texto a lectores de pantalla si se le da label', () => {
    const { container, rerender } = render(<Spinner />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByText('Guardando')).not.toBeInTheDocument();
    rerender(<Spinner label="Guardando" />);
    expect(screen.getByText('Guardando')).toHaveClass('sr-only');
  });
});

describe('SubmitButton', () => {
  it('mientras la acción corre queda deshabilitado, ocupado y muestra la ruedita; un segundo clic no reenvía', async () => {
    let terminar!: () => void;
    const accion = vi.fn(() => new Promise<void>((r) => { terminar = r; }));
    const user = userEvent.setup();
    const { container } = render(
      <form action={accion}>
        <SubmitButton>Agregar</SubmitButton>
      </form>,
    );
    const boton = screen.getByRole('button', { name: 'Agregar' });
    expect(container.querySelector('svg')).toBeNull();

    await user.click(boton);
    expect(boton).toBeDisabled();
    expect(boton).toHaveAttribute('aria-busy', 'true');
    expect(container.querySelector('svg.animate-spin')).not.toBeNull();

    await user.click(boton);
    expect(accion).toHaveBeenCalledTimes(1);

    await act(async () => terminar());
    expect(boton).toBeEnabled();
    expect(boton).toHaveAttribute('aria-busy', 'false');
  });

  it('con pendingChildren reemplaza el contenido mientras espera', async () => {
    let terminar!: () => void;
    const user = userEvent.setup();
    render(
      <form action={() => new Promise<void>((r) => { terminar = r; })}>
        <SubmitButton aria-label="Eliminar" pendingChildren={<span>borrando</span>}>
          <span>icono</span>
        </SubmitButton>
      </form>,
    );
    await user.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(screen.getByText('borrando')).toBeInTheDocument();
    expect(screen.queryByText('icono')).not.toBeInTheDocument();
    await act(async () => terminar());
    expect(screen.getByText('icono')).toBeInTheDocument();
  });

  it('respeta disabled propio aunque no haya envío en curso', () => {
    render(
      <form>
        <SubmitButton disabled>Agregar</SubmitButton>
      </form>,
    );
    expect(screen.getByRole('button', { name: 'Agregar' })).toBeDisabled();
  });
});

describe('NavProgress', () => {
  const barra = () => document.querySelector('.nav-progress');
  const clic = (el: Element, init: MouseEventInit = {}) =>
    act(() => {
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }));
    });
  const avanzar = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  function enlace(href: string, extra: Record<string, string> = {}) {
    const a = document.createElement('a');
    a.href = href;
    Object.entries(extra).forEach(([k, v]) => a.setAttribute(k, v));
    a.textContent = 'ir';
    document.body.appendChild(a);
    return a;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    pathname = '/home';
    search = '';
    window.history.replaceState(null, '', '/home');
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.querySelectorAll('a').forEach((a) => a.remove());
  });

  it('no muestra nada si no se navega', () => {
    render(<NavProgress />);
    expect(barra()).toBeNull();
  });

  it('un clic en un enlace interno muestra la barra recién a los 120 ms (lo instantáneo no parpadea)', () => {
    render(<NavProgress />);
    clic(enlace('/alimentacion'));
    avanzar(100);
    expect(barra()).toBeNull();
    avanzar(30);
    expect(barra()).not.toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('si la espera pasa de 900 ms aparece además la ruedita "Cargando…"', () => {
    render(<NavProgress />);
    clic(enlace('/alimentacion'));
    avanzar(950);
    expect(screen.getByRole('status')).toHaveTextContent('Cargando…');
  });

  it('cuando cambia la ruta termina: la barra se completa y desaparece', () => {
    const { rerender } = render(<NavProgress />);
    clic(enlace('/alimentacion'));
    avanzar(1000);
    expect(barra()).not.toBeNull();
    pathname = '/alimentacion';
    rerender(<NavProgress />);
    expect(barra()).toHaveClass('nav-progress-fin');
    expect(screen.queryByRole('status')).toBeNull();
    avanzar(300);
    expect(barra()).toBeNull();
  });

  it('cambiar solo los filtros (query) también cuenta como navegación terminada', () => {
    const { rerender } = render(<NavProgress />);
    clic(enlace('/home?tipo=cena'));
    avanzar(200);
    expect(barra()).not.toBeNull();
    search = 'tipo=cena';
    rerender(<NavProgress />);
    expect(barra()).toHaveClass('nav-progress-fin');
  });

  it.each([
    ['mismo destino', () => enlace('/home'), {}],
    ['enlace externo', () => enlace('https://otro-sitio.com/x'), {}],
    ['target _blank', () => enlace('/perfil', { target: '_blank' }), {}],
    ['descarga', () => enlace('/perfil', { download: '' }), {}],
    ['ctrl+clic', () => enlace('/perfil'), { ctrlKey: true }],
    ['cmd+clic', () => enlace('/perfil'), { metaKey: true }],
    ['clic derecho/medio', () => enlace('/perfil'), { button: 1 }],
  ])('no se activa con %s', (_n, crear, init) => {
    render(<NavProgress />);
    clic(crear(), init as MouseEventInit);
    avanzar(2000);
    expect(barra()).toBeNull();
  });

  it('red de seguridad: si la ruta nunca cambia se apaga sola a los 15 s', () => {
    render(<NavProgress />);
    clic(enlace('/alimentacion'));
    avanzar(1000);
    expect(barra()).not.toBeNull();
    avanzar(15000);
    expect(barra()).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
