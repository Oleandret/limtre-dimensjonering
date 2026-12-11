// Grunnlagsdata: Moelven-tabeller, limtreklasser og faktorer fra NS-EN 1995-1-1.

// Karakteristiske verdier etter NS-EN 14080:2013 (N/mm² og kg/m³).
export const GLULAM = {
  GL28c: { fmk: 28, fvk: 3.5, fc90k: 2.5, E0mean: 12500, E005: 10400 },
  GL30c: { fmk: 30, fvk: 3.5, fc90k: 2.5, E0mean: 13000, E005: 10800 },
  GL30h: { fmk: 30, fvk: 3.5, fc90k: 2.5, E0mean: 13600, E005: 11300 },
  GL32c: { fmk: 32, fvk: 3.5, fc90k: 2.5, E0mean: 13500, E005: 11200 },
};

// NS-EN 1995-1-1 tabell 3.1 (limtre).
export const KMOD = {
  1: { permanent: 0.6, medium: 0.8, short: 0.9 },
  2: { permanent: 0.6, medium: 0.8, short: 0.9 },
  3: { permanent: 0.5, medium: 0.65, short: 0.7 },
};

// NS-EN 1995-1-1 tabell 3.2 (limtre).
export const KDEF = { 1: 0.6, 2: 0.8, 3: 2.0 };

// NS-EN 1990 tabell NA.A1.1.
export const PSI = {
  nyttelast: { 0: 0.7, 1: 0.5, 2: 0.3 }, // kategori A
  sno: { 0: 0.7, 1: 0.5, 2: 0.2 },
};

export const DURATION_LABEL = {
  permanent: 'Permanent',
  medium: 'Halvårslast',
  short: 'Korttidslast',
};

export const GAMMA_M = 1.15; // limtre, NS-EN 1995-1-1 NA tabell NA.2.3
export const DENSITY = 5.0; // kN/m³, egenvekt limtre (konservativ)

// Lagerførte serier. Høyde = antall lameller × lamelltykkelse.
export const PRODUCTS = {
  impregnert: {
    label: 'Trykkimpregnert furu',
    short: 'Trykkimpregnert',
    lamell: 100 / 3,
    widths: [90, 115, 140],
    nMin: 4,
    nMax: 20,
  },
  gran: {
    label: 'Ubehandlet gran',
    short: 'Gran',
    lamell: 45,
    widths: [90, 115, 140],
    nMin: 4,
    nMax: 15,
  },
};

export function sectionHeights(productKey) {
  const p = PRODUCTS[productKey];
  const out = [];
  for (let n = p.nMin; n <= p.nMax; n++) out.push(Math.floor(p.lamell * n + 1e-6));
  return out;
}

// Moelven Limtre AS, «Dimensjoneringstabeller – Limtre til terrasser» (november 2021).
// Rader: B L kolonne1 kolonne2.
const TERRASSE_RAW = `
2 3 90x233 90x133
2 4 90x300 90x133
2 5 115x333 90x200
2 6 115x400 90x200
2 7 140x433 90x200
2 8 140x500 90x233
3 3 90x300 90x133
3 4 115x300 90x133
3 5 90x400 90x166
3 6 140x433 90x200
3 7 140x500 90x233
3 8 140x566 90x266
4 3 115x266 90x133
4 4 115x333 90x166
4 5 140x400 90x200
4 6 140x466 90x233
4 7 140x533 115x266
4 8 140x633 115x300
5 3 90x300 90x200
5 4 115x366 90x200
5 5 140x433 90x233
5 6 140x500 115x233*
5 7 140x600 115x300
5 8 140x666 115x333
6 3 115x333 90x200
6 4 115x400 90x233
6 5 140x466 115x233
6 6 140x500 115x300
6 7 140x633 115x333
6 8 140x666 115x400`;

const TAK_RAW = `
2 3 90x225 90x225
2 4 90x270 115x270
2 5 115x315 90x360
2 6 115x360 115x405
2 7 140x405 140x450
2 8 140x495 140x585
3 3 90x225 90x270
3 4 90x315 90x315
3 5 115x360 115x360
3 6 115x405 140x405
3 7 140x450 140x495
3 8 140x585 140x585
4 3 90x270 90x270
4 4 90x315 115x315
4 5 140x360 115x405
4 6 140x450 140x450
4 7 140x495 140x585
4 8 140x585 140x585
5 3 90x270 90x270
5 4 90x360 90x360
5 5 140x360 140x405
5 6 140x450 140x495
5 7 140x585 140x585
5 8 140x585 140x630
6 3 90x270 115x270
6 4 90x360 115x360
6 5 140x405 140x405
6 6 115x495 140x495
6 7 140x585 140x585
6 8 140x630 140x675`;

function parseTable(raw) {
  const map = {};
  for (const line of raw.trim().split('\n')) {
    const [B, L, c1, c2] = line.trim().split(/\s+/);
    map[`${B}-${L}`] = [c1, c2].map((txt) => {
      const flagged = txt.endsWith('*');
      const [b, h] = txt.replace('*', '').split('x').map(Number);
      return { b, h, flagged };
    });
  }
  return map;
}

export const MOELVEN = {
  Bs: [2, 3, 4, 5, 6],
  Ls: [3, 4, 5, 6, 7, 8],
  terrasse: parseTable(TERRASSE_RAW),
  tak: parseTable(TAK_RAW),
  // 115x233 for B=5, L=6, 3 opplegg er trykt som «115x223» i brosjyren.
  flagNote: 'Trykt som 115x223 i brosjyren – tolket som 115x233.',
};
