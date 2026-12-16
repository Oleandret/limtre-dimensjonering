// Kvalitetssikringskontroll: automatiske kontroller, kontrollregning med håndformler,
// manuell sjekkliste og fingeravtrykk for signering.
//
// Kontrollregningen (haandregning) er uavhengig av den numeriske statikken i calc.js: den bruker
// bare inndata, tverrsnittet og konstanter fra data.js, og bygger laster, lastkombinasjoner,
// snittkrefter, oppleggskrefter, spenninger og nedbøyning på nytt med lukkede formler. compute()
// brukes bare i tre sammenligninger («klimaklasse 3», «uten avstivning» og «uten samtidighet»),
// ikke i håndregningen.
//
// Kontrollregningen bruker de samme faktorene fra data.js som programmet. Feil i kmod, kdef, ψ,
// γM, fasthetsverdier eller Moelven-tabellen oppdages derfor ikke her – se kilderegisteret.
//
// SKRIVEMÅTE FOR SYMBOLER: Tekstene skrives med understrek foran indeksen (k_cr, K_FI, q_Ed,
// f_m,k). Håndformlene (hand[].navn og hand[].formel) leveres alltid slik og må vises med en
// funksjon som gjør indeksen om til senket skrift. Tittel, tekst og detalj i de automatiske
// kontrollene leveres som flat tekst (kcr, KFI) med mindre ctx.senket er true.

import {
  GLULAM, KMOD, KDEF, PSI, GAMMA_M, DENSITY, G_MEAN, MOELVEN, PRODUCTS, GRADE_NOTES, sectionHeights,
} from './data.js';
import { compute, MAX_SLENDERNESS, kfiFaktorer, SKJAERDEF } from './calc.js';
import { statusTelling, PARAMETRE, KILDE_ID } from './kilder.js';

/** Hva KS-delen bygger på. Fire setninger; forskrift og veiledning er bare lest som sammendrag. */
export const KS_GRUNNLAG = 'KS-delen bygger på byggesaksforskriften (SAK10) § 10-1 og § 12-3 med veiledning fra Direktoratet for byggkvalitet: prosjekteringen skal være kvalitetssikret og dokumentert, relevante krav skal identifiseres og verifiseres, avvik skal behandles og lukkes, og sporbarheten skal kunne dokumenteres. '
  + 'Veiledningen nevner sjekklister som hjelpemiddel og anbefaler at arbeid med en viss kompleksitet kontrolleres av kvalifisert personell som ikke har vært direkte involvert. '
  + 'Utvalget av automatiske kontroller (laster, likevekt, kritiske snitt og statisk modell) tar utgangspunkt i kontrollpunktene i DiBKs temaveileder for uavhengig kontroll fra 2013 (tabell 5.5), som viser til TEK10. '
  + 'Forskriften og veiledningene er bare lest som sammendrag og tekstuttrekk, ikke ordrett, og KS-delen er et hjelpemiddel som ikke erstatter foretakets egne kvalitetssikringsrutiner.';

/** Kildene KS_GRUNNLAG viser til (id-er i kilderegisteret): SAK10 § 10-1, SAK10 § 12-3 og temaveilederen. */
export const KS_GRUNNLAG_KILDER = [KILDE_ID.sak10_10_1, KILDE_ID.sak10_12_3, KILDE_ID.temaveileder];

/**
 * Største tillatte avvik (prosent) mellom program og håndformel før status blir «feil».
 * Formlene er lukkede og like, så avviket er i praksis null. Unntaket er nedbøyning ved 3 opplegg,
 * der håndformelen legger sammen største nedbøyning fra hver last (inntil ca. 0,4 % for høyt).
 */
export const TOLERANSE = { standard: 0.01, nedboyning3: 0.6 };

// Skjønnsmessige terskler (programmets egne valg).
const LITEN_MARGIN = 0.95;
const SYNLIG_NEDBOYNING_MM = 20;
const KORT_BJELKE = 10; // spenn/høyde
const STOR_SKJAERREDUKSJON = 0.5; // andel av skjærkraften som er redusert bort ved opplegg
const SKJAERDEF_MERKBAR = 0.10; // anslått tillegg fra skjærdeformasjon som gir info
const LITEN_MARGIN_OPPLEGG = 0.9;

// Nedbøyningskoeffisienter w = k·q·l⁴/EI (elementær bjelkestatikk, ikke kontrollert mot kilde).
const K_FRITT = 5 / 384; // fritt opplagt
const K_TO_FELT = 1 / 184.6; // to like felt, last i begge
const K_ETT_FELT = 0.00915; // to like felt, last i ett felt

// Oppleggskrefter for to like felt (elementær bjelkestatikk): R = koeffisient·w·l.
const R_ENDE = 0.375; // last i begge felt
const R_ENDE_ETT_FELT = 0.4375; // last i bare feltet ved opplegget
const R_MIDT = 1.25; // last i begge felt

// kc,90 = 1,75 gjelder bare for opplagerlengder opp til 400 mm (og fri avstand l1 ≥ 2h).
const KC90_GRENSE_MM = 400;

// ---------------------------------------------------------------- formatering
const tall = (v, d = 2) => {
  if (v == null || !Number.isFinite(v)) return '–';
  const t = Number(v).toFixed(d);
  return (Number(t) === 0 ? Number(0).toFixed(d) : t).replace('.', ',').replace('-', '−');
};
/** Heltall med tusenskille (hardt mellomrom), f.eks. 35 785. */
const heltall = (v) => tall(v, 0).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
/**
 * Utnyttelse i prosent, samme regel som i resultatkortet: hele prosent, men med desimaler når
 * verdien runder til 100 uten å være 100, slik at 100,4 % ikke vises som 100 %.
 */
const pst = (u) => {
  const p = u * 100;
  if (!Number.isFinite(p)) return '–';
  if (Math.round(p) !== 100 || p === 100) return `${tall(p, 0)} %`;
  return `${tall(p, Math.abs(p - 100) < 0.05 ? 2 : 1)} %`;
};
const dim = (sec) => `${sec.b} × ${sec.h}`;
/** Fjerner understreken foran indekser: k_cr → kcr. */
const flat = (t) => String(t).replace(/_(?=[A-Za-z0-9])/g, '');
/** Navn fra kilderegisteret (med <sub>) til skrivemåten med understrek. */
const medUnderstrek = (t) => String(t).replace(/<sub>(.*?)<\/sub>/g, '_$1').replace(/<[^>]*>/g, '');
const KILDENAVN = { tabell: 'Moelvens tabell', beregnet: 'beregnet minimum', manuell: 'egendefinert tverrsnitt' };
const VARIGHET = { permanent: 'permanent', medium: 'halvårslast', short: 'korttidslast' };
const TOL_TEKST = { standard: tall(TOLERANSE.standard, 2), nedboyning3: tall(TOLERANSE.nedboyning3, 1) };
/** Toleransene som tekst med desimalkomma, til bruk i grensesnittet. */
export const TOLERANSE_TEKST = TOL_TEKST;

// ---------------------------------------------------------------- håndregning

/**
 * Uavhengig kontrollregning med lukkede formler.
 * Bruker bare inndata, tverrsnittet og konstanter fra data.js.
 */
export function haandregning(inp, sec) {
  const mat = GLULAM[inp.grade];
  const { b, h } = sec;
  const nSup = inp.supports;
  const l = nSup === 3 ? inp.L / 2 : inp.L; // feltlengde (m)
  const W = (b * h * h) / 6; // mm³
  const EI = mat.E0mean * ((b * h ** 3) / 12) * 1e-9; // kNm²

  // 1. Laster (kN/m)
  const a = inp.overhang || 0;
  let bw;
  let bwFormel;
  if (inp.lwManual) {
    bw = inp.loadWidth;
    bwFormel = `Egendefinert lastbredde = ${tall(bw)} m`;
  } else if (inp.mode === 'tak') {
    bw = (inp.B + a) ** 2 / (2 * inp.B);
    bwFormel = `(B + a)²/(2B) = (${tall(inp.B)} + ${tall(a)})²/(2·${tall(inp.B)}) = ${tall(bw, 3)} m`;
  } else {
    bw = inp.B / 2;
    bwFormel = `B/2 = ${tall(inp.B)}/2 = ${tall(bw, 3)} m`;
  }
  const g = inp.gk * bw + DENSITY * b * h * 1e-6;
  const q = inp.mode === 'tak' ? 0 : inp.qk * bw;
  const s = inp.mu * inp.sk * bw;

  // 2. Lastkombinasjoner i bruddgrense. KFI ganges bare med variable laster.
  // Med samtidighet er 6.10a også med for nyttelast alene (halvårslast).
  const kfi = inp.reliabilityClass === 1 ? 0.9 : 1.0;
  const p0q = PSI.nyttelast[0];
  const p0s = PSI.sno[0];
  const liste = [{ gG: 1.35, fq: 0, fs: 0, dur: 'permanent' }];
  if (q > 0) liste.push({ gG: 1.2, fq: 1.5, fs: 0, dur: 'medium' });
  if (s > 0) liste.push({ gG: 1.2, fq: 0, fs: 1.5, dur: 'short' });
  if (q > 0 && s > 0 && inp.simultaneous) {
    liste.push(
      { gG: 1.2, fq: 1.5, fs: 1.5 * p0s, dur: 'short' },
      { gG: 1.2, fq: 1.5 * p0q, fs: 1.5, dur: 'short' },
      { gG: 1.35, fq: 1.5 * p0q, fs: 1.5 * p0s, dur: 'short' },
      { gG: 1.35, fq: 1.5 * p0q, fs: 0, dur: 'medium' },
    );
  } else {
    if (q > 0) liste.push({ gG: 1.35, fq: 1.5 * p0q, fs: 0, dur: 'medium' });
    if (s > 0) liste.push({ gG: 1.35, fq: 0, fs: 1.5 * p0s, dur: 'short' });
  }

  // 3. Faktorer
  const kh = h < 600 ? Math.min((600 / h) ** 0.1, 1.1) : 1;
  const kcr = inp.kcr ?? (inp.serviceClass === 3 ? 0.67 : 0.8);
  let kcrit = 1;
  if (!inp.braced) {
    const lef = 0.9 * l * 1000 + 2 * h;
    const sigCrit = (0.78 * b * b * mat.E005) / (h * lef);
    const lam = Math.sqrt(mat.fmk / sigCrit);
    kcrit = lam <= 0.75 ? 1 : lam <= 1.4 ? 1.56 - 0.75 * lam : 1 / (lam * lam);
  }
  const ls = inp.supportLength;
  // kc,90 = 1,75 bare når opplagerlengden er høyst 400 mm og fri avstand mellom oppleggsflatene
  // (feltlengde minus opplagerlengde – programmets tolkning av l1) er minst 2h.
  const l1 = l * 1000 - ls;
  const l1Ok = l1 >= 2 * h;
  const kc90 = ls <= KC90_GRENSE_MM && l1Ok ? 1.75 : 1.0;
  const tillegg = Math.min(30, ls);
  const reduser = inp.shearReduction !== false;
  // Krevd opplagerlengde i to trinn: med kc,90 = 1,75, og på nytt med 1,0 når lengden blir over 400 mm.
  const krevd = (R, fc90d, t) => {
    const l175 = (R * 1e3) / (b * 1.75 * fc90d) - t;
    if (l1Ok && l175 <= KC90_GRENSE_MM) return { l: l175, l175, kc90: 1.75 };
    return { l: (R * 1e3) / (b * fc90d) - t, l175, kc90: 1.0 };
  };

  // 4. Snittkrefter, spenninger og utnyttelser per kombinasjon
  const komb = liste.map((k) => {
    const gd = k.gG * g;
    const qd = kfi * k.fq * q;
    const sd = kfi * k.fs * s;
    const wd = gd + qd + sd;
    const M = (wd * l * l) / 8; // feltmoment ved 2 opplegg, støttemoment ved 3
    const V = nSup === 2 ? (wd * l) / 2 : 0.625 * wd * l;
    let Rend;
    if (nSup === 2) Rend = (wd * l) / 2;
    else Rend = qd > 0 ? ((7 * wd - (gd + sd)) * l) / 16 : R_ENDE * wd * l;
    const Rmid = nSup === 3 ? R_MIDT * wd * l : 0;
    const kmod = KMOD[inp.serviceClass][k.dur];
    const fmd = (kmod * kh * mat.fmk) / GAMMA_M;
    const fvd = (kmod * mat.fvk) / GAMMA_M;
    const fc90d = (kmod * mat.fc90k) / GAMMA_M;
    const sigma = (M * 1e6) / W;
    const Vred = reduser ? Math.max(0, V - (wd * (h + ls / 2)) / 1000) : V;
    const tau = (1.5 * Vred * 1e3) / (kcr * b * h);
    const sigEnd = (Rend * 1e3) / (b * (ls + tillegg));
    const sigMid = (Rmid * 1e3) / (b * (ls + 2 * tillegg));
    const sigC = Math.max(sigEnd, sigMid);
    const krevdEnd = krevd(Rend, fc90d, tillegg);
    const krevdMid = krevd(Rmid, fc90d, 2 * tillegg);
    const midtKrever = krevdMid.l > krevdEnd.l;
    const kr = midtKrever ? krevdMid : krevdEnd;
    return {
      ...k, gd, qd, sd, wd, M, V, Vred, Rend, Rmid, kmod, fmd, fvd, fc90d, sigma, tau, sigC, sigEnd, sigMid,
      lReq: Math.max(kr.l, 0), lReqRaa: kr.l, lReq175: kr.l175, lReqKc90: kr.kc90, lReqOver400: kr.l > KC90_GRENSE_MM, midtKrever,
      uM: sigma / (kcrit * fmd),
      uV: tau / fvd,
      uC: sigC / (kc90 * fc90d),
    };
  });
  const storst = (key) => komb.reduce((x, c) => (c[key] > x[key] ? c : x), komb[0]);
  const govM = storst('uM');
  const govV = storst('uV');
  const govC = storst('uC');

  // 5. Nedbøyning (mm), karakteristisk kombinasjon
  const kdef = KDEF[inp.serviceClass];
  const kF = nSup === 2 ? K_FRITT : K_TO_FELT;
  const kP = nSup === 2 ? K_FRITT : K_ETT_FELT;
  const variable = [
    { key: 'q', navn: 'nyttelast', w: q, k: kP, psi: PSI.nyttelast },
    { key: 's', navn: 'snø', w: s, k: kF, psi: PSI.sno },
  ].filter((v) => v.w > 0);
  const tilfeller = variable.length
    ? variable.map((lead) => ({ lead, andre: inp.simultaneous ? variable.filter((v) => v !== lead) : [] }))
    : [{ lead: null, andre: [] }];
  const skala = (l ** 4 / EI) * 1000;
  let inst = { max: -1 };
  let fin = { max: -1 };
  for (const { lead, andre } of tilfeller) {
    let pi = g * kF;
    let pf = g * (1 + kdef) * kF;
    if (lead) {
      pi += lead.w * lead.k;
      pf += lead.w * (1 + lead.psi[2] * kdef) * lead.k;
    }
    for (const o of andre) {
      pi += o.psi[0] * o.w * o.k;
      pf += o.w * (o.psi[0] + o.psi[2] * kdef) * o.k;
    }
    if (pi * skala > inst.max) inst = { max: pi * skala, lead, andre };
    if (pf * skala > fin.max) fin = { max: pf * skala, lead, andre };
  }
  const tillatt = (l * 1000) / inp.deflLimit;
  const brukt = inp.deflType === 'inst' ? inst : fin;

  // 6. Minste endeoppleggskraft (løft)
  const RendMin = nSup === 3
    ? R_ENDE * 0.9 * g * l - (1.5 * kfi * q * l) / 16
    : (0.9 * g * inp.L) / 2;

  // 7. Karakteristiske oppleggskrefter per last. Ved 3 opplegg står nyttelasten i ett felt for
  // største endeopplegg og i begge felt for største midtopplegg.
  const karR = (w, ettFelt) => (nSup === 2
    ? { end: (w * l) / 2, mid: null }
    : { end: (ettFelt ? R_ENDE_ETT_FELT : R_ENDE) * w * l, mid: R_MIDT * w * l });
  const kar = { g: karR(g, false), q: karR(q, true), s: karR(s, false) };

  return {
    nSup, l, W, EI, bw, bwFormel, g, q, s, kfi, kh, kcr, kcrit, kc90, l1, l1Ok, kdef, kF, kP, tillegg, reduser,
    komb, govM, govV, govC,
    RendMax: Math.max(...komb.map((c) => c.Rend)),
    RmidMax: nSup === 3 ? Math.max(...komb.map((c) => c.Rmid)) : null,
    inst, fin, tillatt, uDef: brukt.max / tillatt,
    RendMin, kar,
  };
}

function kombTekst(c, hr) {
  const ledd = [`${tall(c.gG)}·g`];
  const kfi = hr.kfi === 1 ? '' : `${tall(hr.kfi, 1)}·`;
  if (c.fq > 0) ledd.push(`${kfi}${tall(c.fq)}·q`);
  if (c.fs > 0) ledd.push(`${kfi}${tall(c.fs)}·s`);
  return ledd.join(' + ');
}

/** Tallverdiene bak kombTekst, uten ledd som er null. */
function kombTall(c) {
  const ledd = [tall(c.gd, 3)];
  if (c.fq > 0) ledd.push(tall(c.qd, 3));
  if (c.fs > 0) ledd.push(tall(c.sd, 3));
  return ledd.join(' + ');
}

function nedboyningFormel(type, hr) {
  const x = type === 'inst' ? hr.inst : hr.fin;
  const kd = hr.kdef;
  const ledd = [];
  const koef = (k) => (hr.nSup === 2 ? '' : `·${tall(k, 5)}`);
  ledd.push(type === 'inst' ? `${tall(hr.g)}${koef(hr.kF)}` : `${tall(hr.g)}·(1 + ${tall(kd, 1)})${koef(hr.kF)}`);
  if (x.lead) {
    ledd.push(type === 'inst'
      ? `${tall(x.lead.w)}${koef(x.lead.k)}`
      : `${tall(x.lead.w)}·(1 + ${tall(x.lead.psi[2], 1)}·${tall(kd, 1)})${koef(x.lead.k)}`);
  }
  for (const o of x.andre || []) {
    ledd.push(type === 'inst'
      ? `${tall(o.psi[0], 1)}·${tall(o.w)}${koef(o.k)}`
      : `${tall(o.w)}·(${tall(o.psi[0], 1)} + ${tall(o.psi[2], 1)}·${tall(kd, 1)})${koef(o.k)}`);
  }
  const sum = ledd.join(' + ');
  const hvem = x.lead ? `, ${x.lead.navn} dominerende` : '';
  const sym = type === 'inst' ? 'w_inst' : 'w_fin';
  // q_inst og q_fin er lastsummen i bruksgrense (q_fin med krypfaktorene), ikke den dimensjonerende lasten q_Ed.
  const last = type === 'inst' ? 'q_inst' : 'q_fin';
  if (hr.nSup === 2) {
    return `${sym} = 5·${last}·L⁴/(384·EI), ${last} = ${sum} kN/m; L = ${tall(hr.l)} m, EI = ${heltall(hr.EI)} kNm² → ${tall(x.max)} mm${hvem}`;
  }
  return `${sym} = Σ(k_i·q_i)·l⁴/EI, Σ(k_i·q_i) = ${sum}; l = ${tall(hr.l)} m, EI = ${heltall(hr.EI)} kNm² → ${tall(x.max)} mm${hvem}. `
    + `k = ${tall(K_TO_FELT, 5)} for last i begge felt og ${tall(K_ETT_FELT, 5)} for nyttelast i ett felt`;
}

function haandlinjer(inp, res, hr) {
  const tolD = hr.nSup === 3 ? TOLERANSE.nedboyning3 : TOLERANSE.standard;
  const linjer = [];
  const legg = (navn, enhet, program, hand, formel, tol = TOLERANSE.standard, gruppe = 'snitt') => {
    const diff = hand - program;
    const avvikPst = Math.abs(program) > 1e-12 ? (diff / Math.abs(program)) * 100 : (Math.abs(diff) < 1e-9 ? 0 : Infinity);
    // Den absolutte nedre grensen hindrer falsk feil for verdier som er null eller nær null.
    const ok = Math.abs(diff) <= Math.max((tol / 100) * Math.abs(program), 1e-9);
    linjer.push({ navn, enhet, program, hand, avvikPst, formel, ok, toleransePst: tol, gruppe });
  };
  const L = hr.l;
  const Ln = hr.nSup === 2 ? 'L' : 'l';
  const sec = res.sec;
  const bm = sec.b / 1000;
  const hm = sec.h / 1000;
  const cM = hr.govM;
  const cV = hr.govV;
  const cC = hr.govC;
  const mat = GLULAM[inp.grade];

  legg('Lastbredde', 'm', res.loads.bw, hr.bw, hr.bwFormel, TOLERANSE.standard, 'last');
  legg('Egenlast g', 'kN/m', res.loads.g, hr.g,
    `g = g_k·lastbredde + ${tall(DENSITY, 1)}·b·h = ${tall(inp.gk)}·${tall(hr.bw, 3)} + ${tall(DENSITY, 1)}·${tall(bm, 3)}·${tall(hm, 3)} = ${tall(hr.g, 3)} kN/m`,
    TOLERANSE.standard, 'last');
  legg('Nyttelast q', 'kN/m', res.loads.q, hr.q,
    inp.mode === 'tak' ? 'Ingen nyttelast på terrassetak: q = 0' : `q = q_k·lastbredde = ${tall(inp.qk)}·${tall(hr.bw, 3)} = ${tall(hr.q, 3)} kN/m`,
    TOLERANSE.standard, 'last');
  legg('Snølast s', 'kN/m', res.loads.s, hr.s,
    `s = μ·s_k·lastbredde = ${tall(inp.mu)}·${tall(inp.sk)}·${tall(hr.bw, 3)} = ${tall(hr.s, 3)} kN/m`,
    TOLERANSE.standard, 'last');

  legg('Dimensjonerende last q_Ed, bøyning', 'kN/m', res.govM.wd, cM.wd,
    `q_Ed = ${kombTekst(cM, hr)} = ${kombTall(cM)} = ${tall(cM.wd, 3)} kN/m (${VARIGHET[cM.dur]}, k_mod = ${tall(cM.kmod)})`);
  legg('Moment M_Ed', 'kNm', res.govM.MEd, cM.M,
    `M_Ed = q_Ed·${Ln}²/8 = ${tall(cM.wd, 3)}·${tall(L)}²/8 = ${tall(cM.M)} kNm${hr.nSup === 3 ? ' (over midtopplegget)' : ''}`);
  legg('Bøyespenning σ_m,d', 'N/mm²', res.govM.sigma, cM.sigma,
    `σ_m,d = 6·M_Ed/(b·h²) = 6·${tall(cM.M)}·10⁶/(${sec.b}·${sec.h}²) = ${tall(cM.sigma)} N/mm²`);
  legg('Bøyefasthet k_crit·f_m,d', 'N/mm²', res.factors.kcrit * res.govM.fmd, hr.kcrit * cM.fmd,
    `k_crit·k_mod·k_h·f_m,k/γ_M = ${tall(hr.kcrit, 3)}·${tall(cM.kmod)}·${tall(hr.kh, 3)}·${tall(mat.fmk, 0)}/${tall(GAMMA_M)} = ${tall(hr.kcrit * cM.fmd)} N/mm²`);
  legg('Utnyttelse bøyning', '%', res.govM.uM * 100, cM.uM * 100,
    `${tall(cM.sigma)}/${tall(hr.kcrit * cM.fmd)} = ${tall(cM.uM * 100, 1)} %`);

  let skjaerFormel = `V = ${hr.nSup === 2 ? `q_Ed·L/2 = ${tall(cV.wd, 3)}·${tall(L)}/2` : `0,625·q_Ed·l = 0,625·${tall(cV.wd, 3)}·${tall(L)}`} = ${tall(cV.V)} kN`;
  if (!hr.reduser) skjaerFormel += ' (uten reduksjon ved opplegg)';
  else if (cV.Vred === 0) skjaerFormel += `; redusert: V − q_Ed·(h + l_s/2) er ikke større enn null, så skjærkraften er redusert til 0 kN`;
  else skjaerFormel += `; redusert: V − q_Ed·(h + l_s/2) = ${tall(cV.V)} − ${tall(cV.wd, 3)}·(${tall(hm, 3)} + ${tall(inp.supportLength / 2000, 3)}) = ${tall(cV.Vred)} kN`;
  legg('Skjærkraft ved opplegg', 'kN', res.govV.Vred, cV.Vred, skjaerFormel);
  legg('Skjærspenning τ_d', 'N/mm²', res.govV.tau, cV.tau,
    `τ_d = 1,5·V/(k_cr·b·h) = 1,5·${heltall(cV.Vred * 1000)}/(${tall(hr.kcr)}·${sec.b}·${sec.h}) = ${tall(cV.tau, 3)} N/mm²`);
  legg('Utnyttelse skjær', '%', res.govV.uV * 100, cV.uV * 100,
    `f_v,d = k_mod·f_v,k/γ_M = ${tall(cV.kmod)}·${tall(mat.fvk, 1)}/${tall(GAMMA_M)} = ${tall(cV.fvd, 3)} N/mm²; ${tall(cV.tau, 3)}/${tall(cV.fvd, 3)} = ${tall(cV.uV * 100, 1)} %`);

  const cR = hr.komb.reduce((x, c) => (c.Rend > x.Rend ? c : x), hr.komb[0]);
  let rendFormel;
  if (hr.nSup === 2) rendFormel = `R = q_Ed·L/2 = ${tall(cR.wd, 3)}·${tall(L)}/2 = ${tall(cR.Rend)} kN`;
  else if (cR.qd > 0) rendFormel = `R = (7·q_Ed − (g_d + s_d))·l/16 = (7·${tall(cR.wd, 3)} − ${tall(cR.gd + cR.sd, 3)})·${tall(L)}/16 = ${tall(cR.Rend)} kN (nyttelast i ett felt)`;
  else rendFormel = `R = 0,375·q_Ed·l = 0,375·${tall(cR.wd, 3)}·${tall(L)} = ${tall(cR.Rend)} kN`;
  legg('Oppleggskraft endeopplegg, dimensjonerende', 'kN', res.reactions.design.end, hr.RendMax, rendFormel);
  if (hr.nSup === 3) {
    const cRm = hr.komb.reduce((x, c) => (c.Rmid > x.Rmid ? c : x), hr.komb[0]);
    legg('Oppleggskraft midtopplegg, dimensjonerende', 'kN', res.reactions.design.mid, hr.RmidMax,
      `R = 1,25·q_Ed·l = 1,25·${tall(cRm.wd, 3)}·${tall(L)} = ${tall(cRm.Rmid)} kN`);
  }

  // Karakteristiske oppleggskrefter per last (grunnlag for søyler og fundamenter).
  const karLinje = (navn, sym, w, key) => {
    const p = res.reactions.char[key];
    const hnd = hr.kar[key];
    if (hr.nSup === 2) {
      legg(`Karakteristisk oppleggskraft, ${navn}`, 'kN', p.end, hnd.end,
        `${sym}·L/2 = ${tall(w, 3)}·${tall(L)}/2 = ${tall(hnd.end)} kN`);
      return;
    }
    const ett = key === 'q';
    legg(`Karakteristisk oppleggskraft endeopplegg, ${navn}`, 'kN', p.end, hnd.end,
      `${ett ? '0,4375' : '0,375'}·${sym}·l = ${ett ? '0,4375' : '0,375'}·${tall(w, 3)}·${tall(L)} = ${tall(hnd.end)} kN${ett ? ' (nyttelast i ett felt)' : ''}`);
    legg(`Karakteristisk oppleggskraft midtopplegg, ${navn}`, 'kN', p.mid, hnd.mid,
      `1,25·${sym}·l = 1,25·${tall(w, 3)}·${tall(L)} = ${tall(hnd.mid)} kN${ett ? ' (nyttelast i begge felt)' : ''}`);
  };
  karLinje('egenlast', 'g', hr.g, 'g');
  if (hr.q > 0 || res.loads.q > 0) karLinje('nyttelast', 'q', hr.q, 'q');
  if (hr.s > 0 || res.loads.s > 0) karLinje('snø', 's', hr.s, 's');

  const midtStyrer = hr.nSup === 3 && cC.sigMid >= cC.sigEnd;
  legg('Utnyttelse oppleggstrykk', '%', res.govC.uC * 100, cC.uC * 100,
    `σ_c,90,d = R/(b·(l_s + ${midtStyrer ? 2 * hr.tillegg : hr.tillegg})) = ${heltall((midtStyrer ? cC.Rmid : cC.Rend) * 1000)}/(${sec.b}·${inp.supportLength + (midtStyrer ? 2 : 1) * hr.tillegg}) = ${tall(cC.sigC)} N/mm² `
      + `≤ k_c,90·k_mod·f_c,90,k/γ_M = ${tall(hr.kc90)}·${tall(cC.kmod)}·${tall(mat.fc90k, 1)}/${tall(GAMMA_M)} = ${tall(hr.kc90 * cC.fc90d)} N/mm² → ${tall(cC.uC * 100, 1)} %`
      + (hr.nSup === 3 ? ` (${midtStyrer ? 'midtopplegg' : 'endeopplegg'})` : '')
      + (hr.kc90 === 1 ? (hr.l1Ok
        ? '. k_c,90 = 1,0 fordi opplagerlengden er over 400 mm'
        : `. k_c,90 = 1,0 fordi fri avstand mellom oppleggene (${heltall(hr.l1)} mm) er under 2h`) : ''));

  // Krevd opplagerlengde: støtten som krever størst lengde i kombinasjonen med høyest utnyttelse.
  {
    const R = (cC.midtKrever ? cC.Rmid : cC.Rend) * 1000;
    const t = cC.midtKrever ? 2 * hr.tillegg : hr.tillegg;
    const fc = tall(cC.fc90d, 3);
    const avrundet = cC.lReqRaa > 0
      ? `${tall(cC.lReqRaa, 1)} mm, rundes opp til ${Math.ceil(cC.lReq)} mm`
      : `${tall(cC.lReqRaa, 1)} mm, altså ingen krav (0 mm)`;
    let formel;
    if (cC.lReqKc90 === 1.75) {
      formel = `l_s ≥ R/(b·k_c,90·f_c,90,d) − ${t} mm = ${heltall(R)}/(${sec.b}·1,75·${fc}) − ${t} = ${avrundet}`;
    } else if (hr.l1Ok) {
      formel = `Med k_c,90 = 1,75: ${heltall(R)}/(${sec.b}·1,75·${fc}) − ${t} = ${tall(cC.lReq175, 1)} mm, over 400 mm, og da gjelder ikke k_c,90 = 1,75. `
        + `Med k_c,90 = 1,0: l_s ≥ R/(b·f_c,90,d) − ${t} mm = ${heltall(R)}/(${sec.b}·${fc}) − ${t} = ${avrundet}`;
    } else {
      formel = `k_c,90 = 1,0 fordi fri avstand mellom oppleggene er under 2h: l_s ≥ R/(b·f_c,90,d) − ${t} mm = ${heltall(R)}/(${sec.b}·${fc}) − ${t} = ${avrundet}`;
    }
    if (hr.nSup === 3) formel += ` (${cC.midtKrever ? 'midtopplegg' : 'endeopplegg'})`;
    legg('Krevd opplagerlengde', 'mm', res.govC.lReq, cC.lReq, formel);
  }

  legg('Momentan nedbøyning w_inst', 'mm', res.sls.inst.max, hr.inst.max, nedboyningFormel('inst', hr), tolD, 'nedboyning');
  legg('Sluttnedbøyning w_fin', 'mm', res.sls.fin.max, hr.fin.max, nedboyningFormel('fin', hr), tolD, 'nedboyning');
  legg('Utnyttelse nedbøyning', '%', res.sls.uDef * 100, hr.uDef * 100,
    `Tillatt: spenn/${inp.deflLimit} = ${heltall(L * 1000)}/${inp.deflLimit} = ${tall(hr.tillatt)} mm; `
      + `${inp.deflType === 'inst' ? 'w_inst' : 'w_fin'}/tillatt = ${tall((inp.deflType === 'inst' ? hr.inst.max : hr.fin.max))}/${tall(hr.tillatt)} = ${tall(hr.uDef * 100, 1)} %`,
    tolD, 'nedboyning');

  legg('Minste endeoppleggskraft (løft når negativ)', 'kN', res.uplift.RendMin, hr.RendMin,
    hr.nSup === 3
      ? `0,375·0,9·g·l − 1,5·K_FI·q·l/16 = 0,375·0,9·${tall(hr.g, 3)}·${tall(L)} − 1,5·${tall(hr.kfi, 1)}·${tall(hr.q, 3)}·${tall(L)}/16 = ${tall(hr.RendMin)} kN`
      : `0,9·g·L/2 = 0,9·${tall(hr.g, 3)}·${tall(L)}/2 = ${tall(hr.RendMin)} kN`);
  return linjer;
}

/** Tekst om krevd opplagerlengde for kombinasjonen c (fra compute). */
function opplagerKrav(c, valgt, subjekt) {
  const mm = Math.ceil(c.lReq);
  if (c.lReqOver400) {
    return `${subjekt} krever ${mm} mm opplagerlengde regnet med k_c,90 = 1,0, fordi k_c,90 = 1,75 ikke gjelder for opplagerlengder over 400 mm. Valgt opplagerlengde er ${valgt} mm. `
      + 'Litt lengre opplegg løser ikke dette: velg bredere drager eller flere opplegg, eller vurder oppleggstrykket særskilt.';
  }
  if (c.lReqKc90 === 1) {
    return `${subjekt} krever opplagerlengde ${mm} mm regnet med k_c,90 = 1,0, fordi fri avstand mellom oppleggene er under 2h. Valgt opplagerlengde er ${valgt} mm.`;
  }
  return `${subjekt} krever opplagerlengde ${mm} mm. Valgt opplagerlengde er ${valgt} mm.`;
}

// ---------------------------------------------------------------- automatiske kontroller

const VERST = { ok: 0, info: 1, advarsel: 2, feil: 3 };
const verst = (...s) => s.reduce((a, b) => (VERST[b] > VERST[a] ? b : a), 'ok');

/**
 * Kvalitetssikringskontroll av én beregning.
 * @param inp   inndata slik de er gitt til compute()
 * @param res   resultatet fra compute(inp, sec) for tverrsnittet som faktisk er brukt
 * @param ctx   { tab, tabRes, auto, valgtKilde, bruktKilde, senket }
 *              senket: true gir tittel, tekst og detalj med understrek foran indekser (k_cr),
 *              til visning med senket skrift. Uten den er tekstene flate (kcr).
 */
export function kontroll(inp, res, ctx = {}) {
  const tab = ctx.tab ?? null;
  const tabRes = ctx.tabRes ?? null;
  const autoValg = ctx.auto ?? null;
  const valgtKilde = ctx.valgtKilde ?? 'manuell';
  const bruktKilde = ctx.bruktKilde ?? valgtKilde;
  const tekstform = ctx.senket === true ? (t) => String(t) : flat;
  const sec = res.sec;
  const nSup = res.nSup;
  const auto = [];
  const legg = (id, gruppe, tittel, status, tekst, detalj) => {
    const p = { id, gruppe, tittel: tekstform(tittel), status, tekst: tekstform(tekst) };
    if (detalj && detalj.length) p.detalj = detalj.map(tekstform);
    auto.push(p);
  };
  // Ingen standarddimensjon består, og største standarddimensjon er vist i stedet.
  const ingenBestaar = bruktKilde === 'beregnet' && !!autoValg && !autoValg.best;

  const hr = haandregning(inp, sec);
  const hand = haandlinjer(inp, res, hr);

  // --- a01 Global likevekt
  {
    let ok = true;
    for (const c of res.combos) {
      const sumR = c.diagram.R.reduce((x, v) => x + v, 0);
      const total = c.wd * res.L;
      if (Math.abs(sumR - total) > 1e-6 * Math.max(1, total)) ok = false;
    }
    const c = res.govUls;
    const sumR = c.diagram.R.reduce((x, v) => x + v, 0);
    legg('a01', 'Statikk', 'Global likevekt', ok ? 'ok' : 'feil',
      `Sum oppleggskrefter = ${tall(sumR)} kN, total last = q_Ed·L = ${tall(c.wd * res.L)} kN (${c.name}).`
        + (ok ? '' : ' Oppleggskreftene er ikke i likevekt med lasten i minst én lastkombinasjon.'),
      nSup === 3 ? ['Ved 3 opplegg er midtoppleggskraften regnet fra likevekt. Kontrollen må derfor leses sammen med kontrollen av moment og nedbøyning over oppleggene.'] : []);
  }

  // --- a02 Momentlukking og null nedbøyning over opplegg
  {
    let maxM = 0;
    for (const c of res.combos) {
      const M = c.diagram.M;
      const grense = Math.max(1, c.MEd);
      maxM = Math.max(maxM, Math.abs(M[0]) / grense, Math.abs(M[M.length - 1]) / grense);
    }
    const x = res.sls.x;
    const idx = [0, x.length - 1];
    if (nSup === 3) x.forEach((xi, i) => { if (Math.abs(xi - res.L / 2) < 1e-9) idx.push(i); });
    let maxD = 0;
    for (const kurve of [res.sls.inst.curve, res.sls.fin.curve]) {
      for (const i of idx) maxD = Math.max(maxD, Math.abs(kurve[i]));
    }
    const ok = maxM <= 1e-6 && maxD <= 1e-6;
    legg('a02', 'Statikk', 'Moment og nedbøyning over oppleggene', ok ? 'ok' : 'feil',
      ok
        ? `Momentet er null i begge ender, og nedbøyningen er null over ${nSup === 3 ? 'alle tre opplegg' : 'begge opplegg'}.`
        : `Momentet i endene eller nedbøyningen over et opplegg er ikke null (største avvik ${tall(maxD, 6)} mm).`,
      nSup === 3 ? ['Null nedbøyning over midtopplegget viser at støttemomentet er forenlig med oppleggsbetingelsene, også når nyttelasten står i bare ett felt.'] : []);
  }

  // --- a03 Lastoppbygging fra inndata
  {
    const linjer = hand.filter((x) => x.gruppe === 'last');
    const ok = linjer.every((x) => x.ok);
    legg('a03', 'Kontrollregning', 'Lastoppbygging fra inndata', ok ? 'ok' : 'feil',
      ok
        ? `Linjelastene er regnet opp på nytt fra inndata og stemmer: g = ${tall(hr.g)}, q = ${tall(hr.q)}, s = ${tall(hr.s)} kN/m med lastbredde ${tall(hr.bw)} m.`
        : 'Linjelastene i beregningen stemmer ikke med en ny oppregning fra inndata.',
      linjer.map((x) => (x.navn === 'Lastbredde' ? `Lastbredde: ${x.formel}` : x.formel)));
  }

  // --- a04 Kontrollregning: snittkrefter, oppleggskrefter, spenninger og utnyttelser
  {
    const linjer = hand.filter((x) => x.gruppe === 'snitt');
    const feil = linjer.filter((x) => !x.ok);
    const maks = Math.max(...linjer.map((x) => Math.abs(x.avvikPst)));
    legg('a04', 'Kontrollregning', 'Kontrollregning med håndformler: snittkrefter og kapasitet', feil.length ? 'feil' : 'ok',
      feil.length
        ? `Håndformlene avviker mer enn ${TOL_TEKST.standard} % fra programmet for: ${feil.map((x) => x.navn).join(', ')}.`
        : `Moment, skjærkraft, oppleggskrefter og utnyttelser stemmer med håndformlene (største avvik ${tall(maks, 2)} %, grense ${TOL_TEKST.standard} %).`,
      ['Kontrollregningen bruker de samme faktorene og materialverdiene som programmet. Feil i grunnlagsdataene oppdages ikke her, se kilderegisteret.']);
  }

  // --- a05 Kontrollregning: nedbøyning
  {
    const linjer = hand.filter((x) => x.gruppe === 'nedboyning');
    const feil = linjer.filter((x) => !x.ok);
    const maks = Math.max(...linjer.map((x) => Math.abs(x.avvikPst)));
    const tol = nSup === 3 ? TOL_TEKST.nedboyning3 : TOL_TEKST.standard;
    legg('a05', 'Kontrollregning', 'Kontrollregning med håndformler: nedbøyning', feil.length ? 'feil' : 'ok',
      feil.length
        ? `Håndformlene for nedbøyning avviker mer enn ${tol} % fra programmet.`
        : `Nedbøyningen stemmer med håndformlene (største avvik ${tall(maks, 2)} %, grense ${tol} %).`,
      nSup === 3 ? ['Ved 3 opplegg legger håndformelen sammen største nedbøyning fra hver last, selv om de ligger i litt ulike snitt. Håndverdien blir derfor inntil ca. 0,4 % høyere enn programmets.'] : []);
  }

  // --- a06 Utnyttelse og margin
  {
    let status = 'ok';
    const detalj = [];
    for (const k of res.checks) {
      if (k.u > 1) {
        status = verst(status, 'feil');
        detalj.push(`${k.label} er utnyttet ${pst(k.u)}.`);
      } else if (k.u > LITEN_MARGIN) {
        status = verst(status, 'info');
        detalj.push(`${k.label} er utnyttet ${pst(k.u)} – liten margin.`);
      }
    }
    if (!res.okBearing) detalj.push(opplagerKrav(res.govC, inp.supportLength, 'Oppleggstrykket'));
    let kildeTekst;
    if (ingenBestaar) {
      kildeTekst = valgtKilde !== bruktKilde
        ? `største standarddimensjon – ingen består; ${KILDENAVN[valgtKilde]} var valgt, men dekker ikke tilfellet`
        : 'største standarddimensjon – ingen består';
    } else if (valgtKilde !== bruktKilde) {
      kildeTekst = `${KILDENAVN[bruktKilde]}; ${KILDENAVN[valgtKilde]} var valgt`;
    } else {
      kildeTekst = KILDENAVN[bruktKilde];
    }
    legg('a06', 'Resultat', 'Utnyttelse og margin', status,
      `Tverrsnitt ${dim(sec)} ${inp.grade} (${kildeTekst}): `
        + res.checks.map((k) => `${k.label.toLowerCase()} ${pst(k.u)}`).join(', ') + '. '
        + (status === 'feil' ? 'Tverrsnittet eller opplegget består ikke kontrollen.' : 'Alle kontroller består.'),
      detalj);
  }

  // --- a07 Nedbøyning i mm og faktisk spenn/x
  {
    let status = 'ok';
    const detalj = [];
    const forhold = (w) => (w > 0 ? `spenn/${Math.round((res.span * 1000) / w)}` : '–');
    if (inp.deflType === 'inst') {
      status = verst(status, 'advarsel');
      detalj.push(`Kravet er kontrollert mot momentan nedbøyning. Kryp er da ikke med. Sluttnedbøyningen er ${pst(res.sls.fin.max / res.sls.allow)} av tillatt verdi.`);
    }
    if (inp.deflLimit < 300) {
      status = verst(status, 'info');
      detalj.push(`Nedbøyningskravet spenn/${inp.deflLimit} er slakkere enn spenn/300 (L/300 i Moelvens terrassetabell).`);
    }
    if (res.sls.fin.max > SYNLIG_NEDBOYNING_MM) {
      status = verst(status, 'info');
      detalj.push(`Sluttnedbøyningen er over ${SYNLIG_NEDBOYNING_MM} mm og kan bli synlig. Vurder overhøyde og virkningen på rekkverk, glass og dører under.`);
    }
    if (inp.serviceClass === 3) {
      detalj.push('I klimaklasse 3 er k_def = 2,0, så sluttnedbøyningen er vesentlig større enn den momentane.');
    }
    legg('a07', 'Resultat', 'Nedbøyning i millimeter', status,
      `Momentan nedbøyning ${tall(res.sls.inst.max, 1)} mm (${forhold(res.sls.inst.max)}), sluttnedbøyning ${tall(res.sls.fin.max, 1)} mm (${forhold(res.sls.fin.max)}). `
        + `Tillatt ${tall(res.sls.allow, 1)} mm (spenn/${inp.deflLimit}, spenn ${tall(res.span)} m).`,
      detalj);
  }

  // --- a08 Skjærdeformasjon er ikke medregnet
  {
    const sd = res.sls.skjaerdef;
    const slank = (res.span * 1000) / sec.h;
    let status = 'ok';
    const detalj = [];
    if (sd.overskrider) {
      status = 'advarsel';
      detalj.push('Med anslått skjærdeformasjon overskrides nedbøyningskravet.');
    }
    if (slank < KORT_BJELKE) {
      // Korte bjelker: advarsel bare når den anslåtte utnyttelsen er høy, ellers til orientering.
      status = verst(status, res.sls.uDef <= 1 && sd.uDef > LITEN_MARGIN ? 'advarsel' : 'info');
      detalj.push(`Forholdet spenn/høyde er ${tall(slank, 1)}. For så korte bjelker betyr skjærdeformasjonen mye, og anslaget er usikkert.`);
    }
    if (status === 'ok' && sd.kS > SKJAERDEF_MERKBAR) status = 'info';
    if (bruktKilde === 'beregnet' && autoValg && autoValg.best) {
      if (autoValg.skjaerdefMedregnet === false) {
        detalj.push('Ingen standarddimensjon holder nedbøyningskravet med anslaget. Beregnet minimum er derfor valgt uten det.');
      } else if (autoValg.skjaerdefMedregnet) {
        const uten = autoValg.utenSkjaerdef ? autoValg.utenSkjaerdef.section : null;
        const best = autoValg.best.section;
        detalj.push(uten && (uten.b !== best.b || uten.h !== best.h)
          ? `Beregnet minimum er valgt slik at nedbøyningskravet holder også med anslaget. Uten anslaget ville minste dimensjon vært ${dim(uten)}.`
          : 'Beregnet minimum er valgt slik at nedbøyningskravet holder også med anslaget.');
      }
    }
    detalj.push(`Anslaget er ${tall(sd.faktor)}·(E/G)·(h/l)² med G_mean = ${G_MEAN} N/mm². G_mean er ikke kontrollert mot kilde.`
      + (nSup === 3
        ? ` Faktoren er vektet mellom ${tall(SKJAERDEF.toFelt)} for last i begge felt og ${tall(SKJAERDEF.ettFelt)} for nyttelast i ett felt. Begge er egne utledninger og tilnærminger.`
        : ''));
    legg('a08', 'Resultat', 'Skjærdeformasjon er ikke med i nedbøyningen', status,
      `Anslått tillegg fra skjærdeformasjon: ${pst(sd.kS)}. Nedbøyningsutnyttelsen går da fra ${pst(res.sls.uDef)} til ca. ${pst(sd.uDef)}.`,
      detalj);
  }

  // --- a14 Slankhet og vipping
  {
    let status = 'ok';
    const detalj = [];
    const hb = sec.h / sec.b;
    if (hb > MAX_SLENDERNESS) {
      status = verst(status, 'advarsel');
      detalj.push(`Tverrsnittet er slankt: h/b = ${tall(hb, 1)}, over ${MAX_SLENDERNESS} som programmet bruker som grense ved automatisk valg.`);
    }
    if (inp.braced) {
      const ru = compute({ ...inp, braced: false }, sec);
      if (ru.factors.kcrit < 1) {
        status = verst(status, ru.govM.uM > 1 ? 'advarsel' : 'info');
        detalj.push(`Uten sideavstivning blir k_crit = ${tall(ru.factors.kcrit)} og bøyeutnyttelsen ${pst(ru.govM.uM)}.`
          + (ru.govM.uM > 1 ? ' Bøyekapasiteten avhenger av sideavstivningen.' : ''));
      } else {
        detalj.push('Vipping reduserer ikke bøyekapasiteten selv uten sideavstivning (k_crit = 1,00).');
      }
      if (nSup === 3) {
        status = verst(status, 'advarsel');
        detalj.push('Over midtopplegget er underkanten i trykk og holdes ikke av bjelkelaget. Beregningen forutsetter at drageren er fastholdt sideveis ved midtsøylen.');
      }
    } else {
      detalj.push(`Drageren er regnet uten sideavstivning: k_crit = ${tall(res.factors.kcrit)}. Forutsetter gaffellagring ved oppleggene.`);
      if (nSup === 3) {
        status = verst(status, 'info');
        detalj.push('Effektiv vippelengde ved 3 opplegg (0,9·l + 2h) er programmets forenkling og dekkes ikke av NS-EN 1995-1-1 tabell 6.1.');
      }
    }
    legg('a14', 'Resultat', 'Slankhet og vipping', status,
      `h/b = ${tall(hb, 1)}. ${inp.braced ? 'Drageren er forutsatt sideveis avstivet (k_crit = 1,00).' : `Vipping er kontrollert med k_crit = ${tall(res.factors.kcrit)}.`}`,
      detalj);
  }

  // --- a15 Skjærkontroll uten reduksjon ved opplegg
  {
    const kcr = res.factors.kcr;
    const maxFull = Math.max(...res.combos.map((c) => ((1.5 * c.Vmax * 1e3) / (kcr * sec.b * sec.h)) / c.fvd));
    if (res.factors.shearReduction) {
      const kritisk = res.govV.uV <= 1 && maxFull > 1;
      // Største andel av skjærkraften ved opplegget som reduksjonen tar bort.
      const andel = Math.max(...res.combos.map((c) => (c.Vmax > 0 ? 1 - c.Vred / c.Vmax : 0)));
      const tilNull = andel >= 1 - 1e-12;
      let status = kritisk ? 'advarsel' : 'ok';
      const detalj = [];
      let tekst = tilNull
        ? `Skjærkraften er redusert til null, fordi hele lasten ligger nærmere opplegget enn h + l_s/2. Uten reduksjon er skjærutnyttelsen ${pst(maxFull)}.`
        : `Skjærutnyttelse med redusert skjærkraft ${pst(res.govV.uV)}, uten reduksjon ${pst(maxFull)}.`;
      if (kritisk) tekst += ' Skjærkontrollen holder bare med redusert skjærkraft.';
      if (andel > STOR_SKJAERREDUKSJON) {
        status = verst(status, 'info');
        detalj.push(`Reduksjonen tar bort ${tilNull ? 'hele' : pst(andel) + ' av'} skjærkraften ved opplegget. Bjelken er kort i forhold til høyden, og utnyttelsen uten reduksjon bør vurderes. Grensen på 50 % for denne merknaden er programmets eget valg.`);
      }
      detalj.push('Reduksjonen er NS-EN 1995-1-1 pkt. 6.1.7(3) anvendt på jevnt fordelt last etter Limtreboka – Beregningseksempler 2018, eksempel 3. Limtreboka regner selv som hovedregel uten reduksjon; at den er på som standard, er programmets valg. Reduksjonen forutsetter at lasten kommer inn på overkant av drageren. Ligger bjelkelaget i bjelkesko på siden, skal reduksjonen slås av.');
      legg('a15', 'Resultat', 'Skjærkontroll uten reduksjon ved opplegg', status, tekst, detalj);
    } else {
      legg('a15', 'Resultat', 'Skjærkontroll uten reduksjon ved opplegg', 'ok',
        `Skjærkraften er ikke redusert ved opplegg. Skjærutnyttelse ${pst(res.govV.uV)}.`);
    }
  }

  // --- a09 Klimaklasse mot konstruksjonstype
  {
    let status = 'ok';
    const detalj = [];
    let tekst = `Klimaklasse ${inp.serviceClass} er valgt.`;
    if (inp.serviceClass === 1) {
      status = 'advarsel';
      detalj.push('Klimaklasse 1 er valgt for en utvendig konstruksjon. Moelvens tabeller forutsetter klimaklasse 2 (utvendig under tak). Begrunn valget.');
    }
    if (inp.serviceClass !== 3) {
      const r3 = compute({ ...inp, serviceClass: 3 }, sec);
      const holder = r3.ok ? 'holder også' : 'holder ikke';
      if (inp.mode === 'terrasse' && inp.serviceClass === 2) {
        status = verst(status, 'advarsel');
        tekst = 'Klimaklasse 2 forutsetter at drageren er beskyttet mot nedbør.';
      }
      detalj.push(`I klimaklasse 3 blir høyeste utnyttelse ${pst(r3.maxUtil)} (${r3.gov.label.toLowerCase()}). Tverrsnittet ${holder} i klimaklasse 3.`);
    } else {
      if (inp.product === 'gran') {
        status = verst(status, 'advarsel');
        detalj.push('Ubehandlet gran er valgt for en værutsatt konstruksjon. Vurder bestandigheten.');
      }
      if (inp.mode === 'tak') {
        status = verst(status, 'info');
        detalj.push('Klimaklasse 3 er valgt for en drager under tak. Det er på sikker side.');
      }
    }
    legg('a09', 'Forutsetninger', 'Klimaklasse', status, tekst, detalj);
  }

  // --- a10 Pålitelighetsklasse og kontrollklasse
  {
    const { KFI } = kfiFaktorer(inp.reliabilityClass);
    if (inp.reliabilityClass === 1) {
      legg('a10', 'Forutsetninger', 'Pålitelighetsklasse og kontrollklasse', 'info',
        `Pålitelighetsklasse 1: K_FI = ${tall(KFI, 1)} er brukt på variable laster (nyttelast og snø), ikke på egenlast. Forutsetter at byggverket hører hjemme i pålitelighetsklasse 1 (småhus, rekkehus). Balkong på boligblokk hører til klasse 2.`,
        ['Kontrollklasse PKK1: egenkontroll. Sammenhengen mellom pålitelighetsklasse og kontrollklasse er bare lest i sekundærkilder og må bekreftes mot NS-EN 1990 NA.']);
    } else {
      legg('a10', 'Forutsetninger', 'Pålitelighetsklasse og kontrollklasse', 'advarsel',
        `Pålitelighetsklasse ${inp.reliabilityClass}: K_FI = ${tall(KFI, 1)}. Kontrollklasse PKK2 krever intern systematisk kontroll og utvidet kontroll etter NS-EN 1990 NA. I tiltaksklasse 2 kreves også uavhengig kontroll etter SAK10 § 14-2.`,
        ['«Kontrollert av» skal fylles ut av en annen person enn den som har utført beregningen.',
          'Sammenhengen mellom pålitelighetsklasse og kontrollklasse er bare lest i sekundærkilder og må bekreftes mot NS-EN 1990 NA.']);
    }
  }

  // --- a16 Sprekkfaktor kcr
  {
    const kcrAuto = inp.serviceClass === 3 ? 0.67 : 0.8;
    const kcr = res.factors.kcr;
    if (inp.kcr != null && inp.kcr > kcrAuto + 1e-9) {
      legg('a16', 'Forutsetninger', 'Sprekkfaktor k_cr', 'advarsel',
        `k_cr = ${tall(kcr)} er satt høyere enn programmets standardverdi ${tall(kcrAuto)}. Begrunn valget.`,
        [inp.serviceClass === 3
          ? '0,67 i klimaklasse 3 er programmets eget konservative valg. NA-verdien for limtre er 0,80 ifølge sekundærkildene; selve NA er ikke lest.'
          : 'NA-verdien for limtre er 0,80 ifølge sekundærkildene; selve NA er ikke lest.']);
    } else if (inp.kcr != null && Math.abs(inp.kcr - kcrAuto) > 1e-9) {
      legg('a16', 'Forutsetninger', 'Sprekkfaktor k_cr', 'info',
        `k_cr = ${tall(kcr)} er satt lavere enn programmets standardverdi ${tall(kcrAuto)}. Det er på sikker side.`);
    } else if (inp.serviceClass === 3) {
      legg('a16', 'Forutsetninger', 'Sprekkfaktor k_cr', 'info',
        'k_cr = 0,67 i klimaklasse 3 er programmets eget konservative valg, ikke en NA-verdi.',
        ['NA-verdien for limtre er 0,80 (NS-EN 1995-1-1 NA:2010/A1:2013) ifølge sekundærkildene; selve NA er ikke lest.']);
    } else {
      legg('a16', 'Forutsetninger', 'Sprekkfaktor k_cr', 'ok',
        'k_cr = 0,80 er NA-verdien for limtre (NS-EN 1995-1-1 NA:2010/A1:2013), kontrollert mot sekundærkilder. Selve NA er ikke lest.');
    }
  }

  // --- a17 Rimelighet i lastforutsetninger
  {
    let status = 'ok';
    const detalj = [];
    const tak = inp.mode === 'tak';
    const adv = (t) => { status = verst(status, 'advarsel'); detalj.push(t); };
    if (!tak && inp.qk < 4.0) adv(`Nyttelasten ${tall(inp.qk, 1)} kN/m² er lavere enn 4,0 kN/m², som gjelder for balkonger og verandaer i kategori A.`);
    if (res.loads.s === 0) adv('Det er ikke regnet med snølast.');
    if (inp.mu < 0.8) adv(`Formfaktoren μ = ${tall(inp.mu)} er lavere enn 0,8.`);
    if (!tak && !inp.simultaneous && res.loads.q > 0 && res.loads.s > 0) {
      adv('Snø og nyttelast er ikke kombinert. Slik ser Moelvens tabell ut til å være regnet. Programmets standard er å kombinere lastene, fordi unntaket i EN 1991-1-1 pkt. 3.3.2(1) bare nevner tak. Ingen lest kilde avgjør spørsmålet for terrasse og balkong. Begrunn valget.');
    }
    const a = inp.overhang || 0;
    const bwStd = tak ? (inp.B + a) ** 2 / (2 * inp.B) : inp.B / 2;
    if (inp.lwManual && inp.loadWidth < bwStd - 1e-9) {
      adv(`Egendefinert lastbredde ${tall(inp.loadWidth)} m er mindre enn programmets standard ${tall(bwStd)} m.`);
    }
    if (inp.gk < (tak ? 0.5 : 0.3)) {
      status = verst(status, 'info');
      detalj.push(`Egenlasten ${tall(inp.gk)} kN/m² er lav. Kontroller mot faktisk oppbygning.`);
    }
    if (tak) detalj.push('Egenlast for tak legges inn per m² horisontalprojeksjon. Vekt per m² takflate deles på cos α.');
    if (res.loads.s > 0) {
      detalj.push(`Snølasten på mark (s_k = ${tall(inp.sk, 1)} kN/m²) kan ikke programmet vurdere. Den må slås opp for kommune og høyde over havet.`);
    }
    legg('a17', 'Forutsetninger', 'Rimelighet i lastforutsetningene', status,
      status === 'ok'
        ? `Egenlast, ${tak ? '' : 'nyttelast, '}formfaktor og lastbredde ligger ikke under programmets kontrollverdier: g_k = ${tall(inp.gk)} kN/m², ${tak ? '' : `q_k = ${tall(inp.qk, 1)} kN/m², `}μ = ${tall(inp.mu)}. Snølasten på mark er ikke vurdert.`
        : 'En eller flere lastforutsetninger bør begrunnes.',
      detalj);
  }

  // --- a19 Snøopphopning
  {
    if (res.loads.s === 0) {
      legg('a19', 'Forutsetninger', 'Snøopphopning og ras fra tak over', 'info',
        'Det er ikke regnet med snølast. Snøopphopning mot høyere vegg og ras fra tak over er derfor heller ikke med.',
        ['Se kontrollen av lastforutsetningene, som varsler om at snølasten mangler.']);
    } else if (inp.mu <= 0.8 + 1e-9) {
      legg('a19', 'Forutsetninger', 'Snøopphopning og ras fra tak over', inp.mode === 'tak' ? 'advarsel' : 'info',
        `Snølasten er regnet jevnt fordelt med μ = ${tall(inp.mu)}. Fonn mot høyere vegg og ras fra tak over er ikke med (EN 1991-1-3 pkt. 5.3.6, engelsk grunntekst; norsk NA er ikke lest).`,
        [inp.mode === 'tak'
          ? 'Et terrassetak inntil en høyere husvegg kan få vesentlig mer snø enn μ = 0,8 tilsier. Vurder fonn og ras, og øk μ om nødvendig.'
          : 'En terrasse inntil vegg eller under tak uten snøfangere kan få mer snø enn μ = 0,8 tilsier. Vurder fonn og ras, og øk μ om nødvendig.',
        'Moelvens brosjyre oppgir ingen formfaktor.']);
    } else {
      legg('a19', 'Forutsetninger', 'Snøopphopning og ras fra tak over', 'ok',
        `Formfaktoren er satt til μ = ${tall(inp.mu)} av brukeren. Kontroller at den dekker fonn mot høyere vegg og ras fra tak over (EN 1991-1-3 pkt. 5.3.6, engelsk grunntekst; norsk NA er ikke lest).`);
    }
  }

  // --- a21 Modellens avgrensninger
  {
    const detalj = [
      'Lasten er jevnt fordelt. Punktlaster og linjelaster (søyler fra tak over, rekkverk, plantekasser, boblebad) er ikke med.',
      'Drageren krager ikke ut forbi oppleggene, og har ingen hull eller innsnitt.',
      'Vindlast er ikke med.',
      inp.lwManual
        ? 'Lastbredden er egendefinert.'
        : (inp.mode === 'tak'
          ? 'Lastbredden (B + a)²/(2B) forutsetter sperrer fritt opplagt på vegg og drager, utkraget a forbi drageren.'
          : 'Lastbredden B/2 forutsetter at bjelkelaget er fritt opplagt mellom vegg og drager, uten utkraging.'),
    ];
    if (nSup === 3) detalj.push(`To like felt på ${tall(res.span)} m og gjennomgående (ikke skjøtt) drager over midtopplegget er forutsatt.`);
    legg('a21', 'Forutsetninger', 'Modellens avgrensninger', 'info',
      'Kontroller at den statiske modellen svarer til konstruksjonen. Punktene under er også med i den manuelle sjekklisten.', detalj);
  }

  // --- a11–a13 Moelven-tabellen
  if (tab) {
    // a11 Gyldighetsområde
    {
      let status = 'ok';
      const detalj = [];
      let tekst;
      if (!tab.inRange) {
        tekst = `Inndata er utenfor Moelvens tabell. ${tab.reason}`;
        if (valgtKilde === 'tabell') {
          status = 'advarsel';
          const navn = KILDENAVN[bruktKilde];
          if (bruktKilde === 'tabell') {
            detalj.push('Moelvens tabell er valgt, men kan ikke brukes.');
          } else if (ingenBestaar) {
            detalj.push('Moelvens tabell er valgt, men kan ikke brukes. Ingen standarddimensjon består beregningen, så største standarddimensjon er vist i stedet.');
          } else {
            detalj.push(`Moelvens tabell er valgt, men kan ikke brukes. ${navn.charAt(0).toUpperCase()}${navn.slice(1)} er brukt i stedet.`);
          }
        } else {
          status = 'info';
        }
      } else {
        tekst = `Tabellen dekker tilfellet: B = ${tab.Bt} m, L = ${tab.Lt} m, ${tab.colLabel} gir ${dim(tab)}.`;
        if (Math.abs(tab.Bt - inp.B) > 1e-9 || Math.abs(tab.Lt - inp.L) > 1e-9) {
          status = 'info';
          detalj.push(`Tabellverdien gjelder B = ${tab.Bt} m og L = ${tab.Lt} m. Inndata (B = ${tall(inp.B)} m, L = ${tall(inp.L)} m) er rundet opp.`);
        }
        if (inp.B < MOELVEN.Bs[0] - 1e-9 || inp.L < MOELVEN.Ls[0] - 1e-9) {
          status = 'info';
          detalj.push(`B eller L er mindre enn tabellens minste verdi (B = ${MOELVEN.Bs[0]} m, L = ${MOELVEN.Ls[0]} m).`);
        }
      }
      legg('a11', 'Tabell', 'Gyldighetsområdet til Moelvens tabell', status, tekst, detalj);
    }

    if (tab.inRange) {
      // a12 Avvik fra tabellens forutsetninger
      {
        const notes = tab.notes || [];
        const detalj = notes.map((n) => (n.kind === 'tolkning' ? `Tolkning: ${n.text}` : n.text));
        if (!notes.length) {
          legg('a12', 'Tabell', 'Avvik fra tabellens forutsetninger', 'ok',
            'Inndata avviker ikke fra forutsetningene brosjyren oppgir, eller fra antakelsene programmet gjør der brosjyren ikke oppgir noe.');
        } else {
          const iBruk = bruktKilde === 'tabell';
          legg('a12', 'Tabell', 'Avvik fra tabellens forutsetninger', iBruk ? 'advarsel' : 'info',
            iBruk
              ? `${notes.length} forhold avviker fra tabellens forutsetninger eller er tolket. Tabellen kan ikke stå alene som dokumentasjon.`
              : `${notes.length} forhold avviker fra tabellens forutsetninger eller er tolket. Tabellverdien er ikke brukt.`,
            detalj);
        }
      }

      // a13 Tabellverdi mot beregning
      if (tabRes) {
        let status = 'ok';
        const detalj = [];
        const govT = tabRes.checks.filter((k) => k.key !== 'C').reduce((x, k) => (k.u > x.u ? k : x));
        const best = autoValg && autoValg.best ? autoValg.best : null;
        let tekst = `Tabellverdi ${dim(tab)}: utnyttelse ${pst(tabRes.sectionUtil)} (${govT.label.toLowerCase()}) i programmets beregning, oppleggstrykk ikke medregnet.`;
        tekst += best
          ? ` Beregnet minimum ${dim(best.section)}: ${pst(best.result.sectionUtil)}.`
          : ' Ingen standarddimensjon består programmets beregning.';
        if (tabRes.sectionUtil > 1) {
          status = verst(status, bruktKilde === 'tabell' ? 'feil' : 'advarsel');
          detalj.push('Tabellverdien består ikke programmets kontroll med de valgte forutsetningene.');
          if (inp.mode === 'terrasse' && inp.simultaneous && res.loads.q > 0 && res.loads.s > 0) {
            const rUten = compute({ ...inp, simultaneous: false }, { b: tab.b, h: tab.h });
            detalj.push(`Programmet regner snø og nyttelast samtidig (programmets strenge tolkning). Tabellen ser ut til å regne lastene hver for seg. Uten samtidighet er utnyttelsen ${pst(rUten.sectionUtil)}.`);
          }
        }
        if (!tabRes.okBearing) {
          status = verst(status, 'advarsel');
          detalj.push(opplagerKrav(tabRes.govC, inp.supportLength, 'Tabellverdien'));
        }
        if (best) {
          const ab = best.section;
          const rI = (tab.b * tab.h ** 3) / (ab.b * ab.h ** 3);
          // Bare når tabellverdien faktisk er større enn beregnet minimum.
          if (rI > 1.5 || (tabRes.sectionUtil < 0.6 && rI > 1)) {
            status = verst(status, 'info');
            detalj.push('Tabellverdien er vesentlig større enn beregnet minimum. Kontroller at inndata svarer til tabellens forutsetninger.');
          }
        }
        legg('a13', 'Tabell', 'Tabellverdi mot beregning', status, tekst, detalj);
      }
    }
  }

  // --- a18 Løft i endeopplegg
  {
    const R = res.uplift.RendMin;
    const { KFI } = kfiFaktorer(inp.reliabilityClass);
    const oppsett = 'Regnet med gunstig egenlast 0,9·g i begge felt og 1,5·K_FI·q i bare det andre feltet. Vind er ikke med.';
    const forbehold = `Løftet er regnet med egenlasten som er lagt inn (g_k fra skjemaet og ${tall(DENSITY, 1)} kN/m³ for drageren). Er egenlasten rundet opp, er det virkelige løftet større.`;
    if (R < 0) {
      legg('a18', 'Videre prosjektering', 'Løft i endeopplegg', 'advarsel',
        `Nyttelast i bare ett felt gir løft på ${tall(-R)} kN i det ubelastede endeopplegget. Dragerenden må forankres for denne kraften.`,
        [oppsett, forbehold]);
    } else if (nSup === 3 && res.loads.q > 0) {
      // Løft unngås bare når egenlasten er stor nok: 0,375·0,9·g ≥ 1,5·KFI·q/16.
      const gMin = (1.5 * KFI * res.loads.q) / (16 * R_ENDE * 0.9);
      const gkMin = res.loads.bw > 0 ? (gMin - res.loads.sw) / res.loads.bw : 0;
      legg('a18', 'Videre prosjektering', 'Løft i endeopplegg', 'info',
        `Minste endeoppleggskraft er ${tall(R)} kN (trykk) med egenlasten som er lagt inn.`
          + (gkMin > 0 ? ` Er egenlasten på flaten lavere enn ca. ${tall(gkMin)} kN/m², gir nyttelast i bare ett felt løft.` : ''),
        [oppsett,
          'Egenlasten er gjerne valgt høyt for bruddgrensen, og det undervurderer løftet. Kontroller med en lav, realistisk egenlast, eller forankre dragerenden.',
          'Punktet står som «info» ved 3 opplegg med nyttelast fordi svaret avhenger av egenlasten. Det er programmets eget valg.']);
    } else {
      legg('a18', 'Videre prosjektering', 'Løft i endeopplegg', 'ok',
        `Minste endeoppleggskraft er ${tall(R)} kN (trykk). ${nSup === 3 ? 'Uten nyttelast gir vertikal last ikke løft.' : 'Vertikal last gir ikke løft ved 2 opplegg.'}`,
        [inp.mode === 'tak'
          ? 'Vindsug på terrassetak er ikke med og må kontrolleres særskilt.'
          : 'Vind er ikke med.']);
    }
  }

  // --- a20 Oppleggskrefter til søyle og fundament
  {
    const r = res.reactions;
    const detalj = [
      `Karakteristiske oppleggskrefter, endeopplegg: egenlast ${tall(r.char.g.end)} kN, nyttelast ${tall(r.char.q.end)} kN, snø ${tall(r.char.s.end)} kN.`,
    ];
    if (nSup === 3) {
      detalj.push(`Karakteristiske oppleggskrefter, midtopplegg: egenlast ${tall(r.char.g.mid)} kN, nyttelast ${tall(r.char.q.mid)} kN, snø ${tall(r.char.s.mid)} kN.`);
      detalj.push('Ved 3 opplegg står nyttelasten i ett felt for største endeopplegg og i begge felt for største midtopplegg.');
    }
    const c = res.govC;
    if (c.lReqOver400 || c.lReqKc90 === 1) {
      detalj.push(`${opplagerKrav(c, inp.supportLength, 'Oppleggstrykket')} Utnyttelse oppleggstrykk ${pst(c.uC)}.`);
    } else {
      detalj.push(`Krevd opplagerlengde ${Math.ceil(c.lReq)} mm, valgt ${inp.supportLength} mm (utnyttelse oppleggstrykk ${pst(c.uC)}).`);
    }
    if (c.uC > LITEN_MARGIN_OPPLEGG && c.uC <= 1) detalj.push('Oppleggstrykket har liten margin.');
    legg('a20', 'Videre prosjektering', 'Oppleggskrefter til søyle og fundament', 'info',
      `Dimensjonerende oppleggskraft: endeopplegg ${tall(r.design.end)} kN${nSup === 3 ? `, midtopplegg ${tall(r.design.mid)} kN` : ''}. Søyler, fundamenter og innfesting kontrolleres ikke av programmet.`,
      detalj);
  }

  // --- a23 Leveranse: dimensjon og fasthetsklasse
  {
    let status = 'ok';
    const detalj = [];
    const prod = PRODUCTS[inp.product];
    const iSerie = prod.widths.includes(sec.b) && sectionHeights(inp.product).includes(sec.h);
    if (!iSerie) {
      status = verst(status, 'info');
      detalj.push(`${dim(sec)} er ikke en standarddimensjon for ${prod.label.toLowerCase()}.`);
    } else if (prod.ikkeIPrisliste.includes(sec.h)) {
      status = verst(status, 'info');
      detalj.push(`Høyden ${sec.h} mm står ikke i Moelvens prisliste per 1. april 2024, men brukes i terrassebrosjyren. Bekreft leveranse.`);
    }
    if (inp.grade !== 'GL30c') {
      status = verst(status, 'info');
      detalj.push(`${inp.grade}: ${GRADE_NOTES[inp.grade]}`);
    }
    legg('a23', 'Videre prosjektering', 'Leveranse: dimensjon og fasthetsklasse', status,
      status === 'ok'
        ? `${dim(sec)} ${inp.grade} er en standarddimensjon i Moelvens standardklasse. Standarddimensjon betyr ikke lagerført; bekreft leveringstid.`
        : `${dim(sec)} ${inp.grade}: bekreft at limtreet kan leveres som regnet.`,
      detalj);
  }

  // --- a22 Kildestatus
  // Advarsel bare når en verdi som ikke er kontrollert, inngår i kapasitets- eller
  // nedbøyningskontrollen. Verdier som bare brukes i orienterende anslag (kunAnslag i
  // kilderegisteret), gir «info».
  {
    const t = statusTelling();
    const sum = t.lest + t['sekundær'] + t.antakelse + t.ubekreftet;
    const ukontrollert = PARAMETRE.filter((p) => p.status === 'ubekreftet');
    const iKontrollen = ukontrollert.filter((p) => p.kunAnslag !== true);
    const bareAnslag = ukontrollert.filter((p) => p.kunAnslag === true);
    const navngi = (liste) => liste.map((p) => `${medUnderstrek(p.navn)} (${medUnderstrek(p.verdi)})`).join('; ');
    const detalj = [];
    if (iKontrollen.length) {
      detalj.push(`Ikke kontrollert mot kilde, og med i kapasitets- eller nedbøyningskontrollen: ${navngi(iKontrollen)}. Resultatet må vurderes med det for øye.`);
    }
    if (bareAnslag.length) {
      detalj.push(`Ikke kontrollert mot kilde, men bare brukt i orienterende anslag: ${navngi(bareAnslag)}. `
        + `${bareAnslag.length === 1 ? 'Verdien' : 'Verdiene'} inngår ikke i kapasitets- eller nedbøyningskontrollen. Se merknaden i kilderegisteret for hvor ${bareAnslag.length === 1 ? 'den' : 'de'} brukes.`);
    }
    detalj.push('Selve standardene (NS-EN 1990, NS-EN 1991, NS-EN 1995-1-1 og NS-EN 14080 med nasjonale tillegg) er ikke lest. Standardverdiene er kontrollert mot sekundærkilder.',
      'Se kilderegisteret for kilde, punkt og status for hver verdi.');
    legg('a22', 'Kilder', 'Kildestatus for grunnlagsdataene', iKontrollen.length ? 'advarsel' : 'info',
      `Av ${sum} verdier og regler i programmet er ${t.lest} lest i kilden, ${t['sekundær']} kontrollert mot sekundærkilde, ${t.antakelse} programmets antakelser og ${t.ubekreftet} ikke kontrollert.`,
      detalj);
  }

  const oppsummering = { feil: 0, advarsel: 0, info: 0, ok: 0 };
  for (const p of auto) oppsummering[p.status] += 1;

  return {
    auto,
    hand: hand.map(({ navn, enhet, program, hand: h, avvikPst, formel, ok }) => ({
      navn, enhet, program, hand: h, avvikPst, formel, ok,
    })),
    oppsummering,
  };
}

// ---------------------------------------------------------------- manuell sjekkliste

const SJEKK = [
  ['Geometri og modell', [
    'B, L og søyleplassering stemmer med tegning eller oppmåling. Ved 3 opplegg står midtsøylen midt på, og drageren er gjennomgående (ikke skjøtt) over den. Drageren krager ikke ut forbi søylene.',
    'Bjelkelaget eller sperrene er fritt opplagt mellom vegg og drager og ikke kontinuerlige over drageren. Bjelkelaget krager ikke ut forbi drageren, og takutstikket er som regnet (ellers stemmer ikke lastbredden).',
    'Det er ingen punktlaster eller linjelaster utenom modellen: søyler fra tak eller balkong over, boblebad, plantekasser, pergola, levegg, glassrekkverk.',
    'Bjelkelaget ligger oppå drageren. Ved bjelkesko på siden er skjærreduksjonen slått av, og tverrstrekk og kantavstander i drageren er kontrollert særskilt.',
    'Sideavstivning: drageren er holdt mot velting ved alle opplegg, og overkanten er holdt av bjelkelaget. Ved 3 opplegg er underkanten fastholdt ved midtsøylen.',
    'Det er ingen hull, utsparinger eller innsnitt i drageren, heller ikke ved opplegg.',
  ]],
  ['Laster', [
    'Nyttelast og lastkategori er riktig for bruken, og samtidighet med snø er vurdert og begrunnet.',
    'Snølast på mark er hentet for riktig kommune og høyde over havet, og formfaktoren er vurdert: fonn mot høyere vegg og ras fra tak over.',
    'Vindlast er vurdert separat, særlig oppløft og forankring av terrassetak og horisontallast på levegg og rekkverk (ikke med i programmet).',
    'Egenlast for dekke eller tak svarer til faktisk oppbygning (heller, påstøp, grønt tak, tung tekking). Egenlast for tak er lagt inn per m² horisontalprojeksjon.',
    'Pålitelighetsklasse og tiltaksklasse er vurdert og dokumentert. KFI = 0,9 er bare brukt når byggverket hører hjemme i pålitelighetsklasse 1.',
  ]],
  ['Materiale og utførelse', [
    'Klimaklassen svarer til faktisk eksponering: klimaklasse 2 bare når drageren er beskyttet mot nedbør.',
    'Limtreet som leveres, har fasthetsklassen og dimensjonen som er regnet (ytelseserklæring etter NS-EN 14080). Leveranse er bekreftet for dimensjoner som ikke står i prislisten.',
    'Bestandighet: riktig impregneringsklasse, kappflater og endeved er etterbehandlet, oversiden av drageren er beskyttet (for eksempel papp eller beslag), ingen kontakt med jord eller stående vann, og tilstrekkelig avstand til terreng.',
  ]],
  ['Opplegg og forbindelser', [
    'Oppleggsflate: søyletopp eller beslag gir full dragerbredde og minst krevd opplagerlengde. Fuktsperre mellom søyle og drager.',
    'Søylene er dimensjonert for oppleggskreftene i trinn 3, «Oppleggskrefter til søyle og fundament» (knekking, trykk, klimaklasse), med søylesko og beskyttet endeved.',
    'Fundamenter: grunntrykk, frostfri dybde eller telesikring og setninger er vurdert. Ved 3 opplegg er ulik setning av midtfundamentet vurdert.',
    'Innfesting mot vegg: kantbjelke og festemidler er dimensjonert for den delen av lasten som går i veggen, bæreevnen i husets vegg er kontrollert, og gjennomføringen i kledning og vindsperre er fuktsikret.',
    'Forbindelsene drager–søyle og bjelkelag–drager er dimensjonert, også for løft (se minste endeoppleggskraft) og sideveis krefter. Beslag og skruer har riktig korrosjonsbeskyttelse mot impregnert tre og uteklima.',
  ]],
  ['Det programmet ikke regner', [
    'Avstivning av hele konstruksjonen for horisontale krefter (vind, rekkverkslast): skråstag, skive eller innfesting til hus.',
    'Bjelkelag, sperrer, terrassebord og rekkverk er dimensjonert for seg.',
    'Brannkrav er vurdert der det er aktuelt (balkong som rømningsvei, avstand til nabobygg).',
  ]],
  ['Dokumentasjon', [
    'Avvik mellom Moelvens tabell og beregnet minimum er forklart, og avvik fra tabellens forutsetninger er vurdert.',
    'Alle advarsler i den automatiske kontrollen er gjennomgått og kommentert. Ingen feil står åpne.',
    'Kontrollregningen med håndformler er sett over, og minst én størrelse (moment eller nedbøyning) er etterregnet uavhengig av programmet.',
    'Produksjonsunderlag: tegningen viser dimensjon, fasthetsklasse, produkt, opplagerlengde, søyler og festemidler i samsvar med beregningen.',
    'Programversjon og grunnlagsdata er vurdert mot kilderegisteret. Verdier med status «Programmets antakelse» og «Ikke kontrollert» er vurdert særskilt, og resultatet er vurdert kritisk.',
  ]],
];

/** Manuell sjekkliste: [{ id: 'm01' …, gruppe, tekst }]. */
export const MANUELL_SJEKKLISTE = (() => {
  const ut = [];
  for (const [gruppe, tekster] of SJEKK) {
    for (const tekst of tekster) ut.push({ id: `m${String(ut.length + 1).padStart(2, '0')}`, gruppe, tekst });
  }
  return ut;
})();

// ---------------------------------------------------------------- fingeravtrykk

/** FNV-1a 32-bit av en tekst (UTF-8), som 8 heksadesimale tegn. */
export function fnv1a(tekst) {
  const bytes = new TextEncoder().encode(tekst);
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

// Sorterer nøklene i objekter rekursivt, slik at fingeravtrykket ikke avhenger av rekkefølgen.
function sortert(v) {
  if (Array.isArray(v)) return v.map(sortert);
  if (v && typeof v === 'object') {
    const ut = {};
    for (const k of Object.keys(v).sort()) ut[k] = sortert(v[k]);
    return ut;
  }
  return v;
}

/**
 * Fingeravtrykk av inndata, tverrsnitt og programversjon for signering.
 * FNV-1a 32-bit av JSON.stringify(obj), der objektnøklene først er sortert.
 */
export function fingeravtrykk(obj) {
  return fnv1a(JSON.stringify(sortert(obj)) ?? 'undefined');
}
