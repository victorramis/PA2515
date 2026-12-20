# Prompt till Claude Code: Föräldraledighetsplaneraren (v2)

Du ska bygga **Föräldraledighetsplaneraren**, en desktop-app i Electron (macOS och Windows) som hjälper ett hushåll i Sverige att planera föräldraledighet. Användaren svarar på ett frågebatteri, får en optimerad plan och justerar den i en tidslinje och i kalendrar. Hen ser direkt hur pengar, regler, semester, pension och kompensation mellan föräldrarna påverkas. All beräkning sker lokalt och ingen data lämnar datorn.

Beställaren är inte utvecklare. Förklara på enkel svenska vad du har gjort och hur man kör appen, och fråga när ett beslut är hans (se §2).

---

## 0. Underlag och vad som gäller vid konflikt

Repot innehåller `docs/foraldraledighet-overlamning/`:
- `OVERLAMNING.md` – överlämningen från designen: skärmar, routes, interaktioner, kompensationsformler och datamodell.
- `design-tokens.json` – färger (ljust och mörkt läge), dagtyper, typsnitt, radier, mått och rörelse.
- `design/bilder/` – en referensbild per rityta. `design/kalla/` – källfilerna `.dc.html` och `canvas.json`.

**Ordning vid konflikt:**
1. Den här prompten (beslut, regler, beräkningar).
2. `OVERLAMNING.md`.
3. Källfilerna i `design/kalla/`, som är facit för **utseende, texter och interaktion** men **inte** för beräkningar. Prototypens siffror är exempel.
4. Bilderna.

Läs alla fyra innan du börjar. Lista sedan avvikelser du hittar mellan dem, och skicka listan till mig innan etapp 1 är klar.

## 1. Arbetssätt

- Använd **Plan mode** för varje etapp. Visa planen, vänta på mitt OK, och bygg först därefter.
- Skriv och underhåll en `CLAUDE.md` med arkitektur, kommandon, konventioner och beslutslogg.
- Använd git med en commit per avslutad deluppgift och en tagg per etapp.
- När en etapp är klar: kör alla tester, starta appen och beskriv i 3–5 punkter vad jag kan klicka på och prova. Ange exakt vilket kommando som startar appen.
- **Regelvärden:** hämta varje belopp och varje lagregel från källan (Försäkringskassan, Skatteverket, Pensionsmyndigheten, SCB, riksdagen.se) med webbsökning. Ange källa, URL och hämtningsdatum i regelfilen. Saknas ett värde ska det markeras `missing` och visas som ”Uppskattat” i appen. Gissa aldrig, och använd aldrig prototypens siffror som facit.
- Är något oklart i en regel, fråga mig i stället för att välja tyst.

## 2. Fattade beslut

| # | Område | Beslut |
|---|---|---|
| 1 | Plattform | Electron + Vite + React + TypeScript (strikt). Paketera med electron-builder för macOS och Windows. |
| 2 | Scenarier | Upp till **5** per hushåll. Duplicera, döp om, gör till huvudplan, ta bort. |
| 3 | Språk | Svenska (källspråk) och engelska i version 1 (i18next). Använd termlistan i OVERLAMNING §10. |
| 4 | Export | PDF, `.ics`, **Excel (.xlsx) och CSV**, samt **underlag till FK och arbetsgivare**: periodlista per förälder och ett utkast till ledighetsanmälan. |
| 5 | Regeldata | Versionerade filer per år, **redigerbara i appen** (Inställningar › Regler). Åsidosatta värden markeras och kan återställas. |
| 6 | Skatt | Full beräkning. Se §6.3. |
| 7 | Dagtyper | Dubbeldagar, lägstanivå och tjänstledighet utan ersättning ingår. Överlåtelse av dagar till andra än föräldrarna ingår **inte** i version 1. |
| 8 | Uttag | Deltid (1, ¾, ½, ¼, ⅛) och veckodagsmönster, t.ex. ledig fredagar. Valfritt antal dagar per vecka (1–7). |
| 9 | Perioder per år | **Varning**, inte fel, när antalet överstiger arbetsgivarens gräns. Gränsen är som standard 3 (FLL), och arbetsgivarmallen kan tillåta fler. *Detta ersätter ”fel” i OVERLAMNING §8.* |
| 10 | SGI | **Hård regel** som standard, men kan stängas av per scenario med en tydlig varning. |
| 11 | Arbetsgivare | Redigerbara mallar: Hoist, ITP/kollektivavtal (generisk), Inga förmåner, Egen. |
| 12 | Pension | Bortfall i kronor visas som nyckeltal. Det vägs **inte** in i optimeringen, men används i kompensationen (§7). |
| 13 | Återgångskrav | **Hård regel.** Planen ska alltid innehålla tillräcklig återgång efter föräldralönen. |
| 14 | Inkomst | Månadslön, årsbonus, förmåner (förmånsvärde), eget företag (EF/AB, inkomst och utdelning) och planerade lönehöjningar. |
| 15 | Utgifter | En månadssumma plus förändringar från datum. |
| 16 | Buffert | Får användas ned till 0, men inte under. |
| 17 | Optimering | Automatiskt förslag + manuell justering med låsning och ”Optimera resten”. |
| 18 | Händelser | Deadlines, regelgränser, arbetsgivargränser, barnhälsa, förskola och skola, röda dagar. |
| 19 | Förskola och skola | Allmänna regler med manuell ändring. Förskola från 1 år, förskoleklass i augusti det år barnet fyller 6 och åk 1 året därpå. |
| 20 | Familj | Version 1: två föräldrar (eller en), **ett barn plus planerade syskon** (parallella saldon per barn). Tvillingar och adoption kommer senare, men datamodellen ska tåla dem. |

**Beslut om öppna frågor i OVERLAMNING §12** (de gäller tills jag säger annat):
1. Den andra föräldern fyller i på samma dator i version 1. Datamodellen ska förberedas för att en förälder kan exporteras och importeras som separat fil (version 1.1).
2. Detaljplanen sträcker sig från 60 dagar före beräknat datum till förskoleklass. Dagar som är kvar därefter visas som ett saldo per barn fram till sista uttagsålder, med en varning före 4-årsgränsen.
3. Preliminär skatt per månad räknas enligt Skatteverkets skattetabell för kommunen. Slutlig skatt räknas med full årsberäkning, och kvarskatt eller återbäring visas per år.
4. Optimeringen är en MILP över veckor (HiGHS via `highs-js`) och körs i en worker. Målen viktas **lexikografiskt efter rangordningen med tolerans**: först optimeras mål 1, sedan mål 2 med villkoret att mål 1 är högst 2 % sämre, och så vidare. Toleransen går att ändra i avancerat läge. Blir lösningstiden längre än 10 s faller optimeraren tillbaka på en heuristik (greedy + lokal sökning).
5. Ja: den lediges normala netto räknas upp med planerade lönehöjningar. Ja: arbetsgivarens pensionspremier under ledigheten minskar pensionsinsättningen.
6. Avstämning sker med manuell inmatning i version 1. PDF-tolkning av lönebesked kommer senare.

## 3. Rättelser och luckor i överlämningen

Åtgärda följande. Det har företräde framför OVERLAMNING:

1. **EmployerTerms är för tunn.** Använd modellen i §5. Den behöver bl.a. två föräldralönesatser (under och över taket), ett krav på hel FP, krav på anställningstid och tillsvidareanställning, sparad semester per intjänandeår, regeln ”inga nya sparade dagar det år man tar ut sparade”, semestertillägg, avdragsmetod och sista dag för semesteransökan.
2. **Regelkontroller som saknas i OVERLAMNING §8** och ska läggas till:
   - SGI-skydd efter 1 år (fel)
   - återgångskrav efter föräldralön (fel)
   - fler än 96 kvarvarande dagar vid 4-årsdagen (varning med åtgärdsförslag, och dagarna räknas som förlorade)
   - föräldralön utanför arbetsgivarens fönster eller på dagar utan hel FP (info: ”ger ingen föräldralön”)
   - sparad semester i fel ordning eller utanför mallens regler (fel)
   - tillfällig föräldrapenning vid födsel utanför tidsfönstret (fel)
   - anmälan till arbetsgivaren senare än 2 månader före start (varning)
3. **Semesterintjänande – verifiera regeln.** OVERLAMNING säger ”120 dagar per intjänandeår” och Hoists handbok ”de första 120 kalenderdagarna”. Kontrollera i semesterlagen (17 §) om gränsen gäller per intjänandeår, per barn eller både och, och modellera exakt efter lagtexten. Det påverkar optimeringen kraftigt, eftersom en ledighet som sträcker sig över två intjänandeår då kan ge fler semesterlönegrundande dagar. Arbetsgivarmallen får ge mer än lagen men aldrig mindre.
4. **Kompensation, principen ”Full”, är otydligt definierad.** Definiera den så här: beräkna det relativa bortfallet `lA = 1 − Am/An` och `lR = 1 − Rm/Rn`. Den med störst `l` återställs till sitt normala netto (`A* = An` eller `R* = Rn`), förutsatt att den andra inte hamnar under sitt eget netto enligt planen minus hela bortfallet. Annars används proportionell fördelning. Principen ”Ingen” ger `T = 0` och `P = 0`. Testa kantfallen: båda lediga, ingen ledig och negativt bortfall.
5. **Designtokens saknar värden för mörkt läge:**
   - `infoBg`, `infoLine`, `infoInk`, `flagBg` och `flagInk` finns bara i ljust läge.
   - Dagtyperna (`dayType.*`) och `arbete`/`ledig` har bara ljusa färger. `arbete.bg #EFECE5` och `ledig.ink #5E645F` fungerar inte på mörk yta.
   - Ta fram mörka varianter med samma nyans och kör en automatisk kontrastkontroll i testerna: förkortningen mot bakgrunden ska klara minst 4,5:1, och UI-gränser minst 3:1. Visa mig förslaget innan du går vidare.
6. **Export** är bara PDF, ics och CSV i OVERLAMNING. Lägg till xlsx och underlaget till FK och arbetsgivare (beslut 4).
7. **Scenarier:** högst 5 (beslut 2). Lägg in den gränsen i UI och datamodell.
8. **Överlåtelse av dagar** ingår inte (beslut 7). Ta bort eventuella spår av funktionen i designen.

## 4. Teknik

- **Tillstånd:** Zustand med `immer`. Ångra/gör om med minst 20 steg per scenario (OVERLAMNING §5.1).
- **Motor:** `/engine` är ren TypeScript utan UI- eller Electron-beroenden. Den körs i en worker (Comlink). Moduler: `rules/`, `calendar/`, `income/`, `tax/`, `balances/`, `validation/`, `optimizer/`, `compensation/`, `events/`, `pension/`.
- **Belopp** räknas i **ören som heltal** och avrundas bara i presentationen. Kompensationen avrundas till hela tiotal kronor.
- **Datum** hanteras som lokala datum (`Temporal.PlainDate` via polyfill, eller date-fns med strängar `YYYY-MM-DD`). Inga `Date`-objekt i motorn.
- **Svenska helgdagar** beräknas i en egen modul: påsk, midsommar, alla helgons dag och halvdagar. Täck 2025–2045 med tester.
- **Tokens:** generera CSS-variabler från `design-tokens.json` i ett byggsteg. Inga hårdkodade färger i komponenterna. Ljust och mörkt läge följer systemet och kan väljas manuellt.
- **Lagring:** en hushållsfil (`.flp.json`) med `schemaVersion` och migreringar. Autosparning med debounce och säkerhetskopia av föregående version.
- **Tester:** Vitest för motorn, Playwright för de interaktioner som ska byggas exakt (OVERLAMNING §5) och axe för tillgänglighet.

## 5. Datamodell

Utgå från OVERLAMNING §7, med följande ändringar och tillägg:

```ts
interface EmployerTerms {
  templateId: 'hoist' | 'itp' | 'none' | 'custom';
  name: string;
  parentalPay: {
    enabled: boolean;
    pctBelowCap: number;  pctAboveCap: number;  capPBB: number;   // Hoist: 10 %, 80 %, 10 PBB
    dailyWageFormula: 'monthly*12/365';
    requiresFullFP: boolean;                                       // Hoist: true
    maxCalendarDays: number; withinMonthsOfBirth: number;          // Hoist: 360, 18
    requiresPermanent: boolean; minEmploymentMonths?: number;
  };
  returnRequirementMonths: number;                                 // Hoist: 6
  pension: { duringLeaveMonths: number; salaryMultiplier: number; tiers: { fromIBB: number; toIBB: number; pct: number }[] }; // Hoist: 18; 12,2; 0–7,5 IBB 4,5 %, 7,5–30 IBB 30 %
  vacation: {
    daysPerYear: number; earningYear: 'calendar' | 'apr-mar';
    maxSavePerYear: number; maxSaved: number; maxSaveYears: number; // Hoist: 5, 25, 5
    oldestFirst: boolean; withSummerOnly: boolean; noNewSaveInWithdrawalYear: boolean;
    accrualDaysDuringLeave: number;                                // standard = lagens värde
    holidaySupplementPct: number;                                  // Hoist: 0,8 % av månadslön per dag
  };
  deductionMethod: 'calendarDay' | 'workDay' | 'fullMonth+grade';  // Hoist: hel månad, deltid ändrar sysselsättningsgraden
  maxPeriodsPerYear: number; noticeMonths: number;                 // 3, 2
  vacationRequestDeadline?: string;                                // Hoist: '04-15'
  overridden: string[];
}
interface Parent { /* som OVERLAMNING, plus: */ isSingle?: boolean; sgiOverride?: number;
  previousChildren: { childId: string; born: string; remaining: { sjp: number; lag: number; reserved: number } }[] }
interface Scenario { /* som OVERLAMNING, plus: */ objectiveTolerance: number; sgiRuleEnabled: boolean; modifiedByHand: boolean }
```

Hoist-värdena kommer från Hoists personalhandbok och pensionsplan (2021). Märk mallen med ”Version 2021-10 – kontrollera mot gällande villkor”. Skriv inte in ITP-värden som du inte har verifierat mot avtalet.

## 6. Beräkningsmotor

### 6.1 Saldon (`balances/`)
- Dagar per barn och förälder: sjukpenningnivå, lägstanivå, reserverade och dubbeldagar. Ensamstående förälder har alla dagar. Tidigare barns kvarvarande dagar räknas in.
- Varje dag med uttag drar `grade` dagar från rätt saldo. Dubbeldag drar från båda föräldrarnas saldon.

### 6.2 Inkomst (`income/`)
- **SGI** enligt FK: lön, bonus och förmåner med tak. Eget företag enligt FK:s regler för EF respektive AB, där utdelning inte räknas.
- **Föräldrapenning** per dag och nivå.
- **Föräldralön** enligt mallen, bara när villkoren är uppfyllda.
- **Lön** med avdrag enligt `deductionMethod`.
- **Semesterlön och semestertillägg.**
- **Tillfällig föräldrapenning vid födsel.**
- **Planerade lönehöjningar** från sitt datum.

### 6.3 Skatt (`tax/`)
- **Månad:** preliminär skatt enligt skattetabellen för kommunen och kyrkoavgift. FK:s skatteavdrag modelleras separat, med ett val för jämkning.
- **År:** full beräkning med kommunal och statlig skatt, grundavdrag och jobbskatteavdrag. Föräldrapenning ger **inte** jobbskatteavdrag, så verifiera reglerna. Visa kvarskatt eller återbäring per år och förälder.
- Testa mot Skatteverkets egna räkneexempel för minst tre inkomstnivåer.

### 6.4 Pension (`pension/`)
- Allmän pension: pensionsgrundande inkomst inklusive föräldrapenning och barnårsrätt, i en förenklad modell med dokumenterade antaganden.
- Tjänstepension enligt mallens premietrappa, med premierna under ledighet fram till `duringLeaveMonths`.
- Resultatet `PA` och `PR` per månad är förlorat pensionskapital jämfört med att arbeta. Det matar kompensationen och nyckeltalet.

### 6.5 Regelkontroll (`validation/`)
Rena funktioner som returnerar `{ level: 'error'|'warning'|'info', code, messageKey, params, segmentIds, dates, fix? }`. `fix` är ett konkret åtgärdsförslag som går att tillämpa med ett klick, t.ex. ”Börja 30 jun i stället”. Implementera listan i OVERLAMNING §8 med rättelserna i §3 ovan. Varje regel har minst ett test för godkänt fall, ett för underkänt fall och ett för gränsfallet.

### 6.6 Optimering (`optimizer/`)
- Variabler per vecka och förälder: dagtyp, omfattning, dagar per vecka, semester och dubbeldag.
- **Hårda villkor:** alla regler på nivån `error`, låsta segment, nettot per månad + buffert ≥ utgifter, och den födandes tidiga start om den är vald.
- **Prioritet:** förälder att prioritera, som ett villkor om minst X % av ledigheten (förval 60 %).
- **Mål:**
  - *Ledighet:* veckor med barnet hemma före förskolestart.
  - *Ersättning:* totalt netto för hushållet, inklusive föräldralön och värdet av semesterintjänande.
  - *Balanserat:* normaliserat viktat snitt av de två.
- **Mönster optimeraren ska kunna hitta:**
  - föräldralön inom fönstret med hel FP
  - lägstanivådagar där bortfallet är minst
  - helgdagar som ger mer ersättning per månad
  - semester som maximerar intjänandet
  - överlapp de första veckorna (dagar vid födsel och dubbeldagar)
  - inget överskott över 96 dagar vid 4 år
- **Resultat:** plan, en förklaring i 3–5 punkter (”Därför ser planen ut så här”) och upp till 2 nästan lika bra alternativ. Visa förloppet i ObLaddar.
- **Prestanda:** omräkning efter en manuell ändring ska ta under 200 ms, eftersom den inte optimerar om. Hela optimeringen får ta högst 10 s, sedan faller den tillbaka på heuristiken.
- **Olösbar plan:** returnera 2–3 lättnader med beräknad effekt, t.ex. ”Öka bufferten med 18 000 kr” eller ”Flytta förskolestart 1 mån” (se Tillstånd).

### 6.7 Kompensation (`compensation/`)
Implementera OVERLAMNING §6 exakt, med definitionen av ”Full” i §3.4. Gör kontrollvärdena i §6.6 till enhetstester. Prototypens siffror ger med formlerna: juni 2027 en överföring R → A på 2 940 kr, februari 2028 A → R på 3 370 kr och en avstämning på +320 kr. Använd dem bara som formeltester. Kompensationen är en härledd vy och lagras aldrig, utom de avstämda månaderna.

### 6.8 Händelser (`events/`)
Härleds ur planen och räknas om när planen ändras: deadlines, regelgränser (födsel, 1 år, 15 mån, 4 år, sista uttag), arbetsgivargränser, BVC och vaccinationer (från en konfigfil med källa), förskola och skola, och röda dagar. Avbockning sparas per händelse-id. Id:t ska vara stabilt, dvs. härlett ur typ, barn och regel, inte ur datum.

## 7. Gränssnitt

Bygg skärmarna och routes enligt OVERLAMNING §2, som riktiga React-komponenter med tokens. Kopiera inte markupen från `.dc.html`. Interaktionerna i OVERLAMNING §5 ska bygg **exakt**. Läs logiken i `Plan.dc.html`, `KalenderVecka.dc.html`, `Kompensation.dc.html` och `Handelser.dc.html`, och skriv en Playwright-test per beskriven interaktion: dra, ändra längd, snäpp till vecka, stoppa mot granne, länkade dubbeldagar, låsning, tangentbord, toast med Ångra, ”· ändrad” och Återställ.

Tillstånd, språk och tillgänglighet följer OVERLAMNING §9–11. Ansvarsfriskrivningen ”Planeringsverktyg, inte råd – kontrollera alltid med FK och din arbetsgivare” visas i sidfoten, vid ”Skapa min plan” och vid export.

## 8. Etapper med klarkriterier

| # | Etapp | Klart när |
|---|---|---|
| 1 | Skelett: Electron, routing, tokens som CSS-variabler (inklusive mörka tillägg och kontrasttest), Sidebar, Stepper, i18n | Appen startar. Alla routes visar tomma vyer i ljust och mörkt läge på sv och en. Avvikelselistan (§0) är levererad. |
| 2 | Datamodell, hushållsfil, autosparning, import/export, migreringar | Ett exempelhushåll går att spara, stänga, öppna och exportera. |
| 3 | Regelfiler 2026–2027 med verifierade källor, helgdagar, saldon, regelkontroll | Alla regeltester är gröna och varje värde har en källa. |
| 4 | Inkomst, skatt, pension | Skattetester mot Skatteverkets exempel är gröna. |
| 5 | Onboarding med alla sektioner, ”Vet inte än” och sammanfattning | Exempelhushållet går att mata in från början till slut. |
| 6 | Plan med tidslinje, ångra och regelkontroll (manuell plan) | Playwright-testerna för §5.1 är gröna. |
| 7 | Kalendrar för månad, vecka och år | Playwright-testerna för §5.2–5.3 är gröna. |
| 8 | Ekonomi och kompensation med avstämning | Kontrollvärdena från §6.7 är gröna. |
| 9 | Optimering i worker, ObLaddar, olösbar plan | Exempelhushållet får en plan inom 10 s som klarar alla hårda regler. |
| 10 | Scenarier (max 5), händelser, export (PDF, ics, xlsx, CSV, FK-underlag), inställningar och regelredigering | Alla exporter öppnas korrekt i sina program. |
| 11 | Paketering, axe-test, prestandakontroll | Installerbara filer för macOS och Windows finns. |

**Exempelhushåll för tester och demo:** enligt designen (Alex och Robin, Vallentuna, barn beräknat till 2027-06-15). Ena föräldern har Hoist-mallen och 15 sparade semesterdagar, och den andra en ITP-liknande mall. Utgifter och normalt netto enligt OVERLAMNING §6.6.

Börja med att läsa underlaget och leverera avvikelselistan. Gå sedan in i Plan mode för etapp 1.
