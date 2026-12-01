'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { strongPasswordSchema } from '@/lib/password';
import Input from '@/components/ui/Input';
import PasswordRules from '@/components/ui/PasswordRules';
import AnimatedError from '@/components/ui/AnimatedError';

type Estado = 'verificando' | 'listo' | 'invalido' | 'hecho';

/** Cuánto se espera a que el cliente canjee el enlace antes de darlo por inválido. */
const ESPERA_ENLACE_MS = 8000;
const REDIRECCION_MS = 1800;

// Supabase devuelve los errores del enlace en el hash (#error=…) o, según el flujo, en el query.
function enlaceConError(): boolean {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const query = new URLSearchParams(window.location.search);
  return Boolean(hash.get('error') || hash.get('error_code') || query.get('error') || query.get('error_code'));
}

function traducirError(mensaje: string): string {
  if (/different from the old password/i.test(mensaje)) return 'La nueva contraseña debe ser distinta de la anterior.';
  if (/session|expired|not authenticated/i.test(mensaje)) return 'El enlace venció. Pedí uno nuevo desde "¿Olvidaste tu contraseña?".';
  return 'No pudimos guardar la contraseña. Probá de nuevo en unos segundos.';
}

function Tarjeta({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh flex items-center justify-center bg-slate-50 px-4 py-10">
      <div className="animate-fade-slide w-full max-w-sm rounded-2xl bg-white p-8 shadow-xl shadow-slate-900/5 ring-1 ring-slate-900/5">
        {children}
      </div>
    </main>
  );
}

function IconoEstado({ tono, children }: { tono: 'ok' | 'error'; children: React.ReactNode }) {
  const color = tono === 'ok' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700';
  return (
    <div className={`mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full ${color}`} aria-hidden="true">
      <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        {children}
      </svg>
    </div>
  );
}

export default function ResetPasswordPage() {
  const router = useRouter();
  const [estado, setEstado] = useState<Estado>('verificando');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [errorPassword, setErrorPassword] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (enlaceConError()) {
      // Se difiere para no setear estado de forma síncrona dentro del efecto.
      const t = window.setTimeout(() => setEstado('invalido'), 0);
      return () => window.clearTimeout(t);
    }

    const supabase = createClient();
    let activo = true;
    const habilitar = () => activo && setEstado((e) => (e === 'verificando' ? 'listo' : e));

    // Con PKCE el cliente canjea el `?code=` al inicializar y emite SIGNED_IN / INITIAL_SESSION (no
    // PASSWORD_RECOVERY): se acepta cualquier evento que traiga sesión, y además se consulta getSession().
    const { data: { subscription } } = supabase.auth.onAuthStateChange((evento, session) => {
      if (session && (evento === 'PASSWORD_RECOVERY' || evento === 'SIGNED_IN' || evento === 'INITIAL_SESSION')) habilitar();
    });
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) habilitar();
    });
    const vencimiento = window.setTimeout(() => {
      if (activo) setEstado((e) => (e === 'verificando' ? 'invalido' : e));
    }, ESPERA_ENLACE_MS);

    return () => {
      activo = false;
      window.clearTimeout(vencimiento);
      subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    setErrorPassword('');

    const fuerte = strongPasswordSchema.safeParse(password);
    if (!fuerte.success) {
      setErrorPassword(fuerte.error.issues[0].message);
      return;
    }
    if (password !== confirm) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    setLoading(true);
    const { error: updateError } = await createClient().auth.updateUser({ password });
    setLoading(false);
    if (updateError) {
      setError(traducirError(updateError.message));
      return;
    }
    setEstado('hecho');
    // Tras cambiar la contraseña la sesión de recuperación queda abierta: se entra directo a la app.
    window.setTimeout(() => {
      router.replace('/');
      router.refresh();
    }, REDIRECCION_MS);
  };

  if (estado === 'hecho') {
    return (
      <Tarjeta>
        <div className="text-center" role="status">
          <IconoEstado tono="ok">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
          </IconoEstado>
          <h1 className="mb-2 text-xl font-bold text-slate-900">Contraseña actualizada</h1>
          <p className="text-sm text-slate-600">Entrando a tu cuenta…</p>
        </div>
      </Tarjeta>
    );
  }

  if (estado === 'invalido') {
    return (
      <Tarjeta>
        <div className="text-center">
          <IconoEstado tono="error">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m0 3.75h.008M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
          </IconoEstado>
          <h1 className="mb-2 text-xl font-bold text-slate-900">El enlace no es válido</h1>
          <p className="mb-6 text-sm text-slate-600">
            Venció, ya se usó o se abrió en otro navegador. Pedí uno nuevo desde el mismo dispositivo en el que usás NutriScan.
          </p>
          <Link href="/login" className="btn-brand inline-flex w-full items-center justify-center rounded-xl px-4 py-3 text-sm font-semibold text-white">
            Pedir un enlace nuevo
          </Link>
        </div>
      </Tarjeta>
    );
  }

  if (estado === 'verificando') {
    return (
      <Tarjeta>
        <p role="status" className="text-center text-sm text-slate-600">
          Verificando enlace…
        </p>
      </Tarjeta>
    );
  }

  return (
    <Tarjeta>
      <h1 className="mb-1 text-2xl font-bold text-slate-900">Nueva contraseña</h1>
      <p className="mb-6 text-sm text-slate-600">Ingresá tu nueva contraseña para NutriScan.</p>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <Input
            id="nueva-password"
            name="new-password"
            label="Nueva contraseña"
            type="password"
            autoComplete="new-password"
            placeholder="Mínimo 8 caracteres…"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={errorPassword}
          />
          <PasswordRules value={password} className="mt-2" />
        </div>
        <Input
          id="confirmar-password"
          name="confirm-password"
          label="Confirmar contraseña"
          type="password"
          autoComplete="new-password"
          placeholder="Repetí la contraseña…"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />

        <AnimatedError message={error} className="mb-0" />

        <button
          type="submit"
          disabled={loading}
          className="btn-brand w-full rounded-xl px-4 py-3.5 text-sm font-semibold text-white"
        >
          {loading ? 'Guardando…' : 'Guardar contraseña'}
        </button>
      </form>
    </Tarjeta>
  );
}
