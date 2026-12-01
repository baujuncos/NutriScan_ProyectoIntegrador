import Spinner from '@/components/ui/Spinner';

export default function PerfilLoading() {
  return (
    <div className="app-bg min-h-dvh pb-24 lg:pb-0 lg:pl-64" aria-busy="true">
      <main className="mx-auto w-full max-w-3xl px-4 py-6 lg:px-8 lg:py-8">
        <div className="mb-6 flex items-center gap-3 text-sm text-slate-600" role="status">
          <Spinner size={18} className="text-blue-600" />
          <span>Cargando tu perfil…</span>
        </div>
        <div className="space-y-4 animate-pulse">
          <div className="h-24 rounded-2xl bg-slate-200" />
          <div className="h-56 rounded-2xl bg-slate-200" />
          <div className="h-40 rounded-2xl bg-slate-200" />
        </div>
      </main>
    </div>
  );
}
