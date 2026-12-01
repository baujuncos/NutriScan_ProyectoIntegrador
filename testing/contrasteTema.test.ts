/**
 * Contraste (WCAG 2.1) de la paleta: ningún texto puede quedar ilegible.
 * jsdom no evalúa CSS, así que se leen los tokens reales de globals.css y se calculan las relaciones:
 *  - texto normal ≥ 4,5:1 · texto grande o gráficos ≥ 3:1.
 * Además se prohíben en el código los grises claros como color de TEXTO (text-gray-300/400, placeholder-gray-400),
 * que daban 1,4 a 2,6:1.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/app/globals.css', 'utf8');
const token = (nombre: string): string => {
  const m = css.match(new RegExp(`--${nombre}: *(#[0-9a-fA-F]{6});`));
  if (!m) throw new Error(`falta --${nombre} en globals.css`);
  return m[1];
};

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lum = (hex: string) => {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const BLANCO = '#ffffff';
const SLATE_100 = '#f1f5f9'; // peor caso habitual de fondo (chips, filas)

describe('contraste de la paleta (tokens de globals.css)', () => {
  it('el degradé de los botones lleva texto blanco ≥ 4,5:1 en todo su recorrido', () => {
    const paradas = css.match(/--brand-gradient:\s*linear-gradient\(([^)]*)\)/)![1].match(/#[0-9a-fA-F]{6}/g)!;
    expect(paradas.length).toBeGreaterThanOrEqual(2);
    for (const p of paradas) expect(ratio(BLANCO, p), p).toBeGreaterThanOrEqual(4.5);
  });

  it('azul y verde de texto sobre blanco y sobre gris claro', () => {
    for (const [nombre, minimo] of [['color-blue-600', 4.5], ['color-blue-700', 4.5], ['color-green-600', 4.5], ['color-green-700', 4.5], ['color-emerald-600', 4.5]] as const) {
      const c = token(nombre);
      expect(ratio(c, BLANCO), nombre).toBeGreaterThanOrEqual(minimo);
      expect(ratio(c, SLATE_100), `${nombre} sobre slate-100`).toBeGreaterThanOrEqual(minimo - 0.3);
    }
  });

  it('los grises de texto (gray-500 y más oscuros) leen bien sobre blanco y sobre slate-100', () => {
    for (const n of ['color-gray-500', 'color-gray-600', 'color-gray-700', 'color-gray-900']) {
      expect(ratio(token(n), BLANCO), n).toBeGreaterThanOrEqual(4.5);
      expect(ratio(token(n), SLATE_100), `${n} sobre slate-100`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('texto blanco sobre azul 500/600 y verde 600/700 (fondos de botones y chips)', () => {
    for (const n of ['color-blue-500', 'color-blue-600', 'color-green-600', 'color-green-700']) expect(ratio(BLANCO, token(n)), n).toBeGreaterThanOrEqual(4.5);
  });
});

function* archivos(dir: string): Generator<string> {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) yield* archivos(p);
    else if (p.endsWith('.tsx')) yield p;
  }
}

describe('el código no usa grises claros como color de texto', () => {
  const prohibido = /(?<![:\w-])(?:text-(?:gray|slate)-(?:300|400)|placeholder-gray-(?:300|400))(?![\w-])/;
  it('sin text-gray-300/400, text-slate-300/400 ni placeholder-gray-300/400', () => {
    const infractores: string[] = [];
    for (const p of archivos('src')) {
      readFileSync(p, 'utf8').split('\n').forEach((linea, i) => {
        if (prohibido.test(linea)) infractores.push(`${p}:${i + 1}`);
      });
    }
    expect(infractores).toEqual([]);
  });
});
