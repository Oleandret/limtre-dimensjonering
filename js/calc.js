// Beregningskjerne: statikk for drager på 2 eller 3 opplegg og kontroller etter NS-EN 1995-1-1.
// Enheter: kN og m i statikken, N og mm i spenningskontrollene.
//
// Standardene selv er ikke lest. Formler og faktorer er kontrollert mot sekundærkilder
// (se js/kilder.js). Det som er programmets egne antakelser, er merket som det.

import {
  GLULAM, KMOD, KDEF, PSI, GAMMA_M, DENSITY, G_MEAN, PRODUCTS, MOELVEN, sectionHeights,
} from './data.js';

/**
 * Anslag på tillegg fra skjærdeformasjon, relativt til bøyenedbøyningen: faktor·(E/G)·(h/l)².
 * 0,96 gjelder fritt opplagt bjelke med jevnt fordelt last og rektangulært tverrsnitt
 * (skjærfaktor 1,2). 2,65 og 1,49 er egen utledning for to like felt (last i begge felt og i ett
 * felt) og er tilnærminger. Anslaget bruker G_MEAN, som ikke er kontrollert mot kilde. Det inngår
 * derfor ikke i nedbøyningskontrollen (uDef, okSection), bare i KS-punktet om skjærdeformasjon og
 * i valget av «beregnet minimum» (autoSelect), der det bare kan gi et større tverrsnitt.
 */
export const SKJAERDEF = { fritt: 0.96, toFelt: 2.65, ettFelt: 1.49 };

/** Største opplagerlengde der kc,90 = 1,75 gjelder (mm). */
export const KC90_MAKS_LENGDE = 400;

/**
 * Lastbredde på drageren (m).
 * Terrasse: B/2 – bjelkelaget er fritt opplagt i ett felt mellom vegg og drager, uten utkraging.
 * Terrassetak: (B + a)²/(2B) – sperre fritt opplagt på vegg og drager, utkraget a (takutstikk)
 * forbi drageren. Momentlikevekt om veggopplegget: R·B = w·(B + a)²/2.
 * Begge er programmets antakelser (elementær statikk, ingen lest kilde for takformelen).
 */
export function loadWidth(inp) {
  if (inp.lwManual) return inp.loadWidth;
  if (inp.mode === 'tak') {
    const a = inp.overhang || 0;
    return (inp.B + a) ** 2 / (2 * inp.B);
  }
  return inp.B / 2;
}

/**
 * KFI etter pålitelighetsklasse (NS-EN 1990 NA.A1.3.1 – punktnummeret er lest i et kurshefte,
 * ikke i standarden). KFI = 0,9 i pålitelighetsklasse 1, ellers 1,0, og faktoren ganges BARE med
 * lastfaktoren for variable laster (nyttelast og snø). Egenlast beholder 1,2 og 1,35.
 * Kontrollert mot Byggforskserien 520.226, 520.222 og 520.233 og Limtreboka – Beregningseksempler 2018.
 */
export function kfiFaktorer(reliabilityClass) {
  const KFI = reliabilityClass === 1 ? 0.9 : 1.0;
  return { KFI, egenlast: 1.0, variabel: KFI };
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
 * Skjærdeformasjon er ikke med.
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

/**
 * Lastkombinasjoner i bruddgrense (NS-EN 1990 ligning 6.10a og 6.10b, tabell NA.A1.2(B)).
 * vq og vs er lastfaktor × karakteristisk last for nyttelast og snø, uten KFI.
 * dur styrer kmod: lasten med kortest varighet i kombinasjonen bestemmer.
 *
 * Når snø og nyttelast regnes samtidig, er 6.10a også med for nyttelast alene (halvårslast,
 * lavere kmod enn kombinasjonen med snø). 6.10a med snø alene er da utelatt: den har samme kmod
 * som 6.10a med begge lastene og alltid mindre last.
 *
 * Egen utledning: 6.10a med nyttelast alene gir høyere utnyttelse enn 6.10b med nyttelast først
 * når g > 3·KFI·q, og da gir egenlast alene (kmod for permanent last) enda høyere utnyttelse.
 * Med kmod-verdiene i data.js blir kombinasjonen derfor ikke dimensjonerende. Den er med for at
 * settet skal være fullstendig (test/calc.test.mjs dokumenterer det).
 */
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
      { id: 'a-q', eq: '6.10a', name: 'Egenlast + ψ₀·nyttelast', gG: 1.35, vq: 1.5 * p0q * q, vs: 0, dur: 'medium' },
    );
  } else {
    if (q > 0) list.push({ id: 'a-q', eq: '6.10a', name: 'Egenlast + ψ₀·nyttelast', gG: 1.35, vq: 1.5 * p0q * q, vs: 0, dur: 'medium' });
    if (s > 0) list.push({ id: 'a-s', eq: '6.10a', name: 'Egenlast + ψ₀·snø', gG: 1.35, vq: 0, vs: 1.5 * p0s * s, dur: 'short' });
  }
  return list;
}

/**
 * Vippefaktor kcrit (NS-EN 1995-1-1 pkt. 6.3.3).
 * lef = 0,9·spenn + 2h gjelder fritt opplagt drager med jevnt fordelt last på trykksiden
 * (tabell 6.1) og forutsetter gaffellagring. For drager på 3 opplegg bruker programmet samme
 * formel med feltlengden – det er programmets forenkling og dekkes ikke av tabell 6.1.
 */
function kCrit(inp, mat, b, h, span) {
  if (inp.braced) return 1;
  const lef = (0.9 * span * 1000) + 2 * h;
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

  const { KFI } = kfiFaktorer(inp.reliabilityClass);
  const kmodTable = KMOD[inp.serviceClass];
  const kdef = KDEF[inp.serviceClass];
  const kh = h < 600 ? Math.min((600 / h) ** 0.1, 1.1) : 1;
  // kcr = 0,80 er NA-verdien for limtre (NS-EN 1995-1-1 NA:2010/A1:2013, kontrollert mot
  // sekundærkilder). 0,67 i klimaklasse 3 er programmets eget konservative valg, ikke en NA-verdi.
  const kcrAuto = inp.serviceClass === 3 ? 0.67 : 0.8;
  const kcr = inp.kcr ?? kcrAuto;
  const kcrit = kCrit(inp, mat, b, h, span);
  const ls = inp.supportLength;
  // kc,90 = 1,75 for limtre på enkeltopplegg gjelder bare når opplagerlengden er høyst 400 mm og
  // den frie avstanden mellom oppleggene er minst 2h (NS-EN 1995-1-1 pkt. 6.1.5(4), kontrollert
  // mot sekundærkilder). l1 regnes her som feltlengden minus opplagerlengden, altså fri avstand
  // mellom oppleggsflatene – det er programmets tolkning. Ellers brukes kc,90 = 1,0.
  const l1 = span * 1000 - ls;
  const l1Ok = l1 >= 2 * h;
  const kc90 = ls <= KC90_MAKS_LENGDE && l1Ok ? 1.75 : 1.0;
  const tilleggEnd = Math.min(30, ls);
  const lefEnd = ls + tilleggEnd;
  const lefMid = ls + 2 * tilleggEnd;
  // Krevd opplagerlengde regnes i to trinn: først med kc,90 = 1,75. Blir lengden over 400 mm
  // (eller er l1 < 2h), gjelder ikke 1,75, og lengden regnes på nytt med kc,90 = 1,0.
  const krevdLengde = (R, fc90d, tillegg) => {
    if (l1Ok) {
      const l = (R * 1e3) / (b * 1.75 * fc90d) - tillegg;
      if (l <= KC90_MAKS_LENGDE) return { l, kc90: 1.75 };
    }
    return { l: (R * 1e3) / (b * fc90d) - tillegg, kc90: 1.0 };
  };
  // Skjærreduksjon ved opplegg er på når inndata mangler eller er true.
  const shearReduction = inp.shearReduction !== false;

  // --- Bruddgrense ---
  const combos = buildCombos(q, s, inp.simultaneous).map((c) => {
    // KFI ganges bare med variable laster (nyttelast og snø), ikke med egenlast.
    const gd = c.gG * g;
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
    // Last nærmere opplegget enn h fra oppleggskanten ses bort fra: NS-EN 1995-1-1 pkt. 6.1.7(3)
    // anvendt på jevnt fordelt last etter Limtreboka – Beregningseksempler 2018, eks. 3.
    // Forutsetter last på overkant av drageren (bjelkelag oppå, ikke i bjelkesko på siden).
    const Vred = shearReduction ? Math.max(0, Vmax - (wd * (h + ls / 2)) / 1000) : Vmax;
    const tau = (1.5 * Vred * 1e3) / (kcr * b * h);
    const sigEnd = (Rend * 1e3) / (b * lefEnd);
    const sigMid = (Rmid * 1e3) / (b * lefMid);
    const sigC = Math.max(sigEnd, sigMid);
    const krevdEnd = krevdLengde(Rend, fc90d, tilleggEnd);
    const krevdMid = krevdLengde(Rmid, fc90d, 2 * tilleggEnd);
    const krevd = krevdMid.l > krevdEnd.l ? krevdMid : krevdEnd;
    return {
      ...c, wd, gd, qd, sd, kmod, fmd, fvd, fc90d, Mpos, Mneg, MEd, Vmax, Vred, Rend, Rmid,
      sigma, tau, sigC,
      uM: sigma / (kcrit * fmd),
      uV: tau / fvd,
      uC: sigC / (kc90 * fc90d),
      // lReq er minste opplagerlengde som består etter programmets regel for kc,90.
      // lReqOver400: lengden er over 400 mm og regnet med kc,90 = 1,0. Da hjelper det ikke å
      // forlenge opplegget litt; det trengs bredere drager, større oppleggsflate eller særskilt vurdering.
      lReq: Math.max(krevd.l, 0),
      lReqKc90: krevd.kc90,
      lReqOver400: krevd.l > KC90_MAKS_LENGDE,
      diagram: cases[0],
    };
  });

  const pick = (key) => combos.reduce((a, c) => (c[key] > a[key] ? c : a), combos[0]);
  const govM = pick('uM');
  const govV = pick('uV');
  const govC = pick('uC');

  // --- Oppleggskrefter (kN) ---
  // Dimensjonerende: største verdi over alle lastkombinasjoner.
  // Karakteristiske: per last. Ved 3 opplegg er nyttelasten plassert i ett felt for største
  // endeopplegg og i begge felt for største midtopplegg. Kreftene hentes fra den numeriske
  // statikken (beamCase), slik at håndformlene i KS-delen (0,375, 0,4375 og 1,25·w·l) er en
  // uavhengig kontroll.
  const charR = (w, pattern) => {
    if (!(w > 0)) return { end: 0, mid: nSup === 3 ? 0 : null };
    const full = beamCase(L, nSup, w, w, 2).R;
    if (nSup === 2) return { end: full[0], mid: null };
    const end = pattern ? Math.max(full[0], beamCase(L, 3, w, 0, 2).R[0]) : full[0];
    return { end, mid: full[1] };
  };
  const reactions = {
    design: {
      end: Math.max(...combos.map((c) => c.Rend)),
      mid: nSup === 3 ? Math.max(...combos.map((c) => c.Rmid)) : null,
    },
    char: { g: charR(g, false), q: charR(q, true), s: charR(s, false) },
  };

  // --- Løft i endeopplegg ---
  // Gunstig egenlast 0,9·g i begge felt og 1,5·KFI·q i bare det andre feltet. Vind er ikke med.
  // Faktoren 0,9 for gunstig egenlast er lest i Limtreboka tabell 3 (EQU). Selve NA-tabellen
  // (antatt NA.A1.2(A) – tabellnummeret er ikke kontrollert) er ikke lest. Lastoppstillingen og
  // KFI på nyttelasten er programmets valg; KFI < 1 gir mindre løft og er ikke på sikker side.
  // Løftet regnes med egenlasten som er lagt inn (gk fra skjemaet og 5,0 kN/m³ for drageren).
  // Begge er valgt høyt for bruddgrensen, og det undervurderer løftet.
  const qUplift = 1.5 * KFI * q;
  const RendMin = nSup === 3
    ? beamCase(L, 3, 0.9 * g, 0.9 * g + qUplift, 2).R[0]
    : beamCase(L, 2, 0.9 * g, 0.9 * g, 2).R[0];
  const EGENLAST_FORBEHOLD = 'Løftet er regnet med egenlasten som er lagt inn. Er egenlasten rundet opp, er det virkelige løftet større.';
  let upliftNote;
  if (nSup !== 3) {
    upliftNote = 'Minste oppleggskraft med gunstig egenlast 0,9·g. Vertikal last gir ikke løft ved 2 opplegg. Vind er ikke med.';
  } else if (!(q > 0)) {
    upliftNote = 'Minste endeoppleggskraft med gunstig egenlast 0,9·g i begge felt. Uten nyttelast gir vertikal last ikke løft. Vind er ikke med.';
  } else if (Math.round(RendMin * 100) / 100 < 0) {
    upliftNote = `Nyttelast i bare ett felt gir løft i det ubelastede endeopplegget. Dragerenden må forankres for denne kraften. ${EGENLAST_FORBEHOLD} Vind er ikke med.`;
  } else {
    upliftNote = 'Minste endeoppleggskraft med 0,9·g i begge felt og 1,5·KFI·q i bare det andre feltet. Regnet med egenlasten som er lagt inn. Er egenlasten rundet opp, kan det likevel bli løft. Vind er ikke med.';
  }
  const uplift = { RendMin, note: upliftNote };

  // --- Bruksgrense (nedbøyning) ---
  // Karakteristisk kombinasjon, E0,mean, uten KFI (NS-EN 1995-1-1 pkt. 2.2.3).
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

  // Anslag på tillegg fra skjærdeformasjon (se SKJAERDEF). Ikke med i w_inst, w_fin eller uDef.
  // Ved 3 opplegg vektes faktorene for last i begge felt og i ett felt etter hvor mye
  // bøyenedbøyning hver last gir.
  let skjaerFaktor = SKJAERDEF.fritt;
  if (nSup === 3) {
    const full = (g + s) * Math.max(...unitFull);
    const ett = q * Math.max(...unitPat);
    skjaerFaktor = full + ett > 0
      ? (SKJAERDEF.toFelt * full + SKJAERDEF.ettFelt * ett) / (full + ett)
      : SKJAERDEF.toFelt;
  }
  const kS = skjaerFaktor * (mat.E0mean / G_MEAN) * (h / (span * 1000)) ** 2;
  const skjaerdef = {
    faktor: skjaerFaktor,
    kS,
    uDef: uDef * (1 + kS),
    // Kravet holder uten skjærdeformasjon, men ikke med anslaget.
    overskrider: uDef <= 1 && uDef * (1 + kS) > 1,
  };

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
    // l1: fri avstand mellom oppleggsflatene (mm). l1Ok: l1 ≥ 2h, vilkåret for kc,90 = 1,75.
    factors: { KFI, kdef, kh, kcr, kcrAuto, kcrit, kc90, l1, l1Ok, lefEnd, lefMid, kmodTable, shearReduction },
    combos, govM, govV, govC, govUls,
    reactions, uplift,
    sls: { x: xs, inst, fin, used: deflUsed, allow: deflAllow, uDef, skjaerdef },
    checks, gov,
    maxUtil: gov.u,
    // Tverrsnittet avgjør bøyning, skjær og nedbøyning. Oppleggstrykket løses med lengre opplegg.
    sectionUtil: Math.max(govM.uM, govV.uV, uDef),
    okSection: Math.max(govM.uM, govV.uV, uDef) <= 1.0,
    okBearing: govC.uC <= 1.0,
    ok: gov.u <= 1.0,
  };
}

/**
 * Alle standarddimensjoner for produktet, sortert etter areal.
 * Standarddimensjon er ikke det samme som lagerført – se PRODUCTS[...].ikkeIPrisliste i data.js.
 */
export function candidates(productKey) {
  const p = PRODUCTS[productKey];
  const out = [];
  for (const b of p.widths) for (const h of sectionHeights(productKey)) out.push({ b, h });
  return out.sort((a, c) => a.b * a.h - c.b * c.h || a.h - c.h);
}

// Største h/b for automatisk valg. Programmets eget valg, ikke et standardkrav.
export const MAX_SLENDERNESS = 5;

/**
 * Minste tverrsnitt (etter areal) som består alle kontroller, og minste høyde per bredde.
 * Automatisk valg unngår svært slanke tverrsnitt (h/b > 5).
 *
 * Programmets eget valg: «beregnet minimum» skal også holde nedbøyningskravet når det anslåtte
 * tillegget fra skjærdeformasjon legges til (res.sls.skjaerdef.uDef ≤ 1). Anslaget kan bare gi et
 * større tverrsnitt. Finnes det ingen slik dimensjon, brukes minste dimensjon som består
 * kontrollene uten anslaget, og skjaerdefMedregnet er false.
 *
 * Svaret: { best, perWidth, utenSkjaerdef, skjaerdefMedregnet }.
 *   utenSkjaerdef – minste tverrsnitt som består kontrollene uten anslaget (til sammenligning).
 */
export function autoSelect(inp) {
  const sok = (medAnslag) => {
    let best = null;
    let uten = null;
    const perWidth = {};
    for (const c of candidates(inp.product)) {
      const slender = c.h / c.b > MAX_SLENDERNESS;
      if (perWidth[c.b] && (best || slender)) continue;
      const r = compute(inp, c);
      if (!r.okSection) continue;
      if (!uten && !slender) uten = { section: c, result: r };
      if (medAnslag && r.sls.skjaerdef.uDef > 1) continue;
      if (!best && !slender) best = { section: c, result: r };
      if (!perWidth[c.b]) perWidth[c.b] = { section: c, util: r.sectionUtil };
    }
    return { best, perWidth, uten };
  };
  const med = sok(true);
  if (med.best || !med.uten) {
    return { best: med.best, perWidth: med.perWidth, utenSkjaerdef: med.uten, skjaerdefMedregnet: true };
  }
  const uten = sok(false);
  return { best: uten.best, perWidth: uten.perWidth, utenSkjaerdef: uten.uten, skjaerdefMedregnet: false };
}

const komma = (v, d = 1) => Number(v).toFixed(d).replace('.', ',');
const produktnavn = (key) => (PRODUCTS[key] ? PRODUCTS[key].label.toLowerCase() : String(key));

/**
 * Merknad når programmet regner snø og nyttelast samtidig og tabellen sammenlignes med beregningen.
 * At lastene kombineres, er programmets strenge tolkning; standarden er ikke lest.
 */
export const SAMTIDIGHET_MERKNAD = 'Programmet regner snø og nyttelast samtidig (ψ₀ = 0,7). Det er programmets strenge tolkning; ingen lest kilde avgjør spørsmålet for terrasse og balkong. Tabellen ser ut til å regne lastene hver for seg.';

/**
 * Oppslag i Moelvens dimensjoneringstabell. B og L rundes opp til nærmeste tabellverdi
 * (opprundingen er programmets valg).
 *
 * notes er en liste av { kind, text }:
 *   kind 'forutsetning' – inndata avviker fra det brosjyren oppgir, eller fra det programmet har
 *                         antatt der brosjyren ikke oppgir noe (teksten sier hvilket av de to).
 *   kind 'tolkning'     – tabellverdien er programmets tolkning av en trykkfeil i brosjyren.
 */
export function moelvenLookup(inp) {
  const Bt = MOELVEN.Bs.find((v) => v >= inp.B - 1e-9);
  const Lt = MOELVEN.Ls.find((v) => v >= inp.L - 1e-9);
  if (!Bt || !Lt) {
    return { inRange: false, reason: 'Tabellen dekker B opp til 6 m og L opp til 8 m.', notes: [] };
  }
  let col;
  const notes = [];
  const forutsetning = (text) => notes.push({ kind: 'forutsetning', text });
  const terrasse = inp.mode === 'terrasse';
  if (terrasse) {
    col = inp.supports === 2 ? 0 : 1;
    if (inp.sk >= 6.0) forutsetning(`Tabellen gjelder snølast under 6,0 kN/m². Her er snølasten på mark ${komma(inp.sk)} kN/m².`);
    if (inp.qk > 4.0) forutsetning(`Tabellen forutsetter nyttelast 4,0 kN/m². Her er nyttelasten ${komma(inp.qk)} kN/m².`);
    if (inp.product !== 'impregnert') forutsetning(`Tabellen gjelder trykkimpregnert limtre. Her er ${produktnavn(inp.product)} valgt.`);
    if (inp.gk > 0.5) {
      forutsetning(`Brosjyren oppgir ikke egenlast for terrassedekket. Programmet antar 0,5 kN/m² når tabellen sammenlignes med beregningen. Her er egenlasten ${komma(inp.gk, 2)} kN/m².`);
    }
    if (inp.simultaneous && inp.qk > 0 && inp.sk > 0 && inp.mu > 0) {
      forutsetning(SAMTIDIGHET_MERKNAD);
    }
  } else {
    if (inp.supports !== 2) {
      return { inRange: false, reason: 'Tabellen for terrassetak gjelder bare 2 opplegg.', notes: [] };
    }
    if (inp.sk > 4.5) {
      return { inRange: false, reason: 'Tabellen for terrassetak dekker snølast opp til 4,5 kN/m².', notes: [] };
    }
    col = inp.sk <= 3.5 ? 0 : 1;
    if (inp.gk > 1.0) forutsetning(`Tabellen forutsetter egenvekt tak 1,0 kN/m². Her er egenlasten ${komma(inp.gk, 2)} kN/m².`);
    if (inp.overhang >= 0.5 - 1e-9) {
      forutsetning(`Tabellen forutsetter takutstikk under 500 mm. Her er utstikket ${komma(inp.overhang, 2)} m.`);
    }
    if (inp.product !== 'gran') forutsetning(`Tabellen gjelder ubehandlet gran. Her er ${produktnavn(inp.product)} valgt.`);
  }
  if (inp.serviceClass !== 2) {
    forutsetning(inp.serviceClass === 3
      ? 'Tabellen forutsetter klimaklasse 2 (utvendig under tak). Her er klimaklasse 3 valgt.'
      : 'Tabellen forutsetter klimaklasse 2 (utvendig under tak). Her er klimaklasse 1 valgt.');
  }
  if (inp.reliabilityClass !== 1) forutsetning(`Tabellen forutsetter pålitelighetsklasse 1. Her er klasse ${inp.reliabilityClass} valgt.`);
  if (inp.lwManual) {
    forutsetning(`Brosjyren oppgir ikke lastbredde. Programmet antar ${terrasse ? 'B/2' : '(B + a)²/(2B), der a er takutstikket,'} når tabellen sammenlignes med beregningen. Her er lastbredden egendefinert.`);
  }
  if (inp.deflLimit !== 300 || inp.deflType === 'inst') {
    // «L/300» står igjen der teksten gjengir brosjyren. Brukerens krav er spenn/x (spenn = feltlengden).
    const valgt = `spenn/${inp.deflLimit} mot ${inp.deflType === 'inst' ? 'momentan nedbøyning' : 'sluttnedbøyning'}`;
    forutsetning(terrasse
      ? `Tabellen oppgir nedbøyningskrav L/300, uten å si om det gjelder momentan nedbøyning eller sluttnedbøyning. Programmet antar sluttnedbøyning. Her er kravet ${valgt}.`
      : `Brosjyren oppgir ikke nedbøyningskrav for terrassetak. Programmet antar L/300 mot sluttnedbøyning når tabellen sammenlignes med beregningen. Her er kravet ${valgt}.`);
  }
  if (inp.grade !== 'GL30c') {
    forutsetning(`Brosjyren oppgir ikke fasthetsklasse. Programmet antar GL30c, som er Moelvens standardklasse ifølge FDV-dokumentasjonen. Her er ${inp.grade} valgt.`);
  }
  if (Math.abs(inp.mu - 0.8) > 1e-9) {
    forutsetning(`Brosjyren oppgir ikke formfaktor for snølast. Programmet antar μ = 0,8 når tabellen sammenlignes med beregningen. Her er μ = ${komma(inp.mu, 2)}.`);
  }
  const entry = MOELVEN[inp.mode][`${Bt}-${Lt}`][col];
  if (entry.flagged) notes.push({ kind: 'tolkning', text: MOELVEN.flagNote });
  const colLabel = terrasse
    ? `${inp.supports} opplegg`
    : `snølast ${col === 0 ? '3,5' : '4,5'} kN/m²`;
  return {
    inRange: true, Bt, Lt, b: entry.b, h: entry.h, colLabel, notes,
    flagged: entry.flagged, printed: entry.flagged ? MOELVEN.flagPrinted : `${entry.b}x${entry.h}`,
  };
}
