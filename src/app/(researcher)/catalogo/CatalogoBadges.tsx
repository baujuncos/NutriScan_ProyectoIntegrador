import StatusBadge, { type BadgeTone } from '@/components/researcher/StatusBadge';
import type { CatalogoItem, OrigenFila } from '@/lib/catalogoQuery';

export const ORIGEN_LABEL: Record<OrigenFila, string> = {
  sara2: 'SARA2',
  anmat: 'ANMAT',
  usuario: 'Creado por usuario',
  propio: 'Propio',
};

const ORIGEN_TONE: Record<OrigenFila, BadgeTone> = { sara2: 'blue', anmat: 'violet', usuario: 'slate', propio: 'slate' };

/** Origen del alimento y, para los creados por usuarios, si ya lo validó el equipo. */
export default function CatalogoBadges({ item }: { item: Pick<CatalogoItem, 'origen' | 'estado'> }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <StatusBadge tone={ORIGEN_TONE[item.origen]}>{ORIGEN_LABEL[item.origen]}</StatusBadge>
      {item.estado === 'validado' && <StatusBadge tone="emerald">Validado</StatusBadge>}
      {item.estado === 'sin_validar' && <StatusBadge tone="amber">Sin validar</StatusBadge>}
    </span>
  );
}

/** Valor por 100 g con coma decimal (es-AR) y un decimal como máximo; "—" si no hay dato. */
export function formatValor(n: number | null): string {
  return n === null ? '—' : n.toLocaleString('es-AR', { maximumFractionDigits: 1 });
}
