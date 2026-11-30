/** Esqueleto mientras se carga /catalogo (entrada desde la barra lateral); los cambios de filtro usan el indicador de la barra. */
export default function CatalogoLoading() {
  return (
    <div className="animate-pulse space-y-6" role="status" aria-label="Cargando el catálogo">
      <div className="space-y-2">
        <div className="h-8 w-64 rounded bg-slate-200" />
        <div className="h-4 w-96 max-w-full rounded bg-slate-200" />
      </div>
      <div className="h-20 rounded-2xl bg-slate-200" />
      <div className="space-y-px overflow-hidden rounded-2xl bg-slate-200">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-16 bg-slate-100" />
        ))}
      </div>
    </div>
  );
}
