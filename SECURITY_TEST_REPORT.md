# Säkerhetstestrapport

- **Datum:** 2026-12-06
- **Gren:** `claude/macos-privatekonomi-app-30lex0`
- **Miljö:** Linux x86-64 (molncontainer), Node 22, Electron 45.6.1, Xvfb, gnome-keyring via libsecret.

Bara tester som faktiskt har körts och vars utdata har kontrollerats redovisas som godkända. Tester som inte kunde köras står i §5.

All testdata är syntetisk (användarna "Kim Testsson" och "Alex", nyckeln `sk-ant-api03-SYNTHETIC…`). Inga riktiga uppgifter och inga externa system användes.

## 1. Verktyg

| Verktyg | Syfte |
|---|---|
| `tsc` (två konfigurationer) | Typkontroll för main, preload och renderer |
| vitest 5.1.2 | Enhetstester, inklusive säkerhetstester med mockad `electron` |
| `scripts/security-e2e.mjs` (Playwright `_electron`) | Startar den riktiga Electron-appen och kontrollerar 26 säkerhetsegenskaper |
| Röktest med Playwright | Alla vyer, demo, PDF-import och Excel-import utan konsolfel |
| electron-builder `--linux dir` och `@electron/fuses read` | Paketering, Fuses, asar-innehåll |
| `npm audit`, `npm sbom` | Beroenden och SBOM (CycloneDX 1.5, 553 komponenter) |
| `git grep` / `git log -p` med mönster | Hemligheter i träd och historik |
| Manuell kodgranskning | Hela `saldo/src/main`, preload, store och importvägar. Canteens controllers och Web.config. |

## 2. Resultat

| Test | Kommando | Resultat |
|---|---|---|
| Typkontroll | `npm run typecheck` | **Godkänd** |
| Enhetstester | `npm test` | **17 filer, 152 tester, alla godkända** |
| Produktionsbygge | `npm run build` | **Godkänd** |
| Säkerhets-E2E | se §3 | **26/26 godkända** |
| Röktest av gränssnittet | Playwright (Electron) | **Godkänd**: alla vyer renderas, inga konsolfel, PDF-import fungerar, Excel-import (15 rader) via Worker |
| Fuses i paketet | `npx @electron/fuses read --app dist/linux-unpacked/saldo` | **Godkänd**: alla enligt `package.json` |
| asar-innehåll | `npx asar list` | **Godkänd**: bara `out/**` och `package.json`, inga `.map`, ingen `node_modules` |
| `ELECTRON_RUN_AS_NODE=1` mot paketet | körning | **Godkänd**: ignoreras, appen startar som app |
| `NODE_OPTIONS=--require …` mot paketet | körning | **Godkänd**: ignoreras |
| `--inspect=9229`, `--remote-debugging-port=9333` mot paketet | körning och portkontroll | **Godkänd**: portarna är stängda |
| `npm audit` | | 13 fynd: 11 medel, 2 höga (`xlsx`; `tar` via electron-builder). Se SECURITY_AUDIT.md R-01 och R-02. |
| `npm audit --omit=dev` | | 0 fynd. **Missvisande**, eftersom allt buntas (S-18). |
| Hemligheter i nuvarande träd | samma mönster som CI | **Inga fynd** (utöver syntetiska testnycklar, som är undantagna) |
| Hemligheter i historiken | `git log -p` med mönster | **1 fynd**: Canteen Azure SQL-lösenordet (A-01) |
| YAML-syntax för workflows | `yaml.safe_load` | **Godkänd** |

### Enhetstester (urval)

- `vault.test.ts`:
  - Kryptering fram och tillbaka, och unik nonce.
  - Manipulerad tagg, chiffertext eller header ger `integrity`.
  - Fel syfte eller ägare (AAD) avvisas.
  - Atomisk skrivning och `.prev`, rättigheter 0600/0700, symlänk vägras, storleksgräns.
- `validate.test.ts`: okända fält, prototyp, djup, storlek, mönster.
- `security.test.ts`:
  - `resolveAppPath` (traversering, kodade `..`, symlänk).
  - `externalAllowed` (javascript:, file:, smb:, bankid:).
  - `isTrustedSender` (fel fönster, underram, fel ursprung).
  - `validRedirect` / `matchesRedirect`.
  - Maskering i `seclog`, och Claude-schemat.
- `safe-json.test.ts`: `__proto__` och `constructor`, djup, storlek, felaktig backup, XSS i markdown-rendering.

## 3. Säkerhets-E2E (den riktiga appen)

```sh
cd saldo && npm run build
xvfb-run -a dbus-run-session -- sh -c \
  'printf test | gnome-keyring-daemon --unlock --components=secrets >/dev/null 2>&1; node scripts/security-e2e.mjs'
```

Utdata från den senaste körningen (förkortad):

```
PASS  laddas från app://saldo
PASS  sandbox, contextIsolation, webSecurity på; nodeIntegration, osäkert innehåll och webview av
PASS  ingen Node i renderer (require/process/module saknas)
PASS  preload exponerar inte ipcRenderer, bryggan går inte att skriva över
PASS  CSP-huvud på appens sidor
PASS  CSP tillåter inte eval eller inline-skript
PASS  injicerat inline-skript körs inte
PASS  externa skript laddas inte
PASS  app:// och file:// släpper inte ut filer utanför appen
PASS  navigering bort från appen stoppas
PASS  inga nya fönster; bara https öppnas externt
PASS  kamera, notiser och plats nekas
PASS  IPC avvisar ogiltiga argument och okända fält
PASS  IPC kräver vald användare
PASS  IPC från annat fönster/ursprung nekas
PASS  datafilen är krypterad (SLD2) och innehåller inte klartext
PASS  datafil 0600, katalog 0700, vault.key 0600
PASS  användarlistan är krypterad, ingen profiles.json
PASS  låst: sparande (efter respitid) och Claude nekas i main
PASS  låst användare öppnas utan data; data skickas först efter upplåsning
PASS  säkerhetsloggen finns (0600) och registrerar nekade anrop
PASS  säkerhetsloggen innehåller inga data eller namn
PASS  föregående version sparas krypterad (.prev)
PASS  manipulerad datafil upptäcks och skrivs inte över
PASS  äldre data (ENC1) och användarlista (klartext) migreras utan dataförlust
PASS  okrypterad äldre API-nyckel krypteras vid första läsning

26/26 kontroller godkända
```

**Begränsningar i E2E-testet:**

- Låstesterna använder `auth:lock` och en testprofil utan Touch ID-krav vid upplåsning, eftersom Touch ID inte finns på Linux. Själva Touch ID-prompten är alltså inte testad.
- Kontrollen "CSP tillåter inte eval" läser policytexten. `eval` via DevTools-protokollet går förbi CSP och kan därför inte användas som test.

## 4. Fel och avvikelser under arbetet

| Vad | Orsak | Åtgärd |
|---|---|---|
| `isTrustedSender` godkände inte huvudfönstret | Jämförde objektidentitet | Jämför id och `frame.parent` |
| safeStorage föll tillbaka till `basic_text` i testmiljön | Ingen nyckelring | Kör med gnome-keyring och `--password-store=gnome-libsecret`. Appen vägrar `basic_text` (avsiktligt). |
| Electron 45 varnade för det synkrona safeStorage-API:t | Utfasat | Bytt till det asynkrona API:t |
| Kontroll av anslutning till ett paketerat program med Playwright | Gav ingen utdata | **Inte avgörande.** Ersatt med en direkt portkontroll (godkänd). |
| `package.json` avkortades under paketeringstestet | Lokal händelse i arbetskatalogen | Återställd från git. Bygget och testerna kördes om efteråt. |

## 5. Ej utförda tester

| Test | Varför | Hur det ska göras |
|---|---|---|
| Touch ID på riktig hårdvara: bundet läge, stängt lock, tröttning | Ingen Mac | Manuellt på en Mac, se §6 |
| Keychain-ACL (annat program begär posten) | Ingen Mac | Manuellt: `security find-generic-password -s "Saldo Safe Storage" -w` ska ge en fråga |
| Kodsignatur, notarisering, Gatekeeper | Inget Developer ID | Kommandona i SECURITY_HARDENING.md §5 |
| asar-integritet (macOS) | Gäller bara på macOS, och Linux-bygget saknar kontrollen | Ändra en byte i `app.asar` i den signerade appen. Appen ska vägra starta. |
| Enable Banking, minpension.se, Anthropic på riktigt | Inget tillstånd att testa externa system, och inga uppgifter | Manuellt med eget konto i sandlåda (Enable Banking har en sandlåda) |
| CI-flödena på GitHub | Inte körda ännu (inga Actions här) | De körs vid nästa push. Kontrollera resultaten under Actions. |
| `npm audit signatures` | Nedladdning av registernycklar misslyckades i den här miljön | Körs i CI |
| Fuzzing av importtolkarna | Tidsramen | Förslag: fast-check eller jazzer.js mot `parseFile` |
| Canteen-appen | Ingen .NET-miljö: ändringarna är inte kompilerade | Bygg i Visual Studio och testa rollerna, eller arkivera |
| Penetrationstest av en tredje part | Utanför uppdraget | Rekommenderas före bred spridning |

## 6. Manuell checklista för macOS

1. Installera den notariserade DMG:n. `spctl` ska visa "Notarized Developer ID".
2. Skapa en användare och slå på "Lås med Touch ID". Starta om appen: den ska öppnas låst och inga belopp ska synas före Touch ID.
3. Avbryt Touch ID fem gånger. En väntetid ska visas.
4. Stäng locket med en extern skärm (då saknas Touch ID). Appen ska förbli låst.
5. Låt datorn vara inaktiv längre än låstiden, och lås skärmen. Saldo ska vara låst efteråt.
6. Exportera data: Touch ID ska krävas och filen ska få rättigheterna `-rw-------`.
7. Kör `security find-generic-password -s "Saldo Safe Storage"` från Terminal. macOS ska fråga om åtkomst.
8. `ELECTRON_RUN_AS_NODE=1 /Applications/Saldo.app/Contents/MacOS/Saldo -e "1"` ska starta appen och inte köra Node.
