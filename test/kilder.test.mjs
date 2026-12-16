import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KILDER, PARAMETRE, STATUS_TEKST, GRUPPER, statusTelling, KILDE_ID, LEST_TEKST, KILDETYPE_TEKST,
} from '../js/kilder.js';
import {
  GLULAM, KMOD, KDEF, PSI, GAMMA_M, DENSITY, G_MEAN, PRODUCTS, MOELVEN, sectionHeights,
} from '../js/data.js';
import { MAX_SLENDERNESS, compute } from '../js/calc.js';
import { CASES, runCase } from '../tools/sammenlign-tabell.mjs';

const kilde = (id) => KILDER.find((k) => k.id === id);
const param = (id) => PARAMETRE.find((p) => p.id === id);

test('KILDER: form, fortløpende id-er og Moelvens brosjyre som K1', () => {
  const typer = ['tabell', 'standard', 'håndbok', 'anvisning', 'produktdata', 'forskrift',
    'foredrag', 'rapport', 'programvaredokumentasjon', 'kursmateriell', 'nettside'];
  assert.deepEqual(Object.keys(KILDETYPE_TEKST).sort(), [...typer].sort());
  assert.deepEqual(Object.keys(LEST_TEKST).sort(), ['ikke lest', 'lest', 'sammendrag']);
  KILDER.forEach((k, i) => {
    assert.deepEqual(Object.keys(k).sort(), ['bruktTil', 'id', 'lenke', 'lest', 'merknad', 'tittel', 'type', 'utgave', 'utgiver']);
    assert.equal(k.id, `K${i + 1}`);
    assert.ok(typer.includes(k.type), `${k.id}: ${k.type}`);
    assert.ok(k.lest in LEST_TEKST, `${k.id}: ${k.lest}`);
    assert.ok(k.lenke === null || /^https:\/\//.test(k.lenke), `${k.id}: ${k.lenke}`);
    for (const felt of ['tittel', 'utgiver', 'utgave', 'bruktTil', 'merknad']) {
      assert.equal(typeof k[felt], 'string', `${k.id}.${felt}`);
      assert.ok(k[felt].length > 0, `${k.id}.${felt}`);
    }
  });
  assert.equal(KILDER[0].utgiver, 'Moelven Limtre AS');
  assert.equal(KILDER[0].type, 'tabell');
  assert.match(KILDER[0].tittel, /Dimensjoneringstabeller/);
  assert.equal(KILDER[0].lest, 'lest');
});

test('KILDER: typene sier hva kilden er, og forskriftene står som «bare lest som sammendrag»', () => {
  const k = (key) => KILDER.find((x) => x.id === KILDE_ID[key]);
  // KILDE_ID er oppslaget fra fast nøkkel til løpende K-nummer.
  assert.equal(KILDE_ID.moelven, 'K1');
  assert.equal(new Set(Object.values(KILDE_ID)).size, KILDER.length);
  // Forskrift og veiledning er bare lest som sammendrag av nettsiden, og regnes ikke som lest.
  for (const key of ['tek17', 'sak10_10_1', 'sak10_12_3', 'sak10_14']) {
    assert.equal(k(key).type, 'forskrift');
    assert.equal(k(key).lest, 'sammendrag', key);
    assert.match(k(key).merknad, /Bare lest som sammendrag/);
    assert.match(k(key).utgave, /Nettside åpnet/);
  }
  // Ingen verdi i programmet er «kontrollert mot» eller «lest i» en kilde som bare er lest som sammendrag.
  const sammendrag = new Set(KILDER.filter((x) => x.lest === 'sammendrag').map((x) => x.id));
  for (const p of PARAMETRE) {
    assert.ok(!sammendrag.has(p.kilde), p.id);
    for (const id of p.kontrollertMot) assert.ok(!sammendrag.has(id), p.id);
  }
  // Presentasjoner, rapporter, programdokumentasjon og kurshefter er ikke «håndbok» eller «anvisning».
  assert.equal(k('treteknisk').type, 'foredrag');
  assert.equal(k('ngf').type, 'foredrag');
  assert.equal(k('kurshefte').type, 'kursmateriell');
  assert.equal(k('scia').type, 'programvaredokumentasjon');
  assert.equal(k('gprog').type, 'programvaredokumentasjon');
  for (const key of ['memo751', 'olavOlsen', 'nyeVeier', 'sef']) assert.equal(k(key).type, 'rapport', key);
  assert.equal(k('en1090').type, 'nettside');
  for (const x of KILDER.filter((y) => y.type === 'anvisning')) assert.match(x.tittel, /Byggforskserien|veileder/i, x.id);
  // Kopier av standarder og Byggforsk-blad på tredjepartsnettsteder lenkes ikke.
  for (const key of ['bf520226', 'bf525931', 'en1991_1_1', 'en1991_1_3']) {
    assert.equal(k(key).lenke, null, key);
    assert.match(k(key).merknad, /Lenken er ikke tatt med/);
    assert.equal(k(key).lest, 'lest');
  }
  for (const x of KILDER) assert.ok(!/phd\.eng\.br|stigertiltak|blob\.core\.windows/.test(String(x.lenke)), x.id);
  // Ingen tekst viser til interne arbeidsdokumenter.
  const tekster = [
    ...KILDER.flatMap((x) => [x.tittel, x.utgiver, x.utgave, x.bruktTil, x.merknad]),
    ...PARAMETRE.flatMap((p) => [p.navn, p.verdi, p.punkt, p.merknad]),
  ];
  for (const t of tekster) assert.ok(!/forundersøk|råutdrag|lamellmultiplum/i.test(t), t);
});

test('KILDER: standardene med nasjonalt tillegg står som «ikke lest»', () => {
  for (const nr of ['NS-EN 1990', 'NS-EN 1991-1-1', 'NS-EN 1991-1-3', 'NS-EN 1995-1-1', 'NS-EN 14080']) {
    const k = KILDER.find((x) => x.tittel.startsWith(`${nr} `));
    assert.ok(k, nr);
    assert.equal(k.type, 'standard');
    assert.equal(k.lest, 'ikke lest', nr);
    assert.equal(k.lenke, null);
  }
  // Kildene bestillingen krever: Limtreboka, Byggforsk, Moelvens FDV og prisliste, SAK10 og TEK17.
  for (const re of [/Limtreboka – Beregningseksempler/, /Byggforskserien 520\.226/, /FDV/, /Dimensjoner limtre/, /SAK10\) § 10-1/, /SAK10\) § 12-3/, /TEK17/]) {
    assert.ok(KILDER.some((k) => re.test(k.tittel)), String(re));
  }
});

test('PARAMETRE: form, og hver kilde og kontrollertMot peker på en eksisterende KILDER.id', () => {
  const ider = new Set(KILDER.map((k) => k.id));
  const sett = new Set();
  for (const p of PARAMETRE) {
    assert.deepEqual(Object.keys(p).sort(), ['gruppe', 'id', 'kilde', 'kontrollertMot', 'kunAnslag', 'merknad', 'navn', 'punkt', 'status', 'verdi']);
    assert.equal(typeof p.kunAnslag, 'boolean', p.id);
    // Navn og verdi kan ha senket skrift (<sub>), men ingen annen HTML. Merknad og punkt er ren tekst.
    for (const felt of ['navn', 'verdi']) assert.ok(!/<(?!\/?sub>)/.test(p[felt]), `${p.id}.${felt}`);
    for (const felt of ['merknad', 'punkt']) assert.ok(!/[<>]/.test(p[felt]), `${p.id}.${felt}`);
    assert.ok(!sett.has(p.id), `duplikat ${p.id}`);
    sett.add(p.id);
    assert.ok(GRUPPER.includes(p.gruppe), `${p.id}: ${p.gruppe}`);
    assert.ok(p.status in STATUS_TEKST, `${p.id}: ${p.status}`);
    assert.ok(p.kilde === null || ider.has(p.kilde), `${p.id}: kilde ${p.kilde}`);
    assert.ok(Array.isArray(p.kontrollertMot), p.id);
    for (const k of p.kontrollertMot) assert.ok(ider.has(k), `${p.id}: kontrollertMot ${k}`);
    assert.equal(new Set(p.kontrollertMot).size, p.kontrollertMot.length, `${p.id}: duplikat i kontrollertMot`);
    for (const felt of ['navn', 'verdi', 'punkt', 'merknad']) assert.equal(typeof p[felt], 'string', `${p.id}.${felt}`);
    assert.ok(p.navn.length > 0 && p.verdi.length > 0, p.id);
  }
  assert.deepEqual(GRUPPER, ['Laster', 'Lastkombinasjon', 'Materiale', 'Kapasitet', 'Bruksgrense', 'Geometri og modell', 'Tabell']);
  for (const g of GRUPPER) assert.ok(PARAMETRE.some((p) => p.gruppe === g), g);
});

test('PARAMETRE: status henger sammen med kildene', () => {
  for (const p of PARAMETRE) {
    const k = p.kilde ? kilde(p.kilde) : null;
    if (p.status === 'lest') {
      // «Lest i kilden» krever at kilden selv er lest.
      assert.ok(k && k.lest === 'lest', `${p.id}: status lest, men kilden er ikke lest`);
    }
    if (p.status === 'sekundær') {
      // Standardverdi: kilden er en standard som ikke er lest, og verdien er kontrollert mot minst én lest kilde.
      assert.ok(k && k.type === 'standard' && k.lest === 'ikke lest', `${p.id}: sekundær uten standard som kilde`);
      assert.ok(p.kontrollertMot.length >= 1, `${p.id}: sekundær uten kontrollkilde`);
    }
    if (p.status === 'ubekreftet') assert.deepEqual(p.kontrollertMot, [], p.id);
    // Ingenting er «kontrollert mot» en kilde som ikke er lest.
    for (const id of p.kontrollertMot) assert.equal(kilde(id).lest, 'lest', `${p.id}: kontrollert mot ${id}, som ikke er lest`);
    assert.ok(!p.kontrollertMot.includes(p.kilde), `${p.id}: kilden står også som kontrollkilde`);
  }
});

test('ingen tekst påstår at noe er kontrollert mot selve standarden', () => {
  const tekster = [
    ...KILDER.flatMap((k) => [k.tittel, k.bruktTil, k.merknad, k.utgave]),
    ...PARAMETRE.flatMap((p) => [p.navn, p.verdi, p.punkt, p.merknad]),
  ];
  for (const t of tekster) {
    assert.ok(!/kontrollert mot (selve )?standarden\b(?! før)/i.test(t) || /(må|bør) (bekreftes|kontrolleres)/i.test(t), t);
    assert.ok(!/fra hukommelse/i.test(t), t);
  }
});

test('STATUS_TEKST og statusTelling', () => {
  assert.deepEqual(STATUS_TEKST, {
    lest: 'Lest i kilden',
    sekundær: 'Kontrollert mot sekundærkilde',
    antakelse: 'Programmets antakelse',
    ubekreftet: 'Ikke kontrollert',
  });
  const t = statusTelling();
  assert.deepEqual(Object.keys(t).sort(), Object.keys(STATUS_TEKST).sort());
  assert.equal(t.lest + t.sekundær + t.antakelse + t.ubekreftet, PARAMETRE.length);
  for (const s of Object.keys(t)) assert.equal(t[s], PARAMETRE.filter((p) => p.status === s).length);
  assert.ok(t.ubekreftet >= 1); // G_mean
  // G_mean brukes bare i orienterende anslag og er merket slik.
  assert.equal(param('mat-gmean').kunAnslag, true);
  assert.match(param('mat-gmean').merknad, /inngår ikke i kapasitets- eller nedbøyningskontrollen/);
  assert.deepEqual(PARAMETRE.filter((p) => p.kunAnslag).map((p) => p.id), ['mat-gmean']);
});

test('registeret skiller det som er lest, fra det som er programmets valg', () => {
  // Høyder: prislisten dekker ikke hele serien programmet velger fra.
  assert.equal(param('mat-hoyder').status, 'lest');
  assert.match(param('mat-hoyder').verdi, /^Av programmets høyder står 180–630 mm \(gran\) og 133–633 mm unntatt 166 mm \(trykkimpregnert\) i prislisten$/);
  assert.equal(param('mat-hoyder-serie').status, 'antakelse');
  assert.equal(param('mat-hoyder-serie').kilde, null);
  assert.match(param('mat-hoyder-serie').verdi, /180–675 mm/);
  assert.match(param('mat-hoyder-serie').verdi, /133–666 mm/);
  // Høydene i prislisten er en delmengde av serien, og de merkede høydene ligger utenfor.
  const gran = sectionHeights('gran');
  const imp = sectionHeights('impregnert');
  assert.deepEqual([gran[0], gran[gran.length - 1]], [180, 675]);
  assert.deepEqual([imp[0], imp[imp.length - 1]], [133, 666]);
  assert.deepEqual(gran.filter((h) => h > 630), PRODUCTS.gran.ikkeIPrisliste);
  assert.deepEqual(imp.filter((h) => h > 633 || h === 166), PRODUCTS.impregnert.ikkeIPrisliste);
  // Skjærreduksjon: regelen er lest i Limtreboka, men at den er på som standard, er programmets valg.
  assert.equal(param('kap-skjaerred-standard').status, 'antakelse');
  assert.match(param('kap-skjaerred').merknad, /hovedregel uten reduksjon/);
  // Løft: bare faktoren 0,9 er dekket av en kilde.
  assert.match(param('komb-loft').merknad, /Bare faktoren 0,9 for gunstig egenlast er dekket av en kilde/);
  assert.match(param('komb-loft').merknad, /ikke på sikker side/);
  assert.match(param('komb-loft').punkt, /tabellnummeret er ikke kontrollert/);
  // Lastkombinasjonene: 6.10a med nyttelast alene er med, og «kjent mangel» er borte.
  assert.match(param('komb-sett').verdi, /6\.10a med nyttelast alene/);
  assert.ok(!/Kjent mangel/.test(param('komb-sett').merknad));
  assert.match(param('komb-sett').merknad, /2,7 ganger i pålitelighetsklasse 1, 3,0 ganger i klasse 2/);
  // kc,90: betingelsen om fri avstand kontrolleres nå.
  assert.match(param('kap-kc90').verdi, /høyst 400 mm og fri avstand til neste opplegg er minst 2h/);
  assert.ok(!/kontrolleres ikke/.test(param('kap-kc90').merknad));
  // Standardvalg som ikke kommer fra en kilde, står som antakelser.
  for (const id of ['geo-klimaklasse', 'geo-takutstikk', 'bruk-nedb-koeff', 'bruk-terskler', 'bruk-skjaerdef-anslag']) {
    assert.equal(param(id).status, 'antakelse', id);
    assert.equal(param(id).kilde, null, id);
  }
  // Konsekvensen av klimaklasse 3 i standardtilfellet stemmer med beregningen: 86 % → 115 %.
  const std = {
    mode: 'terrasse', B: 4, L: 5, supports: 2, qk: 4.0, gk: 0.5, sk: 3.5, mu: 0.8, simultaneous: true,
    overhang: 0.4, lwManual: false, loadWidth: 2, product: 'impregnert', grade: 'GL30c', serviceClass: 2,
    reliabilityClass: 1, deflLimit: 300, deflType: 'fin', supportLength: 140, braced: true, kcr: null,
  };
  assert.equal(Math.round(compute(std, { b: 140, h: 400 }).maxUtil * 100), 86);
  assert.equal(Math.round(compute({ ...std, serviceClass: 3 }, { b: 140, h: 400 }).maxUtil * 100), 115);
  assert.match(param('geo-klimaklasse').merknad, /fra 86 % til 115 %/);
  assert.match(param('geo-takutstikk').verdi, /0,4 m/);
  assert.match(param('bruk-terskler').merknad, /0,01 %/);
  assert.match(param('bruk-terskler').merknad, /0,6 %/);
  // Nedbøyningskravet er oppgitt som spenn/300, med forklaring av forholdet til L.
  assert.match(param('bruk-krav').verdi, /^spenn\/300/);
  // Tabellnumre i NS-EN 14080 er ikke kontrollert, og det står i punktet.
  for (const id of ['mat-gl28c', 'mat-gl30c', 'mat-gl30h', 'mat-gl32c']) assert.match(param(id).punkt, /tabellnummeret er ikke kontrollert/, id);
  // Dimensjonerende last heter q_Ed i formlene.
  assert.match(param('geo-modell-2').verdi, /q<sub>Ed<\/sub>·L²\/8/);
  assert.match(param('kap-skjaerred').verdi, /q<sub>Ed<\/sub>·\(h \+ l<sub>s<\/sub>\/2\)/);
});

test('registeret dekker verdiene og reglene bestillingen nevner, med riktig status', () => {
  const krav = {
    'last-qk': 'sekundær', 'last-sk': 'antakelse', 'last-mu': 'sekundær', 'last-fonn': 'antakelse',
    'last-gk-terrasse': 'antakelse', 'last-gk-tak': 'lest', 'last-egenvekt': 'antakelse',
    'komb-psi-q': 'sekundær', 'komb-psi-s': 'sekundær', 'komb-610a': 'sekundær', 'komb-610b': 'sekundær',
    'komb-kfi': 'sekundær', 'komb-kfi-laster': 'sekundær', 'komb-samtidig': 'antakelse',
    'komb-varighet-s': 'sekundær', 'komb-varighet-q': 'sekundær', 'komb-loft': 'sekundær',
    'mat-gl28c': 'sekundær', 'mat-gl30c': 'sekundær', 'mat-gl30h': 'sekundær', 'mat-gl32c': 'sekundær',
    'mat-gmean': 'ubekreftet', 'mat-lamell-gran': 'lest', 'mat-lamell-imp': 'lest', 'mat-bredder': 'lest',
    'mat-hoyder': 'lest', 'mat-hoyder-serie': 'antakelse', 'mat-hoyder-utenfor': 'lest',
    'kap-skjaerred-standard': 'antakelse', 'komb-sett': 'antakelse',
    'kap-kmod-12': 'sekundær', 'kap-kmod-3': 'sekundær', 'kap-gammaM': 'sekundær', 'kap-kh': 'sekundær',
    'kap-kcr-na': 'sekundær', 'kap-kcr-kk3': 'antakelse', 'kap-skjaerred': 'lest', 'kap-kc90': 'sekundær',
    'kap-lef90': 'sekundær', 'kap-kcrit': 'sekundær', 'kap-lef-2': 'sekundær', 'kap-lef-3': 'antakelse',
    'bruk-kdef': 'sekundær', 'bruk-winst': 'sekundær', 'bruk-wfin': 'sekundær', 'bruk-krav': 'antakelse',
    'bruk-skjaerdef': 'antakelse',
    'geo-modell-2': 'antakelse', 'geo-modell-3': 'antakelse', 'geo-lastbredde-terrasse': 'antakelse',
    'geo-lastbredde-tak': 'antakelse', 'geo-slankhet': 'antakelse',
    'tab-terrasse': 'lest', 'tab-tak': 'lest', 'tab-115x223': 'antakelse', 'tab-nedb-terrasse': 'lest',
    'tab-nedb-tak': 'antakelse', 'tab-klasse': 'antakelse', 'tab-lastbredde': 'antakelse',
    'tab-gk-terrasse': 'antakelse', 'tab-mu': 'antakelse', 'tab-samtidig': 'antakelse',
    'tab-rc': 'lest', 'tab-kk': 'lest', 'tab-qk': 'lest', 'tab-utstikk': 'lest',
  };
  for (const [id, status] of Object.entries(krav)) {
    const p = param(id);
    assert.ok(p, `mangler ${id}`);
    assert.equal(p.status, status, id);
  }
  // Alt som er lest i Moelvens brosjyre har K1 som kilde.
  for (const p of PARAMETRE.filter((x) => x.gruppe === 'Tabell' && x.status === 'lest')) assert.equal(p.kilde, 'K1', p.id);
  // kcr: NA-verdien er kontrollert mot sekundærkilder; klimaklasse 3-valget er programmets eget.
  assert.match(param('kap-kcr-na').verdi, /0,80/);
  assert.match(param('kap-kcr-na').punkt, /A1:2013/);
  assert.match(param('kap-kcr-kk3').merknad, /eget konservative valg/);
  assert.equal(param('kap-kcr-kk3').kilde, null);
  // Skjærreduksjonen står som Limtrebokas tolkning.
  assert.match(kilde(param('kap-skjaerred').kilde).tittel, /Limtreboka/);
  assert.match(param('kap-skjaerred').punkt, /6\.1\.7\(3\)/);
  assert.match(param('kap-skjaerred').merknad, /overkant/);
  // L/300 er prosjektvalg.
  assert.match(param('bruk-krav').merknad, /Prosjektvalg/);
  // Punktnumre som ikke er kontrollert, er merket.
  for (const id of ['komb-kmod-valg', 'kap-skjaer', 'kap-avstivet', 'bruk-winst', 'bruk-wfin', 'last-sk']) {
    assert.match(param(id).merknad, /ikke kontrollert/, id);
  }
});

test('verdiene i registeret stemmer med konstantene i koden', () => {
  const no = (v) => String(v).replace('.', ',');
  assert.equal(GAMMA_M, 1.15);
  assert.ok(param('kap-gammaM').verdi.includes(no(GAMMA_M)));
  assert.ok(param('last-egenvekt').verdi.includes('5,0'));
  assert.equal(DENSITY, 5.0);
  assert.ok(param('mat-gmean').verdi.includes(String(G_MEAN)));
  assert.ok(param('geo-slankhet').verdi.includes(String(MAX_SLENDERNESS)));
  assert.equal(param('komb-psi-q').verdi, [0, 1, 2].map((i) => no(PSI.nyttelast[i])).join(' / '));
  assert.equal(param('komb-psi-s').verdi, [0, 1, 2].map((i) => no(PSI.sno[i])).join(' / '));
  assert.equal(param('kap-kmod-12').verdi, ['permanent', 'medium', 'short'].map((d) => no(KMOD[2][d])).join(' / '));
  assert.deepEqual(KMOD[1], KMOD[2]);
  assert.equal(param('kap-kmod-3').verdi, ['permanent', 'medium', 'short'].map((d) => no(KMOD[3][d])).join(' / '));
  assert.equal(param('bruk-kdef').verdi, `${no(KDEF[1])} / ${no(KDEF[2])} / 2,0`);
  assert.equal(KDEF[3], 2.0);
  const tusen = (v) => (v >= 10000 ? `${Math.floor(v / 1000)} ${String(v % 1000).padStart(3, '0')}` : no(v));
  for (const [id, klasse] of [['mat-gl28c', 'GL28c'], ['mat-gl30c', 'GL30c'], ['mat-gl30h', 'GL30h'], ['mat-gl32c', 'GL32c']]) {
    const m = GLULAM[klasse];
    assert.equal(param(id).verdi, `${m.fmk} / ${no(m.fvk)} / ${no(m.fc90k)} / ${tusen(m.E0mean)} / ${tusen(m.E005)} N/mm²`, id);
  }
  assert.ok(param('mat-bredder').verdi.includes(PRODUCTS.gran.widths.join(', ').replace(/, (\d+)$/, ' og $1')));
  assert.deepEqual(PRODUCTS.gran.widths, PRODUCTS.impregnert.widths);
  for (const h of [...PRODUCTS.impregnert.ikkeIPrisliste, ...PRODUCTS.gran.ikkeIPrisliste]) {
    assert.ok(param('mat-hoyder-utenfor').verdi.includes(String(h)), String(h));
  }
  assert.equal(Object.keys(MOELVEN.terrasse).length, 30);
  assert.match(param('tab-115x223').verdi, new RegExp(MOELVEN.flagPrinted));
});

test('tallene om samtidighet i registeret stemmer med tools/sammenlign-tabell.mjs', () => {
  const r = Object.fromEntries(CASES.map((c) => [c.title, runCase(c)]));
  const bestaar = (tittel) => {
    assert.ok(r[tittel], tittel);
    return r[tittel].pass;
  };
  // Uten samtidighet består alle 30, også ved snølast 5,9 kN/m².
  for (const oppl of [2, 3]) for (const sk of ['3,5', '5,9']) {
    assert.equal(bestaar(`Terrasse, ${oppl} opplegg (sk = ${sk}), uten samtidighet`), 30);
  }
  // Med samtidighet: 27 av 30 ved 3,5 kN/m²; 7 av 30 (2 opplegg) og 12 av 30 (3 opplegg) ved 5,9 kN/m².
  assert.equal(bestaar('Terrasse, 2 opplegg (sk = 3,5), snø og nyttelast samtidig'), 27);
  assert.equal(bestaar('Terrasse, 3 opplegg (sk = 3,5), snø og nyttelast samtidig'), 27);
  assert.equal(bestaar('Terrasse, 2 opplegg (sk = 5,9), snø og nyttelast samtidig'), 7);
  assert.equal(bestaar('Terrasse, 3 opplegg (sk = 5,9), snø og nyttelast samtidig'), 12);
  const m = param('tab-samtidig').merknad;
  assert.match(m, /uten samtidighet består 30 av 30/);
  assert.match(m, /27 av 30 ved snølast 3,5/);
  assert.match(m, /7 av 30 \(2 opplegg\) og 12 av 30 \(3 opplegg\) ved 5,9/);
  // Terrassetak (takutstikk 0,4 m).
  assert.equal(bestaar('Terrassetak, snø 3,5 (takutstikk 0,4 m)'), 24);
  assert.equal(bestaar('Terrassetak, snø 4,5 (takutstikk 0,4 m)'), 27);
});
