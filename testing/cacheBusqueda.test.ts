/**
 * Caché de búsquedas de alimentos (src/lib/cacheBusqueda.ts): evita invocaciones repetidas de la
 * server action cuando el usuario repite una búsqueda reciente.
 * Particiones: vacía / acierto / vencida (TTL 2 min, límite 120 000 ms) / desalojo (máx. 50) / limpieza al cambiar de sesión.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { claveBusqueda, guardarCacheBusqueda, leerCacheBusqueda, limpiarCacheBusqueda } from '@/lib/cacheBusqueda';

beforeEach(() => limpiarCacheBusqueda());

describe('cacheBusqueda', () => {
  it('claveBusqueda ignora mayúsculas y espacios de los extremos', () => {
    expect(claveBusqueda(' Pollo ', 'almuerzo', true)).toBe(claveBusqueda('pollo', 'ALMUERZO', true));
  });

  it('claveBusqueda distingue campos y tipo de ingesta (no mezcla resultados de otra búsqueda)', () => {
    expect(claveBusqueda('pan', 'desayuno', true)).not.toBe(claveBusqueda('pan', 'suplemento', true));
    expect(claveBusqueda('pan', 'desayuno', true)).not.toBe(claveBusqueda('pan', 'desayuno', false));
  });

  it('sin entrada devuelve undefined', () => {
    expect(leerCacheBusqueda('nada')).toBeUndefined();
  });

  it('devuelve lo guardado mientras no venció', () => {
    guardarCacheBusqueda('k', [1, 2], 1000);
    expect(leerCacheBusqueda('k', 1000 + 120_000)).toEqual([1, 2]);
  });

  it('vence pasados 120 000 ms y se borra', () => {
    guardarCacheBusqueda('k', [1], 1000);
    expect(leerCacheBusqueda('k', 1000 + 120_001)).toBeUndefined();
    expect(leerCacheBusqueda('k', 1000)).toBeUndefined();
  });

  it('desaloja la más vieja al pasar de 50 entradas', () => {
    for (let i = 0; i < 51; i++) guardarCacheBusqueda(`k${i}`, i, 1000);
    expect(leerCacheBusqueda('k0', 1000)).toBeUndefined();
    expect(leerCacheBusqueda('k1', 1000)).toBe(1);
    expect(leerCacheBusqueda('k50', 1000)).toBe(50);
  });

  it('limpiarCacheBusqueda vacía todo (cierre/inicio de sesión)', () => {
    guardarCacheBusqueda('k', 1);
    limpiarCacheBusqueda();
    expect(leerCacheBusqueda('k')).toBeUndefined();
  });
});
