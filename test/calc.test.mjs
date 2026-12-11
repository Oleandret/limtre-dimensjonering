import test from 'node:test';
import assert from 'node:assert/strict';
import { beamCase, deflectionEI, compute, autoSelect, moelvenLookup, candidates } from '../js/calc.js';
import { MOELVEN, sectionHeights } from '../js/data.js';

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

test('Moelven-tabellene har 30 rader hver, og alle høyder finnes i lagerserien', () => {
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
  assert.equal(moelvenLookup({ ...base, L: 9 }).inRange, false);
});

test('håndregnet kontroll av 140x400, B=4, L=5, 2 opplegg', () => {
  const r = compute(base, { b: 140, h: 400 });
  // Linjelaster: g = 0,5·2 + 5·0,14·0,4 = 1,28; q = 8,0; s = 0,8·3,5·2 = 5,6
  near(r.loads.g, 1.28);
  near(r.loads.q, 8.0);
  near(r.loads.s, 5.6);
  // Dimensjonerende: 0,9·(1,2·1,28 + 1,5·8 + 1,5·0,7·5,6) = 17,474 kN/m
  const c = r.combos.find((k) => k.id === 'q+s');
  near(c.wd, 17.4744);
  near(c.MEd, (17.4744 * 25) / 8);
  // σ = M/W, W = 140·400²/6
  near(c.sigma, (((17.4744 * 25) / 8) * 1e6) / ((140 * 400 * 400) / 6));
  // f_md = 0,9·(600/400)^0,1·30/1,15
  near(c.fmd, (0.9 * 1.5 ** 0.1 * 30) / 1.15);
  // Sluttnedbøyning, nyttelast dominerende: 1,28·1,8 + 8·1,24 + 5,6·(0,7+0,2·0,8) = 17,04 kN/m
  const EI = 13000 * ((140 * 400 ** 3) / 12) * 1e-9;
  near(r.sls.fin.max, ((5 * 17.04 * 5 ** 4) / (384 * EI)) * 1000);
  assert.ok(r.ok);
});

test('automatisk valg gir et tverrsnitt som består, og ingen mindre gjør det', () => {
  const { best, perWidth } = autoSelect(base);
  assert.ok(best.result.ok);
  const list = candidates('impregnert');
  const idx = list.findIndex((c) => c.b === best.section.b && c.h === best.section.h);
  assert.ok(best.section.h / best.section.b <= 5);
  for (const c of list.slice(0, idx)) assert.ok(!compute(base, c).ok || c.h / c.b > 5);
  assert.ok(Object.keys(perWidth).length >= 1);
});

test('klimaklasse 3 gir høyere utnyttelse enn klimaklasse 2', () => {
  const a = compute(base, { b: 140, h: 400 });
  const b = compute({ ...base, serviceClass: 3 }, { b: 140, h: 400 });
  assert.ok(b.maxUtil > a.maxUtil);
});

test('terrassetak: ingen nyttelast, lastbredde B/2 + utstikk', () => {
  const r = compute({ ...base, mode: 'tak', gk: 1.0, product: 'gran' }, { b: 140, h: 450 });
  near(r.loads.bw, 2.5);
  assert.equal(r.loads.q, 0);
});
