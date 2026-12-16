// Sammenligner Moelven-tabellene med beregningen: node tools/sammenlign-tabell.mjs
// (legg til --kort for bare oppsummeringen)
//
// Viser beregnet utnyttelse av hver tabellverdi. Brosjyren oppgir pålitelighetsklasse 1,
// klimaklasse 2, nyttelast 4,0 kN/m², L/300 (terrasse), egenvekt tak 1,0 kN/m² og takutstikk
// under 500 mm. Resten er programmets antakelser: GL30c, lastbredde B/2 (terrasse) og
// (B + a)²/(2B) (tak), egenlast dekke 0,5 kN/m², μ = 0,8, sluttnedbøyning, L/300 også for tak,
// opplagerlengde 140 mm og takutstikk 0,4 m.
//
// Terrasse kjøres to ganger: med snø og nyttelast samtidig (programmets standard og strenge
// tolkning – ingen lest kilde avgjør spørsmålet for terrasse og balkong) og uten samtidighet
// (slik tabellen ser ut til å være regnet).
import { compute, autoSelect } from '../js/calc.js';
import { MOELVEN, VERSION } from '../js/data.js';

const kort = process.argv.includes('--kort');

const common = {
  mu: 0.8, overhang: 0.4, lwManual: false, loadWidth: 0,
  grade: 'GL30c', serviceClass: 2, reliabilityClass: 1,
  deflLimit: 300, deflType: 'fin', supportLength: 140, braced: true, kcr: null,
  shearReduction: true, simultaneous: true,
};
const terrasse2 = { supports: 2, qk: 4, gk: 0.5, sk: 3.5, product: 'impregnert' };
const terrasse3 = { supports: 3, qk: 4, gk: 0.5, sk: 3.5, product: 'impregnert' };

export const CASES = [
  { title: 'Terrasse, 2 opplegg (sk = 3,5), snø og nyttelast samtidig', mode: 'terrasse', col: 0, inp: { ...terrasse2, simultaneous: true } },
  { title: 'Terrasse, 2 opplegg (sk = 3,5), uten samtidighet', mode: 'terrasse', col: 0, inp: { ...terrasse2, simultaneous: false } },
  { title: 'Terrasse, 3 opplegg (sk = 3,5), snø og nyttelast samtidig', mode: 'terrasse', col: 1, inp: { ...terrasse3, simultaneous: true } },
  { title: 'Terrasse, 3 opplegg (sk = 3,5), uten samtidighet', mode: 'terrasse', col: 1, inp: { ...terrasse3, simultaneous: false } },
  { title: 'Terrasse, 2 opplegg (sk = 5,9), snø og nyttelast samtidig', mode: 'terrasse', col: 0, inp: { ...terrasse2, sk: 5.9, simultaneous: true } },
  { title: 'Terrasse, 2 opplegg (sk = 5,9), uten samtidighet', mode: 'terrasse', col: 0, inp: { ...terrasse2, sk: 5.9, simultaneous: false } },
  { title: 'Terrasse, 3 opplegg (sk = 5,9), snø og nyttelast samtidig', mode: 'terrasse', col: 1, inp: { ...terrasse3, sk: 5.9, simultaneous: true } },
  { title: 'Terrasse, 3 opplegg (sk = 5,9), uten samtidighet', mode: 'terrasse', col: 1, inp: { ...terrasse3, sk: 5.9, simultaneous: false } },
  { title: 'Terrassetak, snø 3,5 (takutstikk 0,4 m)', mode: 'tak', col: 0, inp: { supports: 2, qk: 0, gk: 1.0, sk: 3.5, product: 'gran' } },
  { title: 'Terrassetak, snø 4,5 (takutstikk 0,4 m)', mode: 'tak', col: 1, inp: { supports: 2, qk: 0, gk: 1.0, sk: 4.5, product: 'gran' } },
];

/** Kjører ett tilfelle over alle 30 tabellrader. */
export function runCase(c) {
  let pass = 0, total = 0, worst = 0;
  const rows = [];
  for (const B of MOELVEN.Bs) for (const L of MOELVEN.Ls) {
    const e = MOELVEN[c.mode][`${B}-${L}`][c.col];
    const inp = { ...common, ...c.inp, mode: c.mode, B, L };
    const r = compute(inp, e);
    const a = autoSelect(inp).best;
    total++;
    if (r.okSection) pass++;
    worst = Math.max(worst, r.sectionUtil);
    const gov = r.checks.filter((k) => k.key !== 'C').reduce((x, k) => (k.u > x.u ? k : x));
    rows.push(`  B=${B} L=${L}  tabell ${e.b}x${e.h}${e.flagged ? '*' : ''}  ${(r.sectionUtil * 100).toFixed(0).padStart(3)} % (${gov.label})`
      + `  opplegg ${Math.ceil(r.govC.lReq)} mm  beregnet min ${a ? `${a.section.b}x${a.section.h}` : '–'}`);
  }
  return { title: c.title, pass, total, worst, rows };
}

const erHovedmodul = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (erHovedmodul) {
  console.log(`Sammenligning av Moelven-tabellene med beregningen (programversjon ${VERSION})`);
  const sammendrag = [];
  for (const c of CASES) {
    const r = runCase(c);
    sammendrag.push(r);
    if (!kort) {
      console.log(`\n${r.title}: ${r.pass} av ${r.total} tabellverdier består, høyeste utnyttelse ${(r.worst * 100).toFixed(0)} %`);
      console.log(r.rows.join('\n'));
    }
  }
  console.log('\nOppsummering (bøyning, skjær og nedbøyning; oppleggstrykk løses med opplagerlengden):');
  for (const r of sammendrag) {
    console.log(`  ${r.title}: ${r.pass} av ${r.total} består, høyeste utnyttelse ${(r.worst * 100).toFixed(0)} %`);
  }
  console.log('\n* = trykt som 115x223 i brosjyren, tolket som 115x233.');
}
