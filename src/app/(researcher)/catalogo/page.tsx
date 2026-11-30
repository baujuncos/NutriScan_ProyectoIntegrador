/**
 * /catalogo: consulta (solo lectura) del catálogo de alimentos que ven los deportistas: SARA2, ANMAT,
 * los que crearon ellos mismos y los propios del equipo. El guard de rol (investigador/administrador)
 * vive en `(researcher)/layout.tsx`; además, la RLS de cada tabla consultada deja leer sólo a esos roles
 * (la cola y los propios) o a cualquier usuario autenticado (el catálogo).
 */
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { PAGE_SIZE, buildQuery, consultarCatalogo, parseParams, type CatalogoResultado } from '@/lib/catalogoQuery';
import CatalogoClient from './CatalogoClient';

export const dynamic = 'force-dynamic';

export default async function CatalogoPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = parseParams(await searchParams);
  const supabase = await createClient();

  let resultado: CatalogoResultado;
  try {
    resultado = await consultarCatalogo(supabase, params);
  } catch (e) {
    console.error('[catalogo] no se pudo leer el catálogo', e);
    return <CatalogoClient rows={[]} total={0} conteos={{}} params={params} error />;
  }

  // Quedó en una página que ya no existe (ej. cambió el catálogo o se editó la URL): ir a la última válida.
  const ultimaPagina = Math.max(1, Math.ceil(resultado.total / PAGE_SIZE));
  if (params.page > ultimaPagina) redirect(`/catalogo${buildQuery(params, { page: ultimaPagina })}`);

  return <CatalogoClient rows={resultado.rows} total={resultado.total} conteos={resultado.conteos} params={params} />;
}
