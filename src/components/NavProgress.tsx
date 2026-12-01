'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import Spinner from '@/components/ui/Spinner';

type Fase = 'quieto' | 'cargando' | 'terminando';

/** No se muestra nada si la navegación responde enseguida: evita el parpadeo en lo que ya es instantáneo. */
const RETRASO_BARRA_MS = 120;
/** Pasado este tiempo la espera ya es "larga": además de la barra aparece una ruedita. */
const RETRASO_RUEDITA_MS = 900;
/** Red de seguridad: si la ruta nunca cambia (error, mismo destino) se apaga sola. */
const MAXIMO_MS = 15000;

/** ¿El clic es una navegación interna que va a cambiar de página? */
function destinoInterno(e: MouseEvent): string | null {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const a = (e.target as Element | null)?.closest?.('a');
  if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return null;
  const url = new URL(a.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  const destino = url.pathname + url.search;
  if (destino === window.location.pathname + window.location.search) return null;
  // Un cambio de #hash no recarga nada.
  if (url.pathname === window.location.pathname && url.search === window.location.search) return null;
  return destino;
}

/**
 * Feedback de navegación para el App Router (que no expone eventos de router): una barra fina arriba y,
 * si la espera se alarga, una ruedita. Así un clic en un enlace que tarda nunca "parece no hacer nada".
 */
export default function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [fase, setFaseState] = useState<Fase>('quieto');
  const [ruedita, setRuedita] = useState(false);
  const timers = useRef<number[]>([]);
  const finTimer = useRef<number | undefined>(undefined);
  // La fase también va en un ref: el efecto de "la ruta cambió" necesita saber si la barra llegó a mostrarse.
  const faseRef = useRef<Fase>('quieto');
  const setFase = (f: Fase) => {
    faseRef.current = f;
    setFaseState(f);
  };

  const limpiar = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!destinoInterno(e)) return;
      limpiar();
      window.clearTimeout(finTimer.current);
      timers.current.push(
        window.setTimeout(() => setFase('cargando'), RETRASO_BARRA_MS),
        window.setTimeout(() => setRuedita(true), RETRASO_RUEDITA_MS),
        window.setTimeout(() => { setFase('quieto'); setRuedita(false); }, MAXIMO_MS),
      );
    };
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      limpiar();
      window.clearTimeout(finTimer.current);
    };
  }, []);

  // La ruta (o sus filtros) cambió: la navegación terminó.
  useEffect(() => {
    limpiar();
    setRuedita(false);
    if (faseRef.current !== 'cargando') {
      // Respondió antes de los 120 ms: la barra nunca se mostró, no hay nada que cerrar.
      setFase('quieto');
      return;
    }
    setFase('terminando');
    finTimer.current = window.setTimeout(() => setFase('quieto'), 260);
  }, [pathname, search]);

  if (fase === 'quieto') return null;

  return (
    <>
      <div
        aria-hidden="true"
        className={`nav-progress fixed inset-x-0 top-0 z-[100] h-[3px] origin-left ${fase === 'terminando' ? 'nav-progress-fin' : 'nav-progress-andando'}`}
      />
      {ruedita && (
        <div
          role="status"
          className="animate-fade-slide fixed right-4 top-4 z-[100] flex items-center gap-2 rounded-full bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-lg ring-1 ring-slate-900/10"
          style={{ top: 'calc(env(safe-area-inset-top) + 1rem)' }}
        >
          <Spinner size={14} className="text-blue-600" />
          Cargando…
        </div>
      )}
    </>
  );
}
