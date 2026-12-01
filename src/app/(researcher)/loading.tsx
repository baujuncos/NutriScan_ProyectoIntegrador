import Spinner from '@/components/ui/Spinner';

/**
 * Estado de carga del panel de investigación: se muestra DENTRO del shell (el menú queda en pantalla)
 * mientras llega la página nueva, así un clic en el menú responde en el acto.
 */
export default function ResearcherLoading() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="flex items-center gap-3 text-sm text-slate-600" role="status">
        <Spinner size={18} className="text-blue-600" />
        <span>Cargando…</span>
      </div>
      <div className="h-8 w-64 animate-pulse rounded-lg bg-slate-200" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-28 animate-pulse rounded-2xl bg-slate-200" />
        ))}
      </div>
      <div className="h-72 animate-pulse rounded-2xl bg-slate-200" />
    </div>
  );
}
