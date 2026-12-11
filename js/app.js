// Kobler skjemaet til beregningen og tegner resultatet på nytt ved hver endring.

import { compute, autoSelect, moelvenLookup, candidates, loadWidth } from './calc.js';
import { PRODUCTS, DURATION_LABEL, GAMMA_M, DENSITY, sectionHeights } from './data.js';
import { drawSketch, drawSection, drawSystem, fmt, SYS } from './draw.js';

const DEFAULTS = {
  mode: 'terrasse', B: 4, L: 5, supports: 2,
  qk: 4, gk: 0.5, sk: 3.5, mu: 0.8, simultaneous: true,
  overhang: 0.5, lwManual: false, loadWidth: 2,
  product: 'impregnert', grade: 'GL30c', supportLength: 140,
  serviceClass: 2, reliabilityClass: 1, deflLimit: 300, deflType: 'fin',
  braced: true, kcr: 'auto',
  sectionMode: 'tabell', mb: 140, mh: 400,
};
const MODE_DEFAULTS = {
  terrasse: { gk: 0.5, product: 'impregnert' },
  tak: { gk: 1.0, product: 'gran' },
};
const STORE = 'limtre-dimensjonering-v1';

const $ = (id) => document.getElementById(id);
const pct = (u) => `${Math.round(u * 100)} %`;

let state = load();
let last = null; // siste resultat, brukt av peker-avlesning i diagrammet
let builtFor = null;

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { /* lagring er valgfritt */ }
}

function toInp() {
  return { ...state, kcr: state.kcr === 'auto' ? null : Number(state.kcr) };
}

function snapHeight() {
  const hs = sectionHeights(state.product);
  state.mh = hs.reduce((a, h) => (Math.abs(h - state.mh) < Math.abs(a - state.mh) ? h : a), hs[0]);
}

/* ---------------- Skjema ---------------- */
function syncControls() {
  if (builtFor !== state.product) {
    $('mb').innerHTML = PRODUCTS[state.product].widths.map((b) => `<option value="${b}">${b} mm</option>`).join('');
    $('mh').innerHTML = sectionHeights(state.product).map((h) => `<option value="${h}">${h} mm</option>`).join('');
    builtFor = state.product;
  }
  for (const el of document.querySelectorAll('[data-key]')) {
    const v = state[el.dataset.key];
    if (el.type === 'radio') el.checked = String(v) === el.value;
    else if (el.type === 'checkbox') el.checked = !!v;
    else if (document.activeElement !== el) el.value = v;
  }
}

function onInput(e) {
  const el = e.target.closest?.('[data-key]');
  if (!el) return;
  const key = el.dataset.key;
  let v;
  if (el.type === 'checkbox') v = el.checked;
  else if (el.type === 'radio') { if (!el.checked) return; v = 'num' in el.dataset ? Number(el.value) : el.value; }
  else if (el.type === 'number' || el.type === 'range') {
    v = parseFloat(String(el.value).replace(',', '.'));
    if (!Number.isFinite(v)) return;
    const min = parseFloat(el.min), max = parseFloat(el.max);
    if (e.type === 'change') v = Math.min(Math.max(v, min), max);
    else if (v < min || v > max) return; // vent til brukeren er ferdig med å skrive
  } else v = 'num' in el.dataset ? Number(el.value) : el.value;

  if (state[key] === v && e.type !== 'change') return;
  state[key] = v;
  if (key === 'mode') { Object.assign(state, MODE_DEFAULTS[v]); snapHeight(); }
  if (key === 'product') snapHeight();
  if (key === 'mb' || key === 'mh') state.sectionMode = 'manuell';
  render();
}

/* ---------------- Tegn alt ---------------- */
function render() {
  const inp = toInp();
  const autoLw = inp.mode === 'tak' ? inp.B / 2 + inp.overhang : inp.B / 2;
  if (!state.lwManual) { state.loadWidth = Math.round(autoLw * 100) / 100; inp.loadWidth = state.loadWidth; }
  syncControls();
  save();

  const isRoof = inp.mode === 'tak';
  for (const el of document.querySelectorAll('[data-mode]')) el.hidden = el.dataset.mode !== inp.mode;
  $('lwField').hidden = !state.lwManual;
  $('gkLabel').textContent = isRoof ? 'Egenlast tak' : 'Egenlast dekke';
  $('lwAuto').textContent = `(automatisk: ${isRoof ? 'B/2 + utstikk' : 'B/2'} = ${fmt(autoLw, 2)} m)`;
  $('modeHint').textContent = isRoof
    ? 'Fremre bærebjelke for taksperrer over terrasse eller uterom. Sperrene spenner fra husveggen til drageren.'
    : 'Drager i front som bærer bjelkelaget. Bjelkelaget spenner fra husveggen til drageren.';

  const tab = moelvenLookup(inp);
  const auto = autoSelect(inp);
  const tabRes = tab.inRange ? compute(inp, { b: tab.b, h: tab.h }) : null;

  let mode = state.sectionMode;
  if (mode === 'tabell' && !tab.inRange) mode = 'beregnet';
  let sec;
  if (mode === 'tabell') sec = { b: tab.b, h: tab.h };
  else if (mode === 'manuell') sec = { b: state.mb, h: state.mh };
  else sec = auto.best ? auto.best.section : candidates(inp.product).at(-1);
  const res = mode === 'tabell' ? tabRes : compute(inp, sec);
  last = { res, inp };

  renderHero(res, inp, mode);
  renderSources(inp, tab, tabRes, auto, mode);
  $('sketch').innerHTML = drawSketch(inp, sec);
  $('section').innerHTML = drawSection(sec, inp);
  renderChecks(res, inp);
  $('diagram').innerHTML = drawSystem(res, inp);
  const c = res.govUls;
  $('diagHint').textContent = `Dimensjonerende lastkombinasjon: ${c.name} (ligning ${c.eq}), full last på hele drageren. `
    + `Nedbøyningen er ${inp.deflType === 'inst' ? 'momentan' : 'sluttnedbøyning med kryp'}${inp.supports === 3 && inp.mode !== 'tak' ? ', vist med nyttelast i bare ett felt (ugunstigst)' : ''}. Pek på diagrammet for å lese av verdier.`;
  attachHover();
  renderBasis(res, inp);
}

function renderHero(res, inp, mode) {
  const src = { tabell: 'Moelven-tabell', beregnet: 'beregnet minimum', manuell: 'egendefinert' }[mode];
  const g = res.gov;
  const worst = res.checks.filter((k) => k.key !== 'C').reduce((a, k) => (k.u > a.u ? k : a));
  let status;
  if (res.ok) {
    status = `<div class="status ok"><div class="ico" aria-hidden="true">✓</div><div><strong>Tilstrekkelig</strong><span>Høyeste utnyttelse ${pct(g.u)} (${g.label.toLowerCase()})</span></div></div>`;
  } else if (res.okSection) {
    status = `<div class="status warn"><div class="ico" aria-hidden="true">!</div><div><strong>Tverrsnittet holder – for kort opplegg</strong><span>Oppleggstrykket krever minst ${Math.ceil(res.govC.lReq)} mm opplagerlengde (valgt ${inp.supportLength} mm). Bruk bredere søyle eller stålplate.</span></div></div>`;
  } else {
    status = `<div class="status bad"><div class="ico" aria-hidden="true">✕</div><div><strong>Ikke tilstrekkelig</strong><span>${worst.label} er utnyttet ${pct(worst.u)}. Velg et større tverrsnitt.</span></div></div>`;
  }
  $('hero').innerHTML = `
    <div>
      <div class="eyebrow">Valgt tverrsnitt – ${src}</div>
      <div class="fig-num">${res.sec.b} × ${res.sec.h} <small>mm</small></div>
      <div class="sub">${inp.grade} · ${PRODUCTS[inp.product].label} · ${inp.supports} opplegg · spenn ${fmt(res.span, 2)} m</div>
    </div>${status}`;
}

function renderSources(inp, tab, tabRes, auto, mode) {
  const btn = (id, title, value, desc, disabled) => `
    <button type="button" class="src" data-src="${id}" aria-pressed="${mode === id}" ${disabled ? 'disabled' : ''}>
      <div class="t">${title}</div><div class="v">${value}</div><div class="d">${desc}</div>
    </button>`;
  let html = '';
  html += tab.inRange
    ? btn('tabell', 'Moelven-tabell', `${tab.b} × ${tab.h}`, `B = ${tab.Bt} m, L = ${tab.Lt} m · ${tab.colLabel}<br>Beregnet utnyttelse ${pct(tabRes.sectionUtil)}`)
    : btn('tabell', 'Moelven-tabell', 'Utenfor tabell', tab.reason, true);
  html += auto.best
    ? btn('beregnet', 'Beregnet minimum', `${auto.best.section.b} × ${auto.best.section.h}`, `Minste lagerførte som består<br>Utnyttelse ${pct(auto.best.result.sectionUtil)}`)
    : btn('beregnet', 'Beregnet minimum', 'Ingen holder', 'Ingen lagerført dimensjon består. Bruk flere opplegg eller kortere spenn.', true);
  html += btn('manuell', 'Egendefinert', `${state.mb} × ${state.mh}`, 'Velg bredde og høyde selv');
  $('sources').innerHTML = html;
  $('manual').hidden = mode !== 'manuell';

  let notes = '';
  const widths = Object.values(auto.perWidth);
  if (widths.length) {
    notes += `<p class="hint">Minste høyde per bredde:</p><div class="chips">${widths.map((w) =>
      `<button type="button" class="chip" data-b="${w.section.b}" data-h="${w.section.h}">${w.section.b} × ${w.section.h} · ${pct(w.util)}</button>`).join('')}</div>`;
  }
  if (tab.inRange && tab.notes.length && mode === 'tabell') {
    notes += `<div class="note"><strong>Avvik fra tabellens forutsetninger</strong><ul>${tab.notes.map((n) => `<li>${n}</li>`).join('')}</ul></div>`;
  }
  if (tab.inRange && !tabRes.okSection && mode === 'tabell') {
    notes += `<div class="note">Tabellverdien består ikke kontrollen etter NS-EN 1995-1-1 med de valgte forutsetningene. Sammenlign med «Beregnet minimum».</div>`;
  }
  $('tableNotes').innerHTML = notes;
}

function renderChecks(res, inp) {
  const f = res.factors;
  const det = {
    M: (c) => `σ = ${fmt(c.sigma)} ≤ f<sub>m,d</sub> = ${fmt(f.kcrit * c.fmd)} N/mm² · M<sub>Ed</sub> = ${fmt(c.MEd)} kNm`,
    V: (c) => `τ = ${fmt(c.tau, 2)} ≤ f<sub>v,d</sub> = ${fmt(c.fvd, 2)} N/mm² · V<sub>Ed</sub> = ${fmt(c.Vred)} kN (redusert ved opplegg)`,
    C: (c) => `σ<sub>c,90</sub> = ${fmt(c.sigC, 2)} ≤ ${fmt(f.kc90 * c.fc90d, 2)} N/mm² · R = ${fmt(Math.max(c.Rend, c.Rmid))} kN · krever ${Math.ceil(c.lReq)} mm opplagerlengde`,
  };
  const s = res.sls;
  $('checks').innerHTML = res.checks.map((k) => {
    const ok = k.u <= 1;
    const detail = k.key === 'D'
      ? `w<sub>${inp.deflType === 'inst' ? 'inst' : 'fin'}</sub> = ${fmt(s.used.max)} ≤ L/${inp.deflLimit} = ${fmt(s.allow)} mm · w<sub>inst</sub> = ${fmt(s.inst.max)} mm, w<sub>fin</sub> = ${fmt(s.fin.max)} mm`
      : `${det[k.key](k.combo)} · ${k.combo.name}`;
    return `<div class="chk ${ok ? 'ok' : 'bad'}">
      <div class="name">${k.label}</div>
      <div class="pct">${pct(k.u)} <i aria-hidden="true">${ok ? '✓' : '✕'}</i><span class="sr">${ok ? 'OK' : 'Ikke OK'}</span></div>
      <div class="bar"><b style="width:${Math.min(k.u, 1) * 100}%"></b></div>
      <div class="det">${detail}</div>
    </div>`;
  }).join('');
}

function renderBasis(res, inp) {
  const { loads: l, factors: f, mat } = res;
  const kv = (rows) => `<div class="kv">${rows.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('')}</div>`;
  const isRoof = inp.mode === 'tak';
  const loadRows = [
    ['Lastbredde på drager', `${fmt(l.bw, 2)} m`],
    ['Egenvekt drager', `${fmt(l.sw, 2)} kN/m`],
    ['Egenlast g<sub>k</sub> (inkl. drager)', `${fmt(l.g, 2)} kN/m`],
    ...(isRoof ? [] : [['Nyttelast q<sub>k</sub>', `${fmt(l.q, 2)} kN/m`]]),
    [`Snølast s = μ·s<sub>k</sub> = ${fmt(inp.mu * inp.sk, 2)} kN/m²`, `${fmt(l.s, 2)} kN/m`],
  ];
  const facRows = [
    ['Fasthetsklasse', inp.grade],
    ['f<sub>m,k</sub> / f<sub>v,k</sub> / f<sub>c,90,k</sub>', `${mat.fmk} / ${fmt(mat.fvk)} / ${fmt(mat.fc90k)} N/mm²`],
    ['E<sub>0,mean</sub>', `${mat.E0mean.toLocaleString('nb-NO')} N/mm²`],
    ['Materialfaktor γ<sub>M</sub>', fmt(GAMMA_M, 2)],
    ['K<sub>FI</sub> (pålitelighetsklasse)', fmt(f.KFI)],
    ['k<sub>mod</sub> permanent / halvår / korttid', `${fmt(f.kmodTable.permanent, 2)} / ${fmt(f.kmodTable.medium, 2)} / ${fmt(f.kmodTable.short, 2)}`],
    ['k<sub>def</sub>', fmt(f.kdef)],
    ['Høydefaktor k<sub>h</sub>', fmt(f.kh, 3)],
    ['Sprekkfaktor k<sub>cr</sub>', fmt(f.kcr, 2)],
    ['Vippefaktor k<sub>crit</sub>', fmt(f.kcrit, 2)],
    ['k<sub>c,90</sub>', fmt(f.kc90, 2)],
    ['Egenvekt limtre', `${fmt(DENSITY)} kN/m³`],
    ['W', `${fmt(res.W / 1e3, 0)} · 10³ mm³`],
    ['I', `${fmt(res.I / 1e6, 1)} · 10⁶ mm⁴`],
  ];
  const rows = res.combos.map((c) => {
    const gov = c === res.govUls;
    return `<tr class="${gov ? 'gov' : ''}"><td>${c.name}${gov ? ' ◂' : ''}</td><td>${c.eq}</td><td>${DURATION_LABEL[c.dur]}</td><td>${fmt(c.kmod, 2)}</td>
      <td>${fmt(c.wd, 2)}</td><td>${fmt(c.MEd)}</td><td>${fmt(c.Vred)}</td><td>${pct(c.uM)}</td><td>${pct(c.uV)}</td><td>${pct(c.uC)}</td></tr>`;
  }).join('');
  $('basis').innerHTML = `
    <div><h3>Laster (karakteristiske linjelaster)</h3>${kv(loadRows)}</div>
    <div><h3>Materiale og faktorer</h3>${kv(facRows)}</div>
    <div><h3>Lastkombinasjoner i bruddgrense (NS-EN 1990, ligning 6.10a og 6.10b)</h3>
      <div class="tbl-wrap"><table>
        <thead><tr><th>Kombinasjon</th><th>Lign.</th><th>Lastvarighet</th><th>k<sub>mod</sub></th><th>q<sub>Ed</sub> kN/m</th><th>M<sub>Ed</sub> kNm</th><th>V<sub>Ed,red</sub> kN</th><th>Bøyning</th><th>Skjær</th><th>Opplegg</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <p class="hint">◂ = vist i diagrammene. Ved 3 opplegg er også nyttelast i bare ett felt kontrollert. Snø regnes på hele drageren.</p></div>
    <div><h3>Forutsetninger og avgrensninger</h3>
      <p class="hint">Drageren regnes som fritt opplagt (2 opplegg) eller kontinuerlig over to like felt (3 opplegg) med jevnt fordelt last.
      Skjærkraften er redusert for last nærmere opplegget enn bjelkehøyden (pkt. 6.1.7(3)). Skjærdeformasjon er ikke medregnet. Nyttelast er regnet som halvårslast og snø som korttidslast.
      k<sub>cr</sub> og øvrige nasjonale parametre må kontrolleres mot gjeldende nasjonalt tillegg til NS-EN 1995-1-1.</p></div>`;
}

/* ---------------- Avlesning i diagrammet ---------------- */
function attachHover() {
  const svg = $('diagram').querySelector('svg');
  const hit = svg.querySelector('#hit');
  const cross = svg.querySelector('#cross');
  const tip = $('tip');
  const move = (e) => {
    const { res, inp } = last;
    const r = svg.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * SYS.W;
    const t = Math.min(Math.max((sx - SYS.ml) / (SYS.W - SYS.ml - SYS.mr), 0), 1);
    const x = t * res.L;
    const d = res.govUls.diagram;
    let i = 0;
    for (let k = 1; k < d.x.length; k++) if (Math.abs(d.x[k] - x) < Math.abs(d.x[i] - x)) i = k;
    const cx = SYS.ml + (d.x[i] / res.L) * (SYS.W - SYS.ml - SYS.mr);
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
    tip.innerHTML = `<div><span>x</span><b>${fmt(d.x[i], 2)} m</b></div>
      <div><span>M</span><b>${fmt(d.M[i])} kNm</b></div>
      <div><span>V</span><b>${fmt(d.V[i])} kN</b></div>
      <div><span>w<sub>${inp.deflType === 'inst' ? 'inst' : 'fin'}</sub></span><b>${fmt(res.sls.used.curve[i])} mm</b></div>`;
    tip.hidden = false;
    const card = tip.parentElement.getBoundingClientRect();
    const left = e.clientX - card.left + 14;
    tip.style.left = `${Math.min(left, card.width - tip.offsetWidth - 8)}px`;
    tip.style.top = `${e.clientY - card.top + 14}px`;
  };
  hit.addEventListener('pointermove', move);
  hit.addEventListener('pointerdown', move);
  hit.addEventListener('pointerleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); });
}

/* ---------------- Hendelser ---------------- */
document.addEventListener('input', onInput);
document.addEventListener('change', onInput);
document.addEventListener('click', (e) => {
  const src = e.target.closest('.src');
  if (src && !src.disabled) { state.sectionMode = src.dataset.src; render(); return; }
  const chip = e.target.closest('.chip');
  if (chip) {
    state.mb = Number(chip.dataset.b); state.mh = Number(chip.dataset.h); state.sectionMode = 'manuell';
    render();
    return;
  }
  if (e.target.id === 'reset') { state = { ...DEFAULTS }; render(); }
});

render();
