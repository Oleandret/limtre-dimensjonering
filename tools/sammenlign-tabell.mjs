// Sammenligner Moelven-tabellene med beregningen: node tools/sammenlign-tabell.mjs
// Viser beregnet utnyttelse av hver tabellverdi med tabellens egne forutsetninger.
import { compute, autoSelect } from '../js/calc.js';
import { MOELVEN } from '../js/data.js';

const common = {
  mu: 0.8, simultaneous: true, overhang: 0.5, lwManual: false, loadWidth: 0,
  grade: 'GL30c', serviceClass: 2, reliabilityClass: 1,
  deflLimit: 300, deflType: 'fin', supportLength: 140, braced: true, kcr: null,
};
const cases = [
  { title: 'Terrasse, 2 opplegg (sk = 3,5)', mode: 'terrasse', col: 0, inp: { supports: 2, qk: 4, gk: 0.5, sk: 3.5, product: 'impregnert' } },
  { title: 'Terrasse, 3 opplegg (sk = 3,5)', mode: 'terrasse', col: 1, inp: { supports: 3, qk: 4, gk: 0.5, sk: 3.5, product: 'impregnert' } },
  { title: 'Terrassetak, snø 3,5', mode: 'tak', col: 0, inp: { supports: 2, qk: 0, gk: 1.0, sk: 3.5, product: 'gran' } },
  { title: 'Terrassetak, snø 4,5', mode: 'tak', col: 1, inp: { supports: 2, qk: 0, gk: 1.0, sk: 4.5, product: 'gran' } },
];

for (const c of cases) {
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
    rows.push(`  B=${B} L=${L}  tabell ${e.b}x${e.h}  ${(r.sectionUtil * 100).toFixed(0).padStart(3)} % (${gov.label})`
      + `  opplegg ${Math.ceil(r.govC.lReq)} mm  beregnet min ${a ? `${a.section.b}x${a.section.h}` : '–'}`);
  }
  console.log(`\n${c.title}: ${pass} av ${total} tabellverdier består, høyeste utnyttelse ${(worst * 100).toFixed(0)} %`);
  console.log(rows.join('\n'));
}
