# Saldo – privatekonomi och pension för macOS

Electron + React + TypeScript + Tailwind, med komponenter i shadcn/ui-stil (Radix, cmdk, Sonner). Byggd efter designen i canvasen ”Saldo – privatekonomi och pension (macOS)”, inklusive artboarden *Överlämning till Claude Code*. All text i gränssnittet är på svenska.

## Kom igång

```bash
cd saldo
npm install
npm run dev          # startar Electron-appen med hot reload
npm run dev:web      # bara gränssnittet i webbläsaren: http://localhost:5199/?demo
npm test             # enhetstester (formatering, import, pensionsmodell, exempeldata)
npm run typecheck
npm run dist:mac     # bygger Saldo.dmg (körs på en Mac)
```

Första start visar **Kom igång** (fyra steg). På sista steget kan du fylla appen med påhittad exempeldata för två år (Vallentuna), eller börja tomt. `?demo` i webbläsarläget hoppar direkt till exempeldatan.

## Vad som finns

| Vy | Innehåll |
| --- | --- |
| Översikt | KPI-kort (totalt saldo, utgifter mot snitt, sparkvot, att granska), kassaflöde 12 mån (staplar + nettolinje), största kategorier, senaste transaktioner, konton, varning när bankens samtycke snart löper ut eller har gått ut |
| Transaktioner | Virtualiserad tabell (TanStack Virtual), filter och sök, chip med källmarkör M/R/I/AI, detaljpanel 340 px, dialogen ”Bara denna / Alla liknande, även framtida”, massmarkering, dela upp belopp, skapa regel, CSV-export, ångra |
| Att granska | Kö med okategoriserade och osäkra (AI under 70 %), förslag med säkerhet, tangenter 1–9, S, Ö, ↑↓, ”Kom ihåg” skapar inlärning |
| Analys | Staplade staplar per kategori och månad, jämförelse med föregående period (samma dag), trend, treemap (d3-hierarchy), största handlare, Sankey (d3-sankey). Klick i diagram filtrerar fram transaktionerna |
| Kategorier | Träd, färg, ikon, typ, ”räknas inte som utgift”, skapa, byt namn, slå ihop, ta bort med val av mål, regler per kategori |
| Konton | Bankkonton med synkstatus och samtyckets slutdatum, Förnya, Lägg till bank (sök bank → BankID), Amex, manuella konton och CSV-konton |
| Import | CSV/Excel, automatisk tolkning av rubrikrad, kolumner och teckenkonvention med säkerhet per kolumn, dubbletter (konto, ±1 dag, belopp, handlare), sparade profiler, sammanfattning, ångra hela importen |
| Pension – Översikt | Pensioner per hämtning, utveckling mellan hämtningar, privat kapital och holdingbolag |
| Pension – Planera | Antaganden med reglage + sifferfält, scenarier och jämförelse, livsfaser, varningar för uttagsregler, KPI-rad, förmögenhet/pensionskapital över ålder, kassaflöde/pensionsutbetalning per källa med netto, årstabell (hushåll eller pension) |
| Hämta från minPension | Instruktion, inloggning, förlopp, ”Det här hittade vi” med rättning innan sparning |
| Inställningar | Tema, bankdata och Enable Banking-nyckel, AI-hjälp, Touch ID, säkerhetskopior och export, skattesatser, återställ exempeldata eller rensa allt |

Kortkommandon: ⌘K palett · ⌘F filtrera · ⌘Z ångra · ⌘I importera · ⌘, inställningar · ⌘⇧H dölj belopp · ⌘⇧N ny kategori. Toaster med ”Ångra” i 8 s.

## Struktur

```
src/main/        Electron main: fönster (hiddenInset, vibrancy, 1200×760 min), IPC, safeStorage, Touch ID, minPension-fönster
src/preload/     window.saldo-bryggan (typad i src/shared/bridge.ts)
src/renderer/src/
  styles/globals.css    designtokens (ljust/mörkt) + shadcn-variabler
  lib/format.ts         ”12 345 kr”, ”−1 234,50 kr” (U+2212, hårt mellanslag), datum
  lib/categorize.ts     regler, inlärning, AI-förslag, prioritet manuell > regel > inlärd > AI
  lib/importer.ts       CSV/Excel-tolkning, kolumngissning, tecken, dubbletter
  lib/pension-sim.ts    pensionsmodellen och varningarna
  lib/analytics.ts      kassaflöde, kategorisummor, saldon, handlare
  data/seed.ts          exempeldata för två år
  store/                Zustand: data, ångra-stack, tema, dölj belopp, period
  pages/                en fil per vy
```

Data sparas lokalt i `userData/saldo-data.bin`, krypterad med Electrons `safeStorage` (Keychain på macOS). I webbläsarläget används `localStorage`.

## Hämta från minPension (riktig avläsning)

minPension har inget öppet API, så Saldo läser det du själv ser när du är inloggad (`src/main/minpension.ts`, tolkning i `src/shared/minpension.ts`):

1. *Öppna minPension* öppnar www.minpension.se i ett eget fönster med en tillfällig session som raderas när fönstret stängs. Du loggar in med BankID direkt hos minPension. Hela inloggningen, även QR-koden om den visas via en inloggningstjänst på en annan domän, sker i samma fönster och session (https krävs; fönstrets titel visar vilken webbplats som visas). Popup-fönster från inloggningen delar den tillfälliga sessionen. `bankid://`-länkar öppnas i BankID-appen; andra adresstyper stoppas. Värden läses bara från `*.minpension.se`.
2. Medan fönstret är öppet läser Saldo av sidan varannan sekund. Så fort pensionsbelopp syns (t.ex. ”Din intjänade pension” på översikten direkt efter inloggning) visas granskningen automatiskt. Knappen *Läs av sidan* finns som reserv. Saldo läser
   - JSON-svaren som minPensions webbapp har hämtat (fångas i minnet via DevTools-protokollet, bara från `*.minpension.se`), och
   - den synliga sidan: textblocket runt varje belopp (namn, bolag, värde, värdedatum). Månadsprognoser och summeringsrader hoppas över.
3. *Det här hittade vi* visar raderna matchade mot dina sparade pensioner, nya pensioner markerade, och kontrollerar mot sidans ”Totalt” om det finns. Inget sparas förrän du trycker *Spara*.

Tolkningen bygger inte på exakta CSS-klasser, men den är skriven utan tillgång till en inloggad minPension-sida. Om något saknas eller blir fel: tryck *Spara felsökningsfil* (filen innehåller dina pensionsuppgifter, dela den bara med någon du litar på) och justera `parseBlock`/`parseJson` efter strukturen. `SALDO_MINPENSION_URL=file:///…/sida.html npm run dev` pekar fönstret mot en sparad sida för test.

I webbläsarläget (`npm run dev:web`) går avläsningen inte att göra; där kan granskningen visas med exempelvärden som inte sparas.

## Importera PDF-kontoutdrag

Under Import går det också att dra in kontoutdrag som PDF (t.ex. från Northmill). Saldo läser texten i PDF:en, bygger upp tabellen (datum, beskrivning, belopp, saldo – även separata uttag/insättning och radbrutna beskrivningar) och visar samma förhandsgranskning som för CSV. En saldokontroll visar att varje rads saldo stämmer med beloppen. Nya konton får bankens namn, kontonummer och rätt ingående saldo; nästa utdrag för samma kontonummer hamnar automatiskt på samma konto och dubbletter hoppas över. Skannade PDF:er (bilder) går inte att läsa.

## Flera användare

Varje användare har egna konton, transaktioner, regler, pensioner, inställningar och egen Enable Banking-nyckel. Med en enda användare öppnas Saldo direkt; med flera visas ”Vem använder Saldo?” vid start. Byt användare via namnet överst i sidofältet, ⌘K → ”Byt användare” eller Inställningar → Användare. Där kan du också byta namn eller ta bort användaren. Nya användare skapas och tas bort i användarväljaren (”Hantera användare”). ”Lägg till demoanvändare” (eller ⌘K → ”Öppna demoanvändaren”) skapar en användare med två års påhittad exempeldata för att visa Saldo; den återställs under Inställningar → Användare.

Data sparas krypterat i `~/Library/Application Support/Saldo/profiles/`. Befintlig data från en äldre version flyttas automatiskt till en första användare med Mac-användarens namn.

## Bankkoppling via Enable Banking

Kontoinformation (PSD2) via Enable Banking. Nyckeln och alla API-anrop finns i main-processen (`src/main/enablebanking.ts`, `src/main/jwt.ts`); översättningen i `src/shared/enablebanking.ts` och synken i `src/renderer/src/lib/banksync.ts`.

1. Registrera en applikation i Enable Bankings Control Panel (API applications): miljö **Production**, låt webbläsaren skapa nyckeln, omdirigeringsadress `https://localhost/saldo-callback`. Production kräver även beskrivning, e-post för dataskydd och adresser till integritetspolicy och villkor.
2. Aktivera applikationen med **Activate by linking accounts** (logga in hos din bank med BankID). Då kan den läsa dina egna konton utan avtal ("restricted mode").
3. I Saldo: Inställningar → Bankdata → **Importera nyckel…** (`<applikations-id>.pem`) → **Testa anslutning**.
4. Konton → **+ Lägg till bank** → välj bank → logga in med BankID i fönstret som öppnas. Saldo fångar omdirigeringen (adressen behöver inte finnas), skapar sessionen och hämtar konton, saldo och upp till 24 månaders historik.

Synk (knappen, toppraden eller automatiskt var 6:e/12:e timme medan appen är öppen) hämtar från senaste transaktionen minus en vecka. Dubbletter känns igen på bankens `entry_reference`, väntande transaktioner tas inte med, och saldot från banken styr kontots saldo. Förnya med BankID innan samtycket går ut; kontona känns igen och behåller sin historik.

`SALDO_EB_API=http://127.0.0.1:PORT npm run dev` pekar anropen mot en lokal låtsasserver för test.

## Riktigt eller simulerat

Gränssnittet och logiken för kategorisering, import, analys, pensionsmodell, minPension-avläsning och bankkoppling via Enable Banking är på riktigt. Exempeldatans bankkonton är inte kopplade och simuleras vid synk. Följande kräver externa tjänster och är **simulerade** tills de kopplas in:

- **AI-förslag**: en lokal nyckelordsmotor (`aiSuggest`) med säkerhet i procent. Kan bytas mot en språkmodell i main-processen som bara får beskrivning och belopp.
- **Säkerhetskopia varje natt** och **bevakad mapp** är inställningar utan schemaläggning bakom.
- Lagringen är en krypterad JSON-fil, inte SQLite som i överlämningen; datamodellen följer tabellerna där och kan flyttas till SQLite senare.
