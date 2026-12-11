# Limtre-dimensjonering

Nettside for dimensjonering av limtredrager til terrasser, balkonger og terrassetak.

- **Venstre side:** input – type konstruksjon, bredde B, lengde L, antall opplegg, laster, limtretype og forutsetninger.
- **Høyre side:** valgt tverrsnitt med status, 3D-skisse av konstruksjonen, utnyttelsesgrader, tverrsnitt i målestokk, statisk system og diagrammer for moment, skjærkraft og nedbøyning.

Siden regner på nytt ved hver endring. Pek på diagrammene for å lese av verdier langs drageren.

## Slik kjører du den

Siden er ren HTML, CSS og JavaScript uten byggesteg eller avhengigheter.

```
npm start        # starter lokal server på http://localhost:5173
npm test         # kjører testene av beregningskjernen
node tools/sammenlign-tabell.mjs   # sammenligner Moelven-tabellene med beregningen
```

## Tre kilder til tverrsnitt

| Kilde | Hva den viser |
|---|---|
| **Moelven-tabell** | Oppslag i Moelven Limtre AS, «Dimensjoneringstabeller – Limtre til terrasser» (november 2021). B og L rundes opp til nærmeste tabellverdi. |
| **Beregnet minimum** | Minste lagerførte tverrsnitt (etter areal, h/b ≤ 5) som består kontrollene etter NS-EN 1995-1-1. |
| **Egendefinert** | Valgfri bredde og høyde fra lagerserien. |

Tabellverdien kontrolleres alltid med de samme beregningene, slik at utnyttelsen vises også for den.

## Beregningsgrunnlag

- **Statikk:** fritt opplagt drager (2 opplegg) eller kontinuerlig over to like felt (3 opplegg), jevnt fordelt last. Lastbredde B/2 for terrasse og B/2 + takutstikk for terrassetak.
- **Laster:** egenlast, nyttelast kategori A (balkong 4,0 kN/m²) og snølast s = μ·s<sub>k</sub>. Kombinert etter NS-EN 1990 ligning 6.10a og 6.10b med ψ-faktorer og K<sub>FI</sub>.
- **Bruddgrense (NS-EN 1995-1-1):** bøyning med k<sub>h</sub> og k<sub>crit</sub>, skjær med k<sub>cr</sub> og redusert skjærkraft ved opplegg (6.1.7), trykk vinkelrett på fiber ved opplegg med k<sub>c,90</sub> (6.1.5).
- **Bruksgrense:** momentan nedbøyning og sluttnedbøyning med k<sub>def</sub>, mot valgt krav (standard L/300).
- **Materiale:** fasthetsklasser etter NS-EN 14080, γ<sub>M</sub> = 1,15, k<sub>mod</sub> og k<sub>def</sub> etter klimaklasse.

## Avgrensninger

Første utkast. Dette er **ikke** kontrollert:

- søyler, fundamenter og avstivning
- innfesting mot vegg og forbindelser
- bjelkelaget og taksperrene
- punktlaster, utkraging og ulike feltlengder

k<sub>cr</sub> og andre nasjonalt bestemte parametre må kontrolleres mot gjeldende nasjonalt tillegg til NS-EN 1995-1-1.

> Programmet er et hjelpemiddel. Resultatene skal kontrolleres av ansvarlig prosjekterende.

## Filer

| Fil | Innhold |
|---|---|
| `index.html`, `css/style.css` | Siden og utseendet |
| `js/data.js` | Moelven-tabellene, limtreklasser og faktorer |
| `js/calc.js` | Statikk og kontroller |
| `js/draw.js` | Tegninger og diagrammer (SVG) |
| `js/app.js` | Kobler skjema, beregning og tegning |
| `test/calc.test.mjs` | Tester mot håndregning |
