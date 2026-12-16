# Limtre-dimensjonering

Nettside for dimensjonering av limtredrager til terrasser, balkonger og terrassetak.

Siden er delt i fire:

1. **Inndata** (venstre side): type konstruksjon, bredde B, lengde L, antall opplegg, laster, limtre og forutsetninger.
2. **Resultat** (høyre side): valgt tverrsnitt med status, tre måter å velge tverrsnitt på, kontroller med utnyttelse, figurer (konstruksjon, tverrsnitt, statisk system med moment, skjærkraft og nedbøyning) og mellomregning.
3. **Kilder**: kilderegister og oversikten «Verdier og hvor de kommer fra».
4. **Kvalitetssikring**: automatisk kontroll, kontrollregning med håndformler, oppleggskrefter, manuell sjekkliste og signering.

Siden regner på nytt ved hver endring. Pek på diagrammene, eller bruk piltastene når diagrammet har fokus, for å lese av verdier langs drageren.

Tallfeltene har et tillatt område. Står det noe utenfor området i et felt, eller er feltet tomt, sier programmet under feltet hvilken verdi beregningen bruker. Når du forlater feltet, settes det til nærmeste tillatte verdi. Programmet husker egenlast og limtretype hver for seg for terrasse/balkong og terrassetak, og sier fra når det selv har endret en verdi. «Tilbakestill til standardverdier» kan angres til neste endring.

## Slik kjører du den

Siden er ren HTML, CSS og JavaScript (ES-moduler) uten byggesteg eller avhengigheter. Den kan legges rett på GitHub Pages. Fordi den bruker ES-moduler, må den åpnes gjennom en webserver og ikke som fil (`file://`).

```
npm start        # starter lokal server på http://localhost:5173
npm test         # kjører de 70 testene (beregning, kilderegister og kvalitetssikring)
node tools/sammenlign-tabell.mjs [--kort]   # sammenligner Moelvens tabeller med beregningen
```

`--kort` skriver bare oppsummeringen per tabell.

## Tre måter å velge tverrsnitt på

| Valg | Hva det viser |
|---|---|
| **Moelvens tabell** | Oppslag i Moelven Limtre AS, «Dimensjoneringstabeller – Limtre til terrasser» (november 2021 ifølge filnavnet). B og L rundes opp til nærmeste tabellverdi. |
| **Beregnet minimum** | Minste standarddimensjon (etter areal, h/b ≤ 5) som består kontrollene av bøyning, skjær og nedbøyning, også når nedbøyningen regnes med programmets anslag på skjærdeformasjon. Oppleggstrykket kontrolleres mot valgt opplagerlengde og vises for seg. |
| **Egendefinert** | Valgfri bredde og høyde blant standarddimensjonene. |

Tabellverdien regnes alltid gjennom med de samme kontrollene, slik at utnyttelsen vises også for den. Hvis Moelvens tabell er valgt og inndata ligger utenfor tabellen, sier programmet tydelig fra og bruker beregnet minimum. Består ingen standarddimensjon, vises den største, merket «Største standarddimensjon – ingen består». Avvik mellom inndata og tabellens forutsetninger vises alltid, delt i «Avvik fra tabellens forutsetninger» og «Tolkning av tabellen».

Resultatkortet skiller mellom «Består programmets kontroller», «Tverrsnittet består – opplagerlengden er for kort» og «Består ikke programmets kontroller».

## Beregningsgrunnlag

- **Statikk:** fritt opplagt drager (2 opplegg) eller gjennomgående over to like felt (3 opplegg), jevnt fordelt last. L er spennvidden mellom senter av de ytterste søylene.
- **Lastbredde:** B/2 for terrasse og balkong. For terrassetak (B + a)²/(2B), der a er takutstikket forbi drageren. Bredden kan overstyres.
- **Laster:** egenlast, nyttelast kategori A og snølast s = μ·s<sub>k</sub>. Kombinert etter NS-EN 1990 ligning 6.10a og 6.10b med ψ-faktorer. K<sub>FI</sub> ganges bare med de variable lastene (nyttelast og snø), ikke med egenlasten. Om snø og nyttelast skal virke samtidig på terrasse og balkong, avgjøres ikke av noen lest kilde; programmet regner dem samtidig som standard, og valget kan slås av.
- **Bruddgrense (NS-EN 1995-1-1):** bøyning med k<sub>h</sub> og k<sub>crit</sub>, skjær med k<sub>cr</sub>, og trykk vinkelrett på fiber ved opplegg med k<sub>c,90</sub>. Reduksjon av skjærkraften ved opplegg er valgfri og står under «Avansert».
- **Bruksgrense:** momentan nedbøyning og sluttnedbøyning med k<sub>def</sub>, mot valgt krav (standard spenn/300, som er et prosjektvalg og ikke et standardkrav). Skjærdeformasjon er ikke med i kontrollen; programmet viser et anslag på hva den betyr.
- **Materiale:** fasthetsklasser etter NS-EN 14080, γ<sub>M</sub> = 1,15, k<sub>mod</sub> og k<sub>def</sub> etter klimaklasse.
- **Oppleggskrefter:** dimensjonerende og karakteristiske verdier per opplegg, og minste endeoppleggskraft. Ved 3 opplegg kan nyttelast i bare ett felt gi løft i endeopplegget.

Alle formler, faktorer og standardverdier står med kilde og status i programmet, under «Kilder».

## Kilder

Hver verdi og regel i programmet er ført i `js/kilder.js` med kilde, punkt og én av fire statuser:

| Status | Betydning |
|---|---|
| Lest i kilden | Verdien er lest direkte i kilden som er oppgitt. |
| Kontrollert mot sekundærkilde | Verdien tilhører en standard som ikke er lest, og er sammenlignet med en kilde som gjengir standarden. |
| Programmets antakelse | Programmets eget valg eller forenkling. |
| Ikke kontrollert | Verdien er ikke funnet igjen i noen lest kilde. |

**Standardene er ikke lest:** NS-EN 1990, NS-EN 1991-1-1, NS-EN 1991-1-3, NS-EN 1995-1-1 og NS-EN 14080 med nasjonale tillegg. Verdiene derfra er sammenlignet med sekundærkilder, først og fremst «Limtreboka – Beregningseksempler» (2018) og Byggforskserien. Moelvens brosjyre er lest i sin helhet.

Slik vises det på siden:

- **Kilderegisteret** har én linje per kilde med nummer, type, tittel, utgave og om kilden er lest: «Lest helt eller delvis», «Bare lest som sammendrag» eller «Ikke lest». Trykk på linjen for å se hva kilden brukes til, merknad og lenke. Merknaden sier om hele kilden eller bare et utdrag er lest.
- **«Verdier og hvor de kommer fra»** er delt i én sammenleggbar gruppe per emne. Overskriften viser antall verdier og antall per status. Filteret på status åpner gruppene som har treff. En verdi som bare brukes i et orienterende anslag, er merket med det.
- Små merker som «K3» viser til kilderegisteret og åpner riktig kilde. Merket «egen» viser til en antakelse i oversikten over verdier. Merket «brukervalgt» i mellomregningen betyr at en standardverdi er endret i skjemaet; verdien har da ingen kilde i programmet.

## Kvalitetssikring

Programmet slutter med en kvalitetssikring i fem trinn:

1. **Automatisk kontroll** av statikk, kontrollregning, resultat, forutsetninger, tabell, videre prosjektering og kildestatus. Hvert punkt får status OK, til orientering, advarsel eller feil. Feil og advarsler står først, under «Krever oppmerksomhet». Punkter som er OK, vises på én linje og kan åpnes.
2. **Kontrollregning med håndformler:** hver størrelse regnes på nytt med lukkede formler, uavhengig av programmets numeriske statikk, og avviket vises. Kontrollregningen bruker de samme faktorene og materialverdiene som programmet, så feil i grunnlagsdataene oppdages ikke her.
3. **Oppleggskrefter** til søyle og fundament, medregnet løft.
4. **Manuell sjekkliste** som krysses av. Programmet krever ikke at alle punkter er krysset av; antallet lagres med signeringen og står på utskriften.
5. **Signering** med «Utført av» og «Kontrollert av». Det kan ikke signeres så lenge den automatiske kontrollen viser feil, eller når kontrolldatoen er før datoen for utført. Advarsler skal kommenteres under «Merknader og avvik»; programmet kontrollerer ikke at det er gjort.

Signeringen lagrer et fingeravtrykk av inndata, tverrsnitt og programversjon, og et eget avtrykk av feltene og sjekklisten. Etter signering er feltene og sjekklisten låst. Signeringen blir ugyldig og må gjøres på nytt når

- inndata eller tverrsnitt endres,
- programmet er oppdatert til en ny versjon (meldingen sier at inndata er uendret), eller
- navn, datoer, merknader eller sjekkliste i nettleserens lagring ikke lenger stemmer med det som ble signert. Dette er en enkel konsistenskontroll, ikke en sikring mot endring.

Er siden åpen i flere faner, leser fanene inn hverandres endringer. En signering fra en annen fane skrives ikke over.

Inndata, sjekkliste og signering lagres bare i nettleseren på maskinen (localStorage). Ingenting sendes noe sted. Signeringen er et notat i nettleseren og ingen elektronisk signatur.

## Utskrift

Knappen «Skriv ut beregningsark» gir et A4-oppsett i én kolonne med prosjekthode, alle resultater, mellomregning, kilder og kvalitetssikring. Sammenfoldede deler åpnes og filteret i verdioversikten slås av før utskrift, og begge deler settes tilbake etterpå. Standardtilfellet blir ca. 25 sider, der kilderegisteret og verdioversikten er ca. 12. Skriv ut til PDF for å arkivere beregningen sammen med signeringen.

## Avgrensninger

Programmet er et hjelpemiddel, ikke ferdig prosjektering. Dette er **ikke** kontrollert:

- søyler, fundamenter og avstivning
- innfesting mot vegg, forankring mot løft og forbindelser
- bjelkelaget og taksperrene
- vind, punktlaster, linjelaster, utkraging av drageren og ulike feltlengder
- snøopphopning mot høyere vegg og ras fra tak over (må legges inn med formfaktoren)
- brann, hull og utsparinger

Standardene er ikke lest, se «Kilder». Verdier med status «Programmets antakelse» og «Ikke kontrollert» må vurderes særskilt i hvert prosjekt. k<sub>cr</sub> og andre nasjonalt bestemte parametre må sjekkes mot gjeldende nasjonalt tillegg av den som bruker resultatet.

> Resultatene skal kontrolleres av ansvarlig prosjekterende.

## Filer

| Fil | Innhold |
|---|---|
| `index.html` | Siden: skjema, resultat, kilder og kvalitetssikring |
| `css/style.css` | Utseende, lys og mørk modus, smale skjermer og utskrift |
| `css/figur.css` | Utseendet til figurene og verdiboksen i diagrammet |
| `js/app.js` | Kobler skjema, beregning, figurer, kilder og kvalitetssikring. Lagrer i nettleseren |
| `js/calc.js` | Statikk og kontroller |
| `js/data.js` | Moelvens tabeller, limtreklasser, faktorer og programversjon |
| `js/draw.js` | Figurer og diagrammer (SVG) |
| `js/kilder.js` | Kilderegister og oversikten over verdier med kilde og status |
| `js/ks.js` | Automatisk kontroll, håndformler, sjekkliste og fingeravtrykk |
| `test/calc.test.mjs` | Tester av beregningen mot håndregning |
| `test/kilder.test.mjs` | Tester av kilderegisteret |
| `test/ks.test.mjs` | Tester av kvalitetssikringen |
| `tools/serve.mjs` | Lokal server for `npm start` |
| `tools/sammenlign-tabell.mjs` | Sammenligner Moelvens tabeller med beregningen |
