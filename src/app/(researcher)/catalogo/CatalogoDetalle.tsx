'use client';

/** Detalle (solo lectura) de un alimento del catálogo, en un modal. */
import Link from 'next/link';
import Modal from '@/components/ui/Modal';
import { formatFechaCorta } from '@/lib/date';
import { buildQuery as buildValidacionQuery, parseParams as parseValidacionParams } from '@/lib/validacionQuery';
import type { CatalogoItem } from '@/lib/catalogoQuery';
import CatalogoBadges, { formatValor } from './CatalogoBadges';

const VIA_LABEL: Record<NonNullable<CatalogoItem['via']>, string> = {
  ia: 'Foto con IA',
  manual: 'Carga manual',
  chat: 'Chat con IA',
};

const FUENTE_DATO_LABEL: Record<string, string> = {
  etiqueta_producto: 'Etiqueta del producto',
  tabla_composicion: 'Tabla de composición',
  calculo_propio: 'Cálculo propio',
  estimacion_ia_revisada: 'Estimación de IA revisada',
  otra: 'Otra',
};

/** Link a la cola de Validación con la búsqueda por nombre puesta (la cola no se abre por id), sin filtrar por estado. */
export function hrefValidacion(nombre: string): string {
  return `/validacion${buildValidacionQuery(parseValidacionParams({}), { estado: 'todos', q: nombre })}`;
}

function Valor({ etiqueta, valor, unidad }: { etiqueta: string; valor: number | null; unidad?: string }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5 text-center">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">{etiqueta}</p>
      <p className="mt-0.5 text-lg font-semibold text-slate-900">
        {formatValor(valor)}
        {valor !== null && unidad && <span className="ml-0.5 text-xs font-normal text-slate-600">{unidad}</span>}
      </p>
    </div>
  );
}

function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 py-2 sm:grid-cols-[9rem_1fr] sm:gap-3">
      <dt className="text-xs font-medium text-slate-600">{etiqueta}</dt>
      <dd className="min-w-0 break-words text-sm text-slate-800">{children}</dd>
    </div>
  );
}

export default function CatalogoDetalle({ item, onClose }: { item: CatalogoItem | null; onClose: () => void }) {
  if (!item) return null;
  const creado = [item.creadoPor, item.creadoAt ? formatFechaCorta(item.creadoAt) : null].filter(Boolean).join(' · ');

  return (
    <Modal
      open
      onClose={onClose}
      title={item.nombre}
      footer={
        item.buscarEnValidacion ? (
          <Link
            href={hrefValidacion(item.buscarEnValidacion)}
            className="inline-flex items-center justify-center rounded-lg border border-blue-700 px-3 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
          >
            Ver en Validación
          </Link>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <CatalogoBadges item={item} />

        <section aria-label="Valores por 100 g">
          <p className="mb-2 text-xs font-medium text-slate-600">
            Por 100 g{item.macrosEstimados ? ' · estimados por la IA, todavía sin validar' : ''}
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Valor etiqueta="Energía" valor={item.kcal} unidad="kcal" />
            <Valor etiqueta="Proteínas" valor={item.proteinas} unidad="g" />
            <Valor etiqueta="Carbohidratos" valor={item.carbs} unidad="g" />
            <Valor etiqueta="Grasas" valor={item.grasas} unidad="g" />
          </div>
        </section>

        <dl className="divide-y divide-slate-100 border-t border-slate-100">
          {item.marca && <Dato etiqueta="Marca">{item.marca}</Dato>}
          {item.denominacion && <Dato etiqueta="Denominación">{item.denominacion}</Dato>}
          {item.categoria && <Dato etiqueta="Categoría">{item.categoria}</Dato>}
          {item.nombreOriginal && <Dato etiqueta="Registrado como">{item.nombreOriginal}</Dato>}
          {item.via && <Dato etiqueta="Cómo se cargó">{VIA_LABEL[item.via]}</Dato>}
          {(item.origen === 'usuario' || item.origen === 'propio') && (
            <Dato etiqueta="Creado por">{creado || 'Sin datos'}</Dato>
          )}
          {item.ocurrencias !== null && (
            <Dato etiqueta="Registros">
              {item.ocurrencias} {item.ocurrencias === 1 ? 'vez' : 'veces'}
              {item.usuariosDistintos ? ` · ${item.usuariosDistintos} ${item.usuariosDistintos === 1 ? 'usuario' : 'usuarios'}` : ''}
            </Dato>
          )}
          {item.idAlimentoVinculado !== null && <Dato etiqueta="Vinculado al catálogo">Alimento n.º {item.idAlimentoVinculado}</Dato>}
          {item.fuenteDato && <Dato etiqueta="Fuente del dato">{FUENTE_DATO_LABEL[item.fuenteDato] ?? item.fuenteDato}</Dato>}
          {item.justificacion && <Dato etiqueta="Justificación">{item.justificacion}</Dato>}
          {item.observaciones && <Dato etiqueta="Observaciones">{item.observaciones}</Dato>}
        </dl>
      </div>
    </Modal>
  );
}
