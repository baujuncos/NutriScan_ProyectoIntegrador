/**
 * Caché en memoria (por pestaña) de las búsquedas de alimentos. Cada búsqueda es una invocación de
 * server action: si el usuario borra una letra, vuelve a escribir lo mismo o abre el buscador de nuevo,
 * la respuesta sale de acá en el acto, sin invocación y sin espera.
 *
 * Los resultados dependen del usuario (rol → macros ocultos, alimentos propios), por eso:
 *  - dura poco (TTL corto, se acuerda de lo reciente nada más);
 *  - se vacía al cerrar/iniciar sesión (`limpiarCacheBusqueda`) para no mezclar usuarios en la misma pestaña.
 */
const TTL_MS = 2 * 60_000;
const MAX_ENTRADAS = 50;

interface Entrada<T> {
  guardadoEn: number;
  valor: T;
}

const memoria = new Map<string, Entrada<unknown>>();

export function claveBusqueda(...partes: Array<string | number | boolean>): string {
  return partes.map((p) => String(p).trim().toLowerCase()).join('|');
}

export function leerCacheBusqueda<T>(clave: string, ahora: number = Date.now()): T | undefined {
  const e = memoria.get(clave);
  if (!e) return undefined;
  if (ahora - e.guardadoEn > TTL_MS) {
    memoria.delete(clave);
    return undefined;
  }
  return e.valor as T;
}

export function guardarCacheBusqueda<T>(clave: string, valor: T, ahora: number = Date.now()): void {
  memoria.delete(clave); // reinsertar la deja como la más nueva
  memoria.set(clave, { guardadoEn: ahora, valor });
  while (memoria.size > MAX_ENTRADAS) {
    const masVieja = memoria.keys().next().value;
    if (masVieja === undefined) break;
    memoria.delete(masVieja);
  }
}

export function limpiarCacheBusqueda(): void {
  memoria.clear();
}
