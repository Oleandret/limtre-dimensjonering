// SVG-tegninger: 3D-skisse av konstruksjonen, tverrsnitt, statisk system og diagrammer.

import { PRODUCTS } from './data.js';

export const fmt = (v, d = 1) =>
  Number(v).toLocaleString('nb-NO', { minimumFractionDigits: d, maximumFractionDigits: d });

const P = (arr) => arr.map(([u, v]) => `${u.toFixed(1)},${v.toFixed(1)}`).join(' ');

/* ------------------------------------------------------------------ */
/* 3D-skisse                                                           */
/* ------------------------------------------------------------------ */
export function drawSketch(inp, sec) {
  const { B, L, supports, mode } = inp;
  const b = sec.b / 1000;
  const h = sec.h / 1000;
  const H = 2.4; // overkant drager over terreng (kun illustrasjon)
  const c30 = Math.cos(Math.PI / 6);
  const raw = (x, y, z) => [(x - y) * c30, (x + y) * 0.5 - z];

  const shapes = [];
  const add = (cls, p3, group = '') => shapes.push({ cls, group, p: p3.map((p) => raw(...p)) });
  const box = (x0, x1, y0, y1, z0, z1, group) => {
    add('w-top', [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], group);
    add('w-front', [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], group);
    add('w-side', [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], group);
  };

  const isRoof = mode === 'tak';
  const slope = isRoof ? 0.3 : 0;
  const oh = isRoof ? inp.overhang : 0;
  const jh = 0.198;
  const jw = 0.048;
  const zWallTop = H + B * slope + (isRoof ? 0.6 : 2.4);
  const wood = inp.product === 'impregnert' ? 'imp' : '';

  add('ground', [[-0.6, 0, 0], [L + 0.6, 0, 0], [L + 0.6, B + 1.1, 0], [-0.6, B + 1.1, 0]]);
  add('wall', [[-0.6, 0, 0], [L + 0.6, 0, 0], [L + 0.6, 0, zWallTop], [-0.6, 0, zWallTop]]);
  const dz = isRoof ? 0 : H + jh + 0.03;
  add('door', [[L / 2 - 0.45, 0, dz], [L / 2 + 0.45, 0, dz], [L / 2 + 0.45, 0, dz + 2.0], [L / 2 - 0.45, 0, dz + 2.0]]);

  // Søyler
  const cs = inp.supportLength / 1000;
  const colX = supports === 2 ? [0, L] : [0, L / 2, L];
  for (const xc of colX) {
    const x0 = Math.min(Math.max(xc - cs / 2, 0), L - cs);
    box(x0, x0 + cs, B - cs / 2, B + cs / 2, 0, H - h, wood);
  }
  // Drager
  box(0, L, B - b / 2, B + b / 2, H - h, H, `${wood} hl`);
  // Bjelkelag / taksperrer
  const n = Math.max(2, Math.round(L / 0.6) + 1);
  const ya = 0;
  const yb = B + b / 2 + oh;
  const zb = (y) => H + (B - y) * slope;
  for (let i = 0; i < n; i++) {
    const x0 = (i * (L - jw)) / (n - 1);
    const x1 = x0 + jw;
    add('w-top', [[x0, ya, zb(ya) + jh], [x1, ya, zb(ya) + jh], [x1, yb, zb(yb) + jh], [x0, yb, zb(yb) + jh]], wood);
    add('w-side', [[x1, ya, zb(ya)], [x1, yb, zb(yb)], [x1, yb, zb(yb) + jh], [x1, ya, zb(ya) + jh]], wood);
    add('w-front', [[x0, yb, zb(yb)], [x1, yb, zb(yb)], [x1, yb, zb(yb) + jh], [x0, yb, zb(yb) + jh]], wood);
  }

  // Målsetting på terrengnivå
  const dimL = [raw(0, B + 0.8, 0), raw(L, B + 0.8, 0)];
  const dimB = [raw(L + 0.45, 0, 0), raw(L + 0.45, B, 0)];
  const lblBeam = raw(0, B + b / 2, H - h / 2);
  const lblCol = raw(0, B + cs / 2, (H - h) * 0.45);

  // Tilpass til tegneflaten
  const W = 720, Ht = 400;
  const pad = { l: 150, r: 80, t: 14, b: 40 };
  const all = [...shapes.flatMap((s) => s.p), ...dimL, ...dimB];
  const us = all.map((p) => p[0]);
  const vs = all.map((p) => p[1]);
  const umin = Math.min(...us), umax = Math.max(...us);
  const vmin = Math.min(...vs), vmax = Math.max(...vs);
  const sc = Math.min((W - pad.l - pad.r) / (umax - umin), (Ht - pad.t - pad.b) / (vmax - vmin));
  const offX = pad.l + (W - pad.l - pad.r - (umax - umin) * sc) / 2;
  const offY = pad.t + (Ht - pad.t - pad.b - (vmax - vmin) * sc) / 2;
  const T = ([u, v]) => [offX + (u - umin) * sc, offY + (v - vmin) * sc];

  let out = `<svg viewBox="0 0 ${W} ${Ht}" role="img" aria-label="Skisse av ${isRoof ? 'terrassetak' : 'terrasse'} med drager på ${supports} søyler">`;
  let openGroup = null;
  for (const s of shapes) {
    if (s.group !== openGroup) {
      if (openGroup !== null) out += '</g>';
      out += `<g class="${s.group}">`;
      openGroup = s.group;
    }
    out += `<polygon class="${s.cls}" points="${P(s.p.map(T))}"/>`;
  }
  if (openGroup !== null) out += '</g>';

  const dim = (a, b2, label, dx, dy, anchor) => {
    const [A, Bp] = [T(a), T(b2)];
    const mx = (A[0] + Bp[0]) / 2, my = (A[1] + Bp[1]) / 2;
    return `<line class="dim" x1="${A[0].toFixed(1)}" y1="${A[1].toFixed(1)}" x2="${Bp[0].toFixed(1)}" y2="${Bp[1].toFixed(1)}"/>`
      + `<circle cx="${A[0].toFixed(1)}" cy="${A[1].toFixed(1)}" r="2.5" class="t2" fill="currentColor"/>`
      + `<circle cx="${Bp[0].toFixed(1)}" cy="${Bp[1].toFixed(1)}" r="2.5" class="t2" fill="currentColor"/>`
      + `<text x="${(mx + dx).toFixed(1)}" y="${(my + dy).toFixed(1)}" text-anchor="${anchor}" font-size="14" font-weight="600">${label}</text>`;
  };
  out += dim(dimL[0], dimL[1], `L = ${fmt(L)} m`, -10, 20, 'end');
  out += dim(dimB[0], dimB[1], `B = ${fmt(B)} m`, 10, 16, 'start');

  const leader = (pt, text, sub) => {
    const [x, y] = T(pt);
    const tx = x - 26;
    return `<path class="leader" d="M${x.toFixed(1)} ${y.toFixed(1)} L${tx.toFixed(1)} ${y.toFixed(1)}"/>`
      + `<text x="${(tx - 5).toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="13" font-weight="600">${text}</text>`
      + (sub ? `<text class="t2" x="${(tx - 5).toFixed(1)}" y="${(y + 19).toFixed(1)}" text-anchor="end" font-size="12">${sub}</text>` : '');
  };
  out += leader(lblBeam, `Drager ${sec.b}×${sec.h}`, inp.grade);
  out += leader(lblCol, 'Søyle', `${supports} stk`);
  out += '</svg>';
  return out;
}

/* ------------------------------------------------------------------ */
/* Tverrsnitt                                                          */
/* ------------------------------------------------------------------ */
export function drawSection(sec, inp) {
  const W = 260, Ht = 290;
  const lam = PRODUCTS[inp.product].lamell;
  const nLam = Math.round(sec.h / lam);
  const sc = Math.min(210 / Math.max(sec.h, 360), 120 / 140);
  const w = sec.b * sc, h = sec.h * sc;
  const x0 = (W - w) / 2 - 14, y0 = (Ht - 50 - h) / 2 + 10;
  const wood = inp.product === 'impregnert' ? 'imp' : '';
  let out = `<svg viewBox="0 0 ${W} ${Ht}" role="img" aria-label="Tverrsnitt ${sec.b} x ${sec.h} mm">`;
  out += `<g class="${wood}"><rect class="beam" x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="1.5"/>`;
  for (let i = 1; i < nLam; i++) {
    const y = y0 + (h * i) / nLam;
    out += `<line class="lam" x1="${x0.toFixed(1)}" x2="${(x0 + w).toFixed(1)}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>`;
  }
  out += '</g>';
  // mål
  const yb = y0 + h + 14, xr = x0 + w + 14;
  out += `<path class="dim" d="M${x0} ${yb} H${x0 + w} M${x0} ${yb - 4} V${yb + 4} M${x0 + w} ${yb - 4} V${yb + 4}"/>`;
  out += `<text x="${x0 + w / 2}" y="${yb + 17}" text-anchor="middle" font-size="13" font-weight="600">${sec.b}</text>`;
  out += `<path class="dim" d="M${xr} ${y0} V${y0 + h} M${xr - 4} ${y0} H${xr + 4} M${xr - 4} ${y0 + h} H${xr + 4}"/>`;
  out += `<text x="${xr + 8}" y="${y0 + h / 2 + 5}" font-size="13" font-weight="600">${sec.h}</text>`;
  out += `<text class="t2" x="${W / 2}" y="${Ht - 6}" text-anchor="middle" font-size="12">${nLam} lameller à ${fmt(lam, lam % 1 ? 1 : 0)} mm</text>`;
  out += '</svg>';
  return out;
}

/* ------------------------------------------------------------------ */
/* Statisk system + M, V og nedbøyning                                 */
/* ------------------------------------------------------------------ */
export const SYS = { W: 720, H: 516, ml: 62, mr: 62 };

export function drawSystem(res, inp) {
  const { W, H, ml, mr } = SYS;
  const L = res.L;
  const X = (x) => ml + (x / L) * (W - ml - mr);
  const c = res.govUls;
  const d = c.diagram;
  const supX = res.nSup === 2 ? [0, L] : [0, L / 2, L];
  const wood = inp.product === 'impregnert' ? 'imp' : '';

  let out = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Statisk system med moment-, skjærkraft- og nedbøyningsdiagram">`;

  // Støttelinjer gjennom diagrammene
  for (const xs of supX) out += `<line class="gridline" x1="${X(xs)}" x2="${X(xs)}" y1="84" y2="${H - 8}"/>`;

  // Last
  out += `<text x="${W / 2}" y="13" text-anchor="middle" font-size="13" font-weight="600">q<tspan font-size="9" dy="3">Ed</tspan><tspan dy="-3"> = ${fmt(c.wd)} kN/m</tspan></text>`;
  out += `<line class="load" x1="${X(0)}" x2="${X(L)}" y1="22" y2="22"/>`;
  const nArr = Math.max(6, Math.round((W - ml - mr) / 30));
  for (let i = 0; i <= nArr; i++) {
    const x = X((L * i) / nArr);
    out += `<line class="load" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="22" y2="46"/>`
      + `<path class="load-fill" d="M${x.toFixed(1)} 50 l-3.5 -7 h7 z"/>`;
  }
  // Bjelke og opplegg
  out += `<g class="${wood}"><rect class="beam" x="${X(0)}" y="52" width="${X(L) - X(0)}" height="12" rx="1.5"/></g>`;
  supX.forEach((xs, i) => {
    const x = X(xs);
    out += `<path class="sup" d="M${x} 64 l-9 15 h18 z"/>`;
    if (i > 0) out += `<line class="dim" x1="${x - 11}" x2="${x + 11}" y1="83" y2="83"/>`;
    out += `<text x="${x}" y="98" text-anchor="middle" font-size="12"><tspan class="t2">R = </tspan><tspan font-weight="600">${fmt(d.R[i])} kN</tspan></text>`;
  });
  for (let i = 0; i < supX.length - 1; i++) {
    const a = X(supX[i]), b = X(supX[i + 1]);
    out += `<path class="dim" d="M${a} 116 H${b} M${a} 112 V120 M${b} 112 V120"/>`;
    out += `<text class="t2" x="${(a + b) / 2}" y="112" text-anchor="middle" font-size="12">${fmt(supX[i + 1] - supX[i], 2)} m</text>`;
  }

  out += chart(X, d.x, d.M, 128, { title: 'Moment M', sub: 'Ed', unit: 'kNm', down: true, dec: 1 });
  out += chart(X, d.x, d.V, 256, { title: 'Skjærkraft V', sub: 'Ed', unit: 'kN', down: false, dec: 1 });
  const deflLabel = inp.deflType === 'inst' ? 'inst' : 'fin';
  out += chart(X, res.sls.x, res.sls.used.curve, 384, {
    title: 'Nedbøyning w', sub: deflLabel, unit: 'mm', down: true, dec: 1,
    limit: res.sls.allow, limitLabel: `Krav L/${inp.deflLimit} = ${fmt(res.sls.allow)} mm`,
  });

  out += `<line id="cross" class="cross" x1="0" x2="0" y1="52" y2="${H - 8}" visibility="hidden"/>`;
  out += `<rect id="hit" x="${ml}" y="20" width="${W - ml - mr}" height="${H - 28}" fill="transparent"/>`;
  out += '</svg>';
  return out;
}

function chart(X, xs, ys, y0, o) {
  const top = y0 + 42, bot = y0 + 108;
  const vals = ys.map((v) => (o.down ? -v : v));
  let pmax = Math.max(0, ...vals);
  let pmin = Math.min(0, ...vals);
  const dataMaxAbs = Math.max(pmax, -pmin);
  const showLimit = o.limit && o.limit <= 2.2 * dataMaxAbs;
  if (showLimit) pmin = Math.min(pmin, -o.limit);
  if (pmax - pmin < 1e-9) pmax = 1;
  const Y = (p) => top + ((pmax - p) / (pmax - pmin)) * (bot - top);
  const x0 = X(xs[0]), x1 = X(xs[xs.length - 1]);
  const line = xs.map((x, i) => `${X(x).toFixed(1)},${Y(vals[i]).toFixed(1)}`).join(' ');

  let out = `<text x="${x0}" y="${y0 + 16}" font-size="13" font-weight="600">${o.title}<tspan font-size="9" dy="3">${o.sub}</tspan><tspan class="t2" font-weight="400" dy="-3"> (${o.unit})</tspan></text>`;
  out += `<polygon class="area" points="${x0},${Y(0).toFixed(1)} ${line} ${x1},${Y(0).toFixed(1)}"/>`;
  out += `<line class="axis" x1="${x0}" x2="${x1}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}"/>`;
  if (showLimit) {
    out += `<line class="limit" x1="${x0}" x2="${x1}" y1="${Y(-o.limit).toFixed(1)}" y2="${Y(-o.limit).toFixed(1)}"/>`;
  }
  if (o.limit) {
    out += `<text class="t2" x="${x1}" y="${y0 + 16}" text-anchor="end" font-size="12">${o.limitLabel}</text>`;
  }
  out += `<polyline class="curve" points="${line}"/>`;

  // Merk ytterverdiene
  const iMax = ys.indexOf(Math.max(...ys));
  const iMin = ys.indexOf(Math.min(...ys));
  const marks = [];
  if (Math.abs(ys[iMax]) > 0.03 * dataMaxAbs) marks.push(iMax);
  if (iMin !== iMax && ys[iMin] < 0 && Math.abs(ys[iMin]) > 0.03 * dataMaxAbs) marks.push(iMin);
  for (const i of marks) {
    const px = X(xs[i]), p = vals[i], py = Y(p);
    const anchor = px < x0 + 30 ? 'start' : px > x1 - 30 ? 'end' : 'middle';
    const tx = anchor === 'start' ? px + 7 : anchor === 'end' ? px - 7 : px;
    const ty = p >= 0 ? py - 8 : py + 16;
    out += `<circle class="dot" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4"/>`;
    out += `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${anchor}" font-size="12" font-weight="600">${fmt(ys[i], o.dec)}</text>`;
  }
  return out;
}
