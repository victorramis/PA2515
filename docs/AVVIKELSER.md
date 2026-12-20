# Avvikelselista – underlaget för Föräldraledighetsplaneraren

Levererad enligt prompten §0: *"Läs alla fyra innan du börjar. Lista sedan avvikelser du hittar mellan dem."*

Jag har läst igenom allt fyra: prompten (v2), `OVERLAMNING.md`, alla 31 källfilerna i `design/kalla/` och `canvas.json`. Bilderna har jag använt som stickprov – källfilerna är detaljrikare och §0 gör dem till facit före bilderna.

**Rangordningen jag använt vid konflikt** (prompten §0): prompten → OVERLAMNING → källfiler → bilder. Där prompten avgör har jag skrivit vad jag gör. Där underlaget är motsägelsefullt *inom* samma nivå, eller där prompten säger en sak och designens synliga text en annan, behöver jag ditt besked. De frågorna är samlade i **avsnitt B** och **avsnitt G**.

---

## A. Redan uppfyllt – inget att göra

Tre punkter i prompten §3 visade sig redan vara åtgärdade i designen. Jag nämner dem så att du vet att de inte kostar något.

| § | Vad prompten säger | Vad jag hittade |
|---|---|---|
| 3.6 | "Export är bara PDF, ics och CSV i OVERLAMNING. Lägg till xlsx och underlaget till FK och arbetsgivare." | Stämmer om `OVERLAMNING.md`, men `Export.dc.html` har **redan** både "Excel / CSV" och "Underlag till FK och arbetsgivare" som egna val. Det är överlämningstexten som ligger efter designen, inte tvärtom. |
| 3.7 | "Scenarier: högst 5. Lägg in den gränsen i UI och datamodell." | `Scenarier.dc.html` säger redan *"4 av 5"* och *"Ni kan ha upp till fem"*. Gränsen finns i UI-texten; den behöver bara in i datamodellen. |
| 3.8 | "Överlåtelse av dagar ingår inte. Ta bort eventuella spår av funktionen i designen." | Noll träffar på "överlåt" i hela paketet. Det finns inga spår att ta bort. |

---

## B. Konflikter jag behöver ditt beslut om

Fyra ställen där prompten §5 och designens synliga text säger olika saker om **Hoist-mallen** och om **hushållsfilen**. Prompten har formellt företräde, men då blir texten i designen fel och måste skrivas om – därför frågar jag i stället för att välja tyst (prompten §1).

### B1. Hoist – högst antal sparade semesterdagar: 25 eller 30?

| Källa | Värde |
|---|---|
| Prompten §5 | `maxSaved: 25` (kommentaren säger "Hoist: 5, 25, 5") |
| `ObArbetsgivare.dc.html` | "Spara upp till 5 dagar per år, **högst 30 sparade**" |
| `ObSemester.dc.html` | "Hoists mall: **högst 30 sparade dagar**, äldsta tas ut först. Dagar äldre än fem år förfaller." |

Designen säger 30 på två ställen, prompten säger 25. Semesterlagens sparregel ger 5 dagar/år i högst 5 år = 25, så 25 är det lagenliga taket och 30 vore ett bättre villkor än lagen (vilket en arbetsgivare får ge). Båda är alltså möjliga.

**Jag föreslår 25** och skriver om de två designtexterna, eftersom prompten är färskare och uttryckligen anger talet. Säg till om Hoist faktiskt har 30.

### B2. Hoist – avdragsmetod: hel månad eller per kalenderdag?

| Källa | Värde |
|---|---|
| Prompten §5 | `deductionMethod: 'fullMonth+grade'` – "Hoist: hel månad, deltid ändrar sysselsättningsgraden" |
| `ObArbetsgivare.dc.html` | "Löneavdrag **per kalenderdag** (4,6 % av månadslönen per dag)" |

Det här är inte en formulering utan två helt olika beräkningar, och skillnaden syns direkt i varje månadsnetto. Jag följer prompten (hel månad + sysselsättningsgrad) och skriver om designtexten.

En sidoanmärkning: "4,6 % av månadslönen per dag" är schablonen för **semesterdagsavdrag**, inte för kalenderdagsavdrag – per kalenderdag brukar vara månadslön × 12 / 365, vilket också är det prompten anger som `dailyWageFormula`. Siffran 4,6 % i designen ser alltså ut att vara fel oavsett vilken metod ni väljer.

### B3. Hushållsfilens filändelse: `.flp.json` eller `.fld`?

| Källa | Värde |
|---|---|
| Prompten §4 | `.flp.json` |
| `Installningar.dc.html` | `~/Dokument/Föräldraledighet/hushall.**fld**` |

Jag följer prompten, men vill flagga en praktisk sak: en **dubbel ändelse** (`.flp.json`) är besvärlig att koppla till appen i electron-builder och macOS visar den ofta som "hushall.flp" ändå. Om du vill att dubbelklick på filen ska öppna appen rekommenderar jag **`.flp`** med JSON-innehåll – samma format, samma läsbarhet, men en ren ändelse. Säg vilket du vill ha; jag ändrar Inställningar-texten därefter.

### B4. Nyckeltalet "Dagar hemma" – vad räknas?

`Plan.dc.html` startar nyckeltalet på 228 / 196 och lägger till differensen, men räknar internt kalenderdagar per segment. `KalenderAr.dc.html` säger samtidigt "Alex 2027: **143 dagar föräldrapenning**". De två talen är inte härledda ur varandra, och underetiketten säger "inklusive semester".

**Jag föreslår:** "Dagar hemma" = **kalenderdagar med barnet hemma**, alltså alla dagtyper utom arbete (föräldrapenning, lägstanivå, dubbeldagar, semester, sparad semester, tjänstledigt, dagar vid födsel). Det matchar etiketten. Uttagna föräldrapenningdagar blir ett eget tal i räknarna. Bekräfta gärna.

---

## C. Motsägelser *inne* i designen som prompten löser

Här har prompten redan avgjort. Jag listar dem så att du ser att designens filer inte var eniga.

1. **Perioder per år – fel eller varning?**
   `Plan.dc.html` (rad 223) kodar det som **fel**: `add('err', n + ':e perioden ... arbetsgivaren tillåter 3')`.
   `Kalender.dc.html` visar samma sak som **varning** – gul banner, "Varning: 4:e perioden i år".
   `OVERLAMNING.md` §8 listar det under **Fel**.
   → Prompten beslut 9 säger **varning**. Jag bygger varning, med åtgärdsförslaget "Slå ihop med period 2" som Kalender-bannern redan visar.

2. **EmployerTerms** – `OVERLAMNING.md` §7 har en tunn modell med en enda `pct`. Prompten §5 har den fylliga. Jag använder prompten §5.

3. **Hoist föräldralön – en eller två satser?** Designen visar bara "10 % upp till 10 PBB" (`ObArbetsgivare`) och "Hoist: 10 % av lönen" (`Ekonomi`). Prompten §5 har två satser: 10 % under taket, **80 % över taket**. Designen är inte fel, bara ofullständig – Alex tjänar 45 000 kr/mån, alltså 540 000 kr/år, vilket ligger under 10 PBB, så bara 10 %-satsen syns i exemplet. Jag bygger båda satserna.

4. **Pensionspremier 12 eller 18 månader?** Ingen konflikt, men lätt att missläsa: `ObArbetsgivare` visar fältet på **12** med texten "Mallens värde: 18 månader", och `Ekonomi.dc.html` bekräftar "efter 18 månader ... enligt Robins avtal och efter 12 enligt Alex (ändrat av dig)". Alltså: mallen = 18, exempelhushållet har en användaröverskrivning till 12. Exempelhushållet ska därför ha `overridden: ['pension.duringLeaveMonths']`.

---

## D. Fel och luckor i `design-tokens.json`

Prompten §3.5 pekar ut att mörkt läge saknar värden. Det stämmer – men jag hittade också **ett verkligt fel i ljust läge** som prompten inte nämner, och en rad färger som prototyperna använder men som inte finns som tokens alls.

### D1. `tfp_fodsel` klarar inte kontrastkravet ens i ljust läge ❗

Vit text `#FFFFFF` på `#2E8A6E` ger **4,22:1**. Kravet är 4,5:1 (OVERLAMNING §11: "Kontrollera dagtypernas förkortningar mot sin bakgrund"). Det är alltså ett tillgänglighetsfel i dagens tokens, inte bara en mörkerlucka, och det syns i varje kalendervy eftersom "10 dgr" ligger på den färgen.

**Förslag:** mörka fyllningen till `#246F58` → **6,02:1**. Samma nyans, skillnaden är knappt synlig.

Alla övriga dagtyper klarar ljust läge med god marginal (5,5–9,4:1). Jag har räknat igenom var och en.

### D2. Mörkt läge – vilka dagtyper som faktiskt behöver nya värden

Prompten säger att *alla* `dayType.*` bara har ljusa färger. Det stämmer, men bara en del av dem behöver ändras. En ljus, mättad fyllning läser bra mot mörk yta; en mörk gör det inte.

Fyllningens kontrast mot mörk yta `#1C211F` (krav 3:1 för UI-gränser):

| Dagtyp | Fyllning | Mot mörk yta | Behöver ny färg? |
|---|---|---|---|
| `fp_sjp` | `#2F64A8` | **2,73** | **Ja** |
| `dubbel` | `#5E4BA8` | **2,37** | **Ja** |
| `tfp_fodsel` | `#2E8A6E` | 3,87 | Ja (pga D1) |
| `arbete` | `#EFECE5` | 13,83 | **Ja** – lyser som en lampa, precis som prompten säger |
| `ledig` | ink `#5E645F` | **2,69** | **Ja** – underkänt, precis som prompten säger |
| `fp_lag` | `#9DB9DF` | 8,11 | Nej |
| `semester` | `#E0A23A` | 7,30 | Nej |
| `sparad_sem` | `#F0C878` | 10,29 | Nej |
| `tjl` | `#B7B0A4` | 7,59 | Nej |

### D3. Förslag på mörka varianter

Samma nyans i varje fall, bara ljusare fyllning och mörk text i stället för vit. Alla värden är uträknade och klarar kraven – siffrorna i högerkolumnerna är de uppmätta.

| Dagtyp | Mörk fyllning | Mörk text | Text/fyllning | Fyllning/yta |
|---|---|---|---|---|
| `fp_sjp` | `#6FA3DE` | `#0C1C33` | 6,48 | 6,19 |
| `fp_lag` | ränder `#9DB9DF` / `#7E9BC6` | `#0E2340` | 5,54–7,83 | 5,74–8,11 |
| `dubbel` | `#A795E4` | `#120C28` | 7,27 | 6,27 |
| `semester` | `#E0A23A` *(oförändrad)* | `#2A1E04` | 7,31 | 7,30 |
| `sparad_sem` | prickar `#9A6510` på `#F0C878` *(oförändrad)* | `#2A1E04` | 10,29 | 10,29 |
| `tjl` | ränder `#C8C2B6` / `#A9A295` | `#1E1B17` | 6,77–9,68 | 6,44–9,21 |
| `tfp_fodsel` | `#5FB89C` | `#04201A` | 7,19 | 6,86 |
| `arbete` | `#262C29` | `#C3C8C3` | 8,39 | *(låg avsiktligt – texten bär informationen, streckad kant markerar ytan)* |
| `ledig` | ingen fyllning | `#9AA09B` | 6,12 mot yta | *(streckad kant)* |
| `forskola` | `#253530` | `#BFE0D3` | 9,09 | *(låg avsiktligt – behöver 1 px kant `#5A7E70`)* |

Och de fem semantiska färgerna som saknas helt i mörkt läge (prompten §3.5):

| Token | Mörkt värde | Kontrast |
|---|---|---|
| `infoBg` / `infoInk` | `#15293D` / `#A9CDF0` | 8,95 |
| `infoLine` | `#5C86B5` | 4,30 mot yta |
| `flagBg` / `flagInk` | `#33260F` / `#F0B86A` | 8,26 |
| `flagLine` *(ny)* | `#8A6A2E` | 3,25 mot yta |

**Detta är förslaget prompten §3.5 ber mig visa innan jag går vidare.** Säg ja så lägger jag in det i `design-tokens.json` i etapp 1, tillsammans med det automatiska kontrasttestet.

### D4. Färger som prototyperna använder men som inte finns som tokens

`Plan.dc.html` och `Kalender.dc.html` definierar egna temaobjekt med namn som inte finns i `design-tokens.json`:

- `brandLine`, `link`, `good` (Plan)
- `cell`, `cellOut`, `sel`, `arbBg`, `arbInk` (Kalender)
- `tipBg` / `tipInk` – heter `tooltipBg` / `tooltipInk` i tokens

Jag harmoniserar namnen när jag genererar CSS-variablerna, och lägger till de som saknas. Inga beslut behövs.

### D5. `warnLine` skiljer sig mellan tokens och prototyperna

`design-tokens.json` ljust: `#F0D3A6`. `Plan.dc.html` och `DesignSystem.dc.html` ljust: `#E8C48E`. Jag läser det som att `#F0D3A6` är bannerns kant och `#E8C48E` nyckeltalskortets – de används på just de ställena. Jag behåller båda, med `#E8C48E` som `warnLine2`.

### D6. Röda dagar och halvdagar

`DesignSystem.dc.html` och `KalenderAr.dc.html` **understryker** siffran på röda dagar (`text-decoration: underline`) och visar halvdag med prickad understrykning. `Kalender.dc.html` (månadsvyn) gör det **inte** – där bär bara den röda färgen informationen, vilket bryter mot "färg bär aldrig information ensam" (OVERLAMNING §4).

Jag följer DesignSystem: understruken siffra i alla tre kalendervyerna. Halvdagar finns bara i DesignSystem och i prompten §4 – ingen kalendervy visar dem – så jag bygger dem i helgdagsmodulen och visar dem med prickad understrykning. Tokens saknar värden för båda; jag lägger till dem.

---

## E. Routes, flöde och navigation

1. **Tre hushållsskärmar, en chip.** `OVERLAMNING.md` §2 ger `/onboarding/hushall/1`, `/2` och `/3`, men `Stepper.dc.html` har en enda chip "Hushållet" för alla tre (alla tre filerna sätter `current="hushall"`). Jag bygger tre routes bakom en chip, med en liten punktindikator så man ser var man är. Flaggar så att du inte blir förvånad.

2. **"6 delar"-chipen pekar fel.** Stepper-chipen för Robin (`p2`) länkar till `ObPartner.dc.html`. I appen ska den gå till `/onboarding/p2/om-dig`. Prototyplänken är en genväg, inget att rätta i designen.

3. **"Tidig start" ska döljas för den andra föräldern.** `OVERLAMNING.md` §2 säger att skärmen bara gäller den som föder, men Stepper visar chipen alltid. Jag döljer den när `role !== 'birthing'`.

4. **Månadskalendern gör mer än OVERLAMNING lovar.** §2 beskriver månadsvyn som bara "händelsefilter", men `Kalender.dc.html` har både filter **och** en full segmentpanel (dagtyp, omfattning, dagar per vecka, veckodagsmönster, lås) plus knappen "Optimera resten". Jag bygger enligt källfilen, som §0 gör till facit.

5. **Export: menypost eller modal?** §2 säger att Export är "modal över aktuell vy", men `Sidebar.dc.html` har Export som en vanlig menypost med egen route. Jag gör menyposten till en knapp som öppnar modalen över den vy man står i – det uppfyller båda.

6. **Sidebar har en hårdkodad badge "2" på Plan.** I appen ska den vara antalet regelbrott, inte en konstant. (I prototypen råkar det stämma: exempelplanen har 2 anmärkningar.)

---

## F. Beräkningar – prototypens formler mot prompten

### F1. Kontrollvärdena i §6.6/§6.7 stämmer ✅

Jag har räknat efter alla fyra för hand innan jag litar på dem som testfall. Alla fyra reproduceras exakt:

| Kontrollvärde | §6.6 säger | Jag får |
|---|---|---|
| Juni 2027, andel kvar | 88 % | 88,08 % ✅ |
| Juni 2027, överföring | R → A 2 940 kr | 2 942 → **2 940** ✅ |
| Juni 2027, pension | → A 1 470 kr | 1 472 → **1 470** ✅ |
| Feb 2028, andel kvar | 90 % | 90,14 % ✅ |
| Feb 2028, överföring | A → R 3 370 kr | −3 371 → **3 370** ✅ |
| Feb 2028, pension | → R 1 500 kr | 1 500 ✅ |
| Avstämning jun–nov | +320 kr | 316,5 → **+320** ✅ |

Den proportionella formeln i prompten §6.2 och prototypens kod ger alltså samma svar, och §6.6 duger som enhetstest rakt av. Bra nyhet – det är det enda stället i underlaget där siffror och formler går ihop.

*(En detalj jag först trodde var ett fel: pensionen 1 500 kr i februari 2028 kräver `PR = 3 650`, alltså **hel** föräldrapenning. Jag läste först segmentet som FP ¾ och fick 1 130 kr. Robin ligger på hel FP till och med månad 12, så 1 500 kr är rätt.)*

### F2. "Full" kompensation saknar skyddsvillkoret

`Kompensation.dc.html` rad 182:

```js
var lA = (AN - Am) / AN, lR = (RN - Rm) / RN;
Astar = lA >= lR ? (lA > 0 ? AN : Am) : Am + Rm - RN;
```

Det är prompten §3.4:s första halva, men utan villkoret *"förutsatt att den andra inte hamnar under sitt eget netto enligt planen minus hela bortfallet. Annars används proportionell fördelning."* Jag implementerar prompten och testar de tre kantfallen den nämner (båda lediga, ingen ledig, negativt bortfall). Prototypen är inte facit här – det slår §0 fast.

### F3. Avstämningen går inte att reproducera med nuvarande datamodell ❗

Prompten §6.5 säger att skillnaden är `Σ(T_faktiskt − T_planerat)`. Prototypen räknar `settle += c.T - plan0.T`, där `plan0` är kompensationen för **ursprungsplanen** – inte för den plan som faktiskt gällde när månaden passerade.

Det spelar roll: ändrar man planen i oktober kan man inte längre räkna ut vad september var *planerad* till. `OVERLAMNING.md` §7 lagrar bara `reconciliations: { month, actualNet }`.

**Jag behöver utöka datamodellen** så att varje avstämd månad fryser sitt planerade värde:

```ts
reconciliations: {
  month: string;
  actualNet: Record<ParentId, number>;
  plannedTransfer: number;   // T_planerat när månaden låstes
  plannedPension: number;     // P_planerat när månaden låstes
}[]
```

Annars blir "att reglera" ett tal som ändrar sig retroaktivt varje gång man rör planen. Det är den enda ändringen i datamodellen jag ser behov av utöver prompten §5.

### F4. Tre förenklingar i prototypen som inte ska byggas

- **Lägstanivådagar drar inga dagar ur saldot.** `Plan.dc.html` har `FPK = { fp: 1, fp75: 0.75, dub: 1, lag: 0 }` – `lag: 0` gör att lägstanivådagar inte minskar något saldo alls. De ska dra från lägstanivåsaldot.
- **Dubbeldagar räknas × 5/7.** Prototypen multiplicerar överlapp med `5/7` för att få "vardagar". Dubbeldagar dras från saldot för varje uttagen dag, oavsett veckodag. Jag räknar faktiska uttagsdagar.
- **Semesterintjänande räknas på två olika sätt.** `Plan.dc.html` räknar 120 **kalenderdagars frånvaro** per intjänandeår, medan räknaren i `Kalender.dc.html` visar "Semesterintjänande 22/120" som om det vore uttagsdagar. Vilket som är rätt hänger på semesterlagen 17 § – se G1.

### F5. Felmeddelandet om dubbeldagar är missvisande

`KalenderVecka.dc.html` säger *"Dubbeldag kräver att båda är lediga – Alex arbetar 28 jun"*, men koden kräver att den andra har `fp` eller `dub`, alltså att den andra tar **föräldrapenning**. Semester är ledighet men inte föräldrapenning, så koden har rätt och texten fel. Jag skriver om den till *"Dubbeldag kräver att båda tar föräldrapenning samma dag"*.

### F6. "Sparad semester" saknas som valbar dagtyp

`Plan.dc.html` använder dagtypen `ssem` (Alex har ett sparad-semester-segment i exempelplanen) och `design-tokens.json` definierar `sparad_sem` med egen prickad fyllning – men **varken** `Kalender.dc.html` **eller** `KalenderVecka.dc.html` har den i sin dagtypslista. Båda har bara `['fp','lag','dub','sem','tjl','arb']`. Man kan alltså se sparad semester i tidslinjen men inte sätta den i kalendern. Jag lägger till den i båda panelerna.

### F7. Veckovyns panel är tunnare än månadsvyns

`Kalender.dc.html` har "Dagar per vecka" och "Veckodagar" i segmentpanelen; `KalenderVecka.dc.html` har bara dagtyp och omfattning. Eftersom segmentmodellen är gemensam bygger jag samma panel i båda. Flaggar så att du vet att veckovyn får mer än prototypen visar.

### F8. Räknaren "Reserverade" ser fel ut

`Kalender.dc.html` visar "Reserverade: Alex **0**, Robin 90". Om båda har 90 reserverade dagar från start, och bara 22 dagar är uttagna, ska Alex inte stå på 0. Troligen ett prototypfel. Jag modellerar 90 per förälder enligt tabellen i `Installningar.dc.html` och socialförsäkringsbalken.

---

## G. Öppna regelfrågor jag inte kan avgöra själv

Dessa kräver källkontroll mot lagtext och myndighet, vilket hör till etapp 3 enligt prompten §8. Jag flaggar dem nu eftersom **G1 påverkar optimeringen kraftigt** och därmed hur jag lägger upp motorn redan i etapp 1.

### G1. Semesterlagen 17 § – gäller 120 dagar per intjänandeår, per barn, eller både och?

Prompten §3.3 ber mig kontrollera det här, och konstaterar själv att det *"påverkar optimeringen kraftigt, eftersom en ledighet som sträcker sig över två intjänandeår då kan ge fler semesterlönegrundande dagar"*.

Underlaget är inte heller entydigt: `OVERLAMNING.md` §8 säger "120 dagar per intjänandeår", `ObSemester.dc.html` säger "de första 120 dagarna **per år**", och `Handelser.dc.html` visar det som en **engångshändelse** ("Semesterintjänandet upphör – 120 dagar", 28 sep 2027). Prompten nämner dessutom att Hoists handbok säger "de första 120 **kalenderdagarna**".

Jag verifierar mot riksdagen.se i etapp 3 och återkommer med lagtexten innan jag modellerar den. Fram till dess bygger jag modellen så att gränsen är en **parameter** (per intjänandeår / per barn / kalenderdagar / uttagsdagar) i stället för en hårdkodad 120:a.

### G2. Hoists 80 % över taket

Prompten §5 anger `pctAboveCap: 80` för Hoist och säger att värdena kommer från personalhandboken 2021. Det syns ingenstans i designen (Alex ligger under taket). Jag kan inte verifiera det mot en källa – Hoists personalhandbok är inte offentlig. Jag märker mallen *"Version 2021-10 – kontrollera mot gällande villkor"* som §5 kräver, och lägger den satsen som `overridden`-bar.

### G3. Prisbasbelopp och skiktgräns för 2027–2028

`Installningar.dc.html` visar redan dessa som "Saknas – uppskattat" respektive "Saknas", och `Tillstand.dc.html` har hela tillståndet för det ("Regler för 2028 är inte fastställda"). Det är alltså designat för att vara tomt. Jag hämtar vad som finns från SCB/regeringen i etapp 3 och markerar resten `missing` enligt prompten §1.

---

## H. En fråga om var appen ska ligga

Repot `victorramis/PA2515` innehåller i dag ett helt annat projekt: `CanteenManagemenWebApp`, en ASP.NET-webbapp med `packages/`-mappen incheckad, plus `Test-cases/` och `dev-tools/`. README säger *"PA2515 – Applied Software Project Management"*.

Jag har lagt underlaget i `docs/foraldraledighet-overlamning/` enligt `OVERLAMNING.md` ("Lägg hela mappen i repot, till exempel under `docs/`"), men innan jag skapar Electron-projektet vill jag veta var det ska bo:

- **A – eget repo.** Renast. Ingen risk att blanda ihop de två projekten, egna beroenden, egen CI, egna taggar. Jag kan be dig skapa repot och sedan flytta dit.
- **B – undermapp här**, t.ex. `foraldraledighetsplaneraren/`. Allt på ett ställe, men repot får två orelaterade projekt och `.gitignore` är skriven för Visual Studio, inte för Node.
- **C – i roten här.** Avrådes: `.gitignore` och README skulle behöva skrivas om, och canteen-appen ligger kvar i vägen.

**Jag rekommenderar A**, och **B** om du vill ha allt i ett repo. Just nu har jag inte skapat någon kod – bara lagt in underlaget – så det kostar inget att välja.

---

## Sammanfattning – vad jag behöver från dig

| # | Fråga | Mitt förslag |
|---|---|---|
| B1 | Hoist sparade semesterdagar: 25 eller 30? | 25 (prompten) |
| B2 | Hoist avdragsmetod: hel månad eller kalenderdag? | Hel månad + sysselsättningsgrad (prompten) |
| B3 | Filändelse: `.flp.json` eller `.flp`? | `.flp` – enklare filkoppling |
| B4 | "Dagar hemma" = kalenderdagar utom arbete? | Ja |
| D1+D3 | Godkänn den mörka paletten och rättelsen av `tfp_fodsel` | Som tabellerna ovan |
| F3 | Får jag utöka `reconciliations` med `plannedTransfer` / `plannedPension`? | Ja – annars går avstämningen inte att reproducera |
| H | Var ska appen ligga? | Eget repo (A) |

Allt annat i listan har jag redan avgjort enligt prompten §0 och bygger utan att fråga. Säg till om något av de besluten ser fel ut.
