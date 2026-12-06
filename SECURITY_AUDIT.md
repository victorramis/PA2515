# Säkerhetsgranskning

Granskningen omfattar hela repot (gren `claude/macos-privatekonomi-app-30lex0`, december 2026).

Granskningen bygger på kodläsning, automatiska tester och körning av den riktiga Electron-appen under Linux (Xvfb). Den bygger inte på ett externt penetrationstest. Ingenting har testats mot externa system (Enable Banking, minpension.se, Anthropic).

Dokumentet ger inget betyg och inga poäng. Det påstår inte heller att appen är "helt säker". Det beskriver vad som hittades, vad som åtgärdades, hur åtgärderna verifierades och vilka risker som finns kvar.

Relaterade dokument:

- [THREAT_MODEL.md](THREAT_MODEL.md): hotmodell.
- [SECURITY_HARDENING.md](SECURITY_HARDENING.md): kontroller och drift.
- [SECURITY_TEST_REPORT.md](SECURITY_TEST_REPORT.md): testresultat.
- [SECURITY.md](SECURITY.md): rapportering och policy.

## 1. Sammanfattning

Repot innehåller tre delar:

| Del | Vad | Status |
|---|---|---|
| `saldo/` | Saldo: macOS-app för privatekonomi och pension (Electron 45, React, TypeScript) | Huvudprodukt. Granskad och härdad. |
| `CanteenManagemenWebApp/` | Äldre ASP.NET MVC 4-app (2013) | Granskad. De allvarligaste bristerna är åtgärdade i koden, men ändringarna är inte kompilerade (ingen .NET-verktygskedja här). Bör arkiveras. |
| `Test-cases/`, `dev-tools/` | Testfiler (xlsx) och hjälpskript | Granskade efter hemligheter. Inga fynd. |

Saldo hanterar mycket känsliga uppgifter: transaktioner, löner, pensioner, skulder, bankkopplingar och API-nycklar. Före granskningen hade appen flera allvarliga brister:

- Data låg okrypterad eller svagt skyddad på disk.
- Låset avgjordes bara i gränssnittet, så det gick att kringgå.
- IPC-kanalerna saknade kontroll av avsändare och indata.
- Det fanns ingen CSP och inget eget protokoll.
- Electron-versionen var föråldrad och Fuses saknades.
- Ett riktigt namn och kortsiffror fanns i exempeldata.

Canteen-appen har ett klartextlösenord till en Azure SQL-databas i git-historiken och en kontrollbrist som låter vem som helst göra sig själv till administratör.

**Det viktigaste som återstår och som kräver en människa:**

1. **Rotera Azure SQL-lösenordet** för Canteen. Det finns kvar i git-historiken och måste betraktas som komprometterat. Se A-01.
2. **Signera och notarisera** Saldo med ett Apple Developer ID. Konfigurationen finns, men certifikatet saknas här. Se H-01.
3. **Slå på GitHub-inställningarna**: secret scanning, push protection, grenskydd och CodeQL. Se [SECURITY_HARDENING.md §7](SECURITY_HARDENING.md).
4. **Bestäm om git-historiken ska skrivas om.** Den innehåller personuppgifter och Canteen-lösenordet. Det kräver force-push och ska bara göras på uttryckligt beslut. Se A-02.

## 2. Arkitektur (Saldo)

```
┌───────────────────────── macOS-användarens konto ─────────────────────────┐
│                                                                            │
│  Saldo.app (signerad, Hardened Runtime, Fuses)                             │
│  ┌──────────────── main-processen (Node) ───────────────┐                  │
│  │ vault.ts     AES-256-GCM, nycklar via HKDF           │◄── Keychain:     │
│  │ keystore.ts  huvudnyckel inslagen med safeStorage    │    "Saldo Safe   │
│  │ profiles.ts  krypterad användarlista + datafiler     │     Storage"     │
│  │ auth.ts      lås, Touch ID, inaktivitet, omautent.   │                  │
│  │ security.ts  app://-protokoll, CSP, IPC-vakt, nav    │                  │
│  │ claude.ts / enablebanking.ts / minpension.ts         │──► https externt │
│  └───────────────▲──────────────────────────────────────┘                  │
│                  │ IPC (contextBridge, avsändar- och schemakontroll)        │
│  ┌───────────────┴─ renderer (sandlåda, ingen Node) ────┐                  │
│  │ React-gränssnitt från app://saldo, strikt CSP        │                  │
│  │ Web Worker: Excel-tolkning (xlsx) isolerad           │                  │
│  └──────────────────────────────────────────────────────┘                  │
│  Separata sandlådefönster: bankinloggning (Enable Banking), minpension.se  │
│                                                                            │
│  ~/Library/Application Support/Saldo/   (0700)                             │
│     vault.key (0600)  profiles.bin  profiles/<uuid>.bin(+.prev)  logs/     │
└────────────────────────────────────────────────────────────────────────────┘
```

## 3. Attackyta

| Yta | Ingång | Skydd efter härdning |
|---|---|---|
| Filer på disk | userData-katalogen | AES-256-GCM per fil, AAD binder syfte och ägare, 0600/0700, inga symlänkar, atomisk skrivning |
| Huvudnyckel | `vault.key` | Inslagen med Keychain (safeStorage). Ingen klartextreserv. Vägrar Linux `basic_text`. |
| IPC | ~30 kanaler | `handle()` kontrollerar fönster-id, toppram och ursprung `app://saldo`. Strikta scheman. Vakter för vald, upplåst och privat användare. |
| Renderer | HTML/JS från appen | `sandbox:true`, contextIsolation, ingen Node, CSP utan `unsafe-eval` och inline-skript, ingen webview |
| Importerade filer | CSV, PDF, Excel, backup-JSON | Storleksgränser. Excel i Worker med tidsgräns. JSON med djup- och storleksgräns och validering. |
| Nätverk | Enable Banking, minpension.se, Anthropic | Bara https. `redirect:'error'`, tidsgräns, svarsgräns. Separata tillfälliga sessioner för inloggningsfönster. |
| Externa länkar | `shell.openExternal` | Bara https (och `bankid:` från bankfönstren) |
| Paketet | Saldo.app | asar, Fuses (ingen RunAsNode, NODE_OPTIONS eller inspect; asar-integritet), Hardened Runtime, minimala entitlements |
| Utvecklarläge | `dev:web` | Klartext i localStorage. Bara för demo, inte för riktig data (A-10). |
| Leveranskedja | npm, GitHub Actions | Låsfil, `npm ci --ignore-scripts` i CI, SHA-låsta actions, Dependabot, SBOM |

## 4. Fynd

Allvarlighetsgrad: **Kritisk, Hög, Medel, Låg, Info.** Graden är en bedömning av konsekvens och sannolikhet för den här appen, inte ett CVSS-värde.

### Saldo

| Id | Grad | Fynd | Filer | Åtgärd | Verifiering | Status |
|---|---|---|---|---|---|---|
| S-01 | Kritisk | Data, användarlista och API-nycklar sparades i klartext eller med en reserv till klartext när krypteringen inte fanns | `src/main/index.ts`, `src/main/claude.ts` (tidigare) | Ny `vault.ts`: AES-256-GCM, HKDF per fil, AAD, huvudnyckel inslagen med Keychain. Ingen klartextreserv. Äldre filer migreras och verifieras innan de ersätts. | `vault.test.ts`, E2E: "datafilen är krypterad", "användarlistan är krypterad", "äldre data migreras", "okrypterad äldre API-nyckel krypteras" | Åtgärdad |
| S-02 | Hög | Touch ID-låset avgjordes bara i gränssnittet. Data fanns i renderern även låst, och main svarade på IPC oavsett lås. | `src/renderer/src/store/index.ts`, `src/main/index.ts` | Låset ligger nu i main (`auth.ts`). Data dekrypteras först efter Touch ID. Vakter på IPC. Renderern släpper data vid låsning. | E2E: "låst användare öppnas utan data", "låst: sparande och Claude nekas i main" | Åtgärdad (hårdvarudelen Touch ID är ej testad, se R-03) |
| S-03 | Hög | IPC-kanalerna saknade kontroll av avsändare och indata. `file:save` kunde skriva godtycklig sökväg. | `src/main/index.ts`, `minpension.ts`, `enablebanking.ts`, `claude.ts` | `security.ts` `handle()` med avsändarkontroll, `validate.ts`-scheman som avvisar okända fält, filändelselista, storleksgränser | `validate.test.ts`, `security.test.ts`, E2E: "IPC avvisar ogiltiga argument", "IPC från annat fönster nekas" | Åtgärdad |
| S-04 | Hög | Ingen CSP. Appen laddades från `file://`. | `src/main/index.ts`, `index.html` | Eget protokoll `app://saldo` med skydd mot sökvägstraversering och symlänkar. Strikt CSP-huvud plus nosniff, COOP och CORP. | E2E: "CSP-huvud", "injicerat inline-skript körs inte", "externa skript laddas inte", "app:// och file:// släpper inte ut filer" | Åtgärdad |
| S-05 | Hög | Electron 38 (föråldrad). Inga Fuses. Ingen Hardened Runtime-konfiguration. | `package.json` | Electron 45.6.1. Fuses: RunAsNode av, NODE_OPTIONS och inspect av, asar-integritet, bara asar. Hardened Runtime och notarisering konfigurerade. | Linux-paket: `@electron/fuses read`, `ELECTRON_RUN_AS_NODE` och `--inspect` utan effekt | Åtgärdad (macOS-signering ej verifierad, H-01) |
| S-06 | Hög | `xlsx` 0.18.5 har prototype pollution (CVE-2023-30533) och ReDoS (CVE-2024-22363). Ingen rättad version finns på npm. | `src/renderer/src/lib/importer.ts`, `household-excel.ts` | Tolkningen flyttad till en Web Worker per fil med 20 s tidsgräns och 50 MB gräns, så att föroreningen inte når appens objekt. | Röktest: Excel-import via worker fungerar | Begränsad. Kvarstår som R-01. |
| S-07 | Medel | Navigering och nya fönster var inte begränsade. `openExternal` tog alla scheman. | `src/main/index.ts` | `guardMainNavigation`, `setWindowOpenHandler` som nekar, `openExternalSafe` (bara https) | E2E: "navigering bort stoppas", "inga nya fönster; bara https" | Åtgärdad |
| S-08 | Medel | Behörigheter som kamera, notiser och plats beviljades som standard. Nedladdningar och webview var tillåtna. | `src/main/index.ts` | `lockDownSession`: allt nekas utom urklipp för appens ursprung. Nedladdning och webview blockeras. | E2E: "kamera, notiser och plats nekas" | Åtgärdad |
| S-09 | Medel | Enable Banking: omdirigeringen jämfördes med `startsWith`. Inga tidsgränser. API-adressen kunde ändras via miljövariabel även i paketerad app. | `src/main/enablebanking.ts` | Exakt ursprung och sökväg, `state`-kontroll, `redirect:'error'`, 30 s tidsgräns, 20 MB gräns. Miljövariabeln gäller bara opaketerad app. | `security.test.ts` (redirect) | Åtgärdad (ej testad mot riktiga API:t) |
| S-10 | Medel | Ingen omautentisering före export, nyckelbyte eller borttagning av användare | `src/main/*` | `reauth()` (Touch ID, 60 s fönster) | Kodgranskning. Hårdvara ej testad. | Åtgärdad |
| S-11 | Medel | Säkerhetskopia (JSON) lästes utan validering | `src/renderer/src/pages/Installningar.tsx` | `safe-json.ts`: storleks- och djupgräns, skydd mot `__proto__`, nyckel-för-nyckel | `safe-json.test.ts` | Åtgärdad |
| S-12 | Medel | Det privata låset sparades i `localStorage` och kunde ändras från renderern | `store/index.ts` | Flyttat till main-indexet (krypterat), med `needsPrivate`-vakt | Kodgranskning, typkontroll | Åtgärdad |
| S-13 | Låg | Källkartor (`.map`) och DevTools fanns i produktion | `electron.vite.config.ts`, `index.ts` | `sourcemap:false`, devTools bara i utvecklingsläge, `.map` ger 404 | asar-innehåll kontrollerat | Åtgärdad |
| S-14 | Låg | Ingen säkerhetslogg | — | `seclog.ts`: JSON-rader, 0600, rotation, hemligheter maskerade, inga data | E2E: "säkerhetsloggen innehåller inga data eller namn" | Åtgärdad |
| S-15 | Låg | Riktigt förnamn och troliga kortsiffror i exempel- och testdata. Ett riktigt namn i demodata. | `data/example-files.ts`, `lib/importer.test.ts`, `data/seed.ts` | Ersatt med syntetiska värden (ALEX TESTSSON, 90001, Kim) | vitest 152/152 | Åtgärdad i nuvarande version. Historiken: A-02. |
| S-16 | Låg | Skenbar inställning "Automatisk säkerhetskopia" som inte gjorde något | `pages/Installningar.tsx` | Ersatt med en ärlig text om var data lagras | Röktest | Åtgärdad |
| S-17 | Info | Inga beroenden i runtime-paketet. Allt buntas av Vite. | `package.json` | Alla beroenden flyttade till devDependencies. asar innehåller bara `out/` och `package.json`. | asar listad | Åtgärdad |
| S-18 | Info | `npm audit --omit=dev` visar 0 fynd, men det är missvisande eftersom allt buntas | — | Hela `npm audit` (13 fynd, se R-01 och R-02) är det som gäller | `npm audit` | Dokumenterad |

### Repot och leveranskedjan

| Id | Grad | Fynd | Filer | Åtgärd | Status |
|---|---|---|---|---|---|
| A-01 | **Kritisk** | Klartextlösenord och användarnamn till Azure SQL (`<redacted>.database.windows.net`, användare `<redacted>`, lösenord `<REDACTED>`) | `CanteenManagemenWebApp/CanteenManagemenWebApp/Web.config` rad 12, även i git-historiken | Ersatt med platshållare i nuvarande version | **Delvis.** Lösenordet måste roteras hos Azure (manuellt). Historiken är orörd. |
| A-02 | Hög | Personuppgifter (namn, inkomster, transaktioner) och Canteen-lösenordet finns kvar i äldre commits (bl.a. 7581964) | git-historiken | Inte omskriven: det kräver force-push och ett uttryckligt beslut | **Öppen.** Se [SECURITY_HARDENING.md §8](SECURITY_HARDENING.md). |
| A-03 | Medel | Inga CI-säkerhetsflöden, ingen Dependabot, ingen SBOM | `.github/` | `security.yml` (typkontroll, tester, audit, hemlighetssökning, dependency review), `codeql.yml`, `dependabot.yml`, `saldo/docs/security/sbom.cdx.json`. Minsta behörighet och SHA-låsta actions. | Åtgärdad. Flödena har inte körts på GitHub ännu. |
| A-04 | Låg | Lösa skärmdumpar (`saldo/undefined/`). Ofullständig `.gitignore`. | — | Borttagna. `.gitignore` utökad (nycklar, `.env`, `vault.key`, `profiles.bin`). | Åtgärdad |

### CanteenManagemenWebApp (äldre)

| Id | Grad | Fynd | Fil | Åtgärd | Status |
|---|---|---|---|---|---|
| C-01 | **Kritisk** | Vem som helst som är inloggad kunde göra sig själv till Manager eller Employee (`/Profile/MakeMeManager`, GET) | `Controllers/ProfileController.cs` | `[Authorize(Roles="Manager")]` | Åtgärdad i kod, **ej kompilerad** |
| C-02 | **Kritisk** | Glömt lösenord: återställningstoken visades direkt på sidan, så vem som helst kunde ta över vilket konto som helst | `Controllers/AccountController.cs` | Token visas inte längre. Svaret avslöjar inte om användaren finns. E-post saknas, så återställning fungerar inte förrän e-post byggs. | Åtgärdad i kod, ej kompilerad |
| C-03 | Hög | IDOR och saknade rollkontroller: alla inloggade kunde redigera, blockera och ta bort profiler, menyrätter och beställningar (även via API:t) | `ProfileController`, `MenuController`, `OrderController`, `OrderApiController` | Rollkontroller på åtgärderna | Åtgärdad i kod, ej kompilerad |
| C-04 | Hög | `BlockUser` ändrar data via GET (CSRF) | `OrderController.cs` | Rollkontroll tillagd. Borde vara POST med antiforgery-token. | Delvis |
| C-05 | Medel | POST-åtgärder i Menu, Order och Profile saknar `[ValidateAntiForgeryToken]`. Massallokering via `Edit(UserProfile)`. | Controllers, Views | Inte åtgärdat: det kräver ändringar i vyerna och en testmiljö | Öppen |
| C-06 | Medel | `compilation debug="true"`, inga säkra cookies, inga customErrors | `Web.config` | `debug="false"`, `customErrors RemoteOnly`, `httpOnlyCookies`, `requireSSL`, kortare inloggningstid | Åtgärdad |
| C-07 | Medel | Föråldrade paket (jQuery 1.7.1, MVC 4, EF 5, .NET 4.5) utan säkerhetsuppdateringar | `packages/` | Inte uppgraderat | Öppen. Rekommendation: arkivera. |
| C-08 | Låg | Testdatabas (.mdf/.ldf) och användarfiler (.suo, .csproj.user) incheckade | `TestResults/` m.fl. | Borttagna ur repot, ignoreras | Åtgärdad |

Ingen SQL-injektion hittades. All åtkomst går via Entity Framework eller LINQ, och inga `SqlQuery` eller `ExecuteSqlCommand` med strängsammanfogning finns.

## 5. Kvarstående risker

| Id | Risk | Varför den finns kvar | Hantering |
|---|---|---|---|
| R-01 | `xlsx` 0.18.5 (Hög enligt npm audit) | Ingen rättad version finns på npm. SheetJS levererar nyare versioner via egen CDN, som inte gick att nå härifrån. | Isolerad i en Worker. Byt till `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` (eller senare), eller till ett annat bibliotek. |
| R-02 | 12 fynd i byggverktyg (electron-builder → tar, glob, minimatch) | Bara byggtid. Följer inte med i appen. | Dependabot. Bygg bara från betrodd källkod. |
| R-03 | Touch ID-flödet är inte testat på riktig hårdvara | Testmiljön är Linux | Testa manuellt på en Mac (checklista i SECURITY_TEST_REPORT.md) |
| R-04 | Utan Touch ID-hårdvara skyddar låset inte mot någon som har tillgång till det upplåsta macOS-kontot | Det finns inget annat lokalt faktum att verifiera mot. Ett eget lösenord skulle kunna läggas till. | Dokumenterat i appen. FileVault och macOS-lösenord är grundskyddet. |
| R-05 | Skadlig kod som kör som samma macOS-användare kan be Keychain om nyckeln (användaren får en fråga) eller läsa appens minne | Det är utanför vad en app i användarläge kan skydda mot | Hardened Runtime och signering försvårar. Se hotmodellen. |
| R-06 | Data som skickas till Anthropic (Fråga Claude) lämnar datorn | Funktionen kräver det | Avstängd utan nyckel. Användaren väljer själv. Dokumenterat. |
| R-07 | macOS-signering, notarisering och asar-integritet är inte verifierade | Inget Developer ID här | Manuell förutsättning (H-01) |
| R-08 | Personuppgifter och lösenord i git-historiken | Kräver beslut om omskrivning | A-01, A-02 |
| R-09 | Canteen-ändringarna är inte kompilerade eller testade | Ingen .NET-miljö här | Kompilera och testa, eller arkivera appen |

## 6. Antaganden

- Saldo körs på en enanvändar-Mac med FileVault på och ett starkt lösenord för macOS-kontot.
- Det är bara den signerade, notariserade appen från ägaren som används. Inga ändrade kopior.
- macOS Keychain och Secure Enclave fungerar som Apple dokumenterar.
- Enable Banking, minpension.se och Anthropic är legitima tjänster nåbara över TLS. Deras egen säkerhet granskas inte här.
- Canteen-appen är inte i produktion. Om den är det gäller A-01 och C-01 till C-03 omedelbart.

## 7. Manuella förutsättningar

| Id | Vad | Vem |
|---|---|---|
| H-01 | Apple Developer ID Application-certifikat, och `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` (eller API-nyckel) för notarisering. Bygg med `npm run dist:mac`. | Ägaren |
| H-02 | Rotera Azure SQL-lösenordet (A-01) och kontrollera databasens åtkomstloggar | Ägaren |
| H-03 | Slå på GitHub-inställningarna (SECURITY_HARDENING.md §7) | Ägaren |
| H-04 | Beslut om omskrivning av git-historiken (A-02) | Ägaren |
| H-05 | Byt `xlsx` till SheetJS CDN-version (R-01) från en miljö som når cdn.sheetjs.com | Utvecklare |
