/**
 * Barra lateral del panel de investigadores: la entrada "Catálogo" (/catalogo), justo después de "Validación".
 */
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { pathnameMock } = vi.hoisted(() => ({ pathnameMock: vi.fn(() => '/catalogo') }));

vi.mock('next/navigation', () => ({ usePathname: pathnameMock, useRouter: () => ({ push: vi.fn() }) }));
// Piezas del pie de la barra lateral que no interesan acá (usan el cliente de Supabase del navegador).
vi.mock('@/components/auth/LogoutButton', () => ({ default: () => null }));
vi.mock('@/components/ui/DeleteAccountAction', () => ({ default: () => null }));

import Sidebar from '@/components/researcher/Sidebar';

// La barra se renderiza dos veces (escritorio y drawer móvil): se toma la del escritorio.
function navegacion() {
  render(<Sidebar nombre="Ana" apellido="Lopez" open={false} onClose={() => {}} />);
  const [navEscritorio] = screen.getAllByRole('navigation', { hidden: true });
  return navEscritorio;
}

const entrada = () => within(navegacion()).getByRole('link', { name: 'Catálogo', hidden: true });

beforeEach(() => pathnameMock.mockReturnValue('/catalogo'));

describe('Sidebar — entrada Catálogo', () => {
  it('existe y apunta a /catalogo', () => {
    expect(entrada()).toHaveAttribute('href', '/catalogo');
  });

  it('va justo después de Validación', () => {
    const etiquetas = within(navegacion())
      .getAllByRole('link', { hidden: true })
      .map((a) => a.textContent);
    expect(etiquetas.indexOf('Catálogo')).toBe(etiquetas.indexOf('Validación') + 1);
  });

  it.each(['/catalogo', '/catalogo/algo', '/catalogo/x/y'])('está marcada como activa en %s', (ruta) => {
    pathnameMock.mockReturnValue(ruta);
    expect(entrada()).toHaveAttribute('aria-current', 'page');
  });

  it.each(['/dashboard', '/validacion', '/catalogoX'])('no está activa en %s', (ruta) => {
    pathnameMock.mockReturnValue(ruta);
    expect(entrada()).not.toHaveAttribute('aria-current');
  });

  it('con /catalogo activo, Validación no lo está', () => {
    const nav = navegacion();
    expect(within(nav).getByRole('link', { name: 'Validación', hidden: true })).not.toHaveAttribute('aria-current');
  });
});
