/**
 * Pantalla de nueva contraseña (src/app/auth/reset-password/page.tsx).
 *
 * El cliente de navegador de @supabase/ssr usa PKCE: el enlace del mail vuelve con `?code=` y el
 * cliente lo canjea solo, pero en ese flujo NO dispara el evento PASSWORD_RECOVERY (dispara
 * SIGNED_IN / INITIAL_SESSION). La pantalla tiene que reconocer la sesión por cualquiera de esas
 * vías y no quedarse eternamente en "Verificando enlace…".
 *
 * Particiones:
 *  - sesión: llega por getSession / por PASSWORD_RECOVERY / por SIGNED_IN / no llega nunca (→ enlace inválido)
 *  - enlace: con `error_description` en el hash (vencido, ya usado) → inválido sin esperar
 *  - contraseña: débil / no coincide / válida
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const { replaceMock, refreshMock, getSessionMock, onAuthMock, updateUserMock } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
  refreshMock: vi.fn(),
  getSessionMock: vi.fn(),
  onAuthMock: vi.fn(),
  updateUserMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: replaceMock, refresh: refreshMock }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: getSessionMock, onAuthStateChange: onAuthMock, updateUser: updateUserMock },
  }),
}));

import ResetPasswordPage from '@/app/auth/reset-password/page';

let emitir: (evento: string, session: unknown) => void;
const unsubscribe = vi.fn();

beforeEach(() => {
  window.history.replaceState(null, '', '/auth/reset-password');
  getSessionMock.mockReset().mockResolvedValue({ data: { session: null } });
  updateUserMock.mockReset().mockResolvedValue({ error: null });
  replaceMock.mockReset();
  refreshMock.mockReset();
  unsubscribe.mockReset();
  onAuthMock.mockReset().mockImplementation((cb: typeof emitir) => {
    emitir = cb;
    return { data: { subscription: { unsubscribe } } };
  });
});
afterEach(() => vi.useRealTimers());

const SESION = { user: { id: 'u-1' } };

async function abrirConSesion() {
  getSessionMock.mockResolvedValue({ data: { session: SESION } });
  render(<ResetPasswordPage />);
  return screen.findByLabelText('Nueva contraseña');
}

describe('Reset password — reconocer el enlace', () => {
  it('con sesión ya canjeada (PKCE, sin evento PASSWORD_RECOVERY) muestra el formulario', async () => {
    expect(await abrirConSesion()).toBeInTheDocument();
  });

  it('muestra "Verificando" mientras no hay sesión y pasa al formulario con PASSWORD_RECOVERY', async () => {
    render(<ResetPasswordPage />);
    expect(screen.getByText(/Verificando enlace/)).toBeInTheDocument();
    act(() => emitir('PASSWORD_RECOVERY', SESION));
    expect(await screen.findByLabelText('Nueva contraseña')).toBeInTheDocument();
  });

  it('también acepta SIGNED_IN con sesión (es lo que emite el flujo PKCE)', async () => {
    render(<ResetPasswordPage />);
    act(() => emitir('SIGNED_IN', SESION));
    expect(await screen.findByLabelText('Nueva contraseña')).toBeInTheDocument();
  });

  it('un evento sin sesión (INITIAL_SESSION vacío) no habilita el formulario', async () => {
    render(<ResetPasswordPage />);
    act(() => emitir('INITIAL_SESSION', null));
    expect(screen.queryByLabelText('Nueva contraseña')).not.toBeInTheDocument();
  });

  it('si el enlace trae error en el hash (vencido/usado) lo dice enseguida y ofrece pedir otro', async () => {
    window.history.replaceState(null, '', '/auth/reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
    render(<ResetPasswordPage />);
    expect(await screen.findByRole('heading', { name: /enlace/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /pedir un enlace nuevo/i })).toHaveAttribute('href', '/login');
    expect(screen.queryByLabelText('Nueva contraseña')).not.toBeInTheDocument();
  });

  it('si la sesión nunca llega, no queda cargando para siempre: a los 8 s muestra enlace inválido', async () => {
    vi.useFakeTimers();
    render(<ResetPasswordPage />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8100);
    });
    expect(screen.getByRole('heading', { name: /enlace/i })).toBeInTheDocument();
  });

  it('al desmontar se desuscribe del listener de auth', async () => {
    const { unmount } = render(<ResetPasswordPage />);
    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });
});

describe('Reset password — nueva contraseña', () => {
  it('rechaza una contraseña débil con la misma política del registro y no llama a Supabase', async () => {
    const user = userEvent.setup();
    await abrirConSesion();
    await user.type(screen.getByLabelText('Nueva contraseña'), 'abc123');
    await user.type(screen.getByLabelText('Confirmar contraseña'), 'abc123');
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }));
    expect(await screen.findByText('Mínimo 8 caracteres')).toBeInTheDocument();
    expect(updateUserMock).not.toHaveBeenCalled();
  });

  it('rechaza contraseñas que no coinciden', async () => {
    const user = userEvent.setup();
    await abrirConSesion();
    await user.type(screen.getByLabelText('Nueva contraseña'), 'Abcdef12');
    await user.type(screen.getByLabelText('Confirmar contraseña'), 'Abcdef13');
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }));
    expect(await screen.findByText('Las contraseñas no coinciden.')).toBeInTheDocument();
    expect(updateUserMock).not.toHaveBeenCalled();
  });

  it('con una contraseña válida llama a updateUser y entra a la app', async () => {
    const user = userEvent.setup();
    await abrirConSesion();
    await user.type(screen.getByLabelText('Nueva contraseña'), 'Abcdef12');
    await user.type(screen.getByLabelText('Confirmar contraseña'), 'Abcdef12');
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }));
    await waitFor(() => expect(updateUserMock).toHaveBeenCalledWith({ password: 'Abcdef12' }));
    expect(await screen.findByText('Contraseña actualizada')).toBeInTheDocument();
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/'), { timeout: 3000 });
    expect(refreshMock).toHaveBeenCalled();
  });

  it('si Supabase devuelve error lo muestra y deja reintentar', async () => {
    updateUserMock.mockResolvedValue({ error: { message: 'New password should be different from the old password.' } });
    const user = userEvent.setup();
    await abrirConSesion();
    await user.type(screen.getByLabelText('Nueva contraseña'), 'Abcdef12');
    await user.type(screen.getByLabelText('Confirmar contraseña'), 'Abcdef12');
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }));
    expect(await screen.findByText(/debe ser distinta de la anterior/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar contraseña' })).toBeEnabled();
  });
});
