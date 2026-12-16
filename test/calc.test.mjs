import test from 'node:test';
import assert from 'node:assert/strict';
import {
  beamCase, deflectionEI, compute, autoSelect, moelvenLookup, candidates, loadWidth, kfiFaktorer,
  SKJAERDEF, KC90_MAKS_LENGDE, SAMTIDIGHET_MERKNAD,
} from '../js/calc.js';
import { MOELVEN, PRODUCTS, VERSION, G_MEAN, sectionHeights } from '../js/data.js';

const near = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} ≉ ${b}`);

const base = {
  mode: 'terrasse', B: 4, L: 5, supports: 2,
  qk: 4.0, gk: 0.5, sk: 3.5, mu: 0.8, simultaneous: true,
  overhang: 0.5, lwManual: false, loadWidth: 2,
  product: 'impregnert', grade: 'GL30c',
  serviceClass: 2, reliabilityClass: 1,
  deflLimit: 300, deflType: 'fin',
  supportLength: 140, braced: true, kcr: null,
};

test('fritt opplagt bjelke: M = wL²/8, V = wL/2, δ = 5wL⁴/384EI', () => {
  const c = beamCase(4, 2, 10);
  near(Math.max(...c.M), 20);
  near(Math.max(...c.V), 20);
  near(c.R[0], 20);
  near(Math.max(...deflectionEI(c)), (5 * 10 * 4 ** 4) / 384, 1e-6);
});

test('kontinuerlig over to felt: MB = -wl²/8, RB = 1,25wl, δ ≈ wl⁴/185EI', () => {
  const c = beamCase(6, 3, 10);
  near(Math.min(...c.M), -11.25);
  near(c.R[0], 0.375 * 10 * 3);
  near(c.R[1], 1.25 * 10 * 3);
  near(c.M[c.M.length - 1], 0, 1e-9);
  const d = deflectionEI(c);
  near(Math.max(...d), (10 * 3 ** 4) / 184.6, 2e-3);
  // Nedbøyningen skal være null over midtopplegget.
  near(d[60], 0, 1e-9);
});

test('data: versjon, G_MEAN og dimensjoner som ikke står i prislisten', () => {
  assert.equal(VERSION, '0.2.0');
  assert.equal(G_MEAN, 650);
  assert.deepEqual(PRODUCTS.impregnert.ikkeIPrisliste, [166, 666]);
  assert.deepEqual(PRODUCTS.gran.ikkeIPrisliste, [675]);
  // Dimensjonene finnes fortsatt i seriene (de brukes i Moelvens terrassebrosjyre).
  for (const h of PRODUCTS.impregnert.ikkeIPrisliste) assert.ok(sectionHeights('impregnert').includes(h));
  for (const h of PRODUCTS.gran.ikkeIPrisliste) assert.ok(sectionHeights('gran').includes(h));
});

test('Moelven-tabellene har 30 rader hver, og alle høyder finnes i standardserien', () => {
  assert.equal(Object.keys(MOELVEN.terrasse).length, 30);
  assert.equal(Object.keys(MOELVEN.tak).length, 30);
  const imp = sectionHeights('impregnert');
  const gran = sectionHeights('gran');
  for (const row of Object.values(MOELVEN.terrasse)) for (const e of row) assert.ok(imp.includes(e.h), `impregnert ${e.h}`);
  for (const row of Object.values(MOELVEN.tak)) for (const e of row) assert.ok(gran.includes(e.h), `gran ${e.h}`);
});

test('tabelloppslag: B=4, L=5 gir 140x400 (2 opplegg) og 90x200 (3 opplegg)', () => {
  const a = moelvenLookup(base);
  assert.deepEqual([a.b, a.h], [140, 400]);
  const b = moelvenLookup({ ...base, supports: 3 });
  assert.deepEqual([b.b, b.h], [90, 200]);
  // Mellomverdier rundes opp.
  const c = moelvenLookup({ ...base, B: 3.2, L: 4.5 });
  assert.deepEqual([c.Bt, c.Lt, c.b, c.h], [4, 5, 140, 400]);
  const ute = moelvenLookup({ ...base, L: 9 });
  assert.equal(ute.inRange, false);
  assert.deepEqual(ute.notes, []);
});

test('håndregnet kontroll av 140x400, B=4, L=5, 2 opplegg', () => {
  const r = compute(base, { b: 140, h: 400 });
  // Linjelaster: g = 0,5·2 + 5·0,14·0,4 = 1,28; q = 4·2 = 8,0; s = 0,8·3,5·2 = 5,6
  near(r.loads.g, 1.28);
  near(r.loads.q, 8.0);
  near(r.loads.s, 5.6);
  // Dimensjonerende (KFI = 0,9 bare på variable laster):
  // 1,2·1,28 + 0,9·(1,5·8 + 1,5·0,7·5,6) = 1,536 + 0,9·17,88 = 1,536 + 16,092 = 17,628 kN/m
  const c = r.combos.find((k) => k.id === 'q+s');
  near(c.wd, 17.628);
  // M = 17,628·5²/8 = 55,0875 kNm
  near(c.MEd, 55.0875);
  // σ = M/W, W = 140·400²/6 = 3,7333·10⁶ mm³ → 14,756 N/mm²
  near(c.sigma, (55.0875 * 1e6) / ((140 * 400 * 400) / 6));
  near(c.sigma, 14.756, 1e-3);
  // f_md = 0,9·(600/400)^0,1·30/1,15 = 24,45 N/mm² → utnyttelse 0,6035
  near(c.fmd, (0.9 * 1.5 ** 0.1 * 30) / 1.15);
  near(r.govM.uM, 0.6035, 1e-3);
  // Sluttnedbøyning, nyttelast dominerende: 1,28·1,8 + 8·1,24 + 5,6·(0,7+0,2·0,8) = 17,04 kN/m
  // EI = 13000·140·400³/12·10⁻⁹ = 9706,7 kNm² → 5·17,04·5⁴/(384·9706,7)·1000 = 14,29 mm
  const EI = 13000 * ((140 * 400 ** 3) / 12) * 1e-9;
  near(r.sls.fin.max, ((5 * 17.04 * 5 ** 4) / (384 * EI)) * 1000);
  near(r.sls.fin.max, 14.286, 1e-3);
  // Momentan: 1,28 + 8 + 0,7·5,6 = 13,2 kN/m → 11,07 mm
  near(r.sls.inst.max, 11.067, 1e-3);
  assert.ok(r.ok);
});

test('KFI ganges bare med variable laster, ikke med egenlast', () => {
  assert.deepEqual(kfiFaktorer(1), { KFI: 0.9, egenlast: 1.0, variabel: 0.9 });
  assert.deepEqual(kfiFaktorer(2), { KFI: 1.0, egenlast: 1.0, variabel: 1.0 });
  const r1 = compute(base, { b: 140, h: 400 });
  const wd = (res, id) => res.combos.find((k) => k.id === id);
  // Pålitelighetsklasse 1, g = 1,28, q = 8,0, s = 5,6:
  // Bare egenlast: 1,35·1,28 = 1,728 (ikke 0,9·1,728 = 1,555)
  near(wd(r1, 'g').wd, 1.728);
  near(wd(r1, 'g').gd, 1.728);
  // Egenlast + nyttelast: 1,2·1,28 + 0,9·1,5·8 = 1,536 + 10,8 = 12,336
  near(wd(r1, 'q').wd, 12.336);
  near(wd(r1, 'q').gd, 1.536);
  near(wd(r1, 'q').qd, 10.8);
  // Egenlast + snø: 1,536 + 0,9·1,5·5,6 = 1,536 + 7,56 = 9,096
  near(wd(r1, 's').wd, 9.096);
  // 6.10a med begge: 1,35·1,28 + 0,9·(1,05·8 + 1,05·5,6) = 1,728 + 12,852 = 14,58
  near(wd(r1, 'a-qs').wd, 14.58);
  // Pålitelighetsklasse 2: 1,536 + 12 + 5,88 = 19,416; egenlasten er den samme som i klasse 1.
  const r2 = compute({ ...base, reliabilityClass: 2 }, { b: 140, h: 400 });
  near(wd(r2, 'q+s').wd, 19.416);
  near(wd(r2, 'q+s').gd, wd(r1, 'q+s').gd);
  near(wd(r2, 'g').wd, wd(r1, 'g').wd);
  assert.equal(r1.factors.KFI, 0.9);
  assert.equal(r2.factors.KFI, 1.0);
});

test('lastbredde: terrasse B/2, terrassetak (B + a)²/(2B), egendefinert', () => {
  near(loadWidth(base), 2.0);
  // B = 4, a = 0,5: 4,5²/8 = 2,53125 (B/2 + a ville gitt 2,5)
  near(loadWidth({ ...base, mode: 'tak' }), 2.53125, 1e-9);
  // B = 2, a = 1,5: 3,5²/4 = 3,0625 (B/2 + a ville gitt 2,5)
  near(loadWidth({ ...base, mode: 'tak', B: 2, overhang: 1.5 }), 3.0625, 1e-9);
  // Uten utstikk: B/2
  near(loadWidth({ ...base, mode: 'tak', overhang: 0 }), 2.0, 1e-9);
  // Egendefinert lastbredde overstyrer i begge moduser.
  near(loadWidth({ ...base, mode: 'tak', lwManual: true, loadWidth: 3.3 }), 3.3, 1e-9);
  near(loadWidth({ ...base, lwManual: true, loadWidth: 1.1 }), 1.1, 1e-9);
});

test('terrassetak: ingen nyttelast, lastbredde (B + a)²/(2B)', () => {
  const r = compute({ ...base, mode: 'tak', gk: 1.0, product: 'gran' }, { b: 140, h: 450 });
  near(r.loads.bw, 2.53125, 1e-9);
  assert.equal(r.loads.q, 0);
  // g = 1,0·2,53125 + 5·0,14·0,45 = 2,84625; s = 0,8·3,5·2,53125 = 7,0875
  near(r.loads.g, 2.84625, 1e-9);
  near(r.loads.s, 7.0875, 1e-9);
  // 1,2·2,84625 + 0,9·1,5·7,0875 = 3,4155 + 9,568125 = 12,983625 kN/m
  near(r.combos.find((k) => k.id === 's').wd, 12.983625, 1e-9);
});

test('skjærreduksjon ved opplegg kan slås av med shearReduction: false', () => {
  const sec = { b: 140, h: 400 };
  const std = compute(base, sec); // inndata mangler → behandles som true
  const paa = compute({ ...base, shearReduction: true }, sec);
  const av = compute({ ...base, shearReduction: false }, sec);
  const c = (r) => r.combos.find((k) => k.id === 'q+s');
  // Vmax = 17,628·5/2 = 44,07 kN. Redusert: 44,07 − 17,628·(0,400 + 0,140/2) = 44,07 − 8,285 = 35,785 kN
  near(c(std).Vmax, 44.07);
  near(c(std).Vred, 35.78484, 1e-6);
  near(c(paa).Vred, c(std).Vred, 1e-12);
  near(c(av).Vred, 44.07);
  assert.equal(c(av).Vred, c(av).Vmax);
  // τ uten reduksjon = 1,5·44070/(0,8·140·400) = 1,4756 N/mm²
  near(c(av).tau, (1.5 * 44070) / (0.8 * 140 * 400), 1e-6);
  assert.ok(av.govV.uV > std.govV.uV);
  assert.equal(std.factors.shearReduction, true);
  assert.equal(av.factors.shearReduction, false);
  // Bøyning og nedbøyning påvirkes ikke.
  near(av.govM.uM, std.govM.uM, 1e-12);
  near(av.sls.fin.max, std.sls.fin.max, 1e-12);
});

test('kcr: 0,8 i klimaklasse 1–2, 0,67 i klimaklasse 3, og kan overstyres', () => {
  const sec = { b: 140, h: 400 };
  assert.equal(compute({ ...base, serviceClass: 1 }, sec).factors.kcr, 0.8);
  assert.equal(compute(base, sec).factors.kcr, 0.8);
  assert.equal(compute({ ...base, serviceClass: 3 }, sec).factors.kcr, 0.67);
  assert.equal(compute({ ...base, serviceClass: 3 }, sec).factors.kcrAuto, 0.67);
  const o = compute({ ...base, serviceClass: 3, kcr: 0.8 }, sec);
  assert.equal(o.factors.kcr, 0.8);
  assert.equal(o.factors.kcrAuto, 0.67);
});

test('oppleggskrefter og løft, 2 opplegg', () => {
  const r = compute(base, { b: 140, h: 400 });
  // Dimensjonerende: 17,628·5/2 = 44,07 kN
  near(r.reactions.design.end, 44.07);
  assert.equal(r.reactions.design.mid, null);
  // Karakteristisk: g 1,28·2,5 = 3,2; q 8·2,5 = 20; s 5,6·2,5 = 14
  near(r.reactions.char.g.end, 3.2);
  near(r.reactions.char.q.end, 20);
  near(r.reactions.char.s.end, 14);
  assert.equal(r.reactions.char.g.mid, null);
  assert.equal(r.reactions.char.q.mid, null);
  assert.equal(r.reactions.char.s.mid, null);
  // Minste oppleggskraft: 0,9·1,28·5/2 = 2,88 kN (ikke løft)
  near(r.uplift.RendMin, 2.88);
  assert.equal(typeof r.uplift.note, 'string');
});

test('oppleggskrefter og løft, 3 opplegg (90x233, L = 6 m, l = 3 m)', () => {
  const inp = { ...base, supports: 3, L: 6 };
  const r = compute(inp, { b: 90, h: 233 });
  // g = 0,5·2 + 5·0,09·0,233 = 1,10485; q = 8,0; s = 5,6
  near(r.loads.g, 1.10485, 1e-9);
  // Karakteristisk: ende 0,375·w·l, midt 1,25·w·l; nyttelast i ett felt gir ende 0,4375·q·l
  near(r.reactions.char.g.end, 0.375 * 1.10485 * 3, 1e-9); // 1,2430
  near(r.reactions.char.g.mid, 1.25 * 1.10485 * 3, 1e-9); // 4,1432
  near(r.reactions.char.q.end, 10.5, 1e-9); // 0,4375·8·3
  near(r.reactions.char.q.mid, 30, 1e-9); // 1,25·8·3
  near(r.reactions.char.s.end, 6.3, 1e-9); // 0,375·5,6·3
  near(r.reactions.char.s.mid, 21, 1e-9); // 1,25·5,6·3
  // Dimensjonerende, kombinasjon q+s: gd = 1,2·1,10485 = 1,32582; qd = 0,9·12 = 10,8;
  // sd = 0,9·1,05·5,6 = 5,292; wd = 17,41782.
  // Ende (nyttelast i ett felt): (7·17,41782 − (1,32582 + 5,292))·3/16 = 21,620 kN
  // Midt: 1,25·17,41782·3 = 65,317 kN
  near(r.reactions.design.end, 21.62005, 1e-5);
  near(r.reactions.design.mid, 65.316825, 1e-6);
  // Løft: 0,375·0,9·1,10485·3 − 1,5·0,9·8·3/16 = 1,11866 − 2,025 = −0,90634 kN
  near(r.uplift.RendMin, -0.90634, 1e-4);
  assert.ok(r.uplift.RendMin < 0);
  // Samme svar fra statikken: 0,9·g i begge felt og 1,5·KFI·q i bare felt 2 → RA.
  const cs = beamCase(6, 3, 0.9 * 1.10485, 0.9 * 1.10485 + 1.5 * 0.9 * 8);
  near(r.uplift.RendMin, cs.R[0], 1e-9);
  // Pålitelighetsklasse 2: 1,11866 − 1,5·8·3/16 = 1,11866 − 2,25 = −1,13134 kN
  near(compute({ ...inp, reliabilityClass: 2 }, { b: 90, h: 233 }).uplift.RendMin, -1.13134, 1e-4);
  // Terrassetak har ingen nyttelast og får ikke løft av vertikal last.
  const tak = compute({ ...inp, mode: 'tak', gk: 1.0, product: 'gran' }, { b: 90, h: 270 });
  near(tak.uplift.RendMin, 0.375 * 0.9 * tak.loads.g * 3, 1e-9);
  assert.ok(tak.uplift.RendMin > 0);
});

test('moelvenLookup: merknadene er objekter { kind, text }', () => {
  const kinds = (t) => t.notes.map((n) => n.kind);
  const har = (t, re) => t.notes.some((n) => re.test(n.text));
  // Standard terrasse: bare merknaden om samtidighet.
  const std = moelvenLookup(base);
  assert.deepEqual(kinds(std), ['forutsetning']);
  // Samtidighet er programmets strenge tolkning, ikke noe en lest kilde avgjør.
  assert.ok(har(std, /Programmet regner snø og nyttelast samtidig.*programmets strenge tolkning; ingen lest kilde avgjør spørsmålet.*Tabellen ser ut til å regne lastene hver for seg/));
  assert.ok(!har(std, /\(NS-EN 1990\)/));
  assert.equal(std.notes[0].text, SAMTIDIGHET_MERKNAD);
  for (const n of std.notes) assert.deepEqual(Object.keys(n).sort(), ['kind', 'text']);
  // Uten samtidighet er det ingen avvik fra forutsetningene.
  assert.deepEqual(moelvenLookup({ ...base, simultaneous: false }).notes, []);
});

test('moelvenLookup: tolkningen av 115x223 følger alltid med når raden treffes', () => {
  const t = moelvenLookup({ ...base, B: 5, L: 6, supports: 3, simultaneous: false });
  assert.deepEqual([t.b, t.h], [115, 233]);
  assert.equal(t.flagged, true);
  assert.equal(t.printed, '115x223');
  assert.deepEqual(t.notes.map((n) => n.kind), ['tolkning']);
  assert.match(t.notes[0].text, /115x223/);
  assert.match(t.notes[0].text, /115x233/);
  // Også når B og L rundes opp til raden, og sammen med andre merknader.
  const u = moelvenLookup({ ...base, B: 4.5, L: 5.5, supports: 3, grade: 'GL28c' });
  assert.equal(u.notes.filter((n) => n.kind === 'tolkning').length, 1);
  assert.ok(u.notes.filter((n) => n.kind === 'forutsetning').length >= 2);
  // Andre rader har ikke tolkningen.
  const v = moelvenLookup({ ...base, B: 5, L: 6, supports: 2 });
  assert.equal(v.flagged, false);
  assert.equal(v.notes.filter((n) => n.kind === 'tolkning').length, 0);
});

test('moelvenLookup: nye forutsetningsmerknader', () => {
  const har = (inp, re) => moelvenLookup(inp).notes.some((n) => n.kind === 'forutsetning' && re.test(n.text));
  const terr = { ...base, simultaneous: false };
  const tak = { ...base, mode: 'tak', gk: 1.0, product: 'gran', overhang: 0.4 };
  assert.deepEqual(moelvenLookup(tak).notes, []);
  // Takutstikk: tabellen sier under 500 mm, så nøyaktig 0,5 m gir merknad.
  assert.ok(har({ ...tak, overhang: 0.5 }, /takutstikk under 500 mm/));
  assert.ok(har({ ...tak, overhang: 0.8 }, /takutstikk under 500 mm/));
  assert.ok(!har({ ...tak, overhang: 0.49 }, /takutstikk/));
  // Nedbøyningskrav.
  assert.ok(har({ ...terr, deflLimit: 400 }, /nedbøyningskrav L\/300/));
  // Merknadene sier hva brukeren har valgt, slik at avviket kan leses uten å lete i skjemaet.
  assert.ok(har({ ...terr, deflLimit: 400 }, /spenn\/400/));
  assert.ok(har({ ...terr, sk: 6.0 }, /Her er snølasten på mark 6,0 kN\/m²/));
  assert.ok(har({ ...terr, qk: 5 }, /Her er nyttelasten 5,0 kN\/m²/));
  assert.ok(har({ ...terr, serviceClass: 3 }, /Her er klimaklasse 3 valgt/));
  assert.ok(har({ ...terr, deflType: 'inst' }, /momentan nedbøyning/));
  assert.ok(har({ ...tak, deflLimit: 250 }, /oppgir ikke nedbøyningskrav for terrassetak/));
  // Fasthetsklasse: brosjyren oppgir ikke klasse.
  assert.ok(har({ ...terr, grade: 'GL28c' }, /oppgir ikke fasthetsklasse.*GL30c.*FDV/));
  // Formfaktor.
  assert.ok(har({ ...terr, mu: 1.2 }, /μ = 0,8/));
  // Lastbredde og egenlast dekke er programmets antakelser, ikke tabellforutsetninger.
  const lw = moelvenLookup({ ...terr, lwManual: true }).notes.find((n) => /lastbredde/i.test(n.text));
  assert.match(lw.text, /Brosjyren oppgir ikke lastbredde\. Programmet antar/);
  const gk = moelvenLookup({ ...terr, gk: 0.8 }).notes.find((n) => /egenlast/i.test(n.text));
  assert.match(gk.text, /Brosjyren oppgir ikke egenlast.*Programmet antar 0,5/);
  // De opprinnelige merknadene finnes fortsatt.
  assert.ok(har({ ...terr, sk: 6.0 }, /snølast under 6,0/));
  assert.ok(har({ ...terr, qk: 5 }, /nyttelast 4,0/));
  assert.ok(har({ ...terr, product: 'gran' }, /trykkimpregnert/));
  assert.ok(har({ ...terr, serviceClass: 3 }, /klimaklasse 2/));
  assert.ok(har({ ...terr, reliabilityClass: 2 }, /pålitelighetsklasse 1/));
  assert.ok(har({ ...tak, gk: 1.2 }, /egenvekt tak 1,0/));
  assert.ok(har({ ...tak, product: 'impregnert' }, /ubehandlet gran/));
});

test('automatisk valg gir et tverrsnitt som består, og ingen mindre gjør det', () => {
  const { best, perWidth, utenSkjaerdef, skjaerdefMedregnet } = autoSelect(base);
  assert.ok(best.result.ok);
  const list = candidates('impregnert');
  const idx = list.findIndex((c) => c.b === best.section.b && c.h === best.section.h);
  assert.ok(best.section.h / best.section.b <= 5);
  // Mindre tverrsnitt består ikke, er for slanke, eller holder ikke nedbøyningskravet med anslått skjærdeformasjon.
  for (const c of list.slice(0, idx)) {
    const r = compute(base, c);
    assert.ok(!r.ok || c.h / c.b > 5 || r.sls.skjaerdef.uDef > 1);
  }
  assert.ok(Object.keys(perWidth).length >= 1);
  assert.equal(skjaerdefMedregnet, true);
  assert.ok(best.result.sls.skjaerdef.uDef <= 1);
  assert.ok(utenSkjaerdef.result.okSection);
});

test('automatisk valg tar med anslått skjærdeformasjon, og bare i retning større tverrsnitt', () => {
  let ulike = 0;
  for (const supports of [2, 3]) for (const B of [2, 4, 6]) for (const L of [3, 5, 8]) {
    const inp = { ...base, supports, B, L };
    const a = autoSelect(inp);
    if (!a.best) continue;
    assert.ok(a.utenSkjaerdef, `B=${B} L=${L}`);
    const med = a.best.section;
    const uten = a.utenSkjaerdef.section;
    assert.ok(med.b * med.h >= uten.b * uten.h, `B=${B} L=${L}: ${med.b}x${med.h} mot ${uten.b}x${uten.h}`);
    if (a.skjaerdefMedregnet) assert.ok(a.best.result.sls.skjaerdef.uDef <= 1);
    if (med.b !== uten.b || med.h !== uten.h) {
      ulike++;
      // Tverrsnittet uten anslaget består kontrollene, men ikke nedbøyningskravet med anslaget.
      assert.ok(a.utenSkjaerdef.result.okSection);
      assert.ok(a.utenSkjaerdef.result.sls.skjaerdef.overskrider);
    }
  }
  assert.ok(ulike >= 1, 'anslaget endret ikke valget i noe tilfelle');
});

test('anslag på skjærdeformasjon: 0,96·(E/G)·(h/L)² ved 2 opplegg, vektet faktor ved 3 opplegg', () => {
  assert.deepEqual(SKJAERDEF, { fritt: 0.96, toFelt: 2.65, ettFelt: 1.49 });
  const r = compute(base, { b: 140, h: 400 });
  // 0,96·(13000/650)·(400/5000)² = 0,12288
  near(r.sls.skjaerdef.kS, 0.12288, 1e-9);
  assert.equal(r.sls.skjaerdef.faktor, 0.96);
  near(r.sls.skjaerdef.uDef, r.sls.uDef * 1.12288, 1e-12);
  assert.equal(r.sls.skjaerdef.overskrider, false);
  // Anslaget endrer ikke selve kontrollen.
  assert.equal(r.checks.find((k) => k.key === 'D').u, r.sls.uDef);
  // 3 opplegg: faktoren ligger mellom verdien for ett felt og for begge felt.
  const r3 = compute({ ...base, supports: 3, L: 6 }, { b: 90, h: 233 });
  assert.ok(r3.sls.skjaerdef.faktor > SKJAERDEF.ettFelt && r3.sls.skjaerdef.faktor < SKJAERDEF.toFelt);
  // Terrassetak har ingen nyttelast: bare last i begge felt.
  const t3 = compute({ ...base, mode: 'tak', gk: 1.0, product: 'gran', supports: 3, L: 6 }, { b: 90, h: 270 });
  near(t3.sls.skjaerdef.faktor, SKJAERDEF.toFelt, 1e-12);
  // overskrider: nedbøyningskontrollen holder, men ikke med anslaget.
  const g = compute({ ...base, supports: 3, L: 6, gk: 1.5 }, { b: 90, h: 233 });
  assert.ok(g.sls.uDef <= 1 && g.sls.skjaerdef.uDef > 1);
  assert.equal(g.sls.skjaerdef.overskrider, true);
});

test('med samtidighet er 6.10a også med for nyttelast alene (halvårslast)', () => {
  const r = compute(base, { b: 140, h: 400 });
  assert.deepEqual(r.combos.map((c) => c.id), ['g', 'q', 's', 'q+s', 's+q', 'a-qs', 'a-q']);
  const c = r.combos.find((k) => k.id === 'a-q');
  assert.equal(c.eq, '6.10a');
  assert.equal(c.dur, 'medium');
  assert.equal(c.kmod, 0.8);
  // 1,35·1,28 + 0,9·1,5·0,7·8 = 1,728 + 7,56 = 9,288 kN/m
  near(c.wd, 9.288, 1e-9);
  near(c.qd, 7.56, 1e-9);
  assert.equal(c.sd, 0);
  // Uten samtidighet er settet uendret: 6.10a for hver last for seg.
  const u = compute({ ...base, simultaneous: false }, { b: 140, h: 400 });
  assert.deepEqual(u.combos.map((k) => k.id), ['g', 'q', 's', 'a-q', 'a-s']);
  near(u.combos.find((k) => k.id === 'a-q').wd, c.wd, 1e-12);
  // Kombinasjonen gir høyere utnyttelse enn 6.10b med nyttelast først når egenlasten er mer enn
  // 3·KFI ganger nyttelasten. Stor egenlast og liten nyttelast: g = 6·2 + sw, q = 1·2.
  const tung = compute({ ...base, gk: 6, qk: 1, sk: 0.5 }, { b: 140, h: 400 });
  const aq = tung.combos.find((k) => k.id === 'a-q');
  const q = tung.combos.find((k) => k.id === 'q');
  assert.ok(tung.loads.g > 3 * 0.9 * tung.loads.q);
  assert.ok(aq.uM > q.uM);
  // … men da gir egenlast alene (permanent last, kmod 0,6) enda høyere utnyttelse.
  assert.ok(tung.combos.find((k) => k.id === 'g').uM > aq.uM);
  const lett = compute(base, { b: 140, h: 400 });
  assert.ok(lett.combos.find((k) => k.id === 'a-q').uM < lett.combos.find((k) => k.id === 'q').uM);
});

test('6.10a med nyttelast alene blir ikke dimensjonerende med kmod-verdiene i programmet', () => {
  // Egen utledning: kombinasjonen slår 6.10b med nyttelast bare når g > 3·KFI·q, og slår egenlast
  // alene bare når g < 2,33·KFI·q (klimaklasse 1–2) eller g < 2,59·KFI·q (klimaklasse 3).
  // Begge deler kan ikke gjelde samtidig. Testen dokumenterer det over et bredt utvalg.
  let antall = 0;
  for (const supports of [2, 3]) for (const serviceClass of [1, 2, 3]) for (const reliabilityClass of [1, 2]) {
    for (const gk of [0.3, 1, 3, 6, 12, 30]) for (const qk of [0.5, 1, 4]) for (const sk of [0, 0.5, 3.5]) {
      const r = compute({ ...base, supports, L: 6, serviceClass, reliabilityClass, gk, qk, sk }, { b: 140, h: 400 });
      const aq = r.combos.find((k) => k.id === 'a-q');
      for (const key of ['uM', 'uV', 'uC']) {
        const storst = Math.max(...r.combos.filter((k) => k.id !== 'a-q').map((k) => k[key]));
        assert.ok(aq[key] < storst, `${key}: gk=${gk} qk=${qk} sk=${sk} kk=${serviceClass}`);
      }
      antall++;
    }
  }
  assert.equal(antall, 2 * 3 * 2 * 6 * 3 * 3);
});

test('kc,90 = 1,75 gjelder bare opplagerlengde ≤ 400 mm, også for krevd opplagerlengde', () => {
  assert.equal(KC90_MAKS_LENGDE, 400);
  // Standardtilfellet: 44 070/(140·1,75·1,9565) − 30 = 61,9 mm
  const r = compute(base, { b: 140, h: 400 });
  near(r.govC.lReq, 61.937, 1e-4);
  assert.equal(r.govC.lReqKc90, 1.75);
  assert.equal(r.govC.lReqOver400, false);
  // B = 8, L = 8, 3 opplegg, sk = 4,5, 115x466: med kc,90 = 1,75 blir kravet 422 mm (over 400 mm),
  // og da gjelder ikke 1,75. Med kc,90 = 1,0: 189 648/(115·1,9565) − 60 = 783 mm.
  const stor = compute({ ...base, B: 8, L: 8, supports: 3, sk: 4.5 }, { b: 115, h: 466 });
  const c = stor.govC;
  const fc90d = (0.9 * 2.5) / 1.15;
  near((c.Rmid * 1e3) / (115 * 1.75 * fc90d) - 60, 421.645, 1e-4);
  near(c.lReq, (c.Rmid * 1e3) / (115 * fc90d) - 60, 1e-9);
  near(c.lReq, 782.879, 1e-4);
  assert.equal(c.lReqKc90, 1.0);
  assert.equal(c.lReqOver400, true);
  assert.equal(stor.okBearing, false);
  // Et opplegg på krevd lengde består faktisk kontrollen (med kc,90 = 1,0).
  const lang = compute({ ...base, B: 8, L: 8, supports: 3, sk: 4.5, supportLength: 783 }, { b: 115, h: 466 });
  assert.equal(lang.factors.kc90, 1.0);
  assert.ok(lang.okBearing, `uC = ${lang.govC.uC}`);
  // Og 422 mm, som den gamle formelen ga, består ikke.
  const kort = compute({ ...base, B: 8, L: 8, supports: 3, sk: 4.5, supportLength: 422 }, { b: 115, h: 466 });
  assert.equal(kort.factors.kc90, 1.0);
  assert.equal(kort.okBearing, false);
});

test('kc,90 = 1,0 når fri avstand mellom oppleggene er under 2h', () => {
  // L = 2 m, 3 opplegg: feltlengde 1000 mm. Med ls = 300 mm er fri avstand 700 mm < 2·666 mm.
  const inp = { ...base, L: 2, supports: 3, supportLength: 300 };
  const r = compute(inp, { b: 140, h: 666 });
  assert.equal(r.factors.l1, 700);
  assert.equal(r.factors.l1Ok, false);
  assert.equal(r.factors.kc90, 1.0);
  assert.equal(r.govC.lReqKc90, 1.0);
  // Standardtilfellet: 5000 − 140 = 4860 mm ≥ 800 mm.
  const std = compute(base, { b: 140, h: 400 });
  assert.equal(std.factors.l1, 4860);
  assert.equal(std.factors.l1Ok, true);
  assert.equal(std.factors.kc90, 1.75);
  // Hele lasten ligger innenfor h + ls/2 fra opplegget: skjærkraften er redusert til null.
  assert.equal(r.govV.Vred, 0);
});

test('løft: merknaden tar forbehold om egenlasten, og 2 opplegg gir ikke løft', () => {
  const tre = compute({ ...base, supports: 3, L: 6 }, { b: 90, h: 233 });
  assert.ok(tre.uplift.RendMin < 0);
  assert.match(tre.uplift.note, /egenlasten som er lagt inn/);
  assert.match(tre.uplift.note, /rundet opp/);
  // Høy egenlast skjuler løftet: 0,375·0,9·g ≥ 1,5·KFI·q/16.
  const tung = compute({ ...base, supports: 3, L: 6, gk: 1.5 }, { b: 90, h: 233 });
  assert.ok(tung.uplift.RendMin > 0);
  assert.match(tung.uplift.note, /kan det likevel bli løft/);
  // Uten nyttelast (terrassetak) gir vertikal last ikke løft.
  const tak = compute({ ...base, mode: 'tak', gk: 1.0, product: 'gran', supports: 3, L: 6 }, { b: 90, h: 270 });
  assert.match(tak.uplift.note, /Uten nyttelast gir vertikal last ikke løft/);
});

test('klimaklasse 3 gir høyere utnyttelse enn klimaklasse 2', () => {
  const a = compute(base, { b: 140, h: 400 });
  const b = compute({ ...base, serviceClass: 3 }, { b: 140, h: 400 });
  assert.ok(b.maxUtil > a.maxUtil);
});

test('resultatet fra compute() har fortsatt alle de opprinnelige feltene', () => {
  const r = compute(base, { b: 140, h: 400 });
  for (const k of ['sec', 'mat', 'A', 'W', 'I', 'EI', 'span', 'nSup', 'L', 'loads', 'factors', 'combos',
    'govM', 'govV', 'govC', 'govUls', 'sls', 'checks', 'gov', 'maxUtil', 'sectionUtil', 'okSection',
    'okBearing', 'ok', 'reactions', 'uplift']) assert.ok(k in r, k);
  for (const k of ['bw', 'sw', 'g', 'q', 's']) assert.ok(k in r.loads, k);
  for (const k of ['KFI', 'kdef', 'kh', 'kcr', 'kcrit', 'kc90', 'lefEnd', 'lefMid', 'kmodTable']) assert.ok(k in r.factors, k);
  for (const k of ['x', 'inst', 'fin', 'used', 'allow', 'uDef']) assert.ok(k in r.sls, k);
  // Felt som er lagt til i 0.2.0.
  for (const k of ['l1', 'l1Ok']) assert.ok(k in r.factors, k);
  assert.deepEqual(Object.keys(r.sls.skjaerdef).sort(), ['faktor', 'kS', 'overskrider', 'uDef']);
  for (const k of ['lReq', 'lReqKc90', 'lReqOver400']) assert.ok(k in r.govC, k);
});
