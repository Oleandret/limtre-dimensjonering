import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compute, moelvenLookup, autoSelect } from '../js/calc.js';
import {
  kontroll, haandregning, MANUELL_SJEKKLISTE, fingeravtrykk, fnv1a, KS_GRUNNLAG, KS_GRUNNLAG_KILDER,
  TOLERANSE, TOLERANSE_TEKST,
} from '../js/ks.js';
import { statusTelling, PARAMETRE, KILDER } from '../js/kilder.js';

const base = {
  mode: 'terrasse', B: 4, L: 5, supports: 2,
  qk: 4.0, gk: 0.5, sk: 3.5, mu: 0.8, simultaneous: true,
  overhang: 0.4, lwManual: false, loadWidth: 2,
  product: 'impregnert', grade: 'GL30c',
  serviceClass: 2, reliabilityClass: 1,
  deflLimit: 300, deflType: 'fin',
  supportLength: 140, braced: true, kcr: null, shearReduction: true,
};
const tak = { ...base, mode: 'tak', gk: 1.0, product: 'gran' };

/** Kjører KS-kontrollen slik grensesnittet gjør det. */
function kjor(inp, valgtKilde = 'tabell', manuell = null) {
  const tab = moelvenLookup(inp);
  const auto = autoSelect(inp);
  const tabRes = tab.inRange ? compute(inp, { b: tab.b, h: tab.h }) : null;
  let bruktKilde = valgtKilde;
  if (valgtKilde === 'tabell' && !tab.inRange) bruktKilde = 'beregnet';
  let res;
  if (bruktKilde === 'tabell') res = tabRes;
  else if (bruktKilde === 'beregnet') res = auto.best.result;
  else res = compute(inp, manuell);
  return { ks: kontroll(inp, res, { tab, tabRes, auto, valgtKilde, bruktKilde }), res, tab };
}
const finn = (ks, id) => ks.auto.find((a) => a.id === id);
const rel = (a, b) => Math.abs(a - b) / Math.max(1e-12, Math.abs(b));

// De seks grunntilfellene: 2/3 opplegg, terrasse/tak, med/uten samtidighet, begge pålitelighetsklasser.
const TILFELLER = [
  ['terrasse, 2 opplegg, samtidig, klasse 1', base, { b: 140, h: 400 }],
  ['terrasse, 2 opplegg, uten samtidighet, klasse 2', { ...base, simultaneous: false, reliabilityClass: 2 }, { b: 140, h: 400 }],
  ['terrasse, 3 opplegg, samtidig, klasse 1', { ...base, supports: 3, L: 6 }, { b: 90, h: 233 }],
  ['terrasse, 3 opplegg, uten samtidighet, klasse 2', { ...base, supports: 3, L: 7, B: 5, simultaneous: false, reliabilityClass: 2 }, { b: 115, h: 300 }],
  ['tak, 2 opplegg, klasse 1', tak, { b: 140, h: 360 }],
  ['tak, 2 opplegg, klasse 2, klimaklasse 3, uten avstivning', { ...tak, reliabilityClass: 2, serviceClass: 3, braced: false, sk: 4.5 }, { b: 115, h: 405 }],
  ['tak, 3 opplegg, klasse 1, uten skjærreduksjon', { ...tak, supports: 3, L: 8, shearReduction: false }, { b: 90, h: 315 }],
  ['terrasse, 3 opplegg, momentan nedbøyning, egendefinert lastbredde og kcr', { ...base, supports: 3, L: 8, deflType: 'inst', deflLimit: 400, lwManual: true, loadWidth: 2.6, kcr: 0.67, grade: 'GL28c' }, { b: 115, h: 333 }],
];

for (const [navn, inp, sec] of TILFELLER) {
  test(`håndregningen stemmer med compute: ${navn}`, () => {
    const res = compute(inp, sec);
    const hr = haandregning(inp, sec);
    // Laster og lastkombinasjon
    assert.ok(rel(hr.bw, res.loads.bw) < 1e-12);
    assert.ok(rel(hr.g, res.loads.g) < 1e-12);
    assert.ok(Math.abs(hr.q - res.loads.q) < 1e-12);
    assert.ok(rel(hr.s, res.loads.s) < 1e-12);
    assert.equal(hr.komb.length, res.combos.length);
    res.combos.forEach((c, i) => {
      const k = hr.komb[i];
      assert.ok(rel(k.wd, c.wd) < 1e-12, `wd ${c.id}`);
      assert.ok(rel(k.M, c.MEd) < 1e-9, `M ${c.id}: ${k.M} mot ${c.MEd}`);
      assert.ok(rel(k.V, c.Vmax) < 1e-9, `V ${c.id}`);
      assert.ok(rel(k.Vred, c.Vred) < 1e-9, `Vred ${c.id}`);
      assert.ok(rel(k.Rend, c.Rend) < 1e-9, `Rend ${c.id}`);
      assert.ok(Math.abs(k.Rmid - c.Rmid) < 1e-9, `Rmid ${c.id}`);
      assert.ok(rel(k.uM, c.uM) < 1e-9, `uM ${c.id}`);
      assert.ok(rel(k.uV, c.uV) < 1e-9, `uV ${c.id}`);
      assert.ok(rel(k.uC, c.uC) < 1e-9, `uC ${c.id}`);
    });
    assert.ok(rel(hr.kcrit, res.factors.kcrit) < 1e-12);
    assert.ok(rel(hr.RendMin, res.uplift.RendMin) < 1e-9 || Math.abs(hr.RendMin - res.uplift.RendMin) < 1e-9);
    // Nedbøyning: eksakt ved 2 opplegg, 0 til +0,6 % ved 3 opplegg (maksima i ulike snitt summeres).
    for (const [h, p] of [[hr.inst.max, res.sls.inst.max], [hr.fin.max, res.sls.fin.max]]) {
      if (inp.supports === 2) assert.ok(rel(h, p) < 1e-9, `nedbøyning ${h} mot ${p}`);
      else assert.ok(h >= p * (1 - 1e-4) && h <= p * 1.006, `nedbøyning ${h} mot ${p}`);
    }
    // Krevd opplagerlengde og karakteristiske oppleggskrefter er regnet på nytt med lukkede formler.
    assert.ok(Math.abs(hr.govC.lReq - res.govC.lReq) < 1e-9, `lReq ${hr.govC.lReq} mot ${res.govC.lReq}`);
    assert.equal(hr.govC.lReqKc90, res.govC.lReqKc90);
    assert.equal(hr.kc90, res.factors.kc90);
    for (const last of ['g', 'q', 's']) {
      assert.ok(Math.abs(hr.kar[last].end - res.reactions.char[last].end) < 1e-9, `kar ${last} ende`);
      if (inp.supports === 3) assert.ok(Math.abs(hr.kar[last].mid - res.reactions.char[last].mid) < 1e-9, `kar ${last} midt`);
      else assert.equal(res.reactions.char[last].mid, null);
    }
    // Og gjennom kontroll(): alle linjer i håndregningen er ok, og kontrollene a03–a05 er ok.
    const ks = kontroll(inp, res, { valgtKilde: 'manuell', bruktKilde: 'manuell' });
    for (const linje of ks.hand) assert.ok(linje.ok, `${linje.navn}: ${linje.avvikPst} %`);
    for (const id of ['a01', 'a02', 'a03', 'a04', 'a05']) assert.equal(finn(ks, id).status, 'ok', id);
  });
}

test('håndregningen stemmer med compute over et bredt utvalg (alle tabellverdier)', () => {
  let antall = 0;
  let storst3 = 0;
  for (const mode of ['terrasse', 'tak']) {
    for (const supports of [2, 3]) {
      for (const simultaneous of [true, false]) {
        for (const reliabilityClass of [1, 2]) {
          for (const serviceClass of [2, 3]) {
            for (const B of [1.5, 2, 4, 6]) {
              for (const L of [3, 5, 8]) {
                for (const sk of [0, 2.5, 5.9]) {
                  const inp = { ...(mode === 'tak' ? tak : base), supports, simultaneous, reliabilityClass, serviceClass, B, L, sk };
                  for (const sec of [{ b: 90, h: 225 }, { b: 140, h: 450 }]) {
                    const res = compute(inp, sec);
                    const ks = kontroll(inp, res, {});
                    for (const linje of ks.hand) {
                      assert.ok(linje.ok, `${mode} ${supports} oppl. B=${B} L=${L} sk=${sk}: ${linje.navn} ${linje.avvikPst} %`);
                      if (supports === 3 && /nedbøyning/i.test(linje.navn)) storst3 = Math.max(storst3, Math.abs(linje.avvikPst));
                      else assert.ok(Math.abs(linje.avvikPst) < 1e-6, `${linje.navn}: ${linje.avvikPst}`);
                    }
                    antall++;
                  }
                }
              }
            }
          }
        }
      }
    }
  }
  assert.equal(antall, 2 * 2 * 2 * 2 * 2 * 4 * 3 * 3 * 2);
  // Ved 3 opplegg ligger håndverdien litt over programmets (ca. 0,4 %), innenfor toleransen på 0,6 %.
  assert.ok(storst3 > 0 && storst3 < 0.45, `største avvik ved 3 opplegg: ${storst3} %`);
  assert.ok(storst3 < TOLERANSE.nedboyning3);
});

test('håndregningen holder toleransen også for korte, høye og tunge tilfeller', () => {
  let antall = 0;
  for (const supports of [2, 3]) {
    for (const L of [1.5, 2, 3, 8, 10]) {
      for (const supportLength of [50, 140, 300, 450]) {
        for (const [gk, qk, sk] of [[0.5, 4, 3.5], [6, 1, 0.5], [0.3, 4, 0], [1.5, 4, 9]]) {
          for (const sec of [{ b: 90, h: 133 }, { b: 140, h: 666 }, { b: 115, h: 466 }]) {
            for (const shearReduction of [true, false]) {
              const inp = { ...base, supports, L, B: 6, supportLength, gk, qk, sk, shearReduction };
              const res = compute(inp, sec);
              const ks = kontroll(inp, res, {});
              for (const linje of ks.hand) assert.ok(linje.ok, `${supports} oppl. L=${L} ls=${supportLength} ${sec.b}x${sec.h} g=${gk}: ${linje.navn} ${linje.avvikPst} %`);
              for (const id of ['a01', 'a02', 'a03', 'a04', 'a05']) assert.equal(finn(ks, id).status, 'ok', id);
              antall++;
            }
          }
        }
      }
    }
  }
  assert.equal(antall, 2 * 5 * 4 * 4 * 3 * 2);
});

test('håndregningen er uavhengig av den numeriske statikken', () => {
  const kilde = readFileSync(new URL('../js/ks.js', import.meta.url), 'utf8');
  assert.ok(!/\bbeamCase\b/.test(kilde.replace(/\/\/.*$/gm, '')), 'ks.js bruker beamCase');
  assert.ok(!/\bdeflectionEI\b/.test(kilde.replace(/\/\/.*$/gm, '')), 'ks.js bruker deflectionEI');
  const start = kilde.indexOf('export function haandregning');
  const slutt = kilde.indexOf('// ---------------------------------------------------------------- automatiske kontroller');
  assert.ok(start > 0 && slutt > start);
  const hand = kilde.slice(start, slutt);
  assert.ok(!/\bcompute\s*\(/.test(hand), 'håndregningen kaller compute');
  assert.ok(!/\bres\.combos\b/.test(hand), 'håndregningen bruker mellomresultater fra compute');
  // Håndregningen trenger bare inndata og tverrsnitt.
  assert.equal(haandregning.length, 2);
});

test('kontrollregningen oppdager feil i programmets resultat', () => {
  const sec = { b: 140, h: 400 };
  const res = compute(base, sec);
  // 3 % feil i momentet.
  const feilM = { ...res, govM: { ...res.govM, MEd: res.govM.MEd * 1.03 } };
  const ks1 = kontroll(base, feilM, {});
  const linje = ks1.hand.find((x) => x.navn.startsWith('Moment'));
  assert.equal(linje.ok, false);
  assert.ok(Math.abs(linje.avvikPst + 2.913) < 0.01); // (1 − 1,03)/1,03 = −2,91 %
  assert.equal(finn(ks1, 'a04').status, 'feil');
  assert.ok(ks1.oppsummering.feil >= 1);
  // Også 0,5 % feil oppdages: formlene er lukkede og like, så toleransen er 0,01 %.
  const litenM = { ...res, govM: { ...res.govM, MEd: res.govM.MEd * 1.005 } };
  assert.equal(finn(kontroll(base, litenM, {}), 'a04').status, 'feil');
  const litenV = { ...res, govV: { ...res.govV, uV: res.govV.uV * 1.001 } };
  assert.equal(finn(kontroll(base, litenV, {}), 'a04').status, 'feil');
  // Avrundingsstøy (0,001 %) gir ikke feil.
  const stoy = { ...res, govM: { ...res.govM, MEd: res.govM.MEd * 1.00001 } };
  assert.equal(finn(kontroll(base, stoy, {}), 'a04').status, 'ok');
  // Feil i krevd opplagerlengde og i karakteristisk oppleggskraft oppdages.
  const feilL = { ...res, govC: { ...res.govC, lReq: res.govC.lReq * 0.98 } };
  const ksL = kontroll(base, feilL, {});
  assert.equal(ksL.hand.find((x) => x.navn === 'Krevd opplagerlengde').ok, false);
  assert.equal(finn(ksL, 'a04').status, 'feil');
  const feilK = { ...res, reactions: { ...res.reactions, char: { ...res.reactions.char, q: { end: res.reactions.char.q.end * 1.02, mid: null } } } };
  const ksK = kontroll(base, feilK, {});
  assert.equal(ksK.hand.find((x) => x.navn === 'Karakteristisk oppleggskraft, nyttelast').ok, false);
  assert.equal(finn(ksK, 'a04').status, 'feil');
  // Ved 3 opplegg er toleransen for nedbøyning 0,6 %: 1 % feil oppdages.
  const inp3 = { ...base, supports: 3, L: 6 };
  const res3 = compute(inp3, { b: 90, h: 266 });
  assert.equal(finn(kontroll(inp3, res3, {}), 'a05').status, 'ok');
  const feilD3 = { ...res3, sls: { ...res3.sls, fin: { ...res3.sls.fin, max: res3.sls.fin.max * 1.012 } } };
  assert.equal(finn(kontroll(inp3, feilD3, {}), 'a05').status, 'feil');
  // Feil i nedbøyningen.
  const feilD = { ...res, sls: { ...res.sls, fin: { ...res.sls.fin, max: res.sls.fin.max * 0.9 } } };
  assert.equal(finn(kontroll(base, feilD, {}), 'a05').status, 'feil');
  // Feil i lasten (egenlast med KFI, slik programmet regnet før).
  const feilG = { ...res, loads: { ...res.loads, g: res.loads.g * 0.9 } };
  assert.equal(finn(kontroll(base, feilG, {}), 'a03').status, 'feil');
  // Feil i likevekten.
  const feilR = { ...res, combos: res.combos.map((c) => ({ ...c, diagram: { ...c.diagram, R: [c.diagram.R[0] * 1.1, c.diagram.R[1]] } })) };
  feilR.govUls = feilR.combos.find((c) => c.id === res.govUls.id);
  assert.equal(finn(kontroll(base, feilR, {}), 'a01').status, 'feil');
  assert.equal(TOLERANSE.standard, 0.01);
  assert.equal(TOLERANSE.nedboyning3, 0.6);
  // Toleransene finnes også som tekst med desimalkomma, og KS-teksten bruker dem.
  assert.deepEqual(TOLERANSE_TEKST, { standard: '0,01', nedboyning3: '0,6' });
  assert.match(finn(kontroll(base, res, {}), 'a04').tekst, /grense 0,01 %/);
  assert.match(finn(kontroll(inp3, res3, {}), 'a05').tekst, /grense 0,6 %/);
});

test('kontroll(): form på svaret', () => {
  const { ks } = kjor(base);
  assert.deepEqual(Object.keys(ks).sort(), ['auto', 'hand', 'oppsummering']);
  const ider = ks.auto.map((a) => a.id);
  assert.equal(new Set(ider).size, ider.length);
  for (const a of ks.auto) {
    assert.match(a.id, /^a\d\d$/);
    assert.ok(['ok', 'info', 'advarsel', 'feil'].includes(a.status), a.status);
    assert.equal(typeof a.gruppe, 'string');
    assert.equal(typeof a.tittel, 'string');
    assert.ok(a.tekst.length > 10);
    if ('detalj' in a) {
      assert.ok(Array.isArray(a.detalj) && a.detalj.length > 0);
      for (const d of a.detalj) assert.equal(typeof d, 'string');
    }
  }
  for (const h of ks.hand) {
    assert.deepEqual(Object.keys(h).sort(), ['avvikPst', 'enhet', 'formel', 'hand', 'navn', 'ok', 'program']);
    assert.equal(typeof h.program, 'number');
    assert.equal(typeof h.hand, 'number');
    assert.equal(typeof h.ok, 'boolean');
    assert.ok(h.formel.length > 5);
  }
  const o = ks.oppsummering;
  assert.deepEqual(Object.keys(o).sort(), ['advarsel', 'feil', 'info', 'ok']);
  assert.equal(o.feil + o.advarsel + o.info + o.ok, ks.auto.length);
  for (const s of ['feil', 'advarsel', 'info', 'ok']) assert.equal(o[s], ks.auto.filter((a) => a.status === s).length);
  // Alle de planlagte kontrollene finnes i standardtilfellet.
  for (let i = 1; i <= 23; i++) assert.ok(ider.includes(`a${String(i).padStart(2, '0')}`), `a${i}`);
  // Uten tabell i konteksten faller tabellkontrollene bort, resten står.
  const uten = kontroll(base, compute(base, { b: 140, h: 400 }));
  assert.ok(!uten.auto.some((a) => a.gruppe === 'Tabell'));
  assert.equal(uten.auto.length, ks.auto.length - 3);
});

test('standardtilfellet: ingen feil, og håndregningen gir tallene fra testen av compute', () => {
  const { ks } = kjor(base);
  assert.equal(ks.oppsummering.feil, 0);
  const verdi = (navn) => ks.hand.find((x) => x.navn.startsWith(navn)).hand;
  assert.ok(Math.abs(verdi('Dimensjonerende last') - 17.628) < 1e-9);
  assert.ok(Math.abs(verdi('Moment') - 55.0875) < 1e-9);
  assert.ok(Math.abs(verdi('Sluttnedbøyning') - 14.286) < 1e-3);
  assert.ok(Math.abs(verdi('Oppleggskraft endeopplegg') - 44.07) < 1e-9);
  assert.match(ks.hand.find((x) => x.navn.startsWith('Dimensjonerende last')).formel, /1,20·g \+ 0,9·1,50·q \+ 0,9·1,05·s/);
});

test('løft i endeopplegg gir advarsel om forankring', () => {
  const inp = { ...base, supports: 3, L: 6 };
  const { ks, res } = kjor(inp, 'manuell', { b: 90, h: 233 });
  assert.ok(res.uplift.RendMin < 0);
  const a = finn(ks, 'a18');
  assert.equal(a.status, 'advarsel');
  assert.match(a.tekst, /forankres/);
  assert.match(a.tekst, /0,91 kN/);
  // Løftet er regnet med egenlasten som er lagt inn; det skal stå.
  assert.match(a.detalj.join(' '), /egenlasten som er lagt inn/);
  assert.match(a.detalj.join(' '), /rundet opp, er det virkelige løftet større/);
  // 2 opplegg og terrassetak: ikke løft av vertikal last.
  assert.equal(finn(kjor(base).ks, 'a18').status, 'ok');
  assert.match(finn(kjor(base).ks, 'a18').tekst, /Vertikal last gir ikke løft ved 2 opplegg/);
  assert.equal(finn(kjor({ ...tak, supports: 3 }, 'beregnet').ks, 'a18').status, 'ok');
  // 3 opplegg med nyttelast og høy egenlast: ikke løft med tallene som er lagt inn, men punktet
  // står som info og oppgir egenlasten som gir løft: (1,5·0,9·8/(16·0,375·0,9) − 0,105)/2 = 0,95.
  const tung = kjor({ ...inp, gk: 1.5 }, 'manuell', { b: 90, h: 233 });
  assert.ok(tung.res.uplift.RendMin > 0);
  const b = finn(tung.ks, 'a18');
  assert.equal(b.status, 'info');
  assert.match(b.tekst, /lavere enn ca\. 0,95 kN\/m²/);
});

test('lastkombinasjonene i håndregningen: 6.10a med nyttelast alene er med ved samtidighet', () => {
  const hr = haandregning(base, { b: 140, h: 400 });
  assert.equal(hr.komb.length, 7);
  const aq = hr.komb[6];
  assert.deepEqual([aq.gG, aq.fs, aq.dur, aq.kmod], [1.35, 0, 'medium', 0.8]);
  // 1,35·1,28 + 0,9·1,5·0,7·8 = 9,288 kN/m
  assert.ok(Math.abs(aq.wd - 9.288) < 1e-9);
  assert.equal(haandregning({ ...base, simultaneous: false }, { b: 140, h: 400 }).komb.length, 5);
  // Kombinasjonen regnes likt i håndregningen og i programmet, også med stor egenlast og liten nyttelast.
  const inp = { ...base, gk: 6, qk: 1, sk: 0.5 };
  const res = compute(inp, { b: 140, h: 400 });
  const hr2 = haandregning(inp, { b: 140, h: 400 });
  const c = res.combos.find((k) => k.id === 'a-q');
  assert.equal(res.combos.indexOf(c), 6);
  assert.ok(rel(hr2.komb[6].wd, c.wd) < 1e-12);
  assert.ok(rel(hr2.komb[6].uM, c.uM) < 1e-12);
  assert.ok(rel(hr2.komb[6].uV, c.uV) < 1e-12);
  assert.ok(rel(hr2.komb[6].uC, c.uC) < 1e-12);
  for (const linje of kontroll(inp, res, {}).hand) assert.ok(linje.ok, linje.navn);
});

test('håndformlene: symboler med understrek, q_Ed for dimensjonerende last og spenn i nedbøyningskravet', () => {
  const { ks } = kjor(base);
  const formel = (navn) => ks.hand.find((x) => x.navn.startsWith(navn)).formel;
  assert.match(formel('Moment'), /^M_Ed = q_Ed·L²\/8 = 17,628·5,00²\/8 = 55,09 kNm$/);
  assert.match(formel('Skjærspenning'), /k_cr·b·h/);
  assert.match(formel('Skjærspenning'), /1,5·35 785\//);
  assert.match(formel('Utnyttelse oppleggstrykk'), /σ_c,90,d = R\/\(b·\(l_s \+ 30\)\)/);
  assert.match(formel('Utnyttelse oppleggstrykk'), /k_c,90·k_mod·f_c,90,k\/γ_M/);
  // Lastsummen i bruksgrense har eget symbol og blandes ikke med q_Ed eller snølasten s.
  assert.match(formel('Sluttnedbøyning'), /^w_fin = 5·q_fin·L⁴\/\(384·EI\), q_fin = /);
  assert.match(formel('Momentan nedbøyning'), /^w_inst = 5·q_inst·L⁴\/\(384·EI\), q_inst = /);
  assert.match(formel('Utnyttelse nedbøyning'), /Tillatt: spenn\/300 = 5 000\/300 = 16,67 mm; w_fin\/tillatt = 14,29\/16,67 = 85,7 %/);
  assert.match(formel('Krevd opplagerlengde'), /= 61,9 mm, rundes opp til 62 mm$/);
  // Nye linjer: karakteristiske oppleggskrefter per last.
  assert.match(formel('Karakteristisk oppleggskraft, nyttelast'), /q·L\/2 = 8,000·5,00\/2 = 20,00 kN/);
  // Ingen håndformel bruker w eller p om dimensjonerende last.
  for (const h of ks.hand) assert.ok(!/\bwd\b|\bw·|\bp·/.test(h.formel), h.formel);
  // 3 opplegg: feltlengden heter l, og koeffisientene for oppleggskreftene står i formelen.
  const tre = kjor({ ...base, supports: 3, L: 6 }, 'manuell', { b: 90, h: 266 }).ks;
  const f3 = (navn) => tre.hand.find((x) => x.navn.startsWith(navn)).formel;
  assert.match(f3('Moment'), /q_Ed·l²\/8/);
  assert.match(f3('Karakteristisk oppleggskraft endeopplegg, nyttelast'), /0,4375·q·l = 0,4375·8,000·3,00 = 10,50 kN \(nyttelast i ett felt\)/);
  assert.match(f3('Karakteristisk oppleggskraft midtopplegg, snø'), /1,25·s·l = 1,25·5,600·3,00 = 21,00 kN/);
  assert.match(f3('Sluttnedbøyning'), /Σ\(k_i·q_i\)·l⁴\/EI/);
  assert.match(f3('Utnyttelse nedbøyning'), /spenn\/300 = 3 000\/300/);
  // Terrassetak: ingen linjer for nyttelast, og ingen nulledd i lastkombinasjonen.
  const t = kjor(tak).ks;
  assert.ok(!t.hand.some((x) => /Karakteristisk oppleggskraft.*nyttelast/.test(x.navn)));
  assert.match(t.hand.find((x) => x.navn.startsWith('Dimensjonerende last')).formel, /^q_Ed = 1,20·g \+ 0,9·1,50·s = \d+,\d+ \+ \d+,\d+ = /);
});

test('senket skrift: tekstene er flate som standard og har understrek foran indekser med senket: true', () => {
  const res = compute(base, { b: 140, h: 400 });
  const flat = kontroll(base, res, {});
  const senket = kontroll(base, res, { senket: true });
  const alt = (ks) => ks.auto.flatMap((a) => [a.tittel, a.tekst, ...(a.detalj || [])]).join('\n');
  // Uten senket: ingen understrek i tittel, tekst eller detalj.
  assert.ok(!/_/.test(alt(flat)), alt(flat).split('\n').find((l) => /_/.test(l)));
  assert.equal(finn(flat, 'a16').tittel, 'Sprekkfaktor kcr');
  assert.match(finn(flat, 'a10').tekst, /KFI = 0,9/);
  // Med senket: indeksene er merket, og resten av teksten er lik.
  assert.equal(finn(senket, 'a16').tittel, 'Sprekkfaktor k_cr');
  assert.match(finn(senket, 'a10').tekst, /K_FI = 0,9/);
  assert.match(finn(senket, 'a01').tekst, /q_Ed·L/);
  assert.match(finn(senket, 'a14').tekst, /k_crit = 1,00/);
  assert.match(finn(senket, 'a08').detalj.join(' '), /G_mean = 650/);
  assert.equal(alt(senket).replace(/_(?=[A-Za-z0-9])/g, ''), alt(flat));
  // Status og håndformler er de samme.
  assert.deepEqual(senket.auto.map((a) => a.status), flat.auto.map((a) => a.status));
  assert.deepEqual(senket.hand, flat.hand);
});

test('utnyttelse nær 100 % vises med desimaler, slik at 100,4 % ikke leses som 100 %', () => {
  // L = 7 m i standardtilfellet: tabellverdien 140x600 er utnyttet 100,4 % (nedbøyning).
  const over = kjor({ ...base, L: 7 }, 'tabell');
  assert.ok(over.res.sectionUtil > 1 && over.res.sectionUtil < 1.005, String(over.res.sectionUtil));
  assert.equal(finn(over.ks, 'a06').status, 'feil');
  assert.match(finn(over.ks, 'a06').tekst, /nedbøyning 100,4 %/);
  assert.match(finn(over.ks, 'a06').detalj.join(' '), /Nedbøyning er utnyttet 100,4 %\./);
  assert.match(finn(over.ks, 'a13').tekst, /utnyttelse 100,4 %/);
  // Like under 100 %: vises ikke som 100 %.
  const under = kjor({ ...base, B: 3, L: 5 }, 'tabell');
  const u = under.res.sectionUtil;
  assert.ok(u < 1 && u > 0.995, String(u));
  assert.equal(finn(under.ks, 'a06').status, 'info');
  assert.match(finn(under.ks, 'a06').tekst, /99,6 %/);
  assert.ok(!/ 100 %/.test(finn(under.ks, 'a06').tekst));
});

test('oppleggstrykk: krevd opplagerlengde over 400 mm og fri avstand under 2h forklares', () => {
  // B = 8, L = 8, 3 opplegg, sk = 4,5, 115x466: 783 mm med kc,90 = 1,0.
  const inp = { ...base, B: 8, L: 8, supports: 3, sk: 4.5 };
  const res = compute(inp, { b: 115, h: 466 });
  const ks = kontroll(inp, res, {});
  const a06 = finn(ks, 'a06');
  assert.equal(a06.status, 'feil');
  assert.match(a06.detalj.join(' '), /krever 783 mm opplagerlengde regnet med kc,90 = 1,0/);
  assert.match(a06.detalj.join(' '), /kc,90 = 1,75 ikke gjelder for opplagerlengder over 400 mm/);
  assert.match(a06.detalj.join(' '), /bredere drager eller flere opplegg/);
  assert.match(finn(ks, 'a20').detalj.join(' '), /783 mm/);
  const linje = ks.hand.find((x) => x.navn === 'Krevd opplagerlengde');
  assert.ok(linje.ok);
  assert.match(linje.formel, /Med k_c,90 = 1,75: .* = 421,6 mm, over 400 mm/);
  assert.match(linje.formel, /Med k_c,90 = 1,0: .* = 782,9 mm, rundes opp til 783 mm \(midtopplegg\)/);
  // Fri avstand under 2h: kc,90 = 1,0 også for korte opplegg.
  const kort = { ...base, L: 2, supports: 3, supportLength: 300 };
  const resK = compute(kort, { b: 140, h: 666 });
  const ksK = kontroll(kort, resK, {});
  for (const h of ksK.hand) assert.ok(h.ok, h.navn);
  assert.match(ksK.hand.find((x) => x.navn === 'Utnyttelse oppleggstrykk').formel, /k_c,90 = 1,0 fordi fri avstand mellom oppleggene \(700 mm\) er under 2h/);
  assert.match(finn(ksK, 'a20').detalj.join(' '), /regnet med kc,90 = 1,0, fordi fri avstand mellom oppleggene er under 2h/);
  // Skjærkraften er redusert til null: det sies i klartekst, og punktet er minst info.
  const a15 = finn(ksK, 'a15');
  assert.equal(a15.status, 'info');
  assert.match(a15.tekst, /redusert til null/);
  assert.match(ksK.hand.find((x) => x.navn === 'Skjærkraft ved opplegg').formel, /redusert til 0 kN/);
});

test('snølast 0: lastkontrollen varsler, og punktet om snøopphopning sier at snø ikke er med', () => {
  const ks = kjor({ ...base, sk: 0 }, 'beregnet').ks;
  assert.equal(finn(ks, 'a17').status, 'advarsel');
  const a19 = finn(ks, 'a19');
  assert.equal(a19.status, 'info');
  assert.match(a19.tekst, /ikke regnet med snølast/);
  assert.ok(!/μ = /.test(a19.tekst));
});

test('lastforutsetningene: teksten påstår ikke at snølasten er rimelig, og virker for terrassetak', () => {
  const a = finn(kjor(base).ks, 'a17');
  assert.equal(a.status, 'ok');
  assert.ok(!/rimelig/i.test(a.tekst));
  assert.match(a.tekst, /ligger ikke under programmets kontrollverdier/);
  assert.match(a.tekst, /Snølasten på mark er ikke vurdert/);
  assert.match(a.detalj.join(' '), /slås opp for kommune/);
  const t = finn(kjor(tak).ks, 'a17');
  assert.equal(t.status, 'ok');
  assert.ok(!/nyttelast|qk/.test(t.tekst), t.tekst);
  // Uten samtidighet: begrunnelsen sier at ingen lest kilde avgjør spørsmålet.
  const u = finn(kjor({ ...base, simultaneous: false }, 'beregnet').ks, 'a17');
  assert.equal(u.status, 'advarsel');
  assert.match(u.detalj.join(' '), /Ingen lest kilde avgjør spørsmålet for terrasse og balkong/);
  assert.ok(!/NS-EN 1990 krever/i.test(u.detalj.join(' ')));
});

test('snøopphopning: alltid info eller advarsel når μ ≤ 0,8', () => {
  assert.equal(finn(kjor(base).ks, 'a19').status, 'info');
  assert.equal(finn(kjor(tak).ks, 'a19').status, 'advarsel');
  assert.equal(finn(kjor({ ...tak, mu: 0.6 }).ks, 'a19').status, 'advarsel');
  assert.match(finn(kjor(tak).ks, 'a19').tekst, /EN 1991-1-3 pkt\. 5\.3\.6, engelsk grunntekst/);
  assert.equal(finn(kjor({ ...tak, mu: 1.3 }).ks, 'a19').status, 'ok');
});

test('kildestatus: advarsel bare når en ukontrollert verdi inngår i kapasitets- eller nedbøyningskontrollen', () => {
  const t = statusTelling();
  const a = finn(kjor(base).ks, 'a22');
  const ukontrollert = PARAMETRE.filter((p) => p.status === 'ubekreftet');
  const iKontrollen = ukontrollert.filter((p) => p.kunAnslag !== true);
  assert.equal(a.status, iKontrollen.length > 0 ? 'advarsel' : 'info');
  // I dag er G_mean den eneste ukontrollerte verdien, og den brukes bare i orienterende anslag.
  assert.deepEqual(ukontrollert.map((p) => p.id), ['mat-gmean']);
  assert.equal(ukontrollert[0].kunAnslag, true);
  assert.equal(a.status, 'info');
  assert.ok(a.tekst.includes(`${t.ubekreftet} ikke kontrollert`));
  assert.ok(a.tekst.includes(`${t.lest} lest i kilden`));
  assert.ok(a.detalj.some((d) => /standardene .* er ikke lest/.test(d)));
  // Teksten sier hvilke verdier det gjelder, og at de ikke inngår i kontrollene.
  const d = a.detalj.join(' ');
  assert.match(d, /bare brukt i orienterende anslag: Skjærmodul Gmean \(650 N\/mm²\)/);
  assert.match(d, /inngår ikke i kapasitets- eller nedbøyningskontrollen/);
  assert.ok(!/<sub>/.test(d));
  // Bare verdier med status «ubekreftet» kan være merket kunAnslag.
  for (const p of PARAMETRE) if (p.kunAnslag) assert.equal(p.status, 'ubekreftet', p.id);
});

test('tabellkontrollene: utenfor tabell, avvik fra forutsetninger og tabellverdi som ikke består', () => {
  // Utenfor tabellen med tabell valgt → advarsel, og beregnet minimum er brukt.
  const ute = kjor({ ...base, B: 6.5, L: 4 }, 'tabell').ks;
  assert.equal(finn(ute, 'a11').status, 'advarsel');
  assert.match(finn(ute, 'a11').detalj.join(' '), /Beregnet minimum er brukt i stedet/);
  assert.ok(!finn(ute, 'a12') && !finn(ute, 'a13'));
  // Opprunding gir info.
  assert.equal(finn(kjor({ ...base, B: 3.2 }, 'beregnet').ks, 'a11').status, 'info');
  // Avvik fra forutsetningene: advarsel når tabellen er brukt, info ellers.
  assert.equal(finn(kjor(base, 'tabell').ks, 'a12').status, 'advarsel');
  assert.equal(finn(kjor(base, 'beregnet').ks, 'a12').status, 'info');
  assert.equal(finn(kjor({ ...base, simultaneous: false }, 'tabell').ks, 'a12').status, 'ok');
  // Tolkningen av 115x223 følger med.
  const tolk = finn(kjor({ ...base, B: 5, L: 6, supports: 3 }, 'tabell').ks, 'a12');
  assert.ok(tolk.detalj.some((d) => d.startsWith('Tolkning:') && d.includes('115x223')));
  // B = 6, L = 6, 2 opplegg: tabellverdien 140x500 består ikke med samtidig snø og nyttelast.
  const inp = { ...base, B: 6, L: 6 };
  const medTabell = kjor(inp, 'tabell').ks;
  assert.equal(finn(medTabell, 'a13').status, 'feil');
  assert.match(finn(medTabell, 'a13').detalj.join(' '), /Uten samtidighet er utnyttelsen/);
  assert.equal(finn(medTabell, 'a06').status, 'feil');
  assert.equal(finn(kjor(inp, 'beregnet').ks, 'a13').status, 'advarsel');
  // Uten samtidighet består den.
  assert.notEqual(finn(kjor({ ...inp, simultaneous: false }, 'tabell').ks, 'a13').status, 'feil');
});

test('forutsetningskontrollene reagerer på inndata', () => {
  const st = (inp, id, kilde = 'beregnet') => finn(kjor(inp, kilde).ks, id).status;
  // Klimaklasse: terrasse i klimaklasse 2 gir advarsel og viser utnyttelsen i klimaklasse 3.
  const kk = finn(kjor(base).ks, 'a09');
  assert.equal(kk.status, 'advarsel');
  assert.match(kk.detalj.join(' '), /klimaklasse 3 blir høyeste utnyttelse 115 %/);
  assert.equal(st(tak, 'a09'), 'ok');
  assert.equal(st({ ...tak, serviceClass: 3 }, 'a09'), 'advarsel'); // ubehandlet gran, værutsatt
  // Pålitelighetsklasse.
  assert.equal(st(base, 'a10'), 'info');
  assert.equal(st({ ...base, reliabilityClass: 2 }, 'a10'), 'advarsel');
  assert.match(finn(kjor(base).ks, 'a10').tekst, /variable laster \(nyttelast og snø\), ikke på egenlast/);
  // kcr.
  assert.equal(st(base, 'a16'), 'ok');
  assert.equal(st({ ...base, serviceClass: 3 }, 'a16'), 'info');
  assert.equal(st({ ...base, serviceClass: 3, kcr: 0.8 }, 'a16'), 'advarsel');
  assert.equal(st({ ...base, kcr: 1.0 }, 'a16'), 'advarsel');
  assert.equal(st({ ...base, kcr: 0.67 }, 'a16'), 'info');
  // Laster.
  assert.equal(st(base, 'a17'), 'ok');
  assert.equal(st({ ...base, qk: 2 }, 'a17'), 'advarsel');
  assert.equal(st({ ...base, sk: 0 }, 'a17'), 'advarsel');
  assert.equal(st({ ...base, simultaneous: false }, 'a17'), 'advarsel');
  assert.equal(st({ ...base, lwManual: true, loadWidth: 1.5 }, 'a17'), 'advarsel');
  assert.equal(st({ ...tak, lwManual: true, loadWidth: 2.42 }, 'a17'), 'ok'); // (4 + 0,4)²/8 = 2,42
  assert.equal(st({ ...tak, lwManual: true, loadWidth: 2.4 }, 'a17'), 'advarsel'); // B/2 + a er for lite
  // Nedbøyning mot momentan verdi.
  assert.equal(st({ ...base, deflType: 'inst' }, 'a07'), 'advarsel');
  // Vipping: 3 opplegg og «avstivet» gir advarsel om underkanten ved midtopplegget.
  assert.equal(st({ ...base, supports: 3 }, 'a14'), 'advarsel');
  assert.equal(st(base, 'a14', 'tabell'), 'ok'); // 140x400 vipper ikke selv uten avstivning
  assert.equal(st(base, 'a14'), 'info'); // 115x433: kcrit < 1 uten avstivning
  const slank = kontroll(base, compute(base, { b: 90, h: 500 }), {});
  assert.equal(finn(slank, 'a14').status, 'advarsel');
});

test('skjærkontroll uten reduksjon og skjærdeformasjon', () => {
  // 115x233, 3 opplegg, L = 6, B = 5: holder med redusert skjærkraft (87 %), ikke uten (104 %).
  const sec = { b: 115, h: 233 };
  const inp = { ...base, supports: 3, L: 6, B: 5 };
  const res = compute(inp, sec);
  const full = Math.max(...res.combos.map((c) => ((1.5 * c.Vmax * 1e3) / (0.8 * 115 * 233)) / c.fvd));
  assert.ok(res.govV.uV <= 1 && full > 1, `${res.govV.uV} / ${full}`);
  assert.equal(finn(kontroll(inp, res, {}), 'a15').status, 'advarsel');
  const uten = compute({ ...inp, shearReduction: false }, sec);
  const ksUten = kontroll({ ...inp, shearReduction: false }, uten, {});
  const a15 = finn(ksUten, 'a15');
  assert.equal(a15.status, 'ok');
  // Uten reduksjon er skjærutnyttelsen over 100 %, og det fanges av utnyttelseskontrollen.
  assert.ok(uten.govV.uV > 1);
  assert.equal(finn(ksUten, 'a06').status, 'feil');
  assert.match(a15.tekst, /ikke redusert/);
  // Skjærdeformasjon, standardtilfellet: 0,96·(13000/650)·(400/5000)² = 12,3 %.
  const a08 = finn(kjor(base).ks, 'a08');
  assert.match(a08.tekst, /12 %/);
  assert.match(a08.tekst, /fra 86 % til ca\. 96 %/);
  assert.equal(a08.status, 'info');
  assert.match(a08.detalj.join(' '), /ikke kontrollert mot kilde/);
  // Advarsel når nedbøyningskravet holder uten anslaget, men ikke med.
  const tung = { ...base, supports: 3, L: 6, gk: 1.5 };
  const resT = compute(tung, { b: 90, h: 233 });
  assert.ok(resT.sls.skjaerdef.overskrider);
  const a08t = finn(kontroll(tung, resT, {}), 'a08');
  assert.equal(a08t.status, 'advarsel');
  assert.match(a08t.detalj.join(' '), /overskrides nedbøyningskravet/);
  assert.match(a08t.detalj.join(' '), /vektet mellom 2,65 for last i begge felt og 1,49 for nyttelast i ett felt/);
  // Kort bjelke med lav utnyttelse: til orientering, ikke advarsel.
  const kort = { ...base, L: 2, supports: 3, supportLength: 300 };
  const a08k = finn(kontroll(kort, compute(kort, { b: 140, h: 666 }), {}), 'a08');
  assert.equal(a08k.status, 'info');
  assert.match(a08k.detalj.join(' '), /anslaget er usikkert/);
  // Beregnet minimum: KS-teksten sier at anslaget er tatt med i valget.
  const b = finn(kjor(base, 'beregnet').ks, 'a08');
  assert.match(b.detalj.join(' '), /Beregnet minimum er valgt slik at nedbøyningskravet holder også med anslaget/);
  // Skjærreduksjon som tar bort mer enn halvparten av skjærkraften, gir merknad (programmets eget valg).
  const hoy = { ...base, L: 3, supportLength: 300 };
  const resH = compute(hoy, { b: 140, h: 666 });
  const a15h = finn(kontroll(hoy, resH, {}), 'a15');
  assert.equal(a15h.status, 'info');
  assert.match(a15h.detalj.join(' '), /programmets eget valg/);
});

test('leveranse: dimensjoner utenfor prislisten og andre fasthetsklasser gir info', () => {
  const inp = { ...base, B: 6, L: 8, simultaneous: false };
  const a = finn(kontroll(inp, compute(inp, { b: 140, h: 666 }), {}), 'a23');
  assert.equal(a.status, 'info');
  assert.match(a.detalj.join(' '), /666 mm står ikke i Moelvens prisliste/);
  assert.equal(finn(kjor(base).ks, 'a23').status, 'ok');
  assert.equal(finn(kjor({ ...base, grade: 'GL32c' }).ks, 'a23').status, 'info');
  assert.equal(finn(kontroll(base, compute(base, { b: 100, h: 400 }), {}), 'a23').status, 'info');
});

test('manuell sjekkliste', () => {
  assert.equal(MANUELL_SJEKKLISTE.length, 27);
  const grupper = ['Geometri og modell', 'Laster', 'Materiale og utførelse', 'Opplegg og forbindelser', 'Det programmet ikke regner', 'Dokumentasjon'];
  MANUELL_SJEKKLISTE.forEach((p, i) => {
    assert.deepEqual(Object.keys(p).sort(), ['gruppe', 'id', 'tekst']);
    assert.equal(p.id, `m${String(i + 1).padStart(2, '0')}`);
    assert.ok(grupper.includes(p.gruppe), p.gruppe);
    assert.ok(p.tekst.length > 20);
  });
  // Alle gruppene er i bruk, i denne rekkefølgen.
  assert.deepEqual([...new Set(MANUELL_SJEKKLISTE.map((p) => p.gruppe))], grupper);
});

test('fingeravtrykk: FNV-1a 32-bit som 8 heksadesimale tegn', () => {
  // Kjente testvektorer for FNV-1a 32-bit.
  assert.equal(fnv1a(''), '811c9dc5');
  assert.equal(fnv1a('a'), 'e40c292c');
  assert.equal(fnv1a('foobar'), 'bf9cf968');
  // fingeravtrykk(obj) = FNV-1a av JSON.stringify(obj).
  assert.equal(fingeravtrykk('a'), fnv1a('"a"'));
  assert.equal(fingeravtrykk({ a: 1, b: [1, 2] }), fnv1a('{"a":1,"b":[1,2]}'));
  const f = fingeravtrykk({ inp: base, sec: { b: 140, h: 400 }, kilde: 'tabell', versjon: '0.2.0' });
  assert.match(f, /^[0-9a-f]{8}$/);
  // Endrede inndata gir nytt fingeravtrykk.
  assert.notEqual(f, fingeravtrykk({ inp: { ...base, L: 5.1 }, sec: { b: 140, h: 400 }, kilde: 'tabell', versjon: '0.2.0' }));
  assert.notEqual(f, fingeravtrykk({ inp: base, sec: { b: 140, h: 400 }, kilde: 'tabell', versjon: '0.2.1' }));
  // Rekkefølgen på nøklene spiller ingen rolle.
  assert.equal(fingeravtrykk({ a: 1, b: { c: 2, d: 3 } }), fingeravtrykk({ b: { d: 3, c: 2 }, a: 1 }));
  // Tegn utenfor ASCII (æøå) håndteres.
  assert.match(fingeravtrykk({ navn: 'Blåbærøya' }), /^[0-9a-f]{8}$/);
  assert.match(fingeravtrykk(undefined), /^[0-9a-f]{8}$/);
});

test('KS_GRUNNLAG viser til SAK10 og påstår ikke at interne rutiner er fulgt', () => {
  assert.match(KS_GRUNNLAG, /SAK10/);
  assert.match(KS_GRUNNLAG, /§ 10-1/);
  assert.match(KS_GRUNNLAG, /§ 12-3/);
  assert.ok(!/Bygg-Kon/.test(KS_GRUNNLAG));
  const setninger = KS_GRUNNLAG.split(/(?<=\.)\s+/).length;
  assert.ok(setninger >= 2 && setninger <= 4, `${setninger} setninger`);
  // Temaveilederen er fra 2013 og viser til TEK10; forskrift og veiledning er bare lest som sammendrag.
  assert.match(KS_GRUNNLAG, /temaveileder for uavhengig kontroll fra 2013 \(tabell 5\.5\), som viser til TEK10/);
  assert.match(KS_GRUNNLAG, /bare lest som sammendrag/);
  assert.ok(!/NS-EN 1990|standardene krever/.test(KS_GRUNNLAG));
  // Kildene bak teksten finnes i registeret (oppslag med nøkkel, ikke faste K-numre).
  assert.equal(KS_GRUNNLAG_KILDER.length, 3);
  const titler = KS_GRUNNLAG_KILDER.map((id) => KILDER.find((k) => k.id === id).tittel);
  assert.match(titler[0], /SAK10\) § 10-1/);
  assert.match(titler[1], /SAK10\) § 12-3/);
  assert.match(titler[2], /uavhengig kontroll/i);
  for (const id of KS_GRUNNLAG_KILDER.slice(0, 2)) assert.equal(KILDER.find((k) => k.id === id).lest, 'sammendrag');
});

test('KS-tekstene bruker spenn/x om nedbøyning og «b × h» om tverrsnitt', () => {
  const tre = kjor({ ...base, supports: 3, L: 6 }, 'beregnet').ks;
  const a07 = finn(tre, 'a07');
  assert.match(a07.tekst, /\(spenn\/\d+\)/);
  assert.match(a07.tekst, /Tillatt 10,0 mm \(spenn\/300, spenn 3,00 m\)/);
  assert.ok(!/L\/\d/.test(a07.tekst));
  const slakk = finn(kjor({ ...base, deflLimit: 200 }, 'beregnet').ks, 'a07');
  assert.match(slakk.detalj.join(' '), /spenn\/200 er slakkere enn spenn\/300 \(L\/300 i Moelvens terrassetabell\)/);
  const std = kjor(base).ks;
  assert.match(finn(std, 'a06').tekst, /^Tverrsnitt 140 × 400 GL30c \(Moelvens tabell\)/);
  assert.match(finn(std, 'a11').tekst, /gir 140 × 400\./);
  assert.match(finn(std, 'a13').tekst, /Tabellverdi 140 × 400: .* Beregnet minimum 115 × 433: /);
  assert.match(finn(std, 'a23').tekst, /^140 × 400 GL30c/);
  // Gruppen for det som skal følges opp videre, heter «Videre prosjektering».
  assert.deepEqual([...new Set(std.auto.map((a) => a.gruppe))].sort(),
    ['Forutsetninger', 'Kilder', 'Kontrollregning', 'Resultat', 'Statikk', 'Tabell', 'Videre prosjektering']);
  // Sjekklisten viser til riktig sted for oppleggskreftene.
  assert.match(MANUELL_SJEKKLISTE.find((p) => /Søylene er dimensjonert/.test(p.tekst)).tekst, /trinn 3, «Oppleggskrefter til søyle og fundament»/);
});

test('ingen standarddimensjon består: teksten sier det, og påstår ikke at beregnet minimum er brukt', () => {
  // B = 6,5, L = 12, 2 opplegg: utenfor tabellen, og ingen standarddimensjon består.
  const inp = { ...base, B: 6.5, L: 12 };
  const tab = moelvenLookup(inp);
  const auto = autoSelect(inp);
  assert.equal(tab.inRange, false);
  assert.equal(auto.best, null);
  const res = compute(inp, { b: 140, h: 666 });
  const ks = kontroll(inp, res, { tab, tabRes: null, auto, valgtKilde: 'tabell', bruktKilde: 'beregnet' });
  assert.match(finn(ks, 'a06').tekst, /største standarddimensjon – ingen består; Moelvens tabell var valgt, men dekker ikke tilfellet/);
  const d = finn(ks, 'a11').detalj.join(' ');
  assert.match(d, /Ingen standarddimensjon består beregningen, så største standarddimensjon er vist i stedet/);
  assert.ok(!/Beregnet minimum er brukt i stedet/.test(d));
});
