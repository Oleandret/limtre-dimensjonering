// Beregningskjerne: statikk for drager på 2 eller 3 opplegg og kontroller etter NS-EN 1995-1-1.
// Enheter: kN og m i statikken, N og mm i spenningskontrollene.

import {
  GLULAM, KMOD, KDEF, PSI, GAMMA_M, DENSITY, PRODUCTS, MOELVEN, sectionHeights,
} from './data.js';

export function loadWidth(inp) {
  if (inp.lwManual) return inp.loadWidth;
  return inp.mode === 'tak' ? inp.B / 2 + inp.overhang : inp.B / 2;
}

/**
 * Snittkrefter for jevnt fordelt last.
 * 2 opplegg: fritt opplagt, spenn L, last w1.
 * 3 opplegg: kontinuerlig over to like felt L/2, last w1 i felt 1 og w2 i felt 2.
 */
export function beamCase(L, nSup, w1, w2 = w1, n = 120) {
  const x = [], M = [], V = [];
  let R;
  if (nSup === 2) {
    const RA = (w1 * L) / 2;
    R = [RA, RA];
    for (let i = 0; i <= n; i++) {
      const xi = (L * i) / n;
      x.push(xi);
      M.push(RA * xi - (w1 * xi * xi) / 2);
      V.push(RA - w1 * xi);
    }
  } else {
    const l = L / 2;
    const half = n / 2;
    const MB = (-(w1 + w2) * l * l) / 16;
    const RA = (w1 * l) / 2 + MB / l;
    const RC = (w2 * l) / 2 + MB / l;
    const RB = (w1 + w2) * l - RA - RC;
    R = [RA, RB, RC];
    for (let i = 0; i <= half; i++) {
      const xi = (l * i) / half;
      x.push(xi);
      M.push(RA * xi - (w1 * xi * xi) / 2);
      V.push(RA - w1 * xi);
    }
    const VB = RA - w1 * l + RB;
    for (let i = 0; i <= half; i++) {
      const t = (l * i) / half;
      x.push(l + t);
      M.push(MB + VB * t - (w2 * t * t) / 2);
      V.push(VB - w2 * t);
    }
  }
  return { x, M, V, R };
}

/**
 * Nedbøyning × EI (kNm³), positiv nedover, ved dobbel integrasjon av momentet.
 * Momentet er en parabel mellom punktene (jevnt fordelt last), så integrasjonen er eksakt.
 */
export function deflectionEI({ x, M, V }) {
  const n = x.length;
  const I1 = new Array(n).fill(0);
  const I2 = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const dx = x[i] - x[i - 1];
    if (dx === 0) { I1[i] = I1[i - 1]; I2[i] = I2[i - 1]; continue; }
    const M0 = M[i - 1], V0 = V[i - 1];
    const w = (V0 - V[i]) / dx;
    I1[i] = I1[i - 1] + M0 * dx + (V0 * dx ** 2) / 2 - (w * dx ** 3) / 6;
    I2[i] = I2[i - 1] + I1[i - 1] * dx + (M0 * dx ** 2) / 2 + (V0 * dx ** 3) / 6 - (w * dx ** 4) / 24;
  }
  const L = x[n - 1];
  return x.map((xi, i) => -I2[i] + (xi / L) * I2[n - 1]);
}

function buildCombos(q, s, simultaneous) {
  const p0q = PSI.nyttelast[0];
  const p0s = PSI.sno[0];
  const list = [{ id: 'g', eq: '6.10a', name: 'Egenlast', gG: 1.35, vq: 0, vs: 0, dur: 'permanent' }];
  if (q > 0) {
    list.push({ id: 'q', eq: '6.10b', name: 'Egenlast + nyttelast', gG: 1.2, vq: 1.5 * q, vs: 0, dur: 'medium' });
  }
  if (s > 0) {
    list.push({ id: 's', eq: '6.10b', name: 'Egenlast + snø', gG: 1.2, vq: 0, vs: 1.5 * s, dur: 'short' });
  }
  if (q > 0 && s > 0 && simultaneous) {
    list.push(
      { id: 'q+s', eq: '6.10b', name: 'Egenlast + nyttelast + ψ₀·snø', gG: 1.2, vq: 1.5 * q, vs: 1.5 * p0s * s, dur: 'short' },
      { id: 's+q', eq: '6.10b', name: 'Egenlast + snø + ψ₀·nyttelast', gG: 1.2, vq: 1.5 * p0q * q, vs: 1.5 * s, dur: 'short' },
      { id: 'a-qs', eq: '6.10a', name: 'Egenlast + ψ₀·(nyttelast + snø)', gG: 1.35, vq: 1.5 * p0q * q, vs: 1.5 * p0s * s, dur: 'short' },
    );
  } else {
    if (q > 0) list.push({ id: 'a-q', eq: '6.10a', name: 'Egenlast + ψ₀·nyttelast', gG: 1.35, vq: 1.5 * p0q * q, vs: 0, dur: 'medium' });
    if (s > 0) list.push({ id: 'a-s', eq: '6.10a', name: 'Egenlast + ψ₀·snø', gG: 1.35, vq: 0, vs: 1.5 * p0s * s, dur: 'short' });
  }
  return list;
}

function kCrit(inp, mat, b, h, span) {
  if (inp.braced) return 1;
  const lef = (0.9 * span * 1000) + 2 * h; // jevnt fordelt last på trykksiden
  const sigmaCrit = (0.78 * b * b * mat.E005) / (h * lef);
  const lambda = Math.sqrt(mat.fmk / sigmaCrit);
  if (lambda <= 0.75) return 1;
  if (lambda <= 1.4) return 1.56 - 0.75 * lambda;
  return 1 / (lambda * lambda);
}

/** Full kontroll av ett tverrsnitt. */
export function compute(inp, sec) {
  const mat = GLULAM[inp.grade];
  const { b, h } = sec;
  const A = b * h;
  const W = (b * h * h) / 6;
  const I = (b * h ** 3) / 12;
  const EI = mat.E0mean * I * 1e-9; // kNm²
  const nSup = inp.supports;
  const L = inp.L;
  const span = nSup === 3 ? L / 2 : L;

  const bw = loadWidth(inp);
  const sw = DENSITY * A * 1e-6;
  const g = inp.gk * bw + sw;
  const q = inp.mode === 'tak' ? 0 : inp.qk * bw;
  const s = inp.mu * inp.sk * bw;

  const KFI = inp.reliabilityClass === 1 ? 0.9 : 1.0;
  const kmodTable = KMOD[inp.serviceClass];
  const kdef = KDEF[inp.serviceClass];
  const kh = h < 600 ? Math.min((600 / h) ** 0.1, 1.1) : 1;
  const kcr = inp.kcr ?? (inp.serviceClass === 3 ? 0.67 : 0.8);
  const kcrit = kCrit(inp, mat, b, h, span);
  const ls = inp.supportLength;
  const kc90 = ls <= 400 ? 1.75 : 1.0;
  const lefEnd = ls + Math.min(30, ls);
  const lefMid = ls + 2 * Math.min(30, ls);

  // --- Bruddgrense ---
  const combos = buildCombos(q, s, inp.simultaneous).map((c) => {
    const gd = KFI * c.gG * g;
    const qd = KFI * c.vq;
    const sd = KFI * c.vs;
    const wd = gd + qd + sd;
    // Nyttelast er fri last og kontrolleres også i bare ett felt. Snø ligger på hele drageren.
    const cases = [beamCase(L, nSup, wd, wd)];
    if (nSup === 3 && qd > 0) cases.push(beamCase(L, 3, wd, gd + sd));
    let Mpos = 0, Mneg = 0, Vmax = 0, Rend = 0, Rmid = 0;
    for (const cs of cases) {
      Mpos = Math.max(Mpos, ...cs.M);
      Mneg = Math.min(Mneg, ...cs.M);
      Vmax = Math.max(Vmax, ...cs.V.map(Math.abs));
      Rend = Math.max(Rend, cs.R[0], cs.R[cs.R.length - 1]);
      if (nSup === 3) Rmid = Math.max(Rmid, cs.R[1]);
    }
    const kmod = kmodTable[c.dur];
    const fmd = (kmod * kh * mat.fmk) / GAMMA_M;
    const fvd = (kmod * mat.fvk) / GAMMA_M;
    const fc90d = (kmod * mat.fc90k) / GAMMA_M;
    const MEd = Math.max(Mpos, -Mneg);
    const sigma = (MEd * 1e6) / W;
    // Last nærmere opplegget enn h fra oppleggskanten kan sees bort fra (NS-EN 1995-1-1, 6.1.7(3)).
    const Vred = Math.max(0, Vmax - (wd * (h + ls / 2)) / 1000);
    const tau = (1.5 * Vred * 1e3) / (kcr * b * h);
    const sigEnd = (Rend * 1e3) / (b * lefEnd);
    const sigMid = (Rmid * 1e3) / (b * lefMid);
    const sigC = Math.max(sigEnd, sigMid);
    const lReqEnd = (Rend * 1e3) / (b * kc90 * fc90d) - Math.min(30, ls);
    const lReqMid = (Rmid * 1e3) / (b * kc90 * fc90d) - 2 * Math.min(30, ls);
    return {
      ...c, wd, gd, qd, sd, kmod, fmd, fvd, fc90d, Mpos, Mneg, MEd, Vmax, Vred, Rend, Rmid,
      sigma, tau, sigC,
      uM: sigma / (kcrit * fmd),
      uV: tau / fvd,
      uC: sigC / (kc90 * fc90d),
      lReq: Math.max(lReqEnd, lReqMid, 0),
      diagram: cases[0],
    };
  });

  const pick = (key) => combos.reduce((a, c) => (c[key] > a[key] ? c : a), combos[0]);
  const govM = pick('uM');
  const govV = pick('uV');
  const govC = pick('uC');

  // --- Bruksgrense (nedbøyning) ---
  const unitCase = beamCase(L, nSup, 1, 1);
  const unitFull = deflectionEI(unitCase);
  const unitPat = nSup === 3 ? deflectionEI(beamCase(L, 3, 1, 0)) : unitFull;
  const xs = unitCase.x;
  const vars = [
    { key: 'q', w: q, psi: PSI.nyttelast, unit: unitPat },
    { key: 's', w: s, psi: PSI.sno, unit: unitFull },
  ].filter((v) => v.w > 0);

  const slsCases = [];
  if (vars.length === 0) slsCases.push({ lead: null, others: [] });
  for (const lead of vars) {
    const others = inp.simultaneous ? vars.filter((v) => v !== lead) : [];
    slsCases.push({ lead, others });
  }
  let inst = { max: 0, curve: xs.map(() => 0) };
  let fin = { max: 0, curve: xs.map(() => 0) };
  for (const { lead, others } of slsCases) {
    const ci = xs.map((_, i) => {
      let d = g * unitFull[i];
      if (lead) d += lead.w * lead.unit[i];
      for (const o of others) d += o.psi[0] * o.w * o.unit[i];
      return (d / EI) * 1000; // mm
    });
    const cf = xs.map((_, i) => {
      let d = g * (1 + kdef) * unitFull[i];
      if (lead) d += lead.w * (1 + lead.psi[2] * kdef) * lead.unit[i];
      for (const o of others) d += o.w * (o.psi[0] + o.psi[2] * kdef) * o.unit[i];
      return (d / EI) * 1000;
    });
    const mi = Math.max(...ci);
    const mf = Math.max(...cf);
    if (mi >= inst.max) inst = { max: mi, curve: ci };
    if (mf >= fin.max) fin = { max: mf, curve: cf };
  }
  const deflAllow = (span * 1000) / inp.deflLimit;
  const deflUsed = inp.deflType === 'inst' ? inst : fin;
  const uDef = deflUsed.max / deflAllow;

  const checks = [
    { key: 'M', label: 'Bøyning', u: govM.uM, combo: govM },
    { key: 'V', label: 'Skjær', u: govV.uV, combo: govV },
    { key: 'C', label: 'Oppleggstrykk', u: govC.uC, combo: govC },
    { key: 'D', label: 'Nedbøyning', u: uDef, combo: null },
  ];
  const gov = checks.reduce((a, c) => (c.u > a.u ? c : a), checks[0]);
  const govUls = [govM, govV, govC].reduce((a, c) =>
    (Math.max(c.uM, c.uV, c.uC) > Math.max(a.uM, a.uV, a.uC) ? c : a), govM);

  return {
    sec, mat, A, W, I, EI, span, nSup, L,
    loads: { bw, sw, g, q, s },
    factors: { KFI, kdef, kh, kcr, kcrit, kc90, lefEnd, lefMid, kmodTable },
    combos, govM, govV, govC, govUls,
    sls: { x: xs, inst, fin, used: deflUsed, allow: deflAllow, uDef },
    checks, gov,
    maxUtil: gov.u,
    // Tverrsnittet avgjør bøyning, skjær og nedbøyning. Oppleggstrykket løses med lengre opplegg.
    sectionUtil: Math.max(govM.uM, govV.uV, uDef),
    okSection: Math.max(govM.uM, govV.uV, uDef) <= 1.0,
    okBearing: govC.uC <= 1.0,
    ok: gov.u <= 1.0,
  };
}

/** Alle lagerførte tverrsnitt for produktet, sortert etter areal. */
export function candidates(productKey) {
  const p = PRODUCTS[productKey];
  const out = [];
  for (const b of p.widths) for (const h of sectionHeights(productKey)) out.push({ b, h });
  return out.sort((a, c) => a.b * a.h - c.b * c.h || a.h - c.h);
}

export const MAX_SLENDERNESS = 5; // største h/b for automatisk valg

/**
 * Minste tverrsnitt (etter areal) som består alle kontroller, og minste høyde per bredde.
 * Automatisk valg unngår svært slanke tverrsnitt (h/b > 5).
 */
export function autoSelect(inp) {
  let best = null;
  const perWidth = {};
  for (const c of candidates(inp.product)) {
    const slender = c.h / c.b > MAX_SLENDERNESS;
    if (perWidth[c.b] && (best || slender)) continue;
    const r = compute(inp, c);
    if (!r.okSection) continue;
    if (!best && !slender) best = { section: c, result: r };
    if (!perWidth[c.b]) perWidth[c.b] = { section: c, util: r.sectionUtil };
  }
  return { best, perWidth };
}

/** Oppslag i Moelvens dimensjoneringstabell. B og L rundes opp til nærmeste tabellverdi. */
export function moelvenLookup(inp) {
  const Bt = MOELVEN.Bs.find((v) => v >= inp.B - 1e-9);
  const Lt = MOELVEN.Ls.find((v) => v >= inp.L - 1e-9);
  if (!Bt || !Lt) {
    return { inRange: false, reason: 'Tabellen dekker B opp til 6 m og L opp til 8 m.' };
  }
  let col;
  const notes = [];
  if (inp.mode === 'terrasse') {
    col = inp.supports === 2 ? 0 : 1;
    if (inp.sk >= 6.0) notes.push('Tabellen gjelder snølast under 6,0 kN/m².');
    if (inp.qk > 4.0) notes.push('Tabellen forutsetter nyttelast 4,0 kN/m².');
    if (inp.product !== 'impregnert') notes.push('Tabellen gjelder trykkimpregnert limtre.');
  } else {
    if (inp.supports !== 2) {
      return { inRange: false, reason: 'Tabellen for terrassetak gjelder bare 2 opplegg.' };
    }
    if (inp.sk > 4.5) {
      return { inRange: false, reason: 'Tabellen for terrassetak dekker snølast opp til 4,5 kN/m².' };
    }
    col = inp.sk <= 3.5 ? 0 : 1;
    if (inp.gk > 1.0) notes.push('Tabellen forutsetter egenvekt tak 1,0 kN/m².');
    if (inp.overhang > 0.5) notes.push('Tabellen forutsetter takutstikk under 500 mm.');
    if (inp.product !== 'gran') notes.push('Tabellen gjelder ubehandlet gran.');
  }
  if (inp.serviceClass === 3) notes.push('Tabellen forutsetter klimaklasse 2 (utvendig under tak).');
  if (inp.reliabilityClass !== 1) notes.push('Tabellen forutsetter pålitelighetsklasse 1.');
  if (inp.lwManual) notes.push('Tabellen forutsetter standard lastbredde.');
  const entry = MOELVEN[inp.mode][`${Bt}-${Lt}`][col];
  if (entry.flagged) notes.push(MOELVEN.flagNote);
  const colLabel = inp.mode === 'terrasse'
    ? `${inp.supports} opplegg`
    : `snølast ${col === 0 ? '3,5' : '4,5'} kN/m²`;
  return { inRange: true, Bt, Lt, b: entry.b, h: entry.h, colLabel, notes };
}
