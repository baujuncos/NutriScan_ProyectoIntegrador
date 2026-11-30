'use client';

/**
 * Catálogo de alimentos (panel de investigadores, solo lectura). Filtros por querystring
 * (<form method="get">-style, ver `useFiltrosServidor`) y paginación del lado del servidor, igual que
 * Validación. Escritorio ancho: tabla; el resto: tarjetas. El detalle se abre en un modal.
 */
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Button from '@/components/ui/Button';
import { CARD_CLASS } from '@/components/researcher/Card';
import EmptyState from '@/components/researcher/EmptyState';
import FilterBar, { type FilterField } from '@/components/researcher/FilterBar';
import PageHeader from '@/components/researcher/PageHeader';
import { useFiltrosServidor } from '@/components/researcher/useFiltrosServidor';
import { formatFechaCorta } from '@/lib/date';
import { PAGE_SIZE, buildQuery, parseParams, type CatalogoItem, type CatalogoParams, type CatalogoResultado, type OrigenFiltro } from '@/lib/catalogoQuery';
import CatalogoBadges, { ORIGEN_LABEL, formatValor } from './CatalogoBadges';
import CatalogoDetalle from './CatalogoDetalle';

interface Props {
  rows: CatalogoItem[];
  total: number;
  conteos: CatalogoResultado['conteos'];
  params: CatalogoParams;
  /** No se pudo leer el catálogo. */
  error?: boolean;
}

const ORIGEN_OPCIONES: Array<{ value: OrigenFiltro; label: string }> = [
  { value: 'todos', label: 'Todos' },
  { value: 'sara2', label: 'SARA2' },
  { value: 'anmat', label: 'ANMAT' },
  { value: 'usuarios', label: 'Creados por usuarios' },
  { value: 'propios', label: 'Propios' },
];

/** Cómo se llama el conjunto en frases como "No hay alimentos …". */
const ORIGEN_FRASE: Record<OrigenFiltro, string> = {
  todos: '',
  sara2: ' de SARA2',
  anmat: ' de ANMAT',
  usuarios: ' creados por usuarios',
  propios: ' propios',
};

const GRID = 'xl:grid xl:grid-cols-[minmax(0,2.4fr)_minmax(0,1.6fr)_4rem_4rem_4rem_4rem_auto] xl:items-center xl:gap-4';

const miles = (n: number) => n.toLocaleString('es-AR');

/**
 * Un valor por 100 g: en pantallas chicas con su etiqueta, en la tabla la etiqueta va en el encabezado.
 * El asterisco de "estimado por la IA" va una sola vez por fila (en las kcal) para no cargar la lectura.
 */
function Macro({ etiqueta, valor, estimado }: { etiqueta: string; valor: number | null; estimado: boolean }) {
  return (
    <span className="text-sm text-slate-700 xl:text-right">
      <span className="text-slate-600 xl:hidden">{etiqueta} </span>
      {formatValor(valor)}
      {estimado && valor !== null && <span title="Estimado por la IA, sin validar"> *</span>}
    </span>
  );
}

export default function CatalogoClient({ rows, total, conteos, params, error = false }: Props) {
  const router = useRouter();
  const [abierto, setAbierto] = useState<string | null>(null);
  const totalPaginas = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (page: number) => `/catalogo${buildQuery(params, { page })}`;

  const defaults = parseParams({});
  const { pending, onChange, onClear } = useFiltrosServidor({ path: '/catalogo', params, defaults, build: buildQuery });
  const campos: FilterField[] = [
    {
      type: 'select',
      id: 'origen',
      label: 'Origen',
      value: params.origen,
      width: 'lg',
      options: ORIGEN_OPCIONES,
    },
    ...(params.origen === 'usuarios'
      ? ([
          {
            type: 'select',
            id: 'estado',
            label: 'Estado',
            value: params.estado,
            width: 'md',
            options: [
              { value: 'todos', label: 'Todos' },
              { value: 'validado', label: 'Validados' },
              { value: 'sin_validar', label: 'Sin validar' },
            ],
          },
        ] satisfies FilterField[])
      : []),
    { type: 'search', id: 'q', label: 'Buscar por nombre, marca o denominación', value: params.q, placeholder: 'Ej: milanesa, Arcor' },
  ];
  const canClear = params.origen !== defaults.origen || params.estado !== defaults.estado || params.q !== '';
  const item = abierto ? (rows.find((r) => r.clave === abierto) ?? null) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Catálogo de alimentos"
        subtitle={`Los alimentos que ven los deportistas: SARA2, ANMAT y los que crearon ellos mismos, más los propios del equipo. Es solo de consulta. ${
          error ? '' : `${miles(total)} ${total === 1 ? 'alimento' : 'alimentos'}.`
        }`.trim()}
        helpId="catalogo"
      />

      <FilterBar fields={campos} onChange={onChange} onClear={onClear} canClear={canClear} busy={pending} />

      {params.origen === 'todos' && !error && (
        <p className="text-xs text-slate-600" aria-label="Alimentos por origen">
          {(['propio', 'usuario', 'sara2', 'anmat'] as const).map((o, i) => (
            <span key={o}>
              {i > 0 && ' · '}
              {o === 'usuario' ? 'Creados por usuarios' : ORIGEN_LABEL[o]} {miles(conteos[o] ?? 0)}
            </span>
          ))}
        </p>
      )}

      <div className={`${CARD_CLASS} overflow-hidden transition-opacity ${pending ? 'opacity-60' : ''}`} aria-busy={pending}>
        <div
          aria-hidden="true"
          className={`hidden border-b border-slate-100 bg-slate-50/60 px-5 py-3 text-xs font-medium uppercase tracking-wide text-slate-600 ${GRID}`}
        >
          <span>Alimento</span>
          <span>Origen</span>
          <span className="text-right">kcal</span>
          <span className="text-right">Prot.</span>
          <span className="text-right">Carb.</span>
          <span className="text-right">Grasas</span>
          <span />
        </div>

        {error ? (
          <div role="alert">
            <EmptyState
              title="No pudimos cargar el catálogo."
              description="Probá de nuevo en unos segundos."
              action={
                <Button type="button" variant="outline" size="sm" onClick={() => router.refresh()}>
                  Reintentar
                </Button>
              }
            />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title={
              params.q
                ? `No hay alimentos${ORIGEN_FRASE[params.origen]} que coincidan con “${params.q}”.`
                : `No hay alimentos${ORIGEN_FRASE[params.origen]}${params.estado === 'validado' ? ' validados' : params.estado === 'sin_validar' ? ' sin validar' : ''}.`
            }
            action={
              canClear ? (
                <button type="button" onClick={onClear} className="text-sm font-medium text-blue-700 hover:underline">
                  Limpiar filtros
                </button>
              ) : undefined
            }
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => {
              const detalle = [r.marca, r.denominacion].filter(Boolean).join(' · ');
              return (
                <li key={r.clave} aria-label={r.nombre} className={`flex flex-col gap-2 px-5 py-4 ${GRID}`}>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">{r.nombre}</p>
                    {detalle && <p className="truncate text-xs text-slate-600">{detalle}</p>}
                    {r.categoria && <p className="truncate text-xs text-slate-500">{r.categoria}</p>}
                  </div>
                  <div className="min-w-0">
                    <CatalogoBadges item={r} />
                    {(r.origen === 'usuario' || r.origen === 'propio') && (r.creadoPor || r.creadoAt) && (
                      <p className="mt-1 truncate text-xs text-slate-600">
                        Creado por {r.creadoPor ?? 'sin datos'}
                        {r.creadoAt ? ` · ${formatFechaCorta(r.creadoAt)}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 xl:contents">
                    <Macro etiqueta="kcal" valor={r.kcal} estimado={r.macrosEstimados} />
                    <Macro etiqueta="Prot." valor={r.proteinas} estimado={false} />
                    <Macro etiqueta="Carb." valor={r.carbs} estimado={false} />
                    <Macro etiqueta="Grasas" valor={r.grasas} estimado={false} />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Ver detalle de ${r.nombre}`}
                    className="self-start"
                    onClick={() => setAbierto(r.clave)}
                  >
                    Detalle
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {rows.some((r) => r.macrosEstimados) && (
        <p className="text-xs text-slate-600">* Valores por 100 g estimados por la IA, todavía sin validar.</p>
      )}

      {totalPaginas > 1 && (
        <nav aria-label="Paginación" className="flex items-center justify-between text-sm">
          {params.page > 1 ? (
            <Link href={href(params.page - 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 hover:bg-slate-50">
              Anterior
            </Link>
          ) : (
            <span />
          )}
          <span className="text-slate-600">
            Página {params.page} de {totalPaginas}
          </span>
          {params.page < totalPaginas ? (
            <Link href={href(params.page + 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 hover:bg-slate-50">
              Siguiente
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}

      <CatalogoDetalle item={item} onClose={() => setAbierto(null)} />
    </div>
  );
}
