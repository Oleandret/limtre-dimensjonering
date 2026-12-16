// Grunnlagsdata: Moelven-tabeller, limtreklasser og faktorer.
//
// OM KILDENE: Selve standardene (NS-EN 1990, NS-EN 1991, NS-EN 1995-1-1 og NS-EN 14080 med
// nasjonale tillegg) er IKKE lest. Standardverdiene under er kontrollert mot sekundærkilder som
// gjengir standarden, først og fremst «Limtreboka – Beregningseksempler» (Norske
// Limtreprodusenters Forening, 2018). Kilde, punkt og status for hver verdi står i js/kilder.js.

export const VERSION = '0.2.0';

// Karakteristiske verdier (N/mm²) for limtre etter NS-EN 14080:2013, slik de er gjengitt i
// Limtreboka – Beregningseksempler 2018, tabell 6 (GL28c, GL30c, GL30h) og i en produsentbrosjyre
// (GL32c – bare én entydig sekundærkilde). Standarden selv er ikke lest.
export const GLULAM = {
  GL28c: { fmk: 28, fvk: 3.5, fc90k: 2.5, E0mean: 12500, E005: 10400 },
  GL30c: { fmk: 30, fvk: 3.5, fc90k: 2.5, E0mean: 13000, E005: 10800 },
  GL30h: { fmk: 30, fvk: 3.5, fc90k: 2.5, E0mean: 13600, E005: 11300 },
  GL32c: { fmk: 32, fvk: 3.5, fc90k: 2.5, E0mean: 13500, E005: 11200 },
};

// Merknader til fasthetsklassene (Moelvens FDV-dokumentasjon og Limtreboka – Beregningseksempler 2018).
export const GRADE_NOTES = {
  GL28c: 'Tilsvarer splittet GL30c ifølge Limtreboka.',
  GL30c: 'Moelvens standardklasse for både gran og trykkimpregnert limtre (FDV).',
  GL30h: 'Homogent limtre må spesialbestilles ifølge Limtreboka.',
  GL32c: 'Står ikke blant klassene som produseres i Norge ifølge Limtreboka. Bekreft leveranse.',
};

// Skjærmodul G_mean (N/mm²). IKKE kontrollert mot noen kilde.
// Brukes bare i anslaget på skjærdeformasjon: i KS-kontrollen (js/ks.js) og når autoSelect i
// js/calc.js velger «beregnet minimum» (der anslaget bare kan gi et større tverrsnitt). Verdien
// inngår ikke i kapasitets- eller nedbøyningskontrollen. I kilderegisteret er den merket kunAnslag.
export const G_MEAN = 650;

// kmod for limtre: NS-EN 1995-1-1 tabell 3.1, kontrollert mot Limtreboka – Beregningseksempler 2018 tabell 8.
export const KMOD = {
  1: { permanent: 0.6, medium: 0.8, short: 0.9 },
  2: { permanent: 0.6, medium: 0.8, short: 0.9 },
  3: { permanent: 0.5, medium: 0.65, short: 0.7 },
};

// kdef for limtre: NS-EN 1995-1-1 tabell 3.2, kontrollert mot Limtreboka – Beregningseksempler 2018 tabell 9.
export const KDEF = { 1: 0.6, 2: 0.8, 3: 2.0 };

// ψ0/ψ1/ψ2: NS-EN 1990 tabell NA.A1.1, kontrollert mot Limtreboka – Beregningseksempler 2018 tabell 2.
export const PSI = {
  nyttelast: { 0: 0.7, 1: 0.5, 2: 0.3 }, // kategori A
  sno: { 0: 0.7, 1: 0.5, 2: 0.2 },
};

export const DURATION_LABEL = {
  permanent: 'Permanent',
  medium: 'Halvårslast',
  short: 'Korttidslast',
};

// γM for limtre: NS-EN 1995-1-1 tabell NA.2.3, kontrollert mot Limtreboka – Beregningseksempler 2018 tabell 1.
export const GAMMA_M = 1.15;

// Egenvekt limtre, kN/m³. Programmets valg på sikker side: Moelven oppgir 470 kg/m³ (gran)
// og 500 kg/m³ (trykkimpregnert), Limtreboka regner 430 kg/m³ for GL30c.
export const DENSITY = 5.0;

// Standarddimensjoner. Høyde = antall lameller × lamelltykkelse.
// Bredder og lamelltykkelser er lest i Moelvens FDV-dokumentasjon, EPD og «Dimensjoner limtre
// pr. 1. april 2024». Seriene er IKKE det samme som lagerført: høydene i ikkeIPrisliste står ikke i
// prislisten 1.4.2024, men brukes i Moelvens terrassebrosjyre (2021) – bekreft leveranse.
export const PRODUCTS = {
  impregnert: {
    label: 'Trykkimpregnert furu', // treslaget furu står i Moelvens FDV, ikke i terrassebrosjyren
    short: 'Trykkimpregnert',
    lamell: 100 / 3,
    widths: [90, 115, 140],
    nMin: 4,
    nMax: 20,
    ikkeIPrisliste: [166, 666],
  },
  gran: {
    label: 'Ubehandlet gran',
    short: 'Gran',
    lamell: 45,
    widths: [90, 115, 140],
    nMin: 4,
    nMax: 15,
    ikkeIPrisliste: [675],
  },
};

export function sectionHeights(productKey) {
  const p = PRODUCTS[productKey];
  const out = [];
  for (let n = p.nMin; n <= p.nMax; n++) out.push(Math.floor(p.lamell * n + 1e-6));
  return out;
}

// Moelven Limtre AS, «Dimensjoneringstabeller – Limtre til terrasser» (november 2021 ifølge filnavn og
// PDF-metadata; ingen dato er trykt i brosjyren). Alle 60 rader er sammenlignet med brosjyren.
// Rader: B L kolonne1 kolonne2. Stjerne = verdien er tolket, se MOELVEN.flagNote.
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
  // B=5, L=6, 3 opplegg er trykt som «115x223» i brosjyren. 223 er ikke et helt antall lameller.
  // 115x233 er programmets tolkning og er ikke bekreftet av Moelven (115x266 kan ikke utelukkes).
  flagNote: 'Brosjyren har trykt 115x223 for B = 5 m, L = 6 m og 3 opplegg. 223 mm finnes ikke i lamellserien, og programmet har tolket verdien som 115x233. Tolkningen er ikke bekreftet av Moelven.',
  flagPrinted: '115x223',
};
