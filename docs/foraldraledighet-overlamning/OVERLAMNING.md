# Föräldraledighetsplaneraren – överlämning till Claude Code

Det här dokumentet beskriver vad som ska byggas, utifrån designen i Design-ytan *Föräldraledighetsplaneraren*:
https://claude.ai/artifact/P2kUkeRpUBmQtnJEXf5d2t

Lägg hela mappen `foraldraledighet-overlamning/` i repot (till exempel under `docs/`). Den innehåller den här filen, `design-tokens.json` och designen under `design/`. Ursprungsprompten finns i *Prompt Claude Design – Föräldraledighetsplaneraren.md*.

> **Viktigt:** Belopp, regelvärden och procentsatser i designen är exempeldata. Varje regelvärde ska verifieras mot källan innan det används (se avsnitt 8). Beräkningarna i prototypen är förenklade för att visa beteendet och är **inte** en referensimplementation.

---

## 1. Produkten i en mening

En desktop-app (Electron, macOS och Windows, fönster från 1280×800) där blivande föräldrar i Sverige svarar på frågor, får en optimerad plan för föräldraledigheten, justerar den i en kalender eller tidslinje och ser hur pengar, regler, pension och kompensation mellan parterna påverkas – direkt.

## 2. Skärmar och var de finns i designen

Sidorna i Design-ytan heter Designsystem, Onboarding, Huvudvyer, Mörkt läge och Tillstånd.

| Skärm | Rityta (fil) | Route-förslag | Interaktiv i prototypen |
|---|---|---|---|
| Start, tomt läge | Main | `/` | länkar |
| Guide: Om dig | ObOmDig | `/onboarding/:person/om-dig` | – |
| Guide: Barnet | ObBarnet | `/onboarding/:person/barnet` | Ja/Nej fäller ut fält |
| Guide: Inkomst | ObInkomst | `/onboarding/:person/inkomst` | – |
| Guide: Arbetsgivare | ObArbetsgivare | `/onboarding/:person/arbetsgivare` | – |
| Guide: Semester | ObSemester | `/onboarding/:person/semester` | – |
| Guide: Tidig start | ObTidigStart | `/onboarding/:person/tidig-start` (bara den som föder) | – |
| Övergång partner | ObPartner | `/onboarding/partner` | länkar |
| Hushållet: kommun och utgifter | ObKommunUtgifter | `/onboarding/hushall/1` | – |
| Hushållet: buffert, prioritet, förskola | ObBuffertForskola | `/onboarding/hushall/2` | – |
| Hushållet: fördelning och kompensation | ObFordelning | `/onboarding/hushall/3` | – |
| Rangordning av mål | ObMal | `/onboarding/mal` | ordna med pilar |
| Sammanfattning | ObSammanfattning | `/onboarding/klart` | – |
| Räknar fram planen | ObLaddar | (modal/övergång) | – |
| Plan – översikt | Plan / PlanMork | `/plan` | **dragbar tidslinje med omräkning** |
| Kalender – månad | Kalender / KalenderMork | `/kalender/manad/:yyyy-mm` | händelsefilter |
| Kalender – vecka | KalenderVecka | `/kalender/vecka/:yyyy-Www` | **markera dagar, byt dagtyp, omräkning** |
| Kalender – år | KalenderAr | `/kalender/ar/:yyyy` | – |
| Ekonomi – månader | Ekonomi | `/ekonomi` | – |
| Ekonomi – kompensation | Kompensation | `/ekonomi/kompensation` | **princip, omräkning, avstämning** |
| Scenarier | Scenarier | `/scenarier` | – |
| Händelser | Handelser | `/handelser` | filter, bocka av |
| Export | Export | modal över aktuell vy | – |
| Inställningar och regler | Installningar | `/installningar` | – |
| Tillstånd | Tillstand | – (referens) | – |
| Engelska strängar | EngelskaStrangar | – (layoutregler) | – |

Komponenterna **Sidebar** och **Stepper** är egna ritytor och återanvänds i alla vyer.

### 2.1 Designen i paketet

- `design/bilder/` – en referensbild per skärm (filnamnet = ritytans namn). Bilderna är nedskalade (cirka 70 %) och togs under granskningen, så små detaljer kan vara något äldre än källfilerna. **Källfilerna och Design-ytan gäller.**
- `design/kalla/` – källkoden för varje rityta (`.dc.html`) och `canvas.json`, som visar hur ritytorna ligger på sidorna. Filerna är prototyper i Claude Designs komponentformat: HTML med inline-stilar och en liten logikklass (`class Component extends DCLogic`, `renderVals()` ger värdena till `{{ … }}` i mallen, `<sc-for>` och `<sc-if>` styr upprepning och villkor, `<dc-import>` monterar Sidebar och Stepper). Körtiden `support.js` ingår inte, så de går inte att öppna direkt i en webbläsare.
- Använd källfilerna som **facit för utseende och beteende**: exakta mått, färger, texter, tillstånd och interaktionslogik. Bygg om dem som riktiga React-komponenter med tokens – kopiera inte markupen rakt av.
- Logik värd att läsa: `Plan.dc.html` (dra och släpp, gränser, länkade perioder, ångra, regelkontroll, omräkning), `KalenderVecka.dc.html` (markering och dagtypsbyte), `Kompensation.dc.html` (kompensationsformler, avstämning) och `Handelser.dc.html` (filter).
- Vill du ha bilder i full upplösning: öppna Design-ytan och välj Share › Export (PNG, PDF eller HTML per sida).

## 3. Rekommenderad teknik (förslag – ändra fritt)

- Electron + Vite + React + TypeScript.
- Tillstånd: Zustand eller Redux Toolkit. Beräkningsmotorn ska vara **ren TypeScript utan UI-beroenden** (`/engine`), så att den går att enhetstesta och köra i en worker.
- Datum: `date-fns` eller `Temporal`, med svensk helgdagsberäkning i egen modul (påsk, midsommar, alla helgons dag).
- i18n: `i18next` med `sv` och `en`. Formatera belopp med `Intl.NumberFormat`, aldrig med hårdkodade mellanslag.
- Lagring: en hushållsfil (JSON) på vald plats och autosparning. Export/import av hushåll är samma fil.
- Optimering: körs i en worker med förloppsrapportering (se ObLaddar och Tillstånd → ”Laddning under optimering”).

## 4. Designsystem

- Alla färger, typsnitt, radier och mått finns i `design-tokens.json`, både ljust och mörkt läge.
- Typsnitt: Newsreader för rubriker och Inter för gränssnittet (siffror med `tabular-nums`).
- **Färg bär aldrig information ensam.** Varje dagtyp har färg, mönster (rand eller prickar) och förkortning. Varning har en triangel, fel en cirkel med kryss och antagna värden en flagga.
- Föräldrar markeras med initialmärke och en vänsterkant i accentfärgen. Barn markeras med märke (B1, B2) och en färgnyans.
- Klickytor är minst 44 px. Fokus visas med `outline: 3px solid #8DB7A6`.
- Under `prefers-reduced-motion` stängs spinner och shimmer av, och drag-förhandsvisning animeras inte.

## 5. Interaktioner som ska byggas exakt

### 5.1 Tidslinjen i Plan – dra och släpp (rityta Plan)
- Spår per förälder. Ett tomt spår betyder arbete. Barnets spår visar förskola och milstolpar (födsel, 1 år, 15 mån).
- **Flytta:** dra perioden. **Ändra längd:** dra i vänster- eller högerkanten (handtag syns vid hover och fokus).
- **Snäpp till hela veckor.** Lägsta längd är en vecka.
- **Gränser:** en period kan inte överlappa en annan period på samma spår. Den stannar mot grannen.
- **Länkade perioder:** dubbeldagar finns på båda spåren och flyttas tillsammans.
- **Låsta perioder** (till exempel dagarna vid födsel) går inte att dra. Ett klick visar varför. Valfri period kan låsas och låsas upp i infoytan under spåren. Låsta perioder respekteras av ”Optimera resten”.
- **Under drag** visas en etikett med datum och antal veckor ovanför perioden.
- **Efter släpp** räknas allt om direkt: nyckeltal, stapeldiagram, buffert och regelkontroll. En toast beskriver ändringen och effekten, till exempel ”Robin: föräldrapenning 100 % förlängd 2 v · −3 800 kr netto, −10 FP-dagar”. Toasten har Ångra.
- **Ångra:** en historik med minst 20 steg. ”Återställ optimerad plan” visas när planen har ändrats för hand, och scenariofliken märks med ”· ändrad”.
- **Tangentbord:** perioden är en knapp. Vänster- och högerpil flyttar en vecka, Skift + pil ändrar längden. Varje period har en `aria-label` med datum och instruktion.
- Perioder med regelbrott får en orange (varning) eller röd (fel) ram och ikon. Listan ”Regelkontroll” under spåren förklarar varför.

### 5.2 Kalender – månad (rityta Kalender)
- Varje dag har två rader, en per förälder, med dagtyp, förkortning och initial. Röda dagar har röd siffra och namn. Händelser visas som ikoner med tooltip.
- Markera med dra eller skift-klick. Då öppnas sidopanelen med dagtyp, omfattning (1/1, ¾, ½, ¼, ⅛ som fyllnadsgrad), dagar per vecka, veckodagsmönster, dubbeldag och lås.
- Regelbrott visas i cellen och i panelen, med förslag på åtgärd (”Börja 30 jun i stället”).
- Räknarna i panelen visar sjukpenningdagar, lägstanivå, reserverade dagar, dubbeldagar, semester, semesterintjänande (dag X av 120) och föräldralön (dag X av 360).

### 5.3 Kalender – vecka (rityta KalenderVecka)
- Sju kolumner. Helgen är smalare. En rad per förälder och en rad med händelser i klartext.
- Cellen visar dagtyp, omfattning och netto för dagen. Dagar vid födsel är låsta.
- Markera genom att dra över dagar, eller med klick och skift-klick (Enter och Skift+Enter med tangentbordet).
- Panelen ”Ändra till” väljer dagtyp och omfattning, och Tillämpa räknar om veckans netto och räknarna. Ångra finns i toasten.
- Dubbeldag kräver att båda är lediga. Annars visas ett fel som namnger dagarna.

### 5.4 Händelser (rityta Handelser)
- Grupperade per period och filtrerbara per kategori: deadline, regelgräns, arbetsgivare, barnhälsa, förskola och röd dag.
- Kan bockas av, och avklarade kan döljas. Den närmaste deadlinen lyfts fram överst.
- Alla datum härleds ur planen och räknas om när planen ändras.

## 6. Kompensation mellan föräldrarna (rityta Kompensation och ObFordelning)

Användarens val, som också är standard i appen:

| Fråga | Val |
|---|---|
| Princip | **Dela bortfallet proportionellt** (alternativ: full kompensation, 50/50 i kronor, ingen) |
| Gemensamma utgifter under ledigheten | **Efter normala nettoinkomster** (fast andel som före ledigheten) |
| Pension | **Månadsvis insättning** till den lediges eget sparande |
| Avstämning | **Ja, varje månad** mot faktiska utbetalningar |

### 6.1 Definitioner per månad *m*
- `An`, `Rn` – normal nettoinkomst före ledigheten (från guiden, justerat för planerade lönehöjningar).
- `Am`, `Rm` – nettoinkomst månad *m* enligt planen: lön + föräldrapenning + **arbetsgivarens föräldralön** + semesterlön − skatt.
- `N = An + Rn`, `sA = An / N`, `sR = Rn / N`.
- `PA`, `PR` – uppskattat förlorat pensionskapital månad *m* (allmän pension och tjänstepension utöver det arbetsgivaren täcker).

### 6.2 Överföring `T` (positiv = Robin → Alex)

| Princip | Mål för Alex efter utjämning `A*` |
|---|---|
| Proportionell | `A* = An · (Am + Rm) / N` – båda behåller samma andel `f = (Am + Rm) / N` |
| Full | Den med störst relativt bortfall återställs till sitt normala netto, och den andra står för resten |
| 50/50 | `A* = An − (N − Am − Rm) / 2` |

`T = A* − Am`, och `R* = Am + Rm − A*`.

### 6.3 Pensionsinsättning `P` (positiv = Robin betalar in till Alex sparande)
- Proportionell: `P = PA · sR − PR · sA`
- Full: `P = PA − PR`
- 50/50: `P = (PA − PR) / 2`

### 6.4 Gemensamma utgifter
- Alex betalar `E_m · sA` och Robin `E_m · sR`, där `E_m` är månadens utgifter inklusive förändringar från datum (till exempel förskoleavgift).
- Kolumnen ”Kvar A / R” = netto efter utjämning − utgiftsandel − egen pensionsinsättning. Negativa värden markeras, och då tas pengar från bufferten.

### 6.5 Dynamik och avstämning
- Kompensationen är en **härledd vy** av planen och räknas om vid varje planändring (drag i tidslinjen, ändring i kalendern, nytt scenario).
- Månader före ”idag” är **avstämda** och fryses. De räknas på faktiskt netto som användaren matar in (lönebesked, utbetalning från FK). Skillnaden mot det som planerades `Σ(T_faktiskt − T_planerat)` läggs på nästa överföring som ”att reglera”.
- Ändrade framtida månader markeras ”Ändrad”, och en banner talar om hur många som räknats om.
- Om föräldralönen kan krävas tillbaka (återgångskravet i mallen uppfylls inte) ska kompensationen räknas om och en varning visas.
- Beloppen avrundas till hela tiotal kronor.

### 6.6 Kontrollvärden från prototypen
Exempelhushållet, proportionell princip, läget 1 dec 2027, normalt netto 34 200 / 49 000:
- Juni 2027 (faktiskt 27 180 / 46 100): båda behåller 88 %, R → A 2 940 kr, pension → A 1 470 kr.
- Feb 2028 (planerat 34 200 / 40 800): båda behåller 90 %, A → R 3 370 kr, pension → R 1 500 kr.
- Avstämningen för jun–nov ger +320 kr att reglera i december.

Värdena kommer från förenklade nettosiffror och ska bara användas för att testa formlerna.

## 7. Datamodell (förslag)

```ts
type ParentId = 'p1' | 'p2';
type DayType = 'fp_sjp' | 'fp_lag' | 'dubbel' | 'semester' | 'sparad_sem' | 'tjl' | 'tfp_fodsel' | 'arbete' | 'ledig';
type Grade = 1 | 0.75 | 0.5 | 0.25 | 0.125;

interface Household {
  id: string; locale: 'sv' | 'en'; municipality: string; churchFee: Record<ParentId, boolean>;
  parents: Parent[]; children: Child[];
  expenses: { monthly: number; changes: { from: string; label: string; delta: number }[] };
  buffer: number; priority: ParentId | null; preschoolStart: string;
  goals: ('ledighet' | 'ersattning' | 'balanserat')[];           // rangordnad
  costSplit: { kind: 'proportional_net' | 'equal' | 'custom' | 'joint'; customShareP1?: number };
  compensation: { principle: 'proportional' | 'full' | 'half' | 'none'; includeEmployerTopUp: boolean; pension: 'monthly' | 'lump' | 'none'; reconcile: boolean };
  scenarios: Scenario[]; mainScenarioId: string;
  ruleOverrides: RuleOverride[]; assumptions: Assumption[];      // ”Vet inte än”
  reconciliations: { month: string; actualNet: Record<ParentId, number> }[];
}
interface Parent {
  id: ParentId; name: string; birthDate?: string; role: 'birthing' | 'other';
  income: { monthly: number; bonusYearly?: number; benefits: { kind: string; monthlyValue: number }[]; business?: { kind: 'ef' | 'ab'; income: number; dividend?: number }; raises: { from: string; pct: number }[] };
  employer: EmployerTerms; vacation: { savedByYear: Record<string, number>; annual: number; earningYear: 'apr-mar' | 'calendar' };
  earlyStart?: { mode: 'earliest' | 'date' | 'none'; date?: string };
}
interface EmployerTerms {
  templateId: string; parentalPay: { pct: number; capPBB: number; maxDays: number; withinMonths: number };
  returnRequirementMonths: number; pensionDuringLeaveMonths: number;
  vacation: { maxSavePerYear: number; maxSaved: number; oldestFirst: boolean };
  deductionMethod: string; maxPeriodsPerYear: number; noticeMonths: number; overridden: string[];
}
interface Child { id: string; label: string; due: string; born?: string; balances?: { sjp: number; lag: number; reserved: Record<ParentId, number> } }
interface Segment { id: string; parent: ParentId; childId: string; type: DayType; start: string; end: string; grade: Grade; daysPerWeek: number; weekdays: number[]; locked: boolean; linkId?: string }
interface Scenario { id: string; name: string; segments: Segment[]; createdAt: string; source: 'optimized' | 'manual' }
interface Assumption { path: string; assumedValue: unknown; note: string }
interface RuleOverride { year: number; key: string; value: number; source?: string }
```

## 8. Beräkningsmotor och regler

Föreslagna moduler: `rules/` (värden per år och källa), `calendar/` (helgdagar och veckor), `income/` (SGI, föräldrapenning, föräldralön, semesterlön, skatt), `balances/` (dagar per barn och förälder), `validation/` (regelkontroller), `optimizer/`, `compensation/` och `events/`.

**Regler att verifiera mot källan innan bygget** (prototypens värden är exempel):

| Område | Exempel i designen | Källa att kontrollera |
|---|---|---|
| Dagar per barn, fördelning sjukpenning/lägsta, reserverade dagar | 480 (390 + 90), 90 reserverade | Försäkringskassan, Socialförsäkringsbalken |
| Dubbeldagar: antal och åldersgräns | 60, till 15 mån | Försäkringskassan |
| Dagar efter 4 år | högst 96 | Försäkringskassan |
| Sjukpenningnivå och tak (SGI) | 80 % × 0,97, 10 PBB | Försäkringskassan |
| Lägstanivå | 180 kr/dag | Försäkringskassan |
| Prisbasbelopp per år | 2027 ”saknas – uppskattat” | SCB / regeringen |
| Tidigaste start för den som föder | 60 dagar före beräknat datum | Försäkringskassan |
| Tillfällig föräldrapenning vid födsel | 10 dagar, tidsfönster | Försäkringskassan |
| Antal ledighetsperioder per år | 3 (kan avtalas fler) | Föräldraledighetslagen, avtal |
| Anmälan till arbetsgivaren | 2 månader | Föräldraledighetslagen |
| Semesterlönegrundande frånvaro | 120 dagar per intjänandeår | Semesterlagen |
| Kommunal- och regionskatt, statlig skatt | exempel 30,20 % | Skatteverket |
| Barnårsrätt | ingår i pensionsuppskattningen | Pensionsmyndigheten |
| Föräldralön och premier per avtal | mallvärden | Respektive avtal (ITP, Hoist) |

**Regelkontroller som prototypen visar** (bygg dem som rena funktioner som returnerar `{ level: 'error' | 'warning', message, segmentIds, fix? }`):
- Fel: dubbeldagar efter 15 mån; fler dubbeldagar än tillåtet; den andra föräldern tar föräldrapenning före födseln; den som föder börjar tidigare än 60 dagar före beräknat datum; fler dagar uttagna än saldot; bufferten räcker inte; fler perioder per år än arbetsgivaren tillåter; dagar vid födsel krockar med föräldrapenning samma dag.
- Varning: båda lediga samma dag räknas som dubbeldagar; underskott som täcks av bufferten; semesterintjänande upphör efter 120 dagar; antagna värden (”Vet inte än”); regelvärden saknas för ett år.

## 9. Tillstånd som ska finnas

- Tomt läge, både utan hushåll och utan plan.
- ”Vet inte än”-flaggor överallt där värdet används.
- Saknade regelvärden som banner, och i cellen som ”Uppskattat”.
- En plan som inte går att lösa: 2–3 konkreta förslag med effekt.
- Laddning under optimering, där låsta segment visas och resten är skelett.
- Ansvarsfriskrivning i sidfot och sidomeny, och vid ”Skapa min plan” och export.
- Manuellt ändrad plan: märkning, Återställ och Ångra.

## 10. Språk

- Svenska är källspråk. Layoutreglerna finns på ritytan EngelskaStrangar: knappar har aldrig fast bredd, stegaren och tabellrubriker får radbryta och nyckeltalsetiketter får gå på två rader.
- Termlista (sv → en): föräldrapenning → parental benefit · lägstanivå → lowest level · dubbeldag → double day · föräldralön → employer top-up · tjänstledig → unpaid leave · tillfällig föräldrapenning vid födsel → days at birth · sparad semester → saved vacation · buffert → buffer · kompensation → compensation · avstämning → reconciliation · ”Vet inte än” → ”Not sure yet”.

## 11. Tillgänglighet (WCAG AA)

- Textkontrast är minst 4,5:1, även för små grå etiketter. Kontrollera dagtypernas förkortningar mot sin bakgrund.
- Allt som går att dra går också att göra med tangentbordet (5.1, 5.3). Använd riktiga `button`, `input` och `label`.
- Ändringar av nyckeltal och omräkningar meddelas med `aria-live="polite"`.
- Kalendern har `role="grid"` med cellbeskrivningar som ”Robin, tisdag 29 juni: dagar vid födsel, regelbrott”.

## 12. Öppna frågor att besluta

1. Robins sex delar i guiden återanvänder samma skärmar som Alex – ska den andra föräldern kunna svara på egen dator och slås ihop via hushållsfilen?
2. Hur långt fram planeras, och hur hanteras sparade dagar till 12 år?
3. Skattetabell eller förenklad skattesats per kommun för månadsnetto, och hur visas slutlig skatt och kvarskatt?
4. Optimeringsmodell: heuristik eller MILP? Hur viktas målen (rangordningen) mot varandra?
5. Kompensation: ska normalt netto räknas upp med planerade lönehöjningar för den lediga? (Rekommenderat: ja.) Ska arbetsgivarens pensionspremier under ledigheten minska pensionsinsättningen? (Rekommenderat: ja, det gör prototypen.)
6. Ska avstämning kunna läsa in lönebesked (PDF) automatiskt, eller räcker manuell inmatning?

## 13. Förslag på första milstolpar för Claude Code

1. Skelett: Electron, React och routing, med tokens som CSS-variabler, ljust och mörkt läge, Sidebar och Stepper.
2. Datamodell, autosparning, hushållsfil, import och export.
3. Onboarding med alla sektioner, ”Vet inte än” och sammanfattning.
4. Beräkningsmotorn med regler per år och enhetstester – börja med saldon och dagtyper, sedan inkomst och skatt.
5. Planvy med tidslinje (dra och släpp, ångra) och regelkontroll.
6. Kalendrarna (månad, vecka, år) med samma segmentmodell.
7. Ekonomi och kompensation med avstämning.
8. Scenarier, händelser, export (PDF, ics, CSV) och inställningar.
9. Optimering i en worker.
