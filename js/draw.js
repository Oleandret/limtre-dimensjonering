// SVG-tegninger: 3D-skisse av konstruksjonen, tverrsnitt, statisk system og diagrammer,
// avlesning i diagrammet og figurtekster. Alle klasser som brukes her er definert i css/figur.css.
//
// Drageren som dimensjoneres er det eneste mettede elementet (klassen «hl»: blått omriss, mettet
// trefarge, limfuger) og ser lik ut i skisse, tverrsnitt og statisk system. Alt annet er staffasje.
//
// Tegningene bruker ingen id-er, clipPath eller <defs>, så de kan tegnes på nytt og stå flere
// ganger på samme side uten å kollidere.

import { PRODUCTS } from './data.js';

// Tall med norsk desimalkomma og d desimaler. En verdi som avrundes til null skrives uten fortegn
// («0,0», ikke «−0,0») – gjelder regnestøy som −5,6e-17 og små negative verdier som −0,04.
// Fortegnet fjernes fra den ferdige teksten, så avrundingen ellers er uendret.
export const fmt = (v, d = 1) => {
  const s = Number(v).toLocaleString('nb-NO', { minimumFractionDigits: d, maximumFractionDigits: d });
  return /^[-−]0(?:[,.]0*)?$/.test(s) ? s.slice(1) : s;
};
// Sann når verdien fortsatt er negativ etter avrunding til d desimaler, altså når fmt(v, d) viser
// minustegn. Brukes der en merking («løft», «støttemoment») skal følge tallet som vises.
export const negativAvrundet = (v, d = 1) => /^[-−]/.test(fmt(v, d));

/* ------------------------------------------------------------------ */
/* Felles hjelpere                                                     */
/* ------------------------------------------------------------------ */

// Størrelser i skissen som BARE er illustrasjon og ikke inngår i beregningen (meter).
const ILLU = {
  hTerrace: 2.4, // overkant drager over terreng, terrasse
  hRoof: 2.7, // overkant drager over terreng, terrassetak
  joistH: 0.198, // bjelkelag / sperrer
  joistW: 0.048,
  joistCc: 0.6,
  boardW: 0.145, // terrassebord
  boardT: 0.028,
  rail: 1.0, // rekkverk
  person: 1.75, // skalafigur
  houseDepth: 0.8,
};

const f1 = (v) => {
  const r = Math.round(v * 10) / 10;
  return String(r === 0 ? 0 : r);
};
const pts = (arr) => arr.map(([u, v]) => `${f1(u)},${f1(v)}`).join(' ');
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
// Anslått tekstbredde i px (forsiktig høyt), brukt til å holde etiketter innenfor tegneflaten.
const textW = (s, size, bold) => String(s).length * size * (bold ? 0.62 : 0.58);
// Omskrevet rektangel for en tekst (ev. rotert om festepunktet), brukt til å tilpasse tegneflaten.
function textBox(x, y, str, size, bold, anchor = 'start', angDeg = 0, central = false) {
  const w = textW(str, size, bold);
  const xl = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  const yt = central ? y - size * 0.6 : y - size * 0.82;
  const yu = central ? y + size * 0.6 : y + size * 0.28;
  const a = (angDeg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [px, py] of [[xl, yt], [xl + w, yt], [xl + w, yu], [xl, yu]]) {
    const rx = x + (px - x) * ca - (py - y) * sa, ry = y + (px - x) * sa + (py - y) * ca;
    x0 = Math.min(x0, rx);
    x1 = Math.max(x1, rx);
    y0 = Math.min(y0, ry);
    y1 = Math.max(y1, ry);
  }
  return { x0, x1, y0, y1 };
}
const gOpen = (cls) => (cls ? `<g class="${cls}">` : '<g>');
// Senket indeks i SVG-tekst: q + Ed + resten av linjen.
const svgSub = (base, sub, rest, restAttr = '') =>
  `${base}<tspan font-size="9" dy="3">${sub}</tspan><tspan dy="-3"${restAttr}>${rest}</tspan>`;

const woodCls = (inp) => (inp.product === 'impregnert' ? 'imp' : '');
const hlCls = (inp) => `${woodCls(inp)} hl`.trim();
const lamThickness = (inp) => PRODUCTS[inp.product]?.lamell ?? 45;
const lamCount = (sec, inp) => Math.max(1, Math.round(sec.h / lamThickness(inp)));
const supportCount = (v) => (Number(v) === 3 ? 3 : 2);
const loadWidthOf = (inp, res) => {
  const v = res?.loads?.bw ?? inp.loadWidth ?? inp.B / 2;
  return Number.isFinite(v) && v > 0 ? v : inp.B / 2;
};
const deflSub = (inp) => (inp.deflType === 'inst' ? 'inst' : 'fin');
const comboText = (c) => (c?.name ? `${c.name}${c.eq ? ` (ligning ${c.eq})` : ''}` : 'dimensjonerende lastkombinasjon');

// Skråstrek i enden av en mållinje, som på en byggetegning.
const slash = (x, y, r = 4) => `M${f1(x - r)} ${f1(y + r)}L${f1(x + r)} ${f1(y - r)}`;

// Skissen og diagrammet tegnes i to utgaver etter hverandre: en bred (viewBox 720) og en smal
// (viewBox 320) for mobil, der teksten beholder lesbar størrelse uten at figuren må rulles sideveis.
// css/figur.css viser én av dem etter bredden på beholderen (.fig); utskrift bruker alltid den brede.
const VARIANT = { wide: 'fig-wide', narrow: 'fig-narrow' };
const NARROW_W = 320;
// Nummerert henvisning i smal skisse: fylt sirkel med tall.
const REF_R = 8.5;
const refMark = (x, y, n) => `<circle class="ref" cx="${f1(x)}" cy="${f1(y)}" r="${REF_R}"/>`
  + `<text class="ref-num" x="${f1(x)}" y="${f1(y + 4)}" text-anchor="middle" font-size="11.5" font-weight="700">${n}</text>`;

/* ------------------------------------------------------------------ */
/* 3D-skisse                                                           */
/* ------------------------------------------------------------------ */
const C30 = Math.cos(Math.PI / 6);
// Isometrisk projeksjon. x langs drageren, y ut fra husveggen, z opp. Betrakteren står foran til høyre.
const iso = (x, y, z) => [(x - y) * C30, (x + y) * 0.5 - z];

export function drawSketch(inp, sec, res) {
  const L = Number(inp.L);
  const B = Number(inp.B);
  const supports = supportCount(inp.supports);
  const isRoof = inp.mode === 'tak';
  const b = sec.b / 1000;
  const h = sec.h / 1000;
  const H = isRoof ? ILLU.hRoof : ILLU.hTerrace;
  const { joistH: jh, joistW: jw, boardT: td, houseDepth: D } = ILLU;
  const oh = isRoof ? Math.max(0, Number(inp.overhang) || 0) : 0;
  const slope = isRoof ? Math.min(0.27, 1.1 / B) : 0; // takfall, kun illustrasjon
  const wood = woodCls(inp);
  const hl = hlCls(inp);
  const nLam = lamCount(sec, inp);
  const lw = loadWidthOf(inp, res);

  // Tegnes i rekkefølge bakfra og frem (malerens algoritme) – rekkefølgen under er valgt for hånd.
  const shapes = [];
  const poly = (cls, p3, group = '') => shapes.push({ cls, group, p: p3.map((p) => iso(...p)) });
  const lines = (cls, segs3, group = '') => {
    if (segs3.length) shapes.push({ cls, group, segs: segs3.map((s) => s.map((p) => iso(...p))) });
  };
  const mark = (fn, group = '') => shapes.push({ group, fn });
  const box = (x0, x1, y0, y1, z0, z1, group) => {
    poly('w-top', [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], group);
    poly('w-front', [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], group);
    poly('w-side', [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], group);
  };

  const yb = B + b / 2 + oh; // ytterkant bjelkelag / sperrer
  const zb = (y) => H + (B - y) * slope; // underkant bjelkelag / sperrer
  const zDeck = H + jh + td;
  const zTop = (y) => (isRoof ? zb(y) + jh + 0.012 : zDeck);
  const zWallTop = isRoof ? zb(0) + jh + 0.5 : zDeck + 2.3;

  /* --- Terreng og hus --- */
  const xh0 = -0.7, xh1 = L + 0.7, zf = isRoof ? 0.15 : 0.3;
  const yG = B + Math.max(0.6, oh + 0.3);
  poly('ground', [[xh0 - 0.3, -D, 0], [xh1 + 0.5, -D, 0], [xh1 + 0.5, yG, 0], [xh0 - 0.3, yG, 0]]);
  if (isRoof) {
    poly('patio', [[0, 0, 0], [L, 0, 0], [L, B + 0.3, 0], [0, B + 0.3, 0]]);
    const pl = [];
    for (let y = 0.6; y < B + 0.25; y += 0.6) pl.push([[0, y, 0], [L, y, 0]]);
    for (let x = 0.6; x < L - 0.05; x += 0.6) pl.push([[x, 0, 0], [x, B + 0.3, 0]]);
    lines('patio-line', pl);
  } else {
    poly('shadow', [[0.35, 0, 0], [L + 0.35, 0, 0], [L + 0.35, B + 0.3, 0], [0.35, B + 0.3, 0]]);
  }
  poly('found', [[xh0, 0, 0], [xh1, 0, 0], [xh1, 0, zf], [xh0, 0, zf]]);
  poly('found side', [[xh1, 0, 0], [xh1, -D, 0], [xh1, -D, zf], [xh1, 0, zf]]);
  poly('wall', [[xh0, 0, zf], [xh1, 0, zf], [xh1, 0, zWallTop], [xh0, 0, zWallTop]]);
  poly('wall side', [[xh1, 0, zf], [xh1, -D, zf], [xh1, -D, zWallTop], [xh1, 0, zWallTop]]);
  poly('wall cut', [[xh0, -D, zWallTop], [xh1, -D, zWallTop], [xh1, 0, zWallTop], [xh0, 0, zWallTop]]);
  const clad = [];
  for (let x = xh0 + 0.3; x < xh1 - 0.05; x += 0.3) clad.push([[x, 0, zf], [x, 0, zWallTop]]);
  for (let y = -0.25; y > -D + 0.05; y -= 0.25) clad.push([[xh1, y, zf], [xh1, y, zWallTop]]);
  lines('clad', clad);

  // Dør og vinduer med karm og glass
  const dz = isRoof ? zf : zDeck;
  const opening = (x0, x1, z0, z1, bars) => {
    poly('frame', [[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]]);
    const m = 0.07;
    poly('glass', [[x0 + m, 0, z0 + m], [x1 - m, 0, z0 + m], [x1 - m, 0, z1 - m], [x0 + m, 0, z1 - m]]);
    if (bars) lines('mullion', [[[(x0 + x1) / 2, 0, z0 + m], [(x0 + x1) / 2, 0, z1 - m]]]);
  };
  opening(L / 2 - 0.45, L / 2 + 0.45, dz, dz + 2.1, false);
  if (L >= 3.4) {
    opening(L / 2 + 0.95, L / 2 + 2.05, dz + 0.9, dz + 2.1, true);
    opening(L / 2 - 2.05, L / 2 - 0.95, dz + 0.9, dz + 2.1, true);
  }

  // Skalafigur
  const person = (x, y, z) => mark((T, sc) => {
    const [px, py] = T(iso(x, y, z));
    const s = (sc * ILLU.person) / 1.75;
    // Omriss i meter (x fra midten, y opp fra føttene): skuldre, armer, to bein
    const body = [[-0.22, 1.4], [-0.21, 0.84], [-0.15, 0.84], [-0.13, 0], [-0.02, 0], [0, 0.76], [0.02, 0], [0.13, 0], [0.15, 0.84], [0.21, 0.84], [0.22, 1.4]];
    const d = body.map(([x, y], i) => `${i ? 'L' : 'M'}${f1(px + x * s)} ${f1(py - y * s)}`).join('');
    return `<g class="person"><circle cx="${f1(px)}" cy="${f1(py - 1.63 * s)}" r="${f1(0.115 * s)}"/>`
      + `<path d="${d}Q${f1(px)} ${f1(py - 1.53 * s)} ${f1(px - 0.22 * s)} ${f1(py - 1.4 * s)}z"/></g>`;
  });
  if (isRoof) person(L + 0.72, Math.max(0.5, B * 0.6), 0);

  /* --- Søyler med fundament (søylebredde = valgt opplagerlengde) --- */
  const cs = Math.max(0.05, (Number(inp.supportLength) || 140) / 1000);
  const colX = supports === 2 ? [0, L] : [0, L / 2, L];
  for (const xc of colX) {
    const x0 = Math.min(Math.max(xc - cs / 2, 0), L - cs);
    box(x0 - 0.06, x0 + cs + 0.06, B - cs / 2 - 0.06, B + cs / 2 + 0.06, 0, 0.1, 'conc');
    box(x0, x0 + cs, B - cs / 2, B + cs / 2, 0.1, H - h, wood);
  }

  /* --- Drageren som dimensjoneres: omriss, flater og limfuger --- */
  const y0b = B - b / 2, y1b = B + b / 2, z0b = H - h;
  const silhouette = [[0, y0b, H], [L, y0b, H], [L, y0b, z0b], [L, y1b, z0b], [0, y1b, z0b], [0, y1b, H]];
  poly('halo', silhouette, hl);
  box(0, L, y0b, y1b, z0b, H, hl);
  const glue = [];
  for (let i = 1; i < nLam; i++) {
    const z = z0b + (h * i) / nLam;
    glue.push([[0, y1b, z], [L, y1b, z]], [[L, y0b, z], [L, y1b, z]]);
  }
  lines('lam', glue, hl);

  /* --- Rekkverk (kun illustrasjon) --- */
  const rail = (p0, p1) => {
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const at = (t, z) => [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, zDeck + z];
    const nP = Math.max(1, Math.round(len / 1.2));
    const posts = [];
    for (let i = 0; i <= nP; i++) posts.push([at(i / nP, 0), at(i / nP, ILLU.rail)]);
    poly('rail-glass', [at(0, 0.1), at(1, 0.1), at(1, ILLU.rail - 0.05), at(0, ILLU.rail - 0.05)]);
    lines('rail-post', posts);
    lines('rail-top', [[at(0, ILLU.rail), at(1, ILLU.rail)], [at(0, 0.1), at(1, 0.1)]]);
  };
  if (!isRoof) rail([0.03, 0.05], [0.03, yb - 0.03]);

  /* --- Bjelkelag / taksperrer --- */
  const n = Math.max(2, Math.round(L / ILLU.joistCc) + 1);
  const jx = (i) => (i * (L - jw)) / (n - 1);
  for (let i = 0; i < n; i++) {
    const x0 = jx(i), x1 = x0 + jw;
    poly('w-top', [[x0, 0, zb(0) + jh], [x1, 0, zb(0) + jh], [x1, yb, zb(yb) + jh], [x0, yb, zb(yb) + jh]], wood);
    poly('w-side', [[x1, 0, zb(0)], [x1, yb, zb(yb)], [x1, yb, zb(yb) + jh], [x1, 0, zb(0) + jh]], wood);
    poly('w-front', [[x0, yb, zb(yb)], [x1, yb, zb(yb)], [x1, yb, zb(yb) + jh], [x0, yb, zb(yb) + jh]], wood);
  }

  /* --- Terrassebord med utsnitt, eller takplater som ikke er lagt helt ut --- */
  if (!isRoof) {
    const bw = ILLU.boardW;
    const nB = Math.ceil(yb / bw);
    const yc = yb * 0.45;
    const xe = (k) => {
      const y = Math.min(yb, (k + 0.5) * bw);
      return y <= yc ? L : L - L * 0.45 * Math.min(1, (y - yc) / (yb - yc));
    };
    const edge = [[0, 0, zDeck], [L, 0, zDeck]];
    const gaps = [];
    for (let k = 0; k < nB; k++) {
      const ya = k * bw, yz = Math.min(yb, (k + 1) * bw);
      edge.push([xe(k), ya, zDeck], [xe(k), yz, zDeck]);
      if (k > 0) gaps.push([[0, ya, zDeck], [Math.min(xe(k - 1), xe(k)), ya, zDeck]]);
    }
    edge.push([0, yb, zDeck]);
    poly('deck', edge);
    lines('deck-line', gaps);
    const xl = xe(nB - 1);
    poly('deck-edge', [[0, yb, zDeck - td], [xl, yb, zDeck - td], [xl, yb, zDeck], [0, yb, zDeck]]);
  } else {
    const ye = yb + 0.05;
    const iCut = Math.min(n - 2, Math.max(1, Math.round((n - 1) * 0.6)));
    const xCut = jx(iCut) + jw + 0.06;
    const r = (x, y) => [x, y, zTop(y)];
    poly('roof', [r(-0.08, 0), r(xCut, 0), r(xCut, ye), r(-0.08, ye)]);
    const rl = [];
    for (let x = 0.17; x < xCut - 0.1; x += 0.25) rl.push([r(x, 0), r(x, ye)]);
    lines('roof-line', rl);
  }

  /* --- Lastbredde: skravert, stiplet felt på dekket/taket, med lastpiler --- */
  const yS1 = B + oh;
  const lwDraw = Math.min(Math.max(lw, 0.05), yS1);
  const yS0 = yS1 - lwDraw;
  const ym = (yS0 + yS1) / 2;
  const zs = (y) => zTop(y) + 0.006;
  poly('trib', [[0, yS0, zs(yS0)], [L, yS0, zs(yS0)], [L, yS1, zs(yS1)], [0, yS1, zs(yS1)]]);
  mark((T, sc) => {
    // Skravur langs x + y = konstant, som er vannrett på skjermen
    const step = 14 / sc;
    let d = '';
    for (let c = yS0 + step; c < L + yS1 - step * 0.3; c += step) {
      const xa = Math.max(0, c - yS1), xz = Math.min(L, c - yS0);
      if (xz - xa < 0.02) continue;
      const A = T(iso(xa, c - xa, zs(c - xa))), Z = T(iso(xz, c - xz, zs(c - xz)));
      d += `M${f1(A[0])} ${f1(A[1])}L${f1(Z[0])} ${f1(Z[1])}`;
    }
    return d ? `<path class="trib-hatch" d="${d}"/>` : '';
  });
  if (isRoof) {
    // Drageren ligger under sperrene og er delvis skjult sett ovenfra. Den tegnes derfor en gang til,
    // gjennomlyst, med stiplet kontur – slik at den fortsatt er det tydeligste elementet.
    box(0, L, y0b, y1b, z0b, H, `${hl} xray`);
    lines('lam', glue, `${hl} xray`);
    poly('ghost', silhouette, `${hl} xray`);
  }
  if (!isRoof) person(L * 0.3, Math.min(1.0, B * 0.3), zDeck);
  const aLen = 0.8;
  const nArr = Math.max(4, Math.round(L / 0.75));
  const arrows = () => {
    lines('load', [[[0, ym, zs(ym) + aLen], [L, ym, zs(ym) + aLen]]]);
    mark((T, sc, narrow) => {
      // Smal utgave: færre piler, så de ikke står tettere enn pilhodene er brede
      const nA = narrow ? Math.max(3, Math.min(nArr, Math.floor((L * C30 * sc) / 13))) : nArr;
      let s = '';
      for (let i = 0; i <= nA; i++) {
        const x = (L * i) / nA;
        const [u, v0] = T(iso(x, ym, zs(ym) + aLen));
        const v1 = T(iso(x, ym, zs(ym) + 0.04))[1];
        s += `<path class="load" d="M${f1(u)} ${f1(v0)}V${f1(v1 - 5)}"/>`
          + `<path class="load-fill" d="M${f1(u)} ${f1(v1)}l-3.2 -6.5h6.4z"/>`;
      }
      return s;
    });
  };
  if (!isRoof) {
    rail([L - 0.03, 0.05], [L - 0.03, yb - 0.03]);
    rail([0.03, yb - 0.03], [L - 0.03, yb - 0.03]);
  }
  arrows();

  /* --- Målsetting på terrengnivå --- */
  const dims = [];
  // off = avstand fra konstruksjonen i meter. o.px = tillegg i px (ytre mållinje i et kjedemål),
  // o.short = kortere tekst når mållinjen er kort, o.place = 'after' setter teksten forbi enden,
  // o.tail = lengden av neste mål i samme linje i forhold til dette (0 = ingen).
  const dim = (a, z, off, label, o = {}) => dims.push({
    a: iso(...a), b: iso(...z),
    a2: iso(a[0] + off[0], a[1] + off[1], a[2]), b2: iso(z[0] + off[0], z[1] + off[1], z[2]), label, ...o,
  });
  const dOff = yG - B + 0.35;
  if (supports === 3) {
    dim([0, B, 0], [L / 2, B, 0], [0, dOff, 0], `${fmt(L / 2, 2)} m`, { short: fmt(L / 2, 2) });
    dim([L / 2, B, 0], [L, B, 0], [0, dOff, 0], `${fmt(L / 2, 2)} m`, { short: fmt(L / 2, 2) });
    dim([0, B, 0], [L, B, 0], [0, dOff, 0], `L = ${fmt(L)} m`, { px: 32 });
  } else {
    dim([0, B, 0], [L, B, 0], [0, dOff, 0], `L = ${fmt(L)} m`);
  }
  dim([L, 0, 0], [L, B, 0], [1.5, 0, 0], `B = ${fmt(B)} m`, { tail: oh > 0.001 ? oh / B : 0 });
  if (oh > 0.001) dim([L, B, 0], [L, B + oh, 0], [1.5, 0, 0], `a = ${fmt(oh, 2)} m`, { place: 'after' });

  /* --- Henvisninger --- */
  const wd = res?.govUls?.wd;
  const hasWd = Number.isFinite(wd);
  const colTxt = `${supports} stk, opplagerlengde ${Math.round(cs * 1000)} mm`;
  const lwTxt = `Lastbredde ${fmt(lw, 2)} m`;
  const labels = [
    { at: iso(0, y1b, H - h / 2), text: `Drager ${sec.b} × ${sec.h}`, sub: esc(inp.grade ?? ''), subPlain: String(inp.grade ?? '') },
    { at: iso(0, B + cs / 2, (H - h) * 0.45), text: 'Søyle', sub: colTxt, subPlain: colTxt },
    {
      at: iso(0, ym, zs(ym) + aLen), text: lwTxt,
      sub: hasWd ? svgSub('q', 'Ed', ` = ${fmt(wd)} kN/m på drager`) : '',
      subPlain: hasWd ? `qEd = ${fmt(wd)} kN/m på drager` : '',
    },
  ];
  const uAnchor = Math.min(...labels.map((l) => l.at[0]));

  /* --- Tilpass til tegneflaten --- */
  const all = [
    ...shapes.flatMap((s) => s.p || (s.segs ? s.segs.flat() : [])),
    ...dims.flatMap((d) => [d.a2, d.b2]),
  ];
  let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
  for (const [u, v] of all) {
    if (u < umin) umin = u;
    if (u > umax) umax = u;
    if (v < vmin) vmin = v;
    if (v > vmax) vmax = v;
  }

  const aria = `Skisse av ${isRoof ? 'terrassetak' : 'terrasse'} inntil husvegg: limtredrager ${sec.b} × ${sec.h} mm`
    + `${inp.grade ? ` (${inp.grade})` : ''} med lengde L = ${fmt(L)} m på ${supports} søyler, B = ${fmt(B)} m fra vegg til drager`
    + `${oh > 0.001 ? `, takutstikk a = ${fmt(oh, 2)} m` : ''}. Lastbredde ${fmt(lw, 2)} m`
    + `${hasWd ? `, dimensjonerende last på drageren ${fmt(wd)} kN/m` : ''}. `
    + 'Hus, høyde over terreng, rekkverk og skalafigur er bare illustrasjon.';

  // All tekst og målsetting legges ut for en gitt avbildning T. Returnerer SVG og tekstenes omriss,
  // slik at margene kan økes til alt ligger innenfor tegneflaten.
  const annotate = (T, narrow) => {
    let svg = '';
    const boxes = [];
    for (const d of dims) {
      const [A, Z] = [T(d.a), T(d.b)];
      let [A2, Z2] = [T(d.a2), T(d.b2)];
      if (d.px) {
        const l0 = Math.hypot(A2[0] - A[0], A2[1] - A[1]) || 1;
        const px = ((A2[0] - A[0]) / l0) * d.px, py = ((A2[1] - A[1]) / l0) * d.px;
        A2 = [A2[0] + px, A2[1] + py];
        Z2 = [Z2[0] + px, Z2[1] + py];
      }
      boxes.push({ x0: Math.min(A2[0], Z2[0]) - 6, x1: Math.max(A2[0], Z2[0]) + 6, y0: Math.min(A2[1], Z2[1]) - 6, y1: Math.max(A2[1], Z2[1]) + 6 });
      const ext = (p, q) => {
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const g = 5 / len, k = 1 + 7 / len;
        return `M${f1(p[0] + (q[0] - p[0]) * g)} ${f1(p[1] + (q[1] - p[1]) * g)}L${f1(p[0] + (q[0] - p[0]) * k)} ${f1(p[1] + (q[1] - p[1]) * k)}`;
      };
      svg += `<path class="dim ext" d="${ext(A, A2)}${ext(Z, Z2)}"/>`
        + `<path class="dim" d="M${f1(A2[0])} ${f1(A2[1])}L${f1(Z2[0])} ${f1(Z2[1])}"/>`
        + `<path class="dim tick" d="${slash(A2[0], A2[1])}${slash(Z2[0], Z2[1])}"/>`;
      const dx = Z2[0] - A2[0], dy = Z2[1] - A2[1];
      const len = Math.hypot(dx, dy) || 1;
      const ex = dx / len, ey = dy / len;
      let nx = -ey, ny = ex; // normal som peker bort fra konstruksjonen
      if (nx * (A2[0] - A[0]) + ny * (A2[1] - A[1]) < 0) { nx = -nx; ny = -ny; }
      let ang = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (ang > 90) ang -= 180;
      if (ang < -90) ang += 180;
      const label = d.short && len < textW(d.label, 13, true) + 10 ? d.short : d.label;
      // Delmål i et kjedemål som er kortere enn sin egen tekst står uten tall (smal utgave, kort
      // drager). Totalmålet L står utenfor, og delmålene er L/2.
      if (d.short && len < textW(d.short, 13, true) + 2) continue;
      let mx, my, anchor = 'middle';
      // Følges målet av et kort mål med teksten «etter» (takutstikket), og teksten her er så mye
      // lengre enn mållinjen at de to ville overlappe, settes denne teksten foran første skråstrek.
      const before = d.tail > 0 && (textW(label, 13, true) - len) / 2 > len * d.tail + 5;
      if (d.place === 'after' || before) {
        // Kort mål: teksten settes i forlengelsen av mållinjen, forbi siste (eller første) skråstrek
        const [P, dir] = before ? [A2, -1] : [Z2, 1];
        mx = P[0] + dir * ex * 9 + nx * 12;
        my = P[1] + dir * ey * 9 + ny * 12;
        const rad = (ang * Math.PI) / 180;
        anchor = dir * (Math.cos(rad) * ex + Math.sin(rad) * ey) >= 0 ? 'start' : 'end';
      } else {
        mx = (A2[0] + Z2[0]) / 2 + nx * 12;
        my = (A2[1] + Z2[1]) / 2 + ny * 12;
      }
      svg += `<text class="halo-text" x="${f1(mx)}" y="${f1(my)}" text-anchor="${anchor}" dominant-baseline="central" `
        + `transform="rotate(${f1(ang)} ${f1(mx)} ${f1(my)})" font-size="13" font-weight="600">${label}</text>`;
      boxes.push(textBox(mx, my, label, 13, true, anchor, ang, true));
    }

    // Henvisninger i én felles kolonne til venstre for tegningen, uten at de overlapper.
    // Bred utgave: teksten står i kolonnen. Smal utgave: et nummer, og teksten står under tegningen.
    const txCol = T([uAnchor, 0])[0] - (narrow ? 22 : 26);
    const placed = labels.map((l) => ({ ...l, xy: T(l.at) })).sort((p, q) => p.xy[1] - q.xy[1]);
    placed.forEach((l) => { l.ty = l.xy[1]; });
    const gap = narrow ? 2 * REF_R + 3 : 37;
    for (let i = 1; i < placed.length; i++) placed[i].ty = Math.max(placed[i].ty, placed[i - 1].ty + gap);
    placed.forEach((l, i) => {
      const [x, y] = l.xy;
      const bend = Math.abs(l.ty - y) > 0.5 ? `L${f1(txCol + 12)} ${f1(l.ty)}` : '';
      svg += `<path class="leader" d="M${f1(x)} ${f1(y)}${bend}L${f1(txCol)} ${f1(l.ty)}"/>`
        + `<circle class="leader-dot" cx="${f1(x)}" cy="${f1(y)}" r="2.2"/>`;
      if (narrow) {
        svg += refMark(txCol - REF_R, l.ty, i + 1);
        boxes.push({ x0: txCol - 2 * REF_R - 2, x1: txCol, y0: l.ty - REF_R - 2, y1: l.ty + REF_R + 2 });
        return;
      }
      svg += `<text class="halo-text" x="${f1(txCol - 5)}" y="${f1(l.ty + 4)}" text-anchor="end" font-size="13" font-weight="600">${l.text}</text>`;
      boxes.push(textBox(txCol - 5, l.ty + 4, l.text, 13, true, 'end'));
      if (l.sub) {
        svg += `<text class="halo-text t2" x="${f1(txCol - 5)}" y="${f1(l.ty + 19)}" text-anchor="end" font-size="12">${l.sub}</text>`;
        boxes.push(textBox(txCol - 5, l.ty + 19, l.subPlain, 12, false, 'end'));
      }
    });
    return { svg, boxes, placed };
  };

  // Samme modell tegnes i to utgaver (se VARIANT): bred med henvisningstekster i en kolonne til
  // venstre, og smal med nummererte henvisninger og tekstene under tegningen.
  const render = (narrow) => {
    const W = narrow ? NARROW_W : 720;
    const Hd = narrow ? 300 : 500; // høyde til rådighet for selve tegningen

    // Tekstene har fast størrelse i px, mens geometrien skaleres. Skalaen reduseres til geometri og
    // tekst til sammen får plass. Bred utgave midtstilles i en fast flate; smal utgave legges
    // øverst, og høyden følger tegningen pluss henvisningstekstene under.
    const MARG = 6;
    let sc = Math.min((W - 2 * MARG - 16) / (umax - umin), (Hd - 2 * MARG - 16) / (vmax - vmin));
    let T, ann, yDraw = Hd;
    for (let k = 0; k < 10; k++) {
      const s = sc;
      const a0 = annotate(([u, v]) => [(u - umin) * s, (v - vmin) * s], narrow);
      let x0 = -8, x1 = (umax - umin) * s + 8, y0 = -8, y1 = (vmax - vmin) * s + 8;
      for (const bx of a0.boxes) {
        x0 = Math.min(x0, bx.x0);
        x1 = Math.max(x1, bx.x1);
        y0 = Math.min(y0, bx.y0);
        y1 = Math.max(y1, bx.y1);
      }
      const f = Math.min((W - 2 * MARG) / (x1 - x0), (Hd - 2 * MARG) / (y1 - y0));
      if (f >= 1 || k === 9) {
        const ox = (W - (x1 - x0)) / 2 - x0;
        const oy = narrow ? MARG - y0 : (Hd - (y1 - y0)) / 2 - y0;
        T = ([u, v]) => [ox + (u - umin) * s, oy + (v - vmin) * s];
        ann = annotate(T, narrow);
        yDraw = MARG + (y1 - y0);
        break;
      }
      sc *= Math.max(0.5, f) * 0.998;
    }

    // Smal utgave: henvisningstekstene som nummerert liste under tegningen
    let list = '';
    let Ht = Hd;
    if (narrow) {
      const ROW = 35;
      const tx = 4 + 2 * REF_R + 8;
      ann.placed.forEach((l, i) => {
        const y = yDraw + 14 + i * ROW;
        list += refMark(4 + REF_R, y + 9, i + 1)
          + `<text x="${tx}" y="${f1(y + 6)}" font-size="13" font-weight="600">${l.text}</text>`
          + (l.sub ? `<text class="t2" x="${tx}" y="${f1(y + 22)}" font-size="12">${l.sub}</text>` : '');
      });
      Ht = Math.ceil(yDraw + 14 + ann.placed.length * ROW - 5);
    }

    let out = `<svg class="fig-svg fig-sketch ${narrow ? VARIANT.narrow : VARIANT.wide}" viewBox="0 0 ${W} ${Ht}" role="img" aria-label="${esc(aria)}">`;
    let open = null;
    for (const s of shapes) {
      if (s.group !== open) {
        if (open !== null) out += '</g>';
        out += gOpen(s.group);
        open = s.group;
      }
      if (s.fn) out += s.fn(T, sc, narrow);
      else if (s.segs) {
        out += `<path class="${s.cls}" d="${s.segs.map((q) => {
          const [A, Z] = q.map(T);
          return `M${f1(A[0])} ${f1(A[1])}L${f1(Z[0])} ${f1(Z[1])}`;
        }).join('')}"/>`;
      } else out += `<polygon class="${s.cls}" points="${pts(s.p.map(T))}"/>`;
    }
    if (open !== null) out += '</g>';
    out += ann.svg;
    out += list;
    out += '</svg>';
    return out;
  };

  return render(false) + render(true);
}

/* ------------------------------------------------------------------ */
/* Tverrsnitt                                                          */
/* ------------------------------------------------------------------ */

// Bue av en ellipse (årring) klippet til ett lamellfelt [0, w] × [yt, yu]. Regnes ut direkte,
// så det trengs verken clipPath eller nøstet <svg>.
function ringArcs(cx, cy, rx, ry, w, yt, yu) {
  const below = cy > (yt + yu) / 2; // sentrum under feltet: øvre halvdel av ellipsen er synlig
  const yNear = below ? yu : yt; // feltkanten nærmest sentrum
  const yFar = below ? yt : yu;
  const half = (yEdge) => {
    const k = Math.abs(cy - yEdge) / ry;
    return k >= 1 ? null : rx * Math.sqrt(1 - k * k);
  };
  const aOut = half(yNear);
  if (aOut === null) return '';
  const aIn = half(yFar) ?? 0;
  const yAt = (x) => {
    const k = Math.min(1, Math.abs(x - cx) / rx);
    const s = ry * Math.sqrt(1 - k * k);
    return below ? cy - s : cy + s;
  };
  const ranges = aIn > 0 ? [[cx - aOut, cx - aIn], [cx + aIn, cx + aOut]] : [[cx - aOut, cx + aOut]];
  let d = '';
  for (const [a, z] of ranges) {
    const x0 = Math.max(0, a), x1 = Math.min(w, z);
    if (x1 - x0 < 0.5) continue;
    d += `M${f1(x0)} ${f1(yAt(x0))}A${f1(rx)} ${f1(ry)} 0 0 ${below ? 1 : 0} ${f1(x1)} ${f1(yAt(x1))}`;
  }
  return d;
}

export function drawSection(sec, inp) {
  const W = 260, Ht = 300;
  const lam = lamThickness(inp);
  const nLam = lamCount(sec, inp);
  const sc = Math.min(196 / Math.max(sec.h, 360), 120 / 140);
  const w = sec.b * sc, h = sec.h * sc;
  const x0 = (W - w) / 2 - 18, y0 = 14 + (204 - h) / 2;
  const lamTxt = fmt(lam, Number.isInteger(lam) ? 0 : 1);
  const aria = `Tverrsnitt av limtredrageren: bredde b = ${sec.b} mm, høyde h = ${sec.h} mm, ${nLam} lameller à ${lamTxt} mm, `
    + `slankhet h/b = ${fmt(sec.h / sec.b, 1)}.`;
  let out = `<svg class="fig-svg fig-section" viewBox="0 0 ${W} ${Ht}" role="img" aria-label="${esc(aria)}">`;
  out += `<g class="${hlCls(inp)}">`;
  out += `<rect class="halo" x="${f1(x0)}" y="${f1(y0)}" width="${f1(w)}" height="${f1(h)}" rx="1.5"/>`;
  out += `<rect class="beam" x="${f1(x0)}" y="${f1(y0)}" width="${f1(w)}" height="${f1(h)}" rx="1.5"/>`;
  // Endeved: annenhver lamell litt mørkere, og årringer som snur annenhver gang (kun illustrasjon)
  const lh = h / nLam;
  let alt = '', rings = '', glue = '';
  for (let i = 0; i < nLam; i++) {
    const yt = i * lh, yu = yt + lh;
    if (i % 2) alt += `M${f1(x0)} ${f1(y0 + yt)}h${f1(w)}v${f1(lh)}h${f1(-w)}z`;
    const cx = w * (0.3 + 0.4 * ((i * 0.618) % 1));
    const cy = i % 2 ? yt - lh * 0.6 : yt + lh * 1.6;
    for (let k = 1; k <= 3; k++) {
      rings += ringArcs(cx, cy, w * (0.22 + 0.2 * k), lh * (0.75 + 0.42 * k), w, yt, yu);
    }
    if (i > 0) glue += `M${f1(x0)} ${f1(y0 + yt)}h${f1(w)}`;
  }
  if (alt) out += `<path class="lam-alt" d="${alt}"/>`;
  if (rings) out += `<path class="ring" transform="translate(${f1(x0)} ${f1(y0)})" d="${rings}"/>`;
  if (glue) out += `<path class="lam" d="${glue}"/>`;
  out += `<rect class="beam-edge" x="${f1(x0)}" y="${f1(y0)}" width="${f1(w)}" height="${f1(h)}" rx="1.5"/></g>`;

  // Mål med hjelpelinjer og skråstrek
  const yd = y0 + h + 18, xd = x0 + w + 18;
  out += `<path class="dim ext" d="M${f1(x0)} ${f1(y0 + h + 5)}V${f1(yd + 5)}M${f1(x0 + w)} ${f1(y0 + h + 5)}V${f1(yd + 5)}`
    + `M${f1(x0 + w + 5)} ${f1(y0)}H${f1(xd + 5)}M${f1(x0 + w + 5)} ${f1(y0 + h)}H${f1(xd + 5)}"/>`;
  out += `<path class="dim" d="M${f1(x0 - 5)} ${f1(yd)}H${f1(x0 + w + 5)}M${f1(xd)} ${f1(y0 - 5)}V${f1(y0 + h + 5)}"/>`;
  out += `<path class="dim tick" d="${slash(x0, yd, 3.5)}${slash(x0 + w, yd, 3.5)}${slash(xd, y0, 3.5)}${slash(xd, y0 + h, 3.5)}"/>`;
  out += `<text x="${f1(x0 + w / 2)}" y="${f1(yd + 17)}" text-anchor="middle" font-size="13" font-weight="600"><tspan class="t2" font-weight="400">b = </tspan>${sec.b}</text>`;
  out += `<text x="${f1(xd + 9)}" y="${f1(y0 + h / 2 + 4.5)}" font-size="13" font-weight="600"><tspan class="t2" font-weight="400">h = </tspan>${sec.h}</text>`;
  out += `<text class="t2" x="${W / 2}" y="${Ht - 24}" text-anchor="middle" font-size="12">${nLam} lameller à ${lamTxt} mm · mål i mm</text>`;
  out += `<text class="t2" x="${W / 2}" y="${Ht - 7}" text-anchor="middle" font-size="12">slankhet h/b = ${fmt(sec.h / sec.b, 1)}</text>`;
  out += '</svg>';
  return out;
}

/* ------------------------------------------------------------------ */
/* Statisk system + M, V og nedbøyning                                 */
/* ------------------------------------------------------------------ */

// Tegneflate for statisk system og diagrammer i bred utgave (viewBox-enheter).
export const SYS = { W: 720, H: 566, ml: 62, mr: 62 };
// Oppsett for bred og smal utgave. dy = ekstra linje øverst for navnet på lastkombinasjonen,
// first = overkant av første diagramfelt, top = fra feltets overkant (tittel) til plottet,
// plotH = plottets høyde, gap = avstand til neste felt, statusH = egen linje for kravstatus
// i nedbøyningsdiagrammet.
const GEO = {
  wide: { W: SYS.W, ml: SYS.ml, mr: SYS.mr, dy: 0, first: 132, top: 44, plotH: 66, gap: 28, statusH: 0 },
  narrow: { W: NARROW_W, ml: 46, mr: 14, dy: 16, first: 150, top: 44, plotH: 84, gap: 30, statusH: 18 },
};
const LIMIT_SHOW = 2.5; // kravlinjen tegnes når kravet er høyst så mange ganger største nedbøyning

function niceTicks(lo, hi, target = 3) {
  const span = hi - lo;
  if (!(span > 0)) return { ticks: [0], dec: 0 };
  const p = 10 ** Math.floor(Math.log10(span / target));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => span / s <= target + 0.5) ?? 10 * p;
  const ticks = [];
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + 1e-9; k++) ticks.push(k * step);
  const dec = Number.isInteger(step) ? 0 : Number.isInteger(Math.round(step * 1e6) / 1e5) ? 1 : 2;
  return { ticks, dec };
}

// Skala for ett diagram. down = positiv verdi tegnes nedover (moment på strekksiden, nedbøyning).
function chartScale(ys, top, bot, o) {
  const sgn = o.down ? -1 : 1;
  let pmax = 0, pmin = 0;
  for (const v of ys) {
    const p = sgn * v;
    if (p > pmax) pmax = p;
    if (p < pmin) pmin = p;
  }
  const dataMaxAbs = Math.max(pmax, -pmin);
  const showLimit = o.limit > 0 && o.limit <= LIMIT_SHOW * dataMaxAbs;
  if (showLimit) pmin = Math.min(pmin, -o.limit);
  if (pmax - pmin < 1e-9) pmax = pmin + 1;
  const Y = (v) => top + ((pmax - sgn * v) / (pmax - pmin)) * (bot - top);
  return { top, bot, sgn, pmin, pmax, dataMaxAbs, showLimit, Y };
}

// Felles geometri for tegning og avlesning – regnes ut fra resultatet, ingen global tilstand.
function sysLayout(res, inp, narrow = false) {
  const g = narrow ? GEO.narrow : GEO.wide;
  const { W, mr } = g;
  const L = res.L;
  const d = res.govUls.diagram;
  const sls = res.sls;
  const charts = {
    M: { ys: d.M, xs: d.x, down: true },
    V: { ys: d.V, xs: d.x, down: false },
    w: { ys: sls.used.curve, xs: sls.x, down: true, limit: sls.allow },
  };
  let y0 = g.first;
  let ml = g.ml; // venstre marg: utvides hvis skalaverdiene er uvanlig lange
  for (const [k, c] of Object.entries(charts)) {
    c.y0 = y0;
    const top = y0 + g.top + (k === 'w' ? g.statusH : 0);
    c.scale = chartScale(c.ys, top, top + g.plotH, c);
    c.grid = niceTicks(c.scale.pmin, c.scale.pmax);
    for (const p of c.grid.ticks) ml = Math.max(ml, Math.ceil(textW(fmt(c.scale.sgn * p, c.grid.dec), 11) + 12));
    y0 = c.scale.bot + g.gap;
  }
  const X = (x) => ml + (x / L) * (W - ml - mr);
  const supX = res.nSup === 2 ? [0, L] : [0, L / 2, L];
  const yAxis = charts.w.scale.bot + 22;
  return { narrow, W, H: yAxis + 26, L, X, d, charts, supX, dy: g.dy, yBeam: 54 + g.dy, yAxis };
}

// Bred og smal utgave etter hverandre – se VARIANT.
export function drawSystem(res, inp) {
  return systemSvg(res, inp, false) + systemSvg(res, inp, true);
}

function systemSvg(res, inp, narrow) {
  const lay = sysLayout(res, inp, narrow);
  const { W, H, L, X, d, supX, charts, dy } = lay;
  const c = res.govUls;
  const sls = res.sls;
  const xa = X(0), xz = X(L);
  const lim = inp.deflLimit;
  const ok = sls.used.max <= sls.allow * (1 + 1e-9);
  const dSub = deflSub(inp);

  const Mmax = Math.max(...d.M), Mmin = Math.min(...d.M), Vabs = Math.max(...d.V.map(Math.abs));
  const aria = `Statisk system: limtredrager med lengde ${fmt(L)} m på ${res.nSup} opplegg, jevnt fordelt last ${fmt(c.wd)} kN/m`
    + ` (${comboText(c)}). Oppleggskrefter ${d.R.map((r) => fmt(r)).join(', ')} kN.`
    + ` Momentdiagram: største feltmoment ${fmt(Mmax)} kNm${Mmin < -0.05 ? `, støttemoment ${fmt(Mmin)} kNm` : ''}.`
    + ` Skjærkraftdiagram: største skjærkraft ${fmt(Vabs)} kN.`
    + ` Nedbøyningsdiagram: største nedbøyning ${fmt(sls.used.max)} mm, krav ${fmt(sls.allow)} mm (spenn/${lim}) – ${ok ? 'oppfylt' : 'ikke oppfylt'}.`;
  let out = `<svg class="fig-svg fig-system ${narrow ? VARIANT.narrow : VARIANT.wide}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}">`;

  // Last: bånd med piler. Smal utgave har navnet på lastkombinasjonen på egen linje.
  const qTxt = `<tspan font-weight="600">${svgSub('q', 'Ed', ` = ${fmt(c.wd)} kN/m`)}</tspan>`;
  if (narrow) {
    out += `<text x="${W / 2}" y="15" text-anchor="middle" font-size="13">${qTxt}</text>`;
    if (c.name) out += `<text class="t2" x="${W / 2}" y="31" text-anchor="middle" font-size="12">${esc(c.name)}</text>`;
  } else {
    out += `<text x="${W / 2}" y="16" text-anchor="middle" font-size="13">${qTxt}`
      + `${c.name ? `<tspan class="t2"> · ${esc(c.name)}</tspan>` : ''}</text>`;
  }
  out += `<rect class="load-band" x="${f1(xa)}" y="${24 + dy}" width="${f1(xz - xa)}" height="27"/>`;
  out += `<path class="load" d="M${f1(xa)} ${24 + dy}H${f1(xz)}"/>`;
  const nArr = Math.max(6, Math.round((xz - xa) / 46));
  let shafts = '', heads = '';
  for (let i = 0; i <= nArr; i++) {
    const x = f1(xa + ((xz - xa) * i) / nArr);
    shafts += `M${x} ${24 + dy}V${45 + dy}`;
    heads += `M${x} ${51 + dy}l-3.5 -7h7z`;
  }
  out += `<path class="load" d="${shafts}"/><path class="load-fill" d="${heads}"/>`;

  // Drager og opplegg
  const yb = lay.yBeam;
  out += `<g class="${hlCls(inp)}"><rect class="halo" x="${f1(xa)}" y="${yb}" width="${f1(xz - xa)}" height="12" rx="1.5"/>`
    + `<rect class="beam" x="${f1(xa)}" y="${yb}" width="${f1(xz - xa)}" height="12" rx="1.5"/>`
    + `<rect class="beam-edge" x="${f1(xa)}" y="${yb}" width="${f1(xz - xa)}" height="12" rx="1.5"/></g>`;
  supX.forEach((xs, i) => {
    const x = X(xs);
    out += `<path class="sup" d="M${f1(x)} ${yb + 12}l-9 15h18z"/>`;
    // Første opplegg er fastlager (skravur), de øvrige glidelager (strek under)
    if (i === 0) out += `<path class="dim" d="M${f1(x - 11)} ${yb + 27.5}h22M${f1(x - 9)} ${yb + 32}l4-4M${f1(x - 3)} ${yb + 32}l4-4M${f1(x + 3)} ${yb + 32}l4-4"/>`;
    else out += `<path class="dim" d="M${f1(x - 11)} ${yb + 31}h22"/>`;
    // Smal utgave: teksten ved endeoppleggene står innover, så den ikke går ut av tegneflaten
    const end = narrow && i === 0 ? 'start' : narrow && i === supX.length - 1 ? 'end' : 'middle';
    const tx = end === 'start' ? x - 11 : end === 'end' ? x + 11 : x;
    out += `<text class="halo-text" x="${f1(tx)}" y="${yb + 48}" text-anchor="${end}" font-size="12"><tspan class="t2">R = </tspan><tspan font-weight="600">${fmt(d.R[i])} kN</tspan></text>`;
  });
  for (let i = 0; i < supX.length - 1; i++) {
    const a = X(supX[i]), z = X(supX[i + 1]);
    out += `<path class="dim" d="M${f1(a)} ${yb + 68}H${f1(z)}"/><path class="dim tick" d="${slash(a, yb + 68, 3.5)}${slash(z, yb + 68, 3.5)}"/>`;
    out += `<text class="t2 halo-text" x="${f1((a + z) / 2)}" y="${yb + 64}" text-anchor="middle" font-size="12">${fmt(supX[i + 1] - supX[i], 2)} m</text>`;
  }

  out += chart(lay, charts.M, { title: 'Moment M', sub: 'Ed', unit: 'kNm', dec: 1 });
  out += chart(lay, charts.V, { title: 'Skjærkraft V', sub: 'Ed', unit: 'kN', dec: 1 });
  out += chart(lay, charts.w, {
    title: 'Nedbøyning w', sub: dSub, unit: 'mm', dec: 1,
    limitLabel: `${fmt(sls.allow)} mm`,
    status: {
      ok,
      text: `${fmt(sls.used.max)} mm ${ok ? '≤' : '&gt;'} krav ${fmt(sls.allow)} mm (spenn/${lim})`,
      short: `${fmt(sls.used.max)} mm ${ok ? '≤' : '&gt;'} krav ${fmt(sls.allow)} mm`,
      verdict: ok ? 'OK' : 'ikke OK',
    },
  });

  // Felles x-akse nederst (smal utgave har halvparten så mange delestreker)
  const ya = lay.yAxis;
  const stepX = narrow ? (L <= 4 ? 1 : 2) : L <= 4 ? 0.5 : L <= 8 ? 1 : 2;
  const decX = stepX < 1 ? 1 : 0;
  let ticks = '';
  let lastTick = 0;
  for (let k = 0; k * stepX <= L + 1e-9; k++) {
    const x = k * stepX;
    lastTick = x;
    ticks += `M${f1(X(x))} ${ya}v5`;
    out += `<text class="t2 tick-lbl" x="${f1(X(x))}" y="${ya + 18}" text-anchor="middle" font-size="11">${fmt(x, decX)}</text>`;
  }
  if (L - lastTick > 0.45 * stepX) {
    ticks += `M${f1(xz)} ${ya}v5`;
    out += `<text class="t2 tick-lbl" x="${f1(xz)}" y="${ya + 18}" text-anchor="middle" font-size="11">${fmt(L, Number.isInteger(L * 10) ? 1 : 2)}</text>`;
  }
  out += `<path class="axis" d="M${f1(xa)} ${ya}H${f1(xz)}${ticks}"/>`;
  out += narrow
    ? `<text class="t2" x="${f1(xa - 8)}" y="${ya + 18}" text-anchor="end" font-size="11">x (m)</text>`
    : `<text class="t2" x="${f1(xz + 14)}" y="${ya + 18}" font-size="11">x (m)</text>`;

  // Avlesning: loddrett strek og ett punkt per kurve. Flyttes av attachHover().
  out += `<g class="hov" visibility="hidden"><line class="cross" x1="0" x2="0" y1="${lay.yBeam - 2}" y2="${ya}"/>`;
  for (const k of ['M', 'V', 'w']) out += `<circle class="dot" data-k="${k}" r="4.5" cx="0" cy="0"/>`;
  out += '</g></svg>';
  return out;
}

function chart(lay, ch, o) {
  const { X, supX } = lay;
  const { xs, ys, y0, scale } = ch;
  const { top, bot, sgn, pmin, pmax, dataMaxAbs, showLimit, Y } = scale;
  const x0 = X(xs[0]), x1 = X(xs[xs.length - 1]);
  const line = xs.map((x, i) => `${f1(X(x))},${f1(Y(ys[i]))}`).join(' ');
  const yZero = Y(0);

  const { narrow } = lay;

  // Smal utgave: tittelen står helt til venstre, over skalaverdiene
  let out = `<text x="${narrow ? 6 : f1(x0)}" y="${y0 + 16}" font-size="13" font-weight="600">${svgSub(o.title, o.sub, ` (${o.unit})`, ' class="t2" font-weight="400"')}</text>`;

  // Hårfine rutenettlinjer og runde skalaverdier i venstre marg
  const { ticks, dec } = ch.grid;
  let grid = '';
  for (const p of ticks) {
    const y = top + ((pmax - p) / (pmax - pmin)) * (bot - top);
    if (Math.abs(p) > 1e-9) grid += `M${f1(x0)} ${f1(y)}H${f1(x1)}`;
    const v = sgn * p;
    out += `<text class="t2 tick-lbl" x="${f1(x0 - 8)}" y="${f1(y + 4)}" text-anchor="end" font-size="11">${fmt(Math.abs(v) < 1e-9 ? 0 : v, dec)}</text>`;
  }
  for (const xsup of supX) grid += `M${f1(X(xsup))} ${top - 6}V${bot + 6}`;
  out += `<path class="gridline" d="${grid}"/>`;

  out += `<polygon class="area" points="${f1(x0)},${f1(yZero)} ${line} ${f1(x1)},${f1(yZero)}"/>`;
  out += `<path class="axis" d="M${f1(x0)} ${f1(yZero)}H${f1(x1)}"/>`;
  const iMax = ys.indexOf(Math.max(...ys));
  const iMin = ys.indexOf(Math.min(...ys));
  let yl = null;
  let limitText = '';
  if (showLimit) {
    yl = Y(ch.limit);
    out += `<path class="limit" d="M${f1(x0)} ${f1(yl)}H${f1(x1)}"/>`;
    if (narrow) {
      // Ingen marg til høyre: teksten står inne i plottet, i den enden som er lengst fra største
      // verdi, over kravlinjen når det er plass og ellers under. Tegnes etter kurven.
      const atEnd = X(xs[Math.abs(ys[iMin]) > Math.abs(ys[iMax]) ? iMin : iMax]) <= (x0 + x1) / 2;
      const ty = yl - top >= 18 ? yl - 5 : yl + 13;
      limitText = `<text class="halo-text" x="${f1(atEnd ? x1 - 3 : x0 + 3)}" y="${f1(ty)}" text-anchor="${atEnd ? 'end' : 'start'}" font-size="11">`
        + `<tspan class="t2">krav </tspan>${o.limitLabel}</text>`;
    } else {
      out += `<text class="t2" x="${f1(x1 + 7)}" y="${f1(yl - 2)}" font-size="11">krav</text>`;
      out += `<text x="${f1(x1 + 7)}" y="${f1(yl + 11)}" font-size="11">${o.limitLabel}</text>`;
    }
  }
  if (o.status) {
    // Status: farge bare i ikonet, alltid sammen med tegn og tekst.
    // Bred utgave: til høyre på tittellinjen. Smal utgave: egen linje under tittelen.
    const cx = narrow ? 14 : x1 - 8, cy = narrow ? y0 + 30 : y0 + 12;
    // Smal utgave: «(spenn/n)» sløyfes hvis linjen ellers blir for lang (svært store tall)
    const fits = (t) => 27 + textW(`${t} – ${o.status.verdict}`.replace(/&gt;/g, '>'), 12) <= lay.W - 2;
    const txt = narrow && !fits(o.status.text) ? o.status.short : o.status.text;
    out += `<g class="st ${o.status.ok ? 'ok' : 'bad'}"><circle cx="${f1(cx)}" cy="${cy}" r="8"/>`
      + `<path class="st-ico" d="${o.status.ok
        ? `M${f1(cx - 3.8)} ${cy + 0.3}l2.6 2.7l4.9 -5.6`
        : `M${f1(cx - 3.2)} ${cy - 3.2}l6.4 6.4M${f1(cx + 3.2)} ${cy - 3.2}l-6.4 6.4`}"/></g>`
      + `<text x="${narrow ? 27 : f1(x1 - 22)}" y="${cy + 4}" text-anchor="${narrow ? 'start' : 'end'}" font-size="12">${txt} – <tspan font-weight="700">${o.status.verdict}</tspan></text>`;
  }
  out += `<polyline class="curve" points="${line}"/>`;
  out += limitText;

  // Ytterverdiene er de eneste direkte etikettene
  const marks = [];
  if (Math.abs(ys[iMax]) > 0.03 * dataMaxAbs) marks.push(iMax);
  // Minste verdi merkes bare når den fortsatt er negativ etter avrunding (ellers ville den stå som «0,0»)
  if (iMin !== iMax && negativAvrundet(ys[iMin], o.dec) && Math.abs(ys[iMin]) > 0.03 * dataMaxAbs) marks.push(iMin);
  for (const i of marks) {
    const px = X(xs[i]), py = Y(ys[i]);
    const anchor = px < x0 + 30 ? 'start' : px > x1 - 30 ? 'end' : 'middle';
    const tx = anchor === 'start' ? px + 7 : anchor === 'end' ? px - 7 : px;
    // Utenfor kurven som standard; på innsiden hvis kravlinjen ligger rett under punktet
    const upward = sgn * ys[i] >= 0;
    const tight = yl !== null && yl >= py && yl - py < 26;
    const ty = upward || tight ? py - 9 : py + 16;
    out += `<circle class="dot" cx="${f1(px)}" cy="${f1(py)}" r="4"/>`;
    out += `<text class="halo-text" x="${f1(tx)}" y="${f1(ty)}" text-anchor="${anchor}" font-size="12" font-weight="600">${fmt(ys[i], o.dec)}</text>`;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Avlesning i diagrammet                                              */
/* ------------------------------------------------------------------ */
const HOVER = new WeakMap(); // container → AbortController for lytterne fra forrige opptegning

/**
 * Kobler avlesning (loddrett strek, punkt på hver kurve og verktøytips) på diagrammet i container.
 * Kan kalles på nytt etter hver opptegning: forrige sett med lyttere fjernes først.
 * Mus og berøring: pek eller trykk i diagrammet. Tastatur: gi diagrammet fokus og bruk piltastene
 * (Shift = ti steg, Home/End = endene, Escape = skjul).
 */
export function attachHover(container, tip, res, inp) {
  if (!container) return () => {};
  HOVER.get(container)?.abort();
  HOVER.delete(container);
  // Diagrammet finnes i bred og smal utgave (se VARIANT). Begge kobles, og begge flyttes samtidig,
  // slik at avlesningen står riktig også når css bytter utgave mens den vises.
  const svgs = [...container.querySelectorAll('svg.fig-system')];
  if (!svgs.length || !tip || !res) return () => {};
  const ac = new AbortController();
  HOVER.set(container, ac);
  const on = (el, type, fn) => el.addEventListener(type, fn, { signal: ac.signal });

  const views = svgs.map((svg) => {
    const narrow = String(svg.getAttribute('class') ?? '').split(/\s+/).includes(VARIANT.narrow);
    const hov = svg.querySelector('.hov');
    return {
      svg, hov,
      lay: sysLayout(res, inp, narrow),
      cross: hov.querySelector('.cross'),
      dots: Object.fromEntries([...hov.querySelectorAll('.dot')].map((el) => [el.dataset.k, el])),
    };
  });
  // Utgaven som vises nå (den andre har display: none og dermed bredde 0)
  const visible = () => views.find((v) => v.svg.getBoundingClientRect().width > 0) ?? views[0];
  const d = res.govUls.diagram;
  const xs = d.x;
  const wx = res.sls.x, wy = res.sls.used.curve;
  const sameX = wx.length === xs.length;
  const dSub = deflSub(inp);

  if (!container.hasAttribute('tabindex')) container.tabIndex = 0;
  if (!container.hasAttribute('role')) container.setAttribute('role', 'group');
  if (!container.hasAttribute('aria-label')) {
    container.setAttribute('aria-label', 'Statisk system og diagrammer. Bruk piltastene for å lese av moment, skjærkraft og nedbøyning langs drageren.');
  }

  let idx = d.M.indexOf(Math.max(...d.M));
  if (idx < 0) idx = Math.floor(xs.length / 2);
  let shown = false;

  const nearest = (arr, x) => {
    let j = 0;
    for (let k = 1; k < arr.length; k++) if (Math.abs(arr[k] - x) < Math.abs(arr[j] - x)) j = k;
    return j;
  };
  const hide = () => {
    shown = false;
    tip.hidden = true;
    for (const v of views) v.hov.setAttribute('visibility', 'hidden');
  };
  const place = (clientX, clientY) => {
    const host = tip.offsetParent || tip.parentElement;
    if (!host) return;
    const hr = host.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = clientX - hr.left + 14;
    if (left + tw > hr.width - 6) left = clientX - hr.left - 14 - tw;
    let top = clientY - hr.top + 14;
    if (top + th > hr.height - 6) top = clientY - hr.top - 14 - th;
    tip.style.left = `${Math.max(4, left) + (host.scrollLeft || 0)}px`;
    tip.style.top = `${Math.max(4, top) + (host.scrollTop || 0)}px`;
  };
  const show = (i, clientX, clientY, byKeyboard) => {
    idx = Math.min(Math.max(i, 0), xs.length - 1);
    const x = xs[idx];
    const j = sameX ? idx : nearest(wx, x);
    const vals = { M: d.M[idx], V: d.V[idx], w: wy[j] };
    for (const v of views) {
      const cx = v.lay.X(x);
      v.cross.setAttribute('x1', f1(cx));
      v.cross.setAttribute('x2', f1(cx));
      for (const k of ['M', 'V', 'w']) {
        v.dots[k]?.setAttribute('cx', f1(cx));
        v.dots[k]?.setAttribute('cy', f1(v.lay.charts[k].scale.Y(vals[k])));
      }
      v.hov.setAttribute('visibility', 'visible');
    }
    tip.setAttribute('aria-live', byKeyboard ? 'polite' : 'off');
    tip.innerHTML = `<div><span>x</span><b>${fmt(x, 2)} m</b></div>`
      + `<div><span>M<sub>Ed</sub></span><b>${fmt(vals.M)} kNm</b></div>`
      + `<div><span>V<sub>Ed</sub></span><b>${fmt(vals.V)} kN</b></div>`
      + `<div><span>w<sub>${dSub}</sub></span><b>${fmt(vals.w)} mm</b></div>`;
    tip.hidden = false;
    shown = true;
    if (byKeyboard) {
      // Hold streken synlig hvis diagrammet likevel må rulles sideveis
      const { svg, lay } = visible();
      let r = svg.getBoundingClientRect();
      const px = (lay.X(x) / lay.W) * r.width;
      if (container.scrollWidth > container.clientWidth + 1) {
        if (px < container.scrollLeft + 24) container.scrollLeft = px - 48;
        else if (px > container.scrollLeft + container.clientWidth - 24) container.scrollLeft = px - container.clientWidth + 48;
        r = svg.getBoundingClientRect();
      }
      place(r.left + px, r.top + ((lay.charts.M.y0 + 4) / lay.H) * r.height);
    } else place(clientX, clientY);
  };
  const fromPointer = ({ svg, lay }) => (e) => {
    const r = svg.getBoundingClientRect();
    if (!(r.width > 0)) return;
    const sx = ((e.clientX - r.left) / r.width) * lay.W;
    const x0 = lay.X(0), x1 = lay.X(lay.L);
    const t = Math.min(Math.max((sx - x0) / (x1 - x0), 0), 1);
    show(nearest(xs, t * lay.L), e.clientX, e.clientY, false);
  };

  for (const v of views) {
    on(v.svg, 'pointermove', fromPointer(v));
    on(v.svg, 'pointerdown', fromPointer(v));
    on(v.svg, 'pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
  }
  on(container, 'keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const step = e.shiftKey ? 10 : 1;
    let i;
    if (e.key === 'ArrowRight') i = shown ? idx + step : idx;
    else if (e.key === 'ArrowLeft') i = shown ? idx - step : idx;
    else if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = xs.length - 1;
    else if (e.key === 'Escape') { if (shown) { hide(); e.preventDefault(); } return; }
    else return;
    e.preventDefault();
    show(i, 0, 0, true);
  });
  on(container, 'focus', () => {
    let visible = false;
    try { visible = container.matches(':focus-visible'); } catch { visible = false; }
    if (visible && !shown) show(idx, 0, 0, true);
  });
  on(container, 'blur', hide);
  ac.signal.addEventListener('abort', () => { tip.hidden = true; }, { once: true });
  return () => ac.abort();
}

/* ------------------------------------------------------------------ */
/* Figurtekster                                                        */
/* ------------------------------------------------------------------ */
const sw = (inner) => `<svg class="sw" viewBox="0 0 26 14" width="26" height="14" aria-hidden="true" focusable="false">${inner}</svg>`;
const swBeam = (inp) => sw(`<g class="${hlCls(inp)}"><rect class="halo" x="3" y="3" width="20" height="8" rx="1"/><rect class="beam" x="3" y="3" width="20" height="8" rx="1"/><rect class="beam-edge" x="3" y="3" width="20" height="8" rx="1"/></g>`);
const swTrib = () => sw('<rect class="trib" x="1" y="1" width="24" height="12"/><path class="trib-hatch" d="M1 5h24M1 9h24"/>');
const swOther = (inp) => sw(`${gOpen(woodCls(inp))}<rect class="w-front" x="2" y="2" width="22" height="10"/></g>`);
const swLoad = () => sw('<path class="load" d="M1 2h24M6 2v6M13 2v6M20 2v6"/><path class="load-fill" d="M6 13l-3-6h6zM13 13l-3-6h6zM20 13l-3-6h6z"/>');
const swCurve = () => sw('<path class="area" d="M1 3Q13 19 25 3z"/><path class="curve" d="M1 3Q13 19 25 3"/>');
const swLimit = () => sw('<path class="limit" d="M1 7H25"/>');
const swHidden = (inp) => sw(`<g class="${hlCls(inp)}"><rect class="ghost" x="3" y="3" width="20" height="8"/></g>`);

/** Figurtekst til skissen: tegnforklaring, hva som er inndata og hva som bare er illustrasjon. */
export function sketchCaption(inp, sec, res) {
  const isRoof = inp.mode === 'tak';
  const supports = supportCount(inp.supports);
  const lw = loadWidthOf(inp, res);
  const oh = isRoof ? Math.max(0, Number(inp.overhang) || 0) : 0;
  const c = res?.govUls;
  const clipped = lw > inp.B + oh + 1e-9;
  // Formlene er de samme som i calc.js (loadWidth) og er programmets egne antakelser.
  const lwHow = inp.lwManual
    ? 'egendefinert'
    : `programmets antakelse: ${isRoof ? (oh > 0.001 ? '(B + a)²/(2B)' : 'B/2') : 'B/2'}`;
  const secondary = isRoof ? 'Sperrer, søyler og hus' : 'Bjelkelag, søyler og hus';
  let html = '<ul class="fig-legend">'
    + `<li>${swBeam(inp)}<span>Drageren som dimensjoneres: ${sec.b} × ${sec.h} mm${inp.grade ? `, ${esc(inp.grade)}` : ''}</span></li>`
    + `<li>${swTrib()}<span>Lastbredde ${fmt(lw, 2)} m (${lwHow}) – bredden av ${isRoof ? 'taket' : 'dekket'} som regnes å gi last på drageren${isRoof && oh > 0.001 ? ', tegnet fra takkanten og innover' : ''}</span></li>`
    + `<li>${swOther(inp)}<span>${secondary}: ikke kontrollert</span></li>`
    + (isRoof ? `<li>${swHidden(inp)}<span>Stiplet blå kontur: drageren der den ligger skjult under taket</span></li>` : '')
    + '</ul>';
  html += `<p><strong>Inndata:</strong> lengde L, bredde B fra vegg til drager, ${supports} opplegg, opplagerlengde ${esc(inp.supportLength)} mm (tegnet som søylebredde)`
    + `${isRoof ? `, takutstikk a = ${fmt(oh, 2)} m` : ''}, tverrsnitt og lastbredde.`;
  if (c && Number.isFinite(c.wd)) {
    html += ` q<sub>Ed</sub> = ${fmt(c.wd)} kN/m er linjelasten på drageren i bruddgrense for ${esc(comboText(c))}; lastpilene viser bare hvor lasten kommer fra.`;
  }
  if (clipped) html += ' Lastbredden er større enn avstanden fra vegg til ytterkant og er avkortet i skissen.';
  html += '</p>';
  html += `<p><strong>Bare illustrasjon:</strong> høyde over terreng (tegnet ${fmt(isRoof ? ILLU.hRoof : ILLU.hTerrace)} m til overkant drager), hus, dør og vinduer, `
    + (isRoof
      ? 'takfall, takplater, belegg på bakken, '
      : 'terrassebord, rekkverk, ')
    + `skalafigur (${fmt(ILLU.person, 2)} m) og dimensjon og avstand på ${isRoof ? 'sperrene' : 'bjelkelaget'}. Dette inngår ikke i beregningen, `
    + 'og skissen dokumenterer ikke rekkverk, søyler, fundamenter eller innfesting.</p>';
  return html;
}

/** Figurtekst til tverrsnittet. */
export function sectionCaption(sec, inp) {
  const lam = lamThickness(inp);
  const nLam = lamCount(sec, inp);
  const label = PRODUCTS[inp.product]?.label;
  return `<p>${swBeam(inp)} b × h = ${sec.b} × ${sec.h} mm${label ? `, ${esc(label.toLowerCase())}` : ''}${inp.grade ? `, ${esc(inp.grade)}` : ''}. `
    + `Limfugene er tegnet etter lamelltykkelsen i programmets produktdata (${nLam} lameller à ${fmt(lam, Number.isInteger(lam) ? 0 : 1)} mm). `
    + `Slankhet h/b = ${fmt(sec.h / sec.b, 1)}. Årringene er bare illustrasjon.</p>`;
}

/** Figurtekst til statisk system og diagrammer: hvilken lastkombinasjon og grensetilstand hver kurve gjelder. */
export function diagramCaption(res, inp) {
  const c = res.govUls;
  const sls = res.sls;
  const n = sls.used.curve.length;
  const wMax = Math.max(...sls.used.curve.map(Math.abs)) || 1;
  let asym = 0;
  for (let i = 0; i < n; i++) asym = Math.max(asym, Math.abs(sls.used.curve[i] - sls.used.curve[n - 1 - i]));
  const patternW = res.nSup === 3 && asym > 1e-6 * wMax;
  const patternUls = res.nSup === 3 && (c.qd ?? res.loads?.q ?? 0) > 0;
  const dSub = deflSub(inp);
  let html = '<ul class="fig-legend">'
    + `<li>${swLoad()}<span>Last q<sub>Ed</sub> = ${fmt(c.wd)} kN/m</span></li>`
    + `<li>${swBeam(inp)}<span>Drageren</span></li>`
    + `<li>${swCurve()}<span>Moment, skjærkraft og nedbøyning for drageren</span></li>`
    + `<li>${swLimit()}<span>Krav til nedbøyning</span></li>`
    + '</ul>';
  html += `<p><strong>Moment M<sub>Ed</sub> og skjærkraft V<sub>Ed</sub>:</strong> bruddgrense, ${esc(comboText(c))} – den kombinasjonen som gir høyest utnyttelse i bruddgrense – `
    + 'med full last på hele drageren. Momentet er tegnet på strekksiden (positivt nedover). Oppleggskreftene R gjelder samme lasttilfelle. '
    + (res.factors?.shearReduction === false ? '' : 'Skjærkraften er vist uten reduksjonen nær opplegg som brukes i kontrollen.')
    + (patternUls ? ' I kontrollene er også nyttelast i bare ett felt regnet med, så dimensjonerende verdier der kan være større enn i figuren.' : '')
    + '</p>';
  html += `<p><strong>Nedbøyning w<sub>${dSub}</sub>:</strong> bruksgrense, ${inp.deflType === 'inst' ? 'momentan nedbøyning' : 'sluttnedbøyning med kryp'}`
    + (patternW ? ', vist med nyttelast i bare ett felt (mest ugunstig), derfor usymmetrisk' : '')
    + `. Stiplet linje er kravet spenn/${esc(inp.deflLimit)} = ${fmt(sls.allow)} mm, der spennet er ${fmt(res.span, 2)} m`
    + (sls.allow > LIMIT_SHOW * wMax ? ' (linjen ligger utenfor skalaen og er ikke tegnet)' : '')
    + '.</p>';
  html += '<p class="fig-help">Pek eller trykk i diagrammet for å lese av verdier. Med tastatur: gi diagrammet fokus og bruk piltastene (Shift = større steg).</p>';
  return html;
}
