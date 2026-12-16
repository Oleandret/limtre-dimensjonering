// Grensesnittet: kobler skjema, beregning, tegninger, kilderegister og kvalitetssikring.
// Alt tegnes på nytt ved hver endring i inndata. Kilderegisteret, sjekklisten og
// signeringsfeltene bygges én gang, slik at fokus og innskrevet tekst ikke forsvinner.

import {
  compute, autoSelect, moelvenLookup, candidates, loadWidth, MAX_SLENDERNESS, KC90_MAKS_LENGDE,
} from './calc.js';
import {
  VERSION, PRODUCTS, DURATION_LABEL, GAMMA_M, DENSITY, GRADE_NOTES, PSI, sectionHeights,
} from './data.js';
import {
  fmt, negativAvrundet, drawSketch, drawSection, drawSystem, attachHover,
  sketchCaption, sectionCaption, diagramCaption,
} from './draw.js';
import {
  KILDER, PARAMETRE, STATUS_TEKST, GRUPPER, KILDETYPE_TEKST, LEST_TEKST, statusTelling,
} from './kilder.js';
import {
  kontroll, MANUELL_SJEKKLISTE, KS_GRUNNLAG, KS_GRUNNLAG_KILDER, TOLERANSE_TEKST, fingeravtrykk,
} from './ks.js';

/* ------------------------------------------------------------------ */
/* Tilstand                                                            */
/* ------------------------------------------------------------------ */
const DEFAULTS = {
  mode: 'terrasse', B: 4, L: 5, supports: 2,
  qk: 4, gk: 0.5, sk: 3.5, mu: 0.8, simultaneous: true,
  overhang: 0.4, lwManual: false, loadWidth: 2,
  product: 'impregnert', grade: 'GL30c', supportLength: 140,
  serviceClass: 2, reliabilityClass: 1, deflLimit: 300, deflType: 'fin',
  braced: true, shearReduction: true, kcr: 'auto',
  sectionMode: 'tabell', mb: 140, mh: 400,
};
// Egenlast og limtre har egne standardverdier for terrasse og terrassetak. Verdiene huskes per
// modus (modusMinne), slik at en tur innom den andre modusen ikke endrer det brukeren har lagt inn.
const MODE_DEFAULTS = {
  terrasse: { gk: 0.5, product: 'impregnert' },
  tak: { gk: 1.0, product: 'gran' },
};
const MODUS_FELT = ['gk', 'product'];
const MODUS_NAVN = { terrasse: 'terrasse/balkong', tak: 'terrassetak' };
// Tillatte verdier for valgfeltene. Brukes til å forkaste ugyldig lagret tilstand.
const ENUMS = {
  mode: ['terrasse', 'tak'],
  supports: [2, 3],
  product: Object.keys(PRODUCTS),
  grade: Object.keys(GRADE_NOTES),
  supportLength: [90, 115, 140, 200, 300],
  serviceClass: [2, 3],
  reliabilityClass: [1, 2],
  deflLimit: [200, 250, 300, 400],
  deflType: ['fin', 'inst'],
  kcr: ['auto', '0.67', '0.8', '1'],
  sectionMode: ['tabell', 'beregnet', 'manuell'],
};
// Inndata som inngår i fingeravtrykket ved signering.
const FP_KEYS = [
  'mode', 'B', 'L', 'supports', 'qk', 'gk', 'sk', 'mu', 'simultaneous', 'overhang', 'lwManual', 'loadWidth',
  'product', 'grade', 'supportLength', 'serviceClass', 'reliabilityClass', 'deflLimit', 'deflType',
  'braced', 'shearReduction', 'kcr',
];
const STORE = 'limtre-dimensjonering-v2';
const KS_STORE = 'limtre-dimensjonering-ks-v1';
const KS_FELT = ['prosjekt', 'del', 'utfort', 'utfortDato', 'kontrollert', 'kontrollertDato', 'rutine', 'merknad'];

// Måten tverrsnittet er valgt på. Ordet «kilde» er forbeholdt kilderegisteret.
const KILDENAVN = { tabell: 'Moelvens tabell', beregnet: 'Beregnet minimum', manuell: 'Egendefinert' };
const KILDE_SMAA = { tabell: 'Moelvens tabell', beregnet: 'beregnet minimum', manuell: 'egendefinert' };
const SKALA = 1.25; // utnyttelsesstolpene viser 0–125 %, merket står på 100 %

const $ = (id) => document.getElementById(id);

/**
 * Tillatt område for tallfeltene, lest fra min og max i skjemaet, slik at det bare finnes ett
 * sett grenser. Modulen kjører etter at HTML-en er lest.
 */
const GRENSER = Object.fromEntries([...document.querySelectorAll('input[type="number"][data-key]')]
  .map((el) => [el.dataset.key, { min: parseFloat(el.min), max: parseFloat(el.max) }])
  .filter(([, g]) => Number.isFinite(g.min) && Number.isFinite(g.max)));

/* ------------------------------------------------------------------ */
/* Tekst og små byggeklosser                                           */
/* ------------------------------------------------------------------ */
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Trygg innsetting av tekst i HTML (også i attributter). */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
/** Tekst fra programmets egne moduler der bare <sub> er tillatt. */
const rich = (s) => esc(s).replace(/&lt;(\/?)sub&gt;/g, '<$1sub>');
/** Skrivemåten M_Ed og f_m,d i KS-modulen vises med senket skrift. */
const subs = (s) => esc(s).replace(/_([A-Za-z0-9]+(?:,[A-Za-z0-9]+)*)/g, '<sub>$1</sub>');
const utenTagger = (s) => String(s ?? '').replace(/<[^>]*>/g, '');
/** Utnyttelse i prosent. Like ved 100 % vises desimaler, så 100,4 % ikke ser ut som 100 %. */
const pct = (u) => {
  const p = u * 100;
  if (Math.round(p) !== 100 || p === 100) return `${fmt(p, 0)} %`;
  return `${fmt(p, Math.abs(p - 100) < 0.05 ? 2 : 1)} %`;
};
const dim = (sec) => `${sec.b} × ${sec.h}`;
const likt = (a, b) => Math.abs(a - b) < 1e-9;
/** Tall slik brukeren skrev det, med desimalkomma. */
const komma = (v) => String(v).replace('.', ',');
/** Tall med én desimal, eller to når verdien ikke er et helt antall tideler. */
const tall12 = (v) => fmt(v, likt(v * 10, Math.round(v * 10)) ? 1 : 2);

const ikon = (d) => `<svg class="ico-svg" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON = {
  ok: ikon('M5 10.5l3.2 3.2L15 7'),
  bad: ikon('M6 6l8 8M14 6l-8 8'),
  warn: ikon('M10 4.5v7M10 15.2v.3'),
  info: ikon('M10 9v6M10 5.2v.3'),
};
/** Statuspille: alltid ikon og synlig tekst. */
const pill = (kind, text, ekstra = '') => `<span class="pill ${kind}${ekstra ? ` ${ekstra}` : ''}">${ICON[kind]}<span>${esc(text)}</span></span>`;
/** Utnyttelsesstolpe 0–125 % med merke på 100 %. Tallet står alltid som tekst ved siden av. */
const meter = (u) => `<span class="bar${u > 1 ? ' over' : ''}" aria-hidden="true"><b style="width:${(Math.min(Math.max(u, 0) / SKALA, 1) * 100).toFixed(1)}%"></b><i></i></span>`;

const AUTO_PILL = { ok: ['ok', 'OK'], info: ['info', 'Til orientering'], advarsel: ['warn', 'Advarsel'], feil: ['bad', 'Feil'] };
const KILDE_PILL = { lest: 'ok', 'sekundær': 'info', antakelse: 'warn', ubekreftet: 'bad' };
// Om kilden er lest. «Lest» dekker både hele kilden og utdrag; merknaden til kilden sier hvilket.
const LEST = {
  lest: { kind: 'ok', tekst: 'Lest helt eller delvis', kort: 'lest helt eller delvis' },
  sammendrag: { kind: 'warn', tekst: LEST_TEKST.sammendrag ?? 'Bare lest som sammendrag', kort: 'bare lest som sammendrag' },
  'ikke lest': { kind: 'bad', tekst: 'Ikke lest', kort: 'ikke lest' },
};
const lestInfo = (k) => LEST[k.lest] ?? LEST['ikke lest'];

/* ---------- Kildehenvisninger (K-merker) ---------- */
const KILDE = new Map(KILDER.map((k) => [k.id, k]));
const PAR = new Map(PARAMETRE.map((p) => [p.id, p]));

/** Merke som viser til en kilde i kilderegisteret. */
function kRef(id) {
  const k = KILDE.get(id);
  if (!k) return '';
  const lest = `kilden er ${lestInfo(k).kort}`;
  return `<a class="ref" href="#${esc(id)}" title="${esc(`${id}: ${k.tittel} (${lest})`)}" aria-label="${esc(`Kilde ${id}: ${k.tittel}, ${lest}`)}">${esc(id)}</a>`;
}
/**
 * Merker for en verdi i oversikten «Verdier og hvor de kommer fra»: kilden den er hentet fra,
 * sekundærkilden den er kontrollert mot, og «egen» når verdien er programmets antakelse.
 */
function pRef(...pids) {
  const merker = new Map(); // nøkkel → HTML, slik at samme kilde ikke gjentas
  for (const pid of pids) {
    const p = PAR.get(pid);
    if (!p) continue;
    if (p.kilde) merker.set(p.kilde, kRef(p.kilde));
    if (p.status === 'sekundær' && p.kontrollertMot.length) merker.set(p.kontrollertMot[0], kRef(p.kontrollertMot[0]));
    if (p.status === 'antakelse' || p.status === 'ubekreftet' || !p.kilde) {
      const tekst = p.status === 'ubekreftet' ? 'ukontr.' : 'egen';
      merker.set(`p-${pid}`, `<a class="ref ant" href="#p-${esc(pid)}" title="${esc(`${STATUS_TEKST[p.status]}: ${utenTagger(p.navn)}`)}" aria-label="${esc(`${STATUS_TEKST[p.status]}: ${utenTagger(p.navn)}. Se oversikten over verdier`)}">${tekst}</a>`);
    }
  }
  return merker.size ? `<span class="refs">${[...merker.values()].join('')}</span>` : '';
}
/** Merke for en verdi brukeren har endret. Kildemerket gjelder bare standardverdien i registeret. */
const BRUKER = '<span class="refs"><span class="ref bruker" title="Verdien er lagt inn av brukeren og avviker fra standardverdien i kilderegisteret. Den har ingen kilde i programmet.">brukervalgt</span></span>';
/** Merker for en rad i mellomregningen: én eller flere parameter-id-er, eventuelt sammen med BRUKER. */
function merke(ref) {
  const liste = [].concat(ref ?? []);
  const ids = liste.filter((x) => x !== BRUKER);
  return (ids.length ? pRef(...ids) : '') + (liste.includes(BRUKER) ? BRUKER : '');
}

/* ---------- Lagring ---------- */
function gyldig(key, v) {
  const d = DEFAULTS[key];
  if (typeof v !== typeof d) return false;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return false;
    const g = GRENSER[key];
    if (g && (v < g.min || v > g.max)) return false; // samme grenser som i skjemaet
  }
  if (ENUMS[key] && !ENUMS[key].includes(v)) return false;
  return true;
}
const stdMinne = () => ({ terrasse: { ...MODE_DEFAULTS.terrasse }, tak: { ...MODE_DEFAULTS.tak } });
const kopiMinne = (m) => ({ terrasse: { ...m.terrasse }, tak: { ...m.tak } });

/** Leser lagret tilstand. Verdier av feil type, utenfor området eller utenfor valgene forkastes. */
function load() {
  const s = { ...DEFAULTS };
  const minne = stdMinne();
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || '{}');
    if (raw && typeof raw === 'object') {
      for (const key of Object.keys(DEFAULTS)) if (key in raw && gyldig(key, raw[key])) s[key] = raw[key];
      const m = raw.modusMinne;
      if (m && typeof m === 'object') {
        for (const modus of ENUMS.mode) {
          for (const felt of MODUS_FELT) {
            const v = m[modus]?.[felt];
            if (gyldig(felt, v)) minne[modus][felt] = v;
          }
        }
      }
    }
  } catch { /* lagring er valgfritt */ }
  return { s, minne };
}
let sistLagret = null; // siste tekst som er skrevet til eller lest fra lagringen
function save() {
  const tekst = JSON.stringify({ ...state, modusMinne });
  if (tekst === sistLagret) return;
  try { localStorage.setItem(STORE, tekst); sistLagret = tekst; } catch { /* lagring er valgfritt */ }
}

function tomKs() {
  return { sjekk: {}, felt: Object.fromEntries(KS_FELT.map((k) => [k, ''])), signert: null };
}
function loadKs() {
  const k = tomKs();
  try {
    const raw = JSON.parse(localStorage.getItem(KS_STORE) || '{}');
    if (raw && typeof raw === 'object') {
      if (raw.sjekk && typeof raw.sjekk === 'object') {
        for (const p of MANUELL_SJEKKLISTE) if (raw.sjekk[p.id] === true) k.sjekk[p.id] = true;
      }
      if (raw.felt && typeof raw.felt === 'object') {
        for (const f of KS_FELT) if (typeof raw.felt[f] === 'string') k.felt[f] = raw.felt[f].slice(0, 4000);
      }
      const s = raw.signert;
      if (s && typeof s === 'object' && /^[0-9a-f]{8}$/.test(s.fp) && typeof s.tid === 'string') {
        k.signert = {
          fp: s.fp,
          // Avtrykk av feltene og sjekklisten ved signering. Mangler i signeringer fra før dette ble innført.
          ksFp: /^[0-9a-f]{8}$/.test(s.ksFp) ? s.ksFp : null,
          tid: s.tid.slice(0, 40),
          versjon: String(s.versjon ?? '').slice(0, 20),
          tverrsnitt: String(s.tverrsnitt ?? '').slice(0, 20),
          kilde: ENUMS.sectionMode.includes(s.kilde) ? s.kilde : 'manuell',
          sjekket: Number.isFinite(s.sjekket) ? s.sjekket : 0,
          sjekkTotalt: Number.isFinite(s.sjekkTotalt) ? s.sjekkTotalt : MANUELL_SJEKKLISTE.length,
          advarsler: Number.isFinite(s.advarsler) ? s.advarsler : 0,
        };
      }
    }
  } catch { /* lagring er valgfritt */ }
  return k;
}
/**
 * Lagrer KS-delen. En signering som en annen fane har lagret, skrives ikke over: da leses den
 * inn i stedet, og endringen i denne fanen forkastes med en melding.
 */
function saveKs({ fjernSignering = false } = {}) {
  try {
    if (!ks.signert && !fjernSignering) {
      const lagret = loadKs();
      if (lagret.signert) {
        ks = lagret;
        ksMelding = 'Beregningen er signert i en annen fane. Endringen her er ikke lagret. Fjern signeringen for å endre feltene.';
        syncKsFelt();
        return false;
      }
    }
    localStorage.setItem(KS_STORE, JSON.stringify(ks));
  } catch { /* lagring er valgfritt */ }
  return true;
}

const lest0 = load();
let state = lest0.s;
let modusMinne = lest0.minne;
let ks = loadKs();
let ksMelding = '';
let cur = null; // siste beregning: { inp, sec, res, tab, tabRes, auto, valgt, brukt, kontroll, fp, fpGrunnlag }
let builtFor = null;
let heroSec = '';
let liveTimer = 0;
let melding = { modus: '', snap: null }; // korte meldinger om det programmet selv har endret
let snapMinne = null; // tverrsnittet før limtretypen ble byttet: { product, fra, til }
let angre = null; // tilstanden før «Tilbakestill»
let utenLagring = false; // sann mens tilstanden leses inn fra en annen fane

function toInp() {
  return { ...state, kcr: state.kcr === 'auto' ? null : Number(state.kcr) };
}

/**
 * Setter egendefinert tverrsnitt til nærmeste standarddimensjon for valgt limtre.
 * Returnerer { fra, til } når tverrsnittet ble endret, ellers null.
 */
function snapHeight() {
  const hs = sectionHeights(state.product);
  const bs = PRODUCTS[state.product].widths;
  const fra = { b: state.mb, h: state.mh };
  state.mh = hs.reduce((a, h) => (Math.abs(h - state.mh) < Math.abs(a - state.mh) ? h : a), hs[0]);
  if (!bs.includes(state.mb)) state.mb = bs.at(-1);
  return fra.b !== state.mb || fra.h !== state.mh ? { fra, til: { b: state.mb, h: state.mh } } : null;
}

/**
 * Limtretypen er byttet. Høydeseriene er ulike, så egendefinert tverrsnitt flyttes til nærmeste
 * standarddimensjon (stabilt ved bytte frem og tilbake) og brukeren får beskjed. Byttes det
 * tilbake uten at tverrsnittet er rørt, kommer det opprinnelige tverrsnittet tilbake.
 */
function byttLimtre(forrige) {
  const m = snapMinne;
  if (m && m.product === state.product && m.til.b === state.mb && m.til.h === state.mh) {
    state.mb = m.fra.b; state.mh = m.fra.h;
    snapMinne = null;
    return null;
  }
  const e = snapHeight();
  snapMinne = e ? { product: forrige, ...e } : null;
  return e ? { ...e, mindre: e.til.h < e.fra.h || e.til.b < e.fra.b, limtre: PRODUCTS[state.product].label.toLowerCase() } : null;
}

/** Modus er byttet: husk egenlast og limtre for modusen vi forlater, og hent dem for den nye. */
function byttModus(forrige, ny) {
  modusMinne[forrige] = { gk: state.gk, product: state.product };
  const m = modusMinne[ny];
  const deler = [];
  if (!likt(m.gk, state.gk)) deler.push(`egenlasten er satt til ${tall12(m.gk)} kN/m² (var ${tall12(state.gk)})`);
  if (m.product !== state.product) deler.push(`limtre er satt til ${PRODUCTS[m.product].label.toLowerCase()}`);
  const forrigeLimtre = state.product;
  state.gk = m.gk;
  state.product = m.product;
  melding.snap = forrigeLimtre !== state.product ? byttLimtre(forrigeLimtre) : null;
  melding.modus = deler.length
    ? `Byttet til ${MODUS_NAVN[ny]}: ${deler.join(', og ')}. Verdiene for ${MODUS_NAVN[forrige]} er husket og kommer tilbake når du bytter tilbake.`
    : '';
}

/* ------------------------------------------------------------------ */
/* Skjema                                                              */
/* ------------------------------------------------------------------ */
/** Markerer et tallfelt der det som står i feltet, ikke er tatt i bruk. Tom tekst fjerner merket. */
function merkFelt(el, tekst) {
  const felt = el.closest('.field');
  let p = felt?.querySelector('.felt-feil');
  if (!tekst) {
    if (el.hasAttribute('aria-invalid')) { el.removeAttribute('aria-invalid'); el.removeAttribute('aria-errormessage'); }
    p?.remove();
    return;
  }
  if (!p && felt) {
    p = document.createElement('p');
    p.className = 'felt-feil';
    p.id = `${el.dataset.key}-feil`;
    p.setAttribute('role', 'status');
    felt.append(p);
  }
  if (p) { p.textContent = tekst; el.setAttribute('aria-errormessage', p.id); }
  el.setAttribute('aria-invalid', 'true');
}

/**
 * Skriver tilstanden til skjemaet. kilde er feltet brukeren skriver i akkurat nå (input-hendelse);
 * det røres ikke, ellers ville markøren hoppe. Uten kilde skrives alle felt, slik at skjemaet
 * alltid viser verdiene beregningen bruker.
 */
function syncControls(kilde = null) {
  if (builtFor !== state.product) {
    $('mb').innerHTML = PRODUCTS[state.product].widths.map((b) => `<option value="${b}">${b} mm</option>`).join('');
    $('mh').innerHTML = sectionHeights(state.product).map((h) => `<option value="${h}">${h} mm</option>`).join('');
    builtFor = state.product;
  }
  for (const el of document.querySelectorAll('[data-key]')) {
    const v = state[el.dataset.key];
    if (el.type === 'radio') el.checked = String(v) === el.value;
    else if (el.type === 'checkbox') el.checked = !!v;
    else if (el !== kilde) {
      el.value = v;
      if (el.type === 'number') merkFelt(el, '');
    }
    if (el.type === 'range') {
      const min = Number(el.min), max = Number(el.max);
      el.style.setProperty('--p', `${(Math.min(Math.max((v - min) / (max - min), 0), 1) * 100).toFixed(1)}%`);
    }
  }
}

function onInput(e) {
  const el = e.target instanceof Element ? e.target.closest('[data-key]') : null;
  if (!el) return;
  const key = el.dataset.key;
  if (!(key in DEFAULTS)) return;
  const ferdig = e.type === 'change';
  let v;
  if (el.type === 'checkbox') v = el.checked;
  else if (el.type === 'radio') { if (!el.checked) return; v = 'num' in el.dataset ? Number(el.value) : el.value; }
  else if (el.type === 'number' || el.type === 'range') {
    v = parseFloat(String(el.value).replace(',', '.'));
    const min = parseFloat(el.min), max = parseFloat(el.max);
    if (ferdig) {
      // Brukeren er ferdig: bruk nærmeste tillatte verdi, eller behold den gamle når feltet er tomt.
      // Feltet skrives tilbake lenger ned, så det aldri viser noe annet enn det beregningen bruker.
      v = Number.isFinite(v) ? Math.min(Math.max(v, min), max) : state[key];
    } else if (!Number.isFinite(v) || v < min || v > max) {
      // Vent til brukeren er ferdig med å skrive, men si fra at verdien ikke er tatt i bruk.
      if (el.type === 'number') {
        merkFelt(el, Number.isFinite(v)
          ? `Utenfor ${komma(min)}–${komma(max)}. Ikke tatt i bruk: beregningen bruker ${komma(state[key])}.`
          : `Feltet er tomt. Beregningen bruker ${komma(state[key])}.`);
      }
      return;
    } else if (el.type === 'number') merkFelt(el, '');
  } else v = 'num' in el.dataset ? Number(el.value) : el.value;

  // Uendret eller ugyldig verdi: ikke tegn på nytt. Da overlever nodene et museklikk som startet
  // mens feltet hadde fokus, og radio og avkrysning tegnes én gang per klikk (input + change).
  if (!gyldig(key, v) || state[key] === v) {
    if (ferdig) syncControls();
    return;
  }
  const forrige = state[key];
  melding = { modus: '', snap: null };
  angre = null;
  state[key] = v;
  if (key === 'mode') byttModus(forrige, v);
  if (key === 'product') melding.snap = byttLimtre(forrige);
  if (key === 'mb' || key === 'mh') { state.sectionMode = 'manuell'; snapMinne = null; }
  render(ferdig ? null : el);
}

/* ------------------------------------------------------------------ */
/* Tegn alt                                                            */
/* ------------------------------------------------------------------ */
function render(kilde = null) {
  const inp = toInp();
  const isRoof = inp.mode === 'tak';
  const autoLw = loadWidth({ ...inp, lwManual: false });
  if (!state.lwManual) { state.loadWidth = Math.round(autoLw * 100) / 100; inp.loadWidth = state.loadWidth; }
  syncControls(kilde);
  if (!utenLagring) save();

  // --- Skjematekster som følger valgene ---
  for (const el of document.querySelectorAll('[data-mode]')) el.hidden = el.dataset.mode !== inp.mode;
  $('lwField').hidden = !state.lwManual;
  $('BLabel').textContent = isRoof ? 'Takets bredde B' : 'Terrassens bredde B';
  $('gkLabel').textContent = isRoof ? 'Egenlast tak' : 'Egenlast dekke';
  $('gkRef').innerHTML = pRef(isRoof ? 'last-gk-tak' : 'last-gk-terrasse');
  $('gkHelp').textContent = isRoof
    ? 'Per m² horisontalprojeksjon. 1,0 er verdien i Moelvens tabell.'
    : '0,5 er programmets standardverdi.';
  // Formfaktoren har kilde for tak. For terrassegulv er 0,8 programmets antakelse.
  $('muRef').innerHTML = pRef(isRoof ? 'last-mu' : 'last-mu-terrasse');
  $('muHelp').textContent = isRoof
    ? '0,8 gjelder flatt eller svakt hellende tak uten fonn. Øk ved fonn mot høyere vegg eller ras fra tak over.'
    : '0,8 er programmets antakelse for terrassegulv (som flatt tak uten fonn). Øk ved fonn mot vegg eller ras fra tak over.';
  const lwFormel = isRoof ? (inp.overhang > 0.001 ? '(B + a)²/(2B)' : 'B/2') : 'B/2';
  $('lwAuto').textContent = state.lwManual
    ? `automatisk ville gitt ${lwFormel} = ${fmt(autoLw, 2)} m`
    : `ellers automatisk: ${lwFormel} = ${fmt(autoLw, 2)} m`;
  $('modeHint').textContent = isRoof
    ? 'Drager i front som bærer taksperrene over terrasse eller uterom. Sperrene spenner fra husveggen til drageren.'
    : 'Drager i front som bærer bjelkelaget. Bjelkelaget spenner fra husveggen til drageren.';
  $('modeNotice').textContent = melding.modus;
  $('modeNotice').hidden = !melding.modus;
  $('undoReset').hidden = !angre;
  $('supportsHint').textContent = inp.supports === 3
    ? `Midtsøylen står midt på. To like felt på ${fmt(inp.L / 2, 2)} m, og drageren er gjennomgående over midtsøylen.`
    : `Fritt opplagt på to søyler. Spenn ${fmt(inp.L, 2)} m.`;
  $('gradeNote').textContent = GRADE_NOTES[inp.grade] ?? '';
  $('gradeRef').innerHTML = pRef(`mat-${inp.grade.toLowerCase()}`);

  // --- Beregning ---
  const tab = moelvenLookup(inp);
  const auto = autoSelect(inp);
  const tabRes = tab.inRange ? compute(inp, { b: tab.b, h: tab.h }) : null;

  const valgt = state.sectionMode;
  let brukt = valgt;
  if (brukt === 'tabell' && !tab.inRange) brukt = 'beregnet';
  let sec;
  if (brukt === 'tabell') sec = { b: tab.b, h: tab.h };
  else if (brukt === 'manuell') sec = { b: state.mb, h: state.mh };
  else sec = auto.best ? auto.best.section : candidates(inp.product).at(-1);
  const res = brukt === 'tabell' ? tabRes : compute(inp, sec);
  const ktr = kontroll(inp, res, { tab, tabRes, auto, valgtKilde: valgt, bruktKilde: brukt, senket: true });
  const fpGrunnlag = { inp: Object.fromEntries(FP_KEYS.map((k) => [k, inp[k]])), sec: { b: sec.b, h: sec.h }, kilde: brukt };
  const fp = fingeravtrykk({ ...fpGrunnlag, versjon: VERSION });
  cur = { inp, sec, res, tab, tabRes, auto, valgt, brukt, kontroll: ktr, fp, fpGrunnlag };

  // --- Resultat ---
  renderHero();
  renderSources();
  renderChecks();
  $('sketch').innerHTML = drawSketch(inp, sec, res);
  $('sketchCaption').innerHTML = `<p><strong>Figur 1.</strong> Konstruksjonen med drageren som dimensjoneres.</p>${sketchCaption(inp, sec, res)}`;
  $('section').innerHTML = drawSection(sec, inp);
  $('sectionCaption').innerHTML = `<p><strong>Figur 2.</strong> Tverrsnittet i målestokk.</p>${sectionCaption(sec, inp)}`;
  $('diagram').innerHTML = drawSystem(res, inp);
  $('diagramCaption').innerHTML = `<p><strong>Figur 3.</strong> Statisk system med moment, skjærkraft og nedbøyning.</p>${diagramCaption(res, inp)}`;
  attachHover($('diagram'), $('tip'), res, inp);
  renderBasis();
  renderKs();
  renderPrintHead();
}

/** Krevd opplagerlengde for en lastkombinasjon, som tekst (HTML). */
const krevdTekst = (c) => `krever minst ${Math.ceil(c.lReq)} mm opplagerlengde${c.lReqKc90 === 1 ? ', regnet med k<sub>c,90</sub> = 1,0' : ''}`;
/** Rådet når opplegget er for kort. Over 400 mm gjelder ikke k_c,90 = 1,75, og lengre opplegg hjelper lite. */
const oppleggRaad = (c) => (c.lReqOver400
  ? `k<sub>c,90</sub> = 1,75 gjelder ikke for opplagerlengder over ${KC90_MAKS_LENGDE} mm. Bruk bredere drager, flere opplegg eller gjør en særskilt vurdering.`
  : 'Bruk bredere søyle eller stålplate.');

/* ---------- Resultatkortet ---------- */
function renderHero() {
  const { res, inp, brukt, auto } = cur;
  const g = res.gov;
  const worst = res.checks.filter((k) => k.key !== 'C').reduce((a, k) => (k.u > a.u ? k : a));
  const kind = res.ok ? 'ok' : res.okSection ? 'warn' : 'bad';
  const head = {
    ok: 'Består programmets kontroller',
    warn: 'Tverrsnittet består – opplagerlengden er for kort',
    bad: 'Består ikke programmets kontroller',
  }[kind];
  const sd = res.sls.skjaerdef;
  const adv = cur.kontroll.oppsummering.advarsel;
  const text = {
    ok: `Høyeste utnyttelse er ${pct(g.u)} (${g.label.toLowerCase()}). Bøyning, skjær, oppleggstrykk og nedbøyning er kontrollert.`
      + (sd.overskrider ? ` Forbehold: nedbøyningen er regnet uten skjærdeformasjon. Med programmets anslag blir utnyttelsen ca. ${pct(sd.uDef)}.` : '')
      + (adv > 0 ? ` Se ${adv === 1 ? 'advarselen' : `de ${adv} advarslene`} under <a href="#ks">Kvalitetssikring</a>.` : ''),
    warn: `Oppleggstrykket er utnyttet ${pct(res.govC.uC)} og ${krevdTekst(res.govC)}. Valgt er ${inp.supportLength} mm. ${oppleggRaad(res.govC)}`,
    bad: `${worst.label} er utnyttet ${pct(worst.u)}. Velg et større tverrsnitt.`,
  }[kind];

  // Lasten vises for kombinasjonen med høyest utnyttelse, momentet for kombinasjonen med størst
  // moment. De kan være ulike (egenlast alene kan styre på grunn av lav kmod), så begge navngis.
  const c = res.govUls;
  const cM = res.combos.reduce((a, k) => (k.MEd > a.MEd ? k : a), res.combos[0]);
  const momentSted = res.nSup === 3 ? (-cM.Mneg >= cM.Mpos ? 'over midtopplegget' : 'i feltet') : 'i feltmidte';
  const r = res.reactions.design;
  const midtStorst = r.mid != null && r.mid > r.end;
  const s = res.sls;
  const wSub = inp.deflType === 'inst' ? 'inst' : 'fin';
  const kpi = (label, value, unit, sub) => `<div class="kpi"><dt>${label}</dt><dd><b>${value}</b>${unit ? ` <span>${unit}</span>` : ''}<small>${sub}</small></dd></div>`;
  const fra = brukt === 'beregnet' && !auto.best
    ? 'Største standarddimensjon – ingen består'
    : brukt === 'manuell' ? 'Tverrsnitt: egendefinert' : `Tverrsnitt fra: ${KILDE_SMAA[brukt]}`;

  const key = `${res.sec.b}x${res.sec.h}`;
  const pop = key !== heroSec;
  heroSec = key;
  const hero = $('hero');
  hero.dataset.state = kind;
  $('heroBody').innerHTML = `
    <div class="hero-grid">
      <div class="hero-main">
        <p class="eyebrow">Valgt tverrsnitt</p>
        <p class="dim-num${pop ? ' pop' : ''}">${dim(res.sec)} <small>mm</small></p>
        <ul class="meta">
          <li>${esc(inp.grade)}</li>
          <li>${esc(PRODUCTS[inp.product].label)}</li>
          <li>${inp.supports} opplegg, spenn ${fmt(res.span, 2)} m</li>
          <li class="kilde">${fra}</li>
        </ul>
      </div>
      <div class="status ${kind}">
        <span class="ico">${ICON[kind]}</span>
        <div><strong>${head}</strong><span>${text}</span></div>
      </div>
    </div>
    <dl class="kpis">
      ${kpi('Høyeste utnyttelse', pct(g.u), '', esc(g.label))}
      ${kpi('Dimensjonerende last', fmt(c.wd, 2), 'kN/m', `${esc(c.name)}${c === cM ? '' : ' (høyest utnyttelse)'}`)}
      ${kpi('Største moment', fmt(cM.MEd), 'kNm', `${esc(cM.name)}, ${momentSted}`)}
      ${kpi('Største oppleggskraft', fmt(midtStorst ? r.mid : r.end), 'kN', midtStorst ? 'midtopplegg' : 'endeopplegg')}
      ${kpi('Nedbøyning mot krav', `${fmt(s.used.max)} / ${fmt(s.allow)}`, 'mm', `w<sub>${wSub}</sub> mot spenn/${inp.deflLimit}`)}
    </dl>
    <div class="hero-meter">
      <div class="meter-head"><span>Høyeste utnyttelse · ${esc(g.label.toLowerCase())}</span><b>${pct(g.u)}</b></div>
      ${meter(g.u)}
      <div class="meter-scale" aria-hidden="true"><span>0 %</span><span class="m100">100 %</span><span>125 %</span></div>
    </div>`;

  // Skjermlesere får én kort melding når brukeren har stoppet å endre.
  clearTimeout(liveTimer);
  const melding1 = `${res.sec.b} ganger ${res.sec.h} millimeter. ${head}. Høyeste utnyttelse ${pct(g.u)}.`;
  liveTimer = setTimeout(() => { $('heroLive').textContent = melding1; }, 700);
}

/* ---------- Velg tverrsnitt ---------- */
function renderSources() {
  const { inp, tab, tabRes, auto, valgt, brukt, res, sec } = cur;
  const card = $('srcCard');
  const aktiv = document.activeElement;
  let fokus = null;
  if (aktiv && card.contains(aktiv)) {
    if (aktiv.dataset.src) fokus = `.src[data-src="${aktiv.dataset.src}"]`;
    else if (aktiv.classList.contains('chip')) fokus = `.chip[data-b="${Number(aktiv.dataset.b)}"][data-h="${Number(aktiv.dataset.h)}"]`;
  }

  const kort = ({ id, value, desc, kilde, disabled, bad }) => {
    const on = brukt === id;
    const merket = on ? `${ICON.ok}<span>Valgt</span>` : disabled ? '<span>Ikke tilgjengelig</span>' : '<span>Velg</span>';
    return `<div class="src-card">
      <button type="button" class="src${bad ? ' bad' : ''}" data-src="${id}" aria-pressed="${on}"${disabled ? ' aria-disabled="true"' : ''} aria-describedby="src-${id}-kilde">
        <span class="src-t"><span>${KILDENAVN[id]}</span><span class="pick">${merket}</span></span>
        <span class="src-v">${value}</span>
        <span class="src-d">${desc}</span>
      </button>
      <p class="src-kilde" id="src-${id}-kilde">${kilde}</p>
    </div>`;
  };
  // Utnyttelsen på kortene gjelder tverrsnittet: bøyning, skjær og nedbøyning. Oppleggstrykket
  // avhenger av opplagerlengden og står på egen linje når det ikke holder.
  const utn = (r) => {
    let t = r.okSection
      ? `Utnyttelse ${pct(r.sectionUtil)} (bøyning, skjær og nedbøyning)`
      : `<span class="fail">${ICON.bad}Består ikke: ${pct(r.sectionUtil)} (bøyning, skjær og nedbøyning)</span>`;
    if (r.okSection && !r.okBearing) {
      t += `<br><span class="obs">${ICON.warn}Oppleggstrykk ${pct(r.govC.uC)} – ${krevdTekst(r.govC)}</span>`;
    }
    return t;
  };

  const manRes = brukt === 'manuell' ? res : compute(inp, { b: state.mb, h: state.mh });
  let html = '';
  html += tab.inRange
    ? kort({
      id: 'tabell',
      value: `${tab.b} × ${tab.h}`,
      desc: `Tabellverdi for B = ${tab.Bt} m, L = ${tab.Lt} m, ${esc(tab.colLabel)}.<br>${utn(tabRes)}`,
      kilde: `Kilde: Moelvens brosjyre ${pRef(inp.mode === 'tak' ? 'tab-tak' : 'tab-terrasse')}${tab.flagged ? ` Verdien er tolket ${pRef('tab-115x223')}` : ''}`,
      bad: !tabRes.okSection,
    })
    : kort({
      id: 'tabell',
      value: 'Utenfor tabellen',
      desc: esc(tab.reason),
      kilde: `Kilde: Moelvens brosjyre ${pRef('tab-omraade')}`,
      disabled: true,
    });
  if (auto.best) {
    const b = auto.best.section;
    const u = auto.utenSkjaerdef?.section;
    let anslag;
    if (!auto.skjaerdefMedregnet) anslag = ' Ingen standarddimensjon holder nedbøyningskravet med anslått skjærdeformasjon, så anslaget er ikke medregnet her.';
    else if (u && (u.b !== b.b || u.h !== b.h)) anslag = ` Nedbøyningskravet holder også med anslått skjærdeformasjon. Uten anslaget ville ${dim(u)} holdt.`;
    else anslag = ' Nedbøyningskravet holder også med anslått skjærdeformasjon.';
    html += kort({
      id: 'beregnet',
      value: dim(b),
      desc: `Minste standarddimensjon som består bøyning, skjær og nedbøyning, med h/b&nbsp;≤&nbsp;${MAX_SLENDERNESS}.${anslag}<br>${utn(auto.best.result)}`,
      kilde: `Programmets beregning. Oppleggstrykket kontrolleres mot valgt opplagerlengde. Formler og faktorer står under <a href="#kilder">Kilder</a> ${pRef('geo-slankhet', 'bruk-skjaerdef-anslag')}`,
    });
  } else {
    html += kort({
      id: 'beregnet',
      value: brukt === 'beregnet' ? dim(sec) : 'Ingen består',
      desc: 'Ingen standarddimensjon består kontrollene. Største standarddimensjon er vist. Bruk flere opplegg, kortere spenn eller høyere fasthetsklasse.',
      kilde: 'Programmets beregning. Formler og faktorer står under <a href="#kilder">Kilder</a>',
      bad: true,
    });
  }
  html += kort({
    id: 'manuell',
    value: `${state.mb} × ${state.mh}`,
    desc: `Velg bredde og høyde selv.<br>${utn(manRes)}`,
    kilde: `Kontrolleres med programmets beregning. Standarddimensjoner ${pRef('mat-hoyder', 'mat-hoyder-serie')}`,
    bad: !manRes.okSection,
  });
  $('sources').innerHTML = html;
  $('manual').hidden = brukt !== 'manuell';

  // Det valgte kan ikke brukes: si tydelig hva som brukes i stedet.
  let notice = '';
  if (valgt === 'tabell' && brukt !== 'tabell') {
    notice = `<div class="note warn" role="note">${ICON.warn}<div><strong>Moelvens tabell er valgt, men inndata er utenfor tabellen.</strong> ${esc(tab.reason)} ${auto.best ? 'Beregnet minimum brukes i stedet.' : 'Største standarddimensjon er vist i stedet.'}</div></div>`;
  }
  if (brukt === 'beregnet' && !auto.best) {
    notice += `<div class="note bad" role="note">${ICON.bad}<div><strong>Ingen standarddimensjon består kontrollene.</strong> Største standarddimensjon (${dim(sec)} mm) er vist, men den holder ikke.</div></div>`;
  }
  const sn = melding.snap;
  if (sn) {
    const iBruk = brukt === 'manuell';
    notice += `<div class="note ${sn.mindre && iBruk ? 'warn' : 'info'}" role="note">${sn.mindre && iBruk ? ICON.warn : ICON.info}<div><strong>Egendefinert tverrsnitt er endret fra ${dim(sn.fra)} til ${dim(sn.til)} mm.</strong> ${esc(sn.limtre.charAt(0).toUpperCase() + sn.limtre.slice(1))} har andre standarddimensjoner, og nærmeste dimensjon er valgt.${sn.mindre ? ' Tverrsnittet er blitt mindre. Velg et større hvis det ikke var meningen.' : ''}${iBruk ? '' : ' Egendefinert tverrsnitt er ikke i bruk nå.'}</div></div>`;
  }
  $('srcNotice').innerHTML = notice;

  const widths = Object.values(auto.perWidth);
  $('perWidth').innerHTML = widths.length
    ? `<p class="hint">Minste høyde per bredde, med utnyttelse for bøyning, skjær og nedbøyning (oppleggstrykket er ikke med). Trykk for å velge som egendefinert tverrsnitt:</p><div class="chips">${widths.map((w) =>
      `<button type="button" class="chip" data-b="${w.section.b}" data-h="${w.section.h}">${dim(w.section)} · ${pct(w.util)}</button>`).join('')}</div>`
    : '';

  // Tabellmerknader vises alltid når inndata er innenfor tabellen, uansett hvordan tverrsnittet er valgt.
  let notes = '';
  if (tab.inRange) {
    const avvik = tab.notes.filter((n) => n.kind !== 'tolkning');
    const tolkning = tab.notes.filter((n) => n.kind === 'tolkning');
    const iBruk = brukt === 'tabell';
    if (!tabRes.okSection) {
      notes += `<div class="note ${iBruk ? 'bad' : 'warn'}" role="note">${iBruk ? ICON.bad : ICON.warn}<div><strong>Tabellverdien består ikke programmets kontroll.</strong> Med de valgte forutsetningene er utnyttelsen ${pct(tabRes.sectionUtil)}. Sammenlign med «Beregnet minimum», og se avvikene under.</div></div>`;
    }
    if (avvik.length) {
      // Listen dekker både det brosjyren oppgir (K-merket) og det programmet har antatt om tabellen («egen»).
      notes += `<div class="note warn" role="note">${ICON.warn}<div><strong>Avvik fra tabellens forutsetninger</strong> ${pRef('tab-kk', 'tab-klasse')}<ul>${avvik.map((n) => `<li>${esc(n.text)}</li>`).join('')}</ul>${iBruk ? '' : '<p class="small">Tabellverdien er ikke i bruk nå.</p>'}</div></div>`;
    }
    if (tolkning.length) {
      notes += `<div class="note info" role="note">${ICON.info}<div><strong>Tolkning av tabellen</strong> ${pRef('tab-115x223')}<ul>${tolkning.map((n) => `<li>${esc(n.text)}</li>`).join('')}</ul></div></div>`;
    }
    if (!tab.notes.length && tabRes.okSection) {
      notes += `<p class="hint ok-line">${ICON.ok}Inndata avviker ikke fra forutsetningene i Moelvens brosjyre eller fra det programmet antar om tabellen.</p>`;
    }
  }
  $('tableNotes').innerHTML = notes;

  if (fokus) card.querySelector(fokus)?.focus({ preventScroll: true });
}

/* ---------- Kontroller ---------- */
function renderChecks() {
  const { res, inp } = cur;
  const f = res.factors;
  const s = res.sls;
  const wSub = inp.deflType === 'inst' ? 'inst' : 'fin';
  const skjaerTekst = (c) => {
    if (!f.shearReduction) return 'uten reduksjon ved opplegg';
    return c.Vred === 0 ? 'skjærkraften er redusert til null ved opplegg' : 'redusert ved opplegg';
  };
  const rad = {
    M: (c) => ({
      formel: f.kcrit < 1 ? 'σ<sub>m,d</sub> ≤ k<sub>crit</sub>·f<sub>m,d</sub>' : 'σ<sub>m,d</sub> ≤ f<sub>m,d</sub>',
      ekstra: `M<sub>Ed</sub> = ${fmt(c.MEd)} kNm${f.kcrit < 1 ? `, k<sub>crit</sub> = ${fmt(f.kcrit, 2)}` : ''}`,
      a: fmt(c.sigma), b: fmt(f.kcrit * c.fmd), enhet: 'N/mm²', ref: 'kap-boyning',
    }),
    V: (c) => ({
      formel: 'τ<sub>d</sub> ≤ f<sub>v,d</sub>',
      ekstra: `V<sub>Ed</sub> = ${fmt(c.Vred)} kN (${skjaerTekst(c)}), k<sub>cr</sub> = ${fmt(f.kcr, 2)}`,
      a: fmt(c.tau, 2), b: fmt(c.fvd, 2), enhet: 'N/mm²', ref: 'kap-skjaer',
    }),
    C: (c) => ({
      formel: 'σ<sub>c,90,d</sub> ≤ k<sub>c,90</sub>·f<sub>c,90,d</sub>',
      ekstra: `R = ${fmt(Math.max(c.Rend, c.Rmid))} kN. ${krevdTekst(c).replace(/^k/, 'K')}, valgt ${inp.supportLength} mm.${c.lReqOver400 ? ` ${oppleggRaad(c)}` : ''}`,
      a: fmt(c.sigC, 2), b: fmt(f.kc90 * c.fc90d, 2), enhet: 'N/mm²', ref: 'kap-kc90',
    }),
    D: () => ({
      formel: `w<sub>${wSub}</sub> ≤ spenn/${inp.deflLimit}`,
      ekstra: `w<sub>inst</sub> = ${fmt(s.inst.max)} mm, w<sub>fin</sub> = ${fmt(s.fin.max)} mm, spenn ${fmt(res.span, 2)} m`,
      a: fmt(s.used.max), b: fmt(s.allow), enhet: 'mm', ref: wSub === 'inst' ? 'bruk-winst' : 'bruk-wfin',
    }),
  };
  const rows = res.checks.map((k) => {
    const ok = k.u <= 1;
    const r = rad[k.key](k.combo);
    const komb = k.combo
      ? `${esc(k.combo.name)} (ligning ${esc(k.combo.eq)})`
      : `Bruksgrense, karakteristisk kombinasjon${inp.deflType === 'inst' ? '' : ' med kryp'}`;
    return `<tr class="${ok ? 'ok' : 'bad'}">
      <th scope="row"><span class="chk-name">${esc(k.label)}</span>
        <small class="chk-formel">${r.formel} ${pRef(r.ref)}</small>
        <small>${r.ekstra}</small>
        <small>${komb}</small></th>
      <td class="chk-val"><span>${r.a} / ${r.b}</span> <small>${r.enhet}</small></td>
      <td class="chk-util">${meter(k.u)}<b>${pct(k.u)}</b></td>
      <td class="chk-st">${pill(ok ? 'ok' : 'bad', ok ? 'OK' : 'Ikke OK')}</td>
    </tr>`;
  }).join('');
  $('checks').innerHTML = `<table class="util">
    <caption class="sr">Utnyttelse per kontroll</caption>
    <thead><tr><th scope="col">Kontroll</th><th scope="col">Påkjenning / kapasitet</th><th scope="col">Utnyttelse <span class="scale-note">stolpen går til 125 %, streken står på 100 %</span></th><th scope="col">Status</th></tr></thead>
    <tbody>${rows}</tbody></table>`;
}

/* ---------- Beregningsgrunnlag og mellomregning ---------- */
function renderBasis() {
  const { res, inp } = cur;
  const { loads: l, factors: f, mat, sls: s } = res;
  const kv = (rows) => `<dl class="kv">${rows.map(([a, b, ref]) => `<div><dt>${a}${ref ? ` ${merke(ref)}` : ''}</dt><dd>${b}</dd></div>`).join('')}</dl>`;
  const isRoof = inp.mode === 'tak';
  const lwTekst = inp.lwManual ? 'egendefinert' : (isRoof && inp.overhang > 0.001 ? '(B + a)²/(2B)' : 'B/2');
  const kk3 = inp.serviceClass === 3;
  // Kildemerket gjelder standardverdien i registeret. Har brukeren endret verdien, vises «brukervalgt».
  const gkStd = likt(inp.gk, MODE_DEFAULTS[inp.mode].gk);
  const qkStd = likt(inp.qk, DEFAULTS.qk);
  const muStd = likt(inp.mu, DEFAULTS.mu);
  const loadRows = [
    [`Lastbredde på drager (${lwTekst})`, `${fmt(l.bw, 2)} m`, inp.lwManual ? BRUKER : (isRoof ? 'geo-lastbredde-tak' : 'geo-lastbredde-terrasse')],
    ['Egenvekt drager', `${fmt(l.sw, 2)} kN/m`, 'last-egenvekt'],
    ['Egenlast g (inkl. drager)', `${fmt(l.g, 2)} kN/m`, gkStd ? (isRoof ? 'last-gk-tak' : 'last-gk-terrasse') : BRUKER],
    ...(isRoof ? [] : [['Nyttelast q', `${fmt(l.q, 2)} kN/m`, qkStd ? 'last-qk' : BRUKER]]),
    [`Snølast s (μ·s<sub>k</sub> = ${fmt(inp.mu * inp.sk, 2)} kN/m² × lastbredde)`, `${fmt(l.s, 2)} kN/m`,
      [muStd ? (isRoof ? 'last-mu' : 'last-mu-terrasse') : BRUKER, 'last-sk']],
  ];
  const kc90Merknad = f.kc90 === 1 && !f.l1Ok ? ' (1,0 fordi fri avstand mellom oppleggene er under 2h)' : '';
  const facRows = [
    ['Fasthetsklasse', esc(inp.grade), `mat-${inp.grade.toLowerCase()}`],
    ['f<sub>m,k</sub> / f<sub>v,k</sub> / f<sub>c,90,k</sub>', `${fmt(mat.fmk, 0)} / ${fmt(mat.fvk)} / ${fmt(mat.fc90k)} N/mm²`],
    ['E<sub>0,mean</sub> / E<sub>0,05</sub>', `${fmt(mat.E0mean, 0)} / ${fmt(mat.E005, 0)} N/mm²`],
    ['Materialfaktor γ<sub>M</sub>', fmt(GAMMA_M, 2), 'kap-gammaM'],
    ['K<sub>FI</sub> (bare på nyttelast og snø)', fmt(f.KFI), 'komb-kfi'],
    ['ψ<sub>0</sub> nyttelast / snø', `${fmt(PSI.nyttelast[0])} / ${fmt(PSI.sno[0])}`, 'komb-psi-q'],
    ['k<sub>mod</sub> permanent / halvår / korttid', `${fmt(f.kmodTable.permanent, 2)} / ${fmt(f.kmodTable.medium, 2)} / ${fmt(f.kmodTable.short, 2)}`, kk3 ? 'kap-kmod-3' : 'kap-kmod-12'],
    ['k<sub>def</sub>', fmt(f.kdef), 'bruk-kdef'],
    ['Høydefaktor k<sub>h</sub>', fmt(f.kh, 3), 'kap-kh'],
    [`Sprekkfaktor k<sub>cr</sub>${inp.kcr == null ? '' : ' (egendefinert)'}`, fmt(f.kcr, 2), inp.kcr == null ? (kk3 ? 'kap-kcr-kk3' : 'kap-kcr-na') : BRUKER],
    [`Vippefaktor k<sub>crit</sub>${inp.braced ? ' (sideveis avstivet)' : ''}`, fmt(f.kcrit, 2),
      inp.braced ? 'kap-avstivet' : ['kap-kcrit', res.nSup === 3 ? 'kap-lef-3' : 'kap-lef-2']],
    [`k<sub>c,90</sub>${kc90Merknad}`, fmt(f.kc90, 2), 'kap-kc90'],
    ['Egenvekt limtre', `${fmt(DENSITY)} kN/m³`, 'last-egenvekt'],
    ['Motstandsmoment W', `${fmt(res.W / 1e3, 0)} · 10³ mm³`],
    ['Treghetsmoment I', `${fmt(res.I / 1e6, 1)} · 10⁶ mm⁴`],
  ];
  const slsRows = [
    ['Momentan nedbøyning w<sub>inst</sub>', `${fmt(s.inst.max)} mm`, 'bruk-winst'],
    ['Sluttnedbøyning w<sub>fin</sub>', `${fmt(s.fin.max)} mm`, 'bruk-wfin'],
    [`Krav spenn/${inp.deflLimit} (spenn ${fmt(res.span, 2)} m)`, `${fmt(s.allow)} mm`, 'bruk-krav'],
    ['Kontrolleres mot', inp.deflType === 'inst' ? 'momentan nedbøyning' : 'sluttnedbøyning'],
    ['Anslått utnyttelse med skjærdeformasjon (ikke med i kontrollen)', pct(s.skjaerdef.uDef), 'bruk-skjaerdef-anslag'],
  ];
  const rows = res.combos.map((c) => {
    const gov = c === res.govUls;
    return `<tr${gov ? ' class="gov"' : ''}><th scope="row">${esc(c.name)}${gov ? ' <span class="gov-mark">vist i figur 3</span>' : ''}</th><td>${esc(c.eq)}</td><td>${esc(DURATION_LABEL[c.dur])}</td><td>${fmt(c.kmod, 2)}</td>
      <td>${fmt(c.wd, 2)}</td><td>${fmt(c.MEd)}</td><td>${fmt(c.Vred)}</td><td>${pct(c.uM)}</td><td>${pct(c.uV)}</td><td>${pct(c.uC)}</td></tr>`;
  }).join('');
  $('basis').innerHTML = `
    <div><h3>Laster (karakteristiske linjelaster)</h3>${kv(loadRows)}</div>
    <div><h3>Materiale og faktorer</h3>${kv(facRows)}</div>
    <div><h3>Nedbøyning (bruksgrense)</h3>${kv(slsRows)}</div>
    <div><h3>Lastkombinasjoner i bruddgrense ${pRef('komb-610a', 'komb-610b')}</h3>
      <div class="tbl-wrap"><table class="num-tbl">
        <caption class="sr">Lastkombinasjoner i bruddgrense med last, snittkrefter og utnyttelse</caption>
        <thead><tr><th scope="col">Kombinasjon</th><th scope="col">Ligning</th><th scope="col">Lastvarighet</th><th scope="col">k<sub>mod</sub></th><th scope="col">q<sub>Ed</sub> (kN/m)</th><th scope="col">M<sub>Ed</sub> (kNm)</th><th scope="col">V<sub>Ed</sub> (kN)</th><th scope="col">Bøyning</th><th scope="col">Skjær</th><th scope="col">Oppleggstrykk</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <p class="hint">V<sub>Ed</sub> er ${f.shearReduction ? 'redusert ved opplegg' : 'ikke redusert ved opplegg'}. Ved 3 opplegg er også nyttelast i bare ett felt kontrollert. Snø regnes på hele drageren. ${pRef('komb-sett')}</p></div>
    <div><h3>Forutsetninger og avgrensninger</h3>
      <p class="hint">Drageren regnes som fritt opplagt (2 opplegg) eller gjennomgående over to like felt (3 opplegg), med jevnt fordelt last ${pRef('geo-avgrensning')}.
      ${f.shearReduction
    ? `Last nærmere oppleggskanten enn dragerhøyden h er holdt utenfor skjærkraften ${pRef('kap-skjaerred', 'kap-skjaerred-standard')}.`
    : 'Skjærkraften er ikke redusert ved opplegg.'}
      Skjærdeformasjon er ikke med i nedbøyningen ${pRef('bruk-skjaerdef')}. Nyttelast er regnet som halvårslast og snø som korttidslast ${pRef('komb-varighet-q')}.
      K<sub>FI</sub> ganges bare med nyttelast og snø, ikke med egenlasten ${pRef('komb-kfi-laster')}.</p>
      <p class="hint">Standardene er ikke lest. Kilde og status for hver verdi står under <a href="#kilder">Kilder</a>.</p></div>`;
}

/* ------------------------------------------------------------------ */
/* Kilder (bygges én gang)                                             */
/* ------------------------------------------------------------------ */
function vert(lenke) {
  try { return new URL(lenke).hostname.replace(/^www\./, ''); } catch { return ''; }
}
/** Kort statustekst til gruppeoverskriftene, f.eks. «3 lest i kilden». */
function statusKort(status, n) {
  const tekst = {
    lest: 'lest i kilden',
    'sekundær': 'mot sekundærkilde',
    antakelse: n === 1 ? 'antakelse' : 'antakelser',
    ubekreftet: 'ikke kontrollert',
  }[status] ?? status;
  return `${n} ${tekst}`;
}

let aktivtFilter = '';

function initKilder() {
  const t = statusTelling();
  const sum = PARAMETRE.length;
  $('kildeTelling').innerHTML = `<p>Av ${sum} verdier og regler i programmet:</p><ul>${
    Object.keys(STATUS_TEKST).map((k) => `<li>${pill(KILDE_PILL[k], STATUS_TEKST[k])} <b>${t[k] ?? 0}</b></li>`).join('')}</ul>`;

  // --- Kilderegister: én linje per kilde, resten foldes ut ---
  const lestAntall = (v) => KILDER.filter((k) => (k.lest in LEST ? k.lest : 'ikke lest') === v).length;
  $('kildeAntall').textContent = `${KILDER.length} kilder: ${lestAntall('lest')} lest helt eller delvis, ${lestAntall('sammendrag')} bare som sammendrag, ${lestAntall('ikke lest')} ikke lest`;
  $('kildeListe').innerHTML = KILDER.map((k) => {
    const lest = lestInfo(k);
    const trygg = typeof k.lenke === 'string' && k.lenke.startsWith('https://');
    return `<li><details class="kilde" id="${esc(k.id)}">
      <summary>
        <span class="knr">${esc(k.id)}</span>
        <span class="type">${esc(KILDETYPE_TEKST[k.type] ?? k.type)}</span>
        <span class="kilde-t">${esc(k.tittel)}</span>
        <span class="kilde-u">${esc(k.utgave)}</span>
        ${pill(lest.kind, lest.tekst)}
      </summary>
      <div class="kilde-mer">
        <dl>
          <div><dt>Utgiver og utgave</dt><dd>${esc(k.utgiver)} · ${esc(k.utgave)}</dd></div>
          <div><dt>Brukes til</dt><dd>${esc(k.bruktTil)}</dd></div>
          ${k.merknad ? `<div><dt>Merknad</dt><dd>${esc(k.merknad)}</dd></div>` : ''}
        </dl>
        ${trygg ? `<p class="kilde-l"><a href="${esc(k.lenke)}" target="_blank" rel="noopener noreferrer">Åpne kilden<span class="host"> (${esc(vert(k.lenke))})</span></a></p>` : ''}
      </div>
    </details></li>`;
  }).join('');

  // --- Verdier og hvor de kommer fra: én sammenleggbar seksjon per gruppe ---
  $('parAntall').textContent = `${sum} verdier i ${new Set(PARAMETRE.map((p) => p.gruppe)).size} grupper`;
  const grupper = [...GRUPPER, ...new Set(PARAMETRE.map((p) => p.gruppe).filter((g) => !GRUPPER.includes(g)))];
  $('parGrupper').innerHTML = grupper.map((g) => {
    const rader = PARAMETRE.filter((p) => p.gruppe === g);
    if (!rader.length) return '';
    const tell = {};
    for (const p of rader) tell[p.status] = (tell[p.status] ?? 0) + 1;
    const piller = Object.keys(STATUS_TEKST).filter((k) => tell[k])
      .map((k) => pill(KILDE_PILL[k], statusKort(k, tell[k]), 'mini')).join('');
    return `<details class="fold par-grp">
      <summary><h4>${esc(g)}</h4><span class="count par-n" data-alle="${rader.length}">${rader.length} verdier</span><span class="par-tell">${piller}</span></summary>
      <div class="tbl-wrap"><table class="par">
        <caption class="sr">${esc(g)}: verdier og regler med kilde, punkt og status</caption>
        <thead><tr><th scope="col">Parameter</th><th scope="col">Verdi</th><th scope="col">Kilde og punkt</th><th scope="col">Status</th><th scope="col">Merknad</th></tr></thead>
        <tbody>${rader.map((p) => {
    const kilde = p.kilde ? `${kRef(p.kilde)}${p.punkt ? ` <span>${esc(p.punkt)}</span>` : ''}` : `<span class="egen">Programmets eget valg</span>${p.punkt ? ` <span>${esc(p.punkt)}</span>` : ''}`;
    const mot = p.kontrollertMot.length ? `<small>Kontrollert mot ${p.kontrollertMot.map(kRef).join(' ')}</small>` : '';
    return `<tr id="p-${esc(p.id)}" data-status="${esc(p.status)}">
          <th scope="row">${rich(p.navn)}</th>
          <td data-label="Verdi">${rich(p.verdi)}</td>
          <td class="par-k" data-label="Kilde og punkt">${kilde}${mot}</td>
          <td class="par-s">${pill(KILDE_PILL[p.status] ?? 'info', STATUS_TEKST[p.status] ?? p.status)}${p.kunAnslag === true ? '<small class="anslag">Brukes bare i orienterende anslag</small>' : ''}</td>
          <td class="par-m" data-label="Merknad">${rich(p.merknad)}</td>
        </tr>`;
  }).join('')}</tbody>
      </table></div>
    </details>`;
  }).join('');

  $('parFilter').innerHTML = `<span class="filter-l">Vis:</span><button type="button" class="chip" data-filter="" aria-pressed="true">Alle (${sum})</button>${
    Object.keys(STATUS_TEKST).map((k) => `<button type="button" class="chip" data-filter="${esc(k)}" aria-pressed="false">${esc(STATUS_TEKST[k])} (${t[k] ?? 0})</button>`).join('')
  }<span class="filter-alle"><button type="button" class="link" id="parAapne">Åpne alle grupper</button><button type="button" class="link" id="parLukk">Lukk alle</button></span>`;

  for (const el of document.querySelectorAll('[data-ref]')) el.innerHTML = pRef(el.dataset.ref);
}

/**
 * Viser bare verdier med valgt status (tom tekst viser alle). Grupper med treff åpnes, grupper
 * uten treff skjules. Grupper filteret selv åpnet, lukkes igjen når filteret fjernes.
 */
function settFilter(status) {
  aktivtFilter = status;
  for (const b of $('parFilter').querySelectorAll('[data-filter]')) b.setAttribute('aria-pressed', String(b.dataset.filter === status));
  for (const d of $('parGrupper').querySelectorAll('.par-grp')) {
    let synlige = 0;
    let alle = 0;
    for (const tr of d.querySelectorAll('tr[data-status]')) {
      alle += 1;
      tr.hidden = !!status && tr.dataset.status !== status;
      if (!tr.hidden) synlige += 1;
    }
    d.hidden = synlige === 0;
    d.querySelector('.par-n').textContent = status ? `${synlige} av ${alle} verdier` : `${alle} verdier`;
    if (status && synlige > 0) {
      if (!d.open) { d.open = true; d.dataset.auto = '1'; }
    } else if (d.dataset.auto) {
      d.open = false;
      delete d.dataset.auto;
    }
  }
}

/** Åpner sammenlagte deler og fjerner filteret når en lenke peker på noe som er skjult. */
function visMaal() {
  let id;
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; } // ugyldig prosentkoding
  if (!id) return;
  const el = document.getElementById(id);
  if (!el) return;
  let skjult = false;
  if (el.hidden || el.closest('[hidden]')) { settFilter(''); skjult = true; }
  for (let d = el.closest('details'); d; d = d.parentElement?.closest('details')) {
    if (!d.open) { d.open = true; delete d.dataset.auto; skjult = true; }
  }
  if (skjult) el.scrollIntoView();
}

/* ------------------------------------------------------------------ */
/* Kvalitetssikring                                                    */
/* ------------------------------------------------------------------ */
const HAND_DES = { m: 3, 'kN/m': 2, kNm: 2, 'N/mm²': 2, '%': 1, kN: 2, mm: 1 };

function initKs() {
  $('ksGrunnlag').innerHTML = `${esc(KS_GRUNNLAG)} ${KS_GRUNNLAG_KILDER.map(kRef).join('')}`;
  $('ksHandHint').textContent = `Hver størrelse er regnet på nytt med lukkede håndformler, uavhengig av programmets numeriske statikk. Avvik over ${TOLERANSE_TEKST.standard} % gir feil (${TOLERANSE_TEKST.nedboyning3} % for nedbøyning ved 3 opplegg). Kontrollregningen bruker de samme faktorene og materialverdiene som programmet, så feil i grunnlagsdataene oppdages ikke her.`;

  const grupper = [...new Set(MANUELL_SJEKKLISTE.map((p) => p.gruppe))];
  $('ksSjekk').innerHTML = grupper.map((g) => `<fieldset class="sjekk-grp"><legend>${esc(g)}</legend>${
    MANUELL_SJEKKLISTE.filter((p) => p.gruppe === g).map((p) =>
      `<label class="check"><input type="checkbox" data-sjekk="${esc(p.id)}"><span><b class="ks-id">${esc(p.id)}</b> ${esc(p.tekst)}</span></label>`).join('')}</fieldset>`).join('');
  syncKsFelt();
}

function syncKsFelt() {
  for (const el of document.querySelectorAll('[data-sjekk]')) el.checked = ks.sjekk[el.dataset.sjekk] === true;
  for (const el of document.querySelectorAll('[data-ks]')) el.value = ks.felt[el.dataset.ks] ?? '';
}

const antallSjekket = () => MANUELL_SJEKKLISTE.filter((p) => ks.sjekk[p.id] === true).length;
/** Avtrykk av KS-feltene og de avkryssede punktene. Lagres ved signering som konsistenskontroll. */
const ksAvtrykk = () => fingeravtrykk({
  felt: ks.felt,
  sjekk: MANUELL_SJEKKLISTE.filter((p) => ks.sjekk[p.id] === true).map((p) => p.id),
});

/**
 * Signeringens tilstand:
 *   nei      – ikke signert
 *   gyldig   – signert, og inndata, tverrsnitt, versjon, felt og sjekkliste er som ved signering
 *   inndata  – inndata eller tverrsnitt er endret etter signering
 *   versjon  – bare programversjonen er endret etter signering
 *   felt     – navn, datoer, merknader eller sjekkliste er endret etter signering
 */
function signTilstand() {
  const s = ks.signert;
  if (!s || !cur) return 'nei';
  if (s.fp !== cur.fp) {
    return s.versjon !== VERSION && fingeravtrykk({ ...cur.fpGrunnlag, versjon: s.versjon }) === s.fp ? 'versjon' : 'inndata';
  }
  return s.ksFp && s.ksFp !== ksAvtrykk() ? 'felt' : 'gyldig';
}

function dato(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(iso ?? '');
}
function tidspunkt(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso ?? '');
  try { return d.toLocaleString('nb-NO', { dateStyle: 'short', timeStyle: 'short' }); } catch { return d.toISOString(); }
}

/** Ett punkt i den automatiske kontrollen. OK vises på én linje; resten viser forklaringen. */
function ksRad(p, medGruppe = false) {
  const [kind, tekst] = AUTO_PILL[p.status] ?? AUTO_PILL.info;
  const detaljer = p.detalj?.length ? `<ul class="ks-det">${p.detalj.map((d) => `<li>${subs(d)}</li>`).join('')}</ul>` : '';
  const hode = `${pill(kind, tekst)}<strong>${subs(p.tittel)}</strong><span class="ks-id">${esc(p.id)}${medGruppe ? ` · ${esc(p.gruppe)}` : ''}</span>`;
  if (p.status === 'ok') {
    return `<li class="ks-row ok"><details class="ks-ok" data-rad="${esc(p.id)}:ok">
      <summary><span class="ks-head">${hode}</span><span class="ks-kort">${subs(p.tekst)}</span></summary>
      <p>${subs(p.tekst)}</p>${detaljer}
    </details></li>`;
  }
  // Feil og advarsler viser detaljene med en gang. Punkter til orientering har dem sammenfoldet.
  const mer = detaljer
    ? `<details class="ks-mer" data-rad="${esc(p.id)}:${kind}"${p.status === 'info' ? '' : ' open'}><summary>Detaljer (${p.detalj.length})</summary>${detaljer}</details>`
    : '';
  return `<li class="ks-row ${kind}"><div class="ks-head">${hode}</div><p>${subs(p.tekst)}</p>${mer}</li>`;
}

function renderKs() {
  const { res, inp, kontroll: k } = cur;

  // 1 Automatisk kontroll. Feil og advarsler står først, resten gruppert og kompakt.
  const auto = $('ksAuto');
  const aapne = new Map(); // det brukeren har åpnet eller lukket, skal overleve ny opptegning
  for (const d of auto.querySelectorAll('details[data-rad]')) aapne.set(d.dataset.rad, d.open);
  const obs = [...k.auto.filter((p) => p.status === 'feil'), ...k.auto.filter((p) => p.status === 'advarsel')];
  const grupper = [];
  for (const p of k.auto) {
    if (obs.includes(p)) continue;
    let g = grupper.find((x) => x.navn === p.gruppe);
    if (!g) { g = { navn: p.gruppe, punkter: [] }; grupper.push(g); }
    g.punkter.push(p);
  }
  const antall = (g) => {
    const ok = g.punkter.filter((p) => p.status === 'ok').length;
    const info = g.punkter.length - ok;
    return [ok ? `${ok} OK` : '', info ? `${info} til orientering` : ''].filter(Boolean).join(', ');
  };
  auto.innerHTML = (obs.length
    ? `<section class="ks-grp ks-obs"><h4>Krever oppmerksomhet <span class="count">${obs.length}</span></h4><ul class="ks-list">${obs.map((p) => ksRad(p, true)).join('')}</ul></section>`
    : `<p class="hint ok-line">${ICON.ok}Ingen feil eller advarsler i den automatiske kontrollen.</p>`)
    + grupper.map((g) => `<section class="ks-grp"><h4>${esc(g.navn)} <span class="count">${antall(g)}</span></h4><ul class="ks-list">${
      g.punkter.map((p) => ksRad(p)).join('')}</ul></section>`).join('');
  for (const d of auto.querySelectorAll('details[data-rad]')) if (aapne.has(d.dataset.rad)) d.open = aapne.get(d.dataset.rad);

  // 2 Kontrollregning med håndformler
  const tallH = (v, enhet) => (Number.isFinite(v) ? fmt(v, HAND_DES[enhet] ?? 2) : '–');
  $('ksHand').innerHTML = `<div class="tbl-wrap"><table class="hand">
    <caption class="sr">Kontrollregning med håndformler sammenlignet med programmet</caption>
    <thead><tr><th scope="col">Størrelse</th><th scope="col">Program</th><th scope="col">Håndformel</th><th scope="col">Avvik</th></tr></thead>
    <tbody>${k.hand.map((h) => `<tr class="${h.ok ? 'ok' : 'bad'}">
      <th scope="row">${subs(h.navn)} <span class="enhet">[${esc(h.enhet)}]</span><small class="formel">${subs(h.formel)}</small></th>
      <td data-label="Program">${tallH(h.program, h.enhet)}</td>
      <td data-label="Håndformel">${tallH(h.hand, h.enhet)}</td>
      <td class="avvik" data-label="Avvik"><span>${Number.isFinite(h.avvikPst) ? `${fmt(Math.abs(h.avvikPst) < 0.005 ? 0 : h.avvikPst, 2)} %` : '–'}</span> ${pill(h.ok ? 'ok' : 'bad', h.ok ? 'OK' : 'Avvik')}</td>
    </tr>`).join('')}</tbody></table></div>`;

  // 3 Oppleggskrefter til søyle og fundament
  const r = res.reactions;
  const kn = (v) => (v == null ? '–' : `${fmt(v, 2)} kN`);
  const reakRad = (navn, key) => `<tr><th scope="row">${navn}</th><td><b>${kn(r.design[key])}</b></td><td>${kn(r.char.g[key])}</td><td>${kn(r.char.q[key])}</td><td>${kn(r.char.s[key])}</td></tr>`;
  // «Løft» følger tallet som vises: −0,001 kN vises som 0,00 og er ikke løft.
  const loft = negativAvrundet(res.uplift.RendMin, 2);
  const c = res.govC;
  $('ksReak').innerHTML = `<div class="tbl-wrap"><table class="num-tbl reak">
    <caption class="sr">Oppleggskrefter</caption>
    <thead><tr><th scope="col">Opplegg</th><th scope="col">Dimensjonerende</th><th scope="col">Karakteristisk egenlast</th><th scope="col">Karakteristisk nyttelast</th><th scope="col">Karakteristisk snø</th></tr></thead>
    <tbody>${reakRad('Endeopplegg', 'end')}${res.nSup === 3 ? reakRad('Midtopplegg', 'mid') : ''}</tbody></table></div>
    <div class="note ${loft ? 'warn' : 'info'}" role="note">${loft ? ICON.warn : ICON.info}<div><strong>Minste endeoppleggskraft: ${fmt(res.uplift.RendMin, 2)} kN ${loft ? '(løft)' : '(trykk)'}</strong> ${pRef('komb-loft')}<br>${esc(res.uplift.note)}</div></div>
    <p class="hint">Dimensjonerende verdier er største verdi over alle lastkombinasjonene, med lastfaktorer og K<sub>FI</sub>. Karakteristiske verdier er uten lastfaktorer.${res.nSup === 3 ? ' Ved 3 opplegg står nyttelasten i ett felt for største endeopplegg og i begge felt for største midtopplegg.' : ''} Oppleggstrykket ${krevdTekst(c)}; valgt er ${inp.supportLength} mm.${c.lReqOver400 ? ` ${oppleggRaad(c)}` : ''} Søyler, fundamenter og innfesting kontrolleres ikke av programmet.</p>`;

  $('kontrollKrav').textContent = inp.reliabilityClass === 2 ? 'påkrevd i pålitelighetsklasse 2' : 'valgfritt i pålitelighetsklasse 1';
  $('ksKontrollert').required = inp.reliabilityClass === 2;
  renderSign();
}

/** Det som hindrer signering akkurat nå. */
function signHinder() {
  const h = [];
  const o = cur.kontroll.oppsummering;
  if (o.feil > 0) h.push(`Den automatiske kontrollen har ${o.feil} feil. Feil må rettes før signering.`);
  const f = ks.felt;
  const utfort = f.utfort.trim();
  const kontrollert = f.kontrollert.trim();
  if (!utfort) h.push('«Utført av» mangler.');
  if (!f.utfortDato) h.push('Dato for «Utført av» mangler.');
  if (cur.inp.reliabilityClass === 2 && !kontrollert) h.push('«Kontrollert av» er påkrevd i pålitelighetsklasse 2.');
  if (kontrollert && !f.kontrollertDato) h.push('Dato for «Kontrollert av» mangler.');
  if (kontrollert && utfort && kontrollert.toLocaleLowerCase('nb') === utfort.toLocaleLowerCase('nb')) {
    h.push('«Kontrollert av» skal være en annen person enn «Utført av».');
  }
  // Datoene er ISO-tekst (åååå-mm-dd) og kan sammenlignes direkte. Samme dag er tillatt.
  if (kontrollert && f.kontrollertDato && f.utfortDato && f.kontrollertDato < f.utfortDato) {
    h.push('«Dato kontrollert» er før «Dato utført». Kontrollen kan ikke være gjort før beregningen.');
  }
  return h;
}

/** Oppsummering, signeringsstatus og låsing av felt. Kalles også når bare KS-feltene endres. */
function renderSign() {
  const { kontroll: k, fp, sec, brukt } = cur;
  const o = k.oppsummering;
  const n = MANUELL_SJEKKLISTE.length;
  const x = antallSjekket();
  const s = ks.signert;
  const tilstand = signTilstand();
  const gyldigSign = tilstand === 'gyldig';
  const ugyldigSign = !!s && !gyldigSign;

  $('sjekkTeller').textContent = `${x} av ${n}`;

  // Oppsummering øverst i kortet
  const samlet = o.feil > 0
    ? ['bad', 'Feil', 'Den automatiske kontrollen har funnet feil. De må rettes før beregningen kan signeres.']
    : o.advarsel > 0
      ? ['warn', 'Advarsler', 'Ingen feil. Advarslene skal vurderes og kommenteres under «Merknader og avvik» av den som signerer.']
      : ['ok', 'Ingen feil eller advarsler', 'Den automatiske kontrollen har ingen feil eller advarsler.'];
  const avvikMaks = Math.max(0, ...k.hand.map((h) => (Number.isFinite(h.avvikPst) ? Math.abs(h.avvikPst) : 0)));
  const handFeil = k.hand.filter((h) => !h.ok).length;
  const signTekst = gyldigSign
    ? pill('ok', 'Signert')
    : ugyldigSign ? pill('bad', 'Signeringen er ugyldig') : pill('info', 'Ikke signert');
  const tile = (kind, antall, tekst) => `<li class="tile ${kind}">${ICON[kind]}<b>${antall}</b><span>${tekst}</span></li>`;
  $('ksSum').innerHTML = `
    <div class="ks-sum ${samlet[0]}">
      <div class="ks-sum-head">${pill(samlet[0], samlet[1])}<p>${samlet[2]}</p></div>
      <ul class="tiles">
        ${tile('bad', o.feil, 'feil')}
        ${tile('warn', o.advarsel, o.advarsel === 1 ? 'advarsel' : 'advarsler')}
        ${tile('info', o.info, 'til orientering')}
        ${tile('ok', o.ok, 'OK')}
      </ul>
      <ul class="ks-facts">
        <li>Kontrollregning: ${k.hand.length} størrelser, største avvik ${fmt(avvikMaks, 2)} %${handFeil ? `, ${handFeil} over grensen` : ''}</li>
        <li>Manuell sjekkliste: ${x} av ${n} punkter</li>
        <li>Signering: ${signTekst}</li>
        <li>Fingeravtrykk nå: <code>${esc(fp)}</code> (${dim(sec)} mm, ${KILDE_SMAA[brukt]}, versjon ${esc(VERSION)})</li>
      </ul>
    </div>`;

  // Signeringsstatus
  const f = ks.felt;
  let status = '';
  if (ksMelding) status += `<div class="note warn" role="alert">${ICON.warn}<div>${esc(ksMelding)}</div></div>`;
  if (tilstand === 'inndata') {
    status += `<div class="note bad" role="alert">${ICON.bad}<div><strong>Inndata eller tverrsnitt er endret etter signering – kvalitetssikringen må gjøres på nytt.</strong>
      <p>Signert fingeravtrykk <code>${esc(s.fp)}</code> (${esc(String(s.tverrsnitt).replace('x', ' × '))}, versjon ${esc(s.versjon)}, ${esc(tidspunkt(s.tid))}). Beregningen har nå fingeravtrykk <code>${esc(fp)}</code>. Fjern signeringen, gå gjennom kontrollen og signer på nytt.</p></div></div>`;
  } else if (tilstand === 'versjon') {
    status += `<div class="note bad" role="alert">${ICON.bad}<div><strong>Programmet er oppdatert etter signering (fra versjon ${esc(s.versjon)} til ${esc(VERSION)}). Inndata og tverrsnitt er uendret.</strong>
      <p>Beregningen kan ha endret seg med den nye versjonen. Fjern signeringen, gå gjennom kontrollen og signer på nytt. Signert ${esc(tidspunkt(s.tid))} med fingeravtrykk <code>${esc(s.fp)}</code>.</p></div></div>`;
  } else if (tilstand === 'felt') {
    status += `<div class="note bad" role="alert">${ICON.bad}<div><strong>Navn, datoer, merknader eller sjekkliste stemmer ikke med det som ble signert ${esc(tidspunkt(s.tid))}.</strong>
      <p>Feltene kan være endret i en annen fane eller i nettleserens lagring. Fjern signeringen, kontroller feltene og signer på nytt. Dette er en enkel konsistenskontroll av det som er lagret i nettleseren, ikke en sikring mot endring.</p></div></div>`;
  } else if (gyldigSign) {
    status += `<div class="note ok" role="status">${ICON.ok}<div><strong>Signert ${esc(tidspunkt(s.tid))}.</strong>
      <p>Utført av ${esc(f.utfort)} (${esc(dato(f.utfortDato))})${f.kontrollert.trim() ? `. Kontrollert av ${esc(f.kontrollert)} (${esc(dato(f.kontrollertDato))})` : '. Ikke kontrollert av en annen person'}.</p>
      <p>Fingeravtrykk <code>${esc(s.fp)}</code> · programversjon ${esc(s.versjon)} · tverrsnitt ${esc(String(s.tverrsnitt).replace('x', ' × '))} (${KILDE_SMAA[s.kilde]}) · sjekkliste ${s.sjekket} av ${s.sjekkTotalt}${s.sjekket < s.sjekkTotalt ? ' (ikke fullført)' : ''} · ${s.advarsler} ${s.advarsler === 1 ? 'advarsel' : 'advarsler'} i automatisk kontroll.</p></div></div>`;
  }
  $('signStatus').innerHTML = status;

  const hinder = s ? [] : signHinder();
  const obs = [];
  if (!s) {
    if (x < n) obs.push(`Sjekklisten er ikke fullført (${x} av ${n}). Det kan signeres likevel; antallet lagres sammen med signeringen og står på utskriften.`);
    if (o.advarsel > 0) obs.push(`${o.advarsel} ${o.advarsel === 1 ? 'advarsel' : 'advarsler'} skal kommenteres under «Merknader og avvik». Programmet kontrollerer ikke at det er gjort.`);
  }
  $('signHinder').innerHTML = hinder.map((t) => `<li class="stopp">${ICON.bad}<span>${esc(t)}</span></li>`).join('')
    + obs.map((t) => `<li class="obs">${ICON.warn}<span>${esc(t)}</span></li>`).join('');
  $('signHinder').hidden = hinder.length + obs.length === 0;

  $('sign').disabled = !!s || hinder.length > 0;
  $('sign').textContent = gyldigSign ? 'Signert' : 'Signer';
  $('unsign').hidden = !s;
  $('ksReset').hidden = !!s;
  // Signerte felt og sjekkpunkter låses til signeringen fjernes.
  for (const el of document.querySelectorAll('[data-ks]')) el.readOnly = !!s;
  for (const el of document.querySelectorAll('[data-sjekk]')) el.disabled = !!s;
  $('ks').dataset.signert = gyldigSign ? 'ja' : ugyldigSign ? 'ugyldig' : 'nei';
}

function signer() {
  if (ks.signert || signHinder().length) return;
  // En annen fane kan ha signert i mellomtiden. Da gjelder den signeringen.
  const lagret = loadKs();
  if (lagret.signert) {
    ks = lagret;
    ksMelding = 'Beregningen er allerede signert i en annen fane. Den signeringen er lest inn.';
    syncKsFelt();
  } else {
    ksMelding = '';
    ks.signert = {
      fp: cur.fp,
      ksFp: ksAvtrykk(),
      tid: new Date().toISOString(),
      versjon: VERSION,
      tverrsnitt: `${cur.sec.b}x${cur.sec.h}`,
      kilde: cur.brukt,
      sjekket: antallSjekket(),
      sjekkTotalt: MANUELL_SJEKKLISTE.length,
      advarsler: cur.kontroll.oppsummering.advarsel,
    };
    saveKs();
  }
  renderSign();
  renderPrintHead();
}

function onKsInput(e) {
  const el = e.target;
  if (!(el instanceof HTMLElement)) return;
  if (ks.signert) return; // låst
  if (el.dataset.sjekk && MANUELL_SJEKKLISTE.some((p) => p.id === el.dataset.sjekk)) {
    if (el.checked) ks.sjekk[el.dataset.sjekk] = true; else delete ks.sjekk[el.dataset.sjekk];
  } else if (el.dataset.ks && KS_FELT.includes(el.dataset.ks)) {
    ks.felt[el.dataset.ks] = String(el.value).slice(0, 4000);
  } else return;
  ksMelding = '';
  saveKs();
  renderSign();
  renderPrintHead();
}

/** En annen fane har skrevet til lagringen: les inn på nytt, så fanene ikke skriver over hverandre. */
function onStorage(e) {
  if (e.storageArea && e.storageArea !== localStorage) return;
  if ((e.key === STORE || e.key === null) && e.newValue !== sistLagret) {
    const l = load();
    state = l.s;
    modusMinne = l.minne;
    sistLagret = e.newValue;
    melding = { modus: '', snap: null };
    angre = null;
    snapMinne = null;
    snapHeight();
    // Ikke lagre tilbake: da ville to faner kunne sende den samme tilstanden frem og tilbake.
    utenLagring = true;
    try { render(); } finally { utenLagring = false; }
  }
  if (e.key === KS_STORE || e.key === null) {
    const ny = loadKs();
    // Tekst som skrives i denne fanen akkurat nå, beholdes – unntatt når den andre fanen har signert.
    const aktiv = document.activeElement;
    if (!ny.signert && aktiv instanceof HTMLElement && KS_FELT.includes(aktiv.dataset.ks)) {
      ny.felt[aktiv.dataset.ks] = String(aktiv.value).slice(0, 4000);
    }
    ksMelding = ny.signert && !ks.signert ? 'Beregningen ble signert i en annen fane. Feltene er låst til signeringen fjernes.' : '';
    ks = ny;
    syncKsFelt();
    if (cur) { renderSign(); renderPrintHead(); }
  }
}

/* ------------------------------------------------------------------ */
/* Utskrift                                                            */
/* ------------------------------------------------------------------ */
function renderPrintHead() {
  if (!cur) return;
  const f = ks.felt;
  const s = ks.signert;
  const sign = {
    nei: 'Ikke signert',
    gyldig: s ? `Signert ${tidspunkt(s.tid)}` : '',
    inndata: 'Signeringen er ugyldig – inndata er endret etter signering',
    versjon: 'Signeringen er ugyldig – programmet er oppdatert etter signering',
    felt: 'Signeringen er ugyldig – felt eller sjekkliste er endret etter signering',
  }[signTilstand()];
  let idag;
  try { idag = new Date().toLocaleDateString('nb-NO'); } catch { idag = ''; }
  $('printHead').innerHTML = `
    <p class="ph-title">Beregningsark – limtredrager ${dim(cur.sec)} mm ${esc(cur.inp.grade)}</p>
    <dl>
      <div><dt>Prosjekt</dt><dd>${esc(f.prosjekt) || '–'}</dd></div>
      <div><dt>Konstruksjonsdel</dt><dd>${esc(f.del) || '–'}</dd></div>
      <div><dt>Skrevet ut</dt><dd>${esc(idag)}</dd></div>
      <div><dt>Program</dt><dd>Limtre-dimensjonering ${esc(VERSION)}</dd></div>
      <div><dt>Fingeravtrykk</dt><dd>${esc(cur.fp)}</dd></div>
      <div><dt>Kvalitetssikring</dt><dd>${esc(sign)}</dd></div>
    </dl>
    <p class="ph-note">Hjelpemiddel, ikke ferdig prosjektering. Søyler, fundamenter, innfesting, forbindelser og bjelkelag er ikke kontrollert. Standardene er ikke lest, se Kilder.</p>`;
}

// Innhold i lukkede <details> skrives ikke ut. Åpne alle før utskrift og lukk dem igjen etterpå.
// beforeprint kan komme flere ganger før afterprint; det som var lukket og filteret som var
// valgt, huskes derfor bare første gang.
let utskrift = null;
function forUtskrift() {
  if (!utskrift) utskrift = { aapnet: [], filter: aktivtFilter };
  settFilter('');
  for (const d of document.querySelectorAll('details:not([open])')) { d.open = true; utskrift.aapnet.push(d); }
  // Arket skal vise verdiene beregningen bruker, også når et felt står halvferdig utfylt.
  syncControls();
  renderPrintHead();
}
function etterUtskrift() {
  if (!utskrift) return;
  for (const d of utskrift.aapnet) d.open = false;
  const { filter } = utskrift;
  utskrift = null;
  settFilter(filter);
}

/* ------------------------------------------------------------------ */
/* Hendelser                                                           */
/* ------------------------------------------------------------------ */
document.addEventListener('input', (e) => { onInput(e); onKsInput(e); });
document.addEventListener('change', (e) => { onInput(e); onKsInput(e); });
$('form').addEventListener('submit', (e) => e.preventDefault());
$('ksForm').addEventListener('submit', (e) => e.preventDefault());

document.addEventListener('click', (e) => {
  const t = e.target instanceof Element ? e.target : null;
  if (!t) return;
  const src = t.closest('.src');
  if (src) {
    if (src.getAttribute('aria-disabled') === 'true') return;
    if (ENUMS.sectionMode.includes(src.dataset.src) && state.sectionMode !== src.dataset.src) {
      state.sectionMode = src.dataset.src;
      render();
    }
    return;
  }
  const chip = t.closest('.chip');
  if (chip && chip.dataset.b) {
    const b = Number(chip.dataset.b), h = Number(chip.dataset.h);
    if (Number.isFinite(b) && Number.isFinite(h)) {
      state.mb = b; state.mh = h; state.sectionMode = 'manuell';
      melding.snap = null;
      snapMinne = null;
      render();
    }
    return;
  }
  if (chip && 'filter' in chip.dataset) { settFilter(chip.dataset.filter); return; }
  const id = t.closest('button')?.id;
  if (id === 'parAapne' || id === 'parLukk') {
    for (const d of $('parGrupper').querySelectorAll('.par-grp')) { d.open = id === 'parAapne'; delete d.dataset.auto; }
    return;
  }
  if (id === 'reset') {
    if (ks.signert && !window.confirm('Beregningen er signert. Tilbakestilling av inndata gjør signeringen ugyldig. Vil du tilbakestille likevel?')) return;
    const forrige = { state: { ...state }, modusMinne: kopiMinne(modusMinne) };
    state = { ...DEFAULTS };
    modusMinne = stdMinne();
    melding = { modus: '', snap: null };
    snapMinne = null;
    angre = forrige; // «Angre tilbakestillingen» vises til neste endring i inndata
    render();
    return;
  }
  if (id === 'undoReset') {
    if (!angre) return;
    state = angre.state;
    modusMinne = angre.modusMinne;
    angre = null;
    render();
    $('reset').focus({ preventScroll: true });
    return;
  }
  if (id === 'print' || id === 'print2') { window.print(); return; }
  if (id === 'sign') { signer(); return; }
  if (id === 'unsign') {
    ks.signert = null;
    ksMelding = '';
    saveKs({ fjernSignering: true });
    renderSign();
    renderPrintHead();
    return;
  }
  if (id === 'ksReset') {
    if (ks.signert) return;
    const x = antallSjekket();
    const utfylt = KS_FELT.some((f) => ks.felt[f].trim() !== '');
    if ((x > 0 || utfylt) && !window.confirm(`Sjekklisten (${x} av ${MANUELL_SJEKKLISTE.length} kryss) og alle feltene under «Signering» slettes. Det kan ikke angres. Vil du fortsette?`)) return;
    ks = tomKs();
    ksMelding = '';
    saveKs();
    syncKsFelt();
    renderSign();
    renderPrintHead();
  }
});

window.addEventListener('beforeprint', forUtskrift);
window.addEventListener('afterprint', etterUtskrift);
window.addEventListener('hashchange', visMaal);
window.addEventListener('storage', onStorage);
// Samme lenke trykket to ganger gir ingen hashchange. Sjekk målet på nytt ved klikk.
document.addEventListener('click', (e) => {
  const a = e.target instanceof Element ? e.target.closest('a[href^="#"]') : null;
  if (a) setTimeout(visMaal, 0);
});

/* ------------------------------------------------------------------ */
/* Oppstart                                                            */
/* ------------------------------------------------------------------ */
$('version').textContent = `v${VERSION}`;
snapHeight();
initKilder();
initKs();
try {
  render();
} catch (err) {
  // Lagret tilstand som ikke lar seg tegne, skal ikke låse siden: start på nytt med standardverdier.
  console.error(err);
  state = { ...DEFAULTS };
  modusMinne = stdMinne();
  render();
}
// På smal skjerm starter kilderegisteret sammenfoldet. Tellingen i ingressen står alltid synlig.
if (window.matchMedia?.('(max-width: 959.98px)').matches) $('kildeFold').open = false;
visMaal();
