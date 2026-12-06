# Hotmodell – Saldo

Den här modellen gäller macOS-appen Saldo (`saldo/`). Den gamla Canteen-appen täcks bara av [SECURITY_AUDIT.md](SECURITY_AUDIT.md).

Metod: tillgångar, aktörer, förtroendegränser och dataflöden. Hoten är sorterade enligt STRIDE.

## 1. Tillgångar

| Tillgång | Var | Känslighet |
|---|---|---|
| Ekonomisk data: transaktioner, saldon, löner, pension, skulder, budget, mål | `profiles/<uuid>.bin` | Mycket hög (personuppgifter, ekonomi) |
| Användarlista: namn, säkerhetsinställningar, privat lås | `profiles.bin` | Hög |
| Enable Banking privat nyckel (RSA, .pem) | `profiles/<uuid>-enable-banking-key.bin` | Mycket hög. Ger åtkomst till kopplade bankkonton enligt samtycket. |
| Anthropic API-nyckel | `profiles/<uuid>-claude-key.bin` | Hög. Kostnad och missbruk. |
| Huvudnyckel | `vault.key` (inslagen) och Keychain "Saldo Safe Storage" | Kritisk. Låser upp allt ovan. |
| Banksessioner (session-id, konto-uid) | I profildatan | Hög |
| Säkerhetslogg | `logs/security.log` | Låg (innehåller medvetet inga data) |
| Exporter och säkerhetskopior som användaren sparar | Där användaren väljer | Mycket hög. Okrypterade utanför appen, och användaren varnas. |
| Appens integritet (kod, asar) | `Saldo.app` | Hög |

## 2. Aktörer

| Aktör | Förmåga | I modellen |
|---|---|---|
| A1: Tjuv med en avstängd eller låst Mac | Fysisk åtkomst, men inte macOS-lösenordet | Ja. FileVault skyddar. |
| A2: Person med tillfällig åtkomst till en upplåst Mac (familj, kollega) | Kan använda användarens session | Ja. Saldo-låset och Touch ID skyddar om de är på. |
| A3: Skadlig fil som användaren importerar (Excel, PDF, CSV, backup) | Kontrollerar indata till tolkarna | Ja |
| A4: Skadlig eller komprometterad webbsida i bank- eller minpension-fönstret | Kör JS i ett eget fönster | Ja |
| A5: Nätverksangripare (offentligt wifi) | MITM utan giltigt certifikat | Ja. TLS skyddar. |
| A6: Annat program som kör som samma macOS-användare | Läser filer, skickar Apple Events, startar appen med argument | Delvis. Se §6. |
| A7: Komprometterat npm-paket eller CI | Påverkar bygget | Ja (leveranskedja) |
| A8: Root eller kernel-angripare, eller Apple själva | Allt | Nej |
| A9: Extern tjänst (Enable Banking, minpension.se, Anthropic) som beter sig illa | Returnerar oväntade svar | Ja: svaren valideras och begränsas. Datan som skickats till tjänsten skyddas inte. |

## 3. Förtroendegränser

```
 [macOS-kärna, Keychain, Secure Enclave]                 ← betrodd plattform
 ════════════════════════════════════════ TG1: användarkonto ↔ andra konton
 [Saldo main-process]                                     ← betrodd kod
 ──────────────────────────────────────── TG2: IPC (contextBridge)
 [Renderer, sandlåda, CSP]                                ← delvis betrodd
 ──────────────────────────────────────── TG3: Worker (xlsx)
 [Excel-tolkning]                                         ← obetrodd indata
 ──────────────────────────────────────── TG4: egna sessioner
 [Bankfönster / minpension-fönster]                       ← obetrott innehåll
 ════════════════════════════════════════ TG5: nätverk (TLS)
 [Enable Banking, minpension.se, api.anthropic.com]       ← externa
 ════════════════════════════════════════ TG6: disk i vila
 [userData: krypterade filer]                             ← skyddas av vault + FileVault
```

## 4. Dataflöden

| # | Flöde | Gräns | Skydd |
|---|---|---|---|
| D1 | Start: main läser `vault.key` och låter Keychain låsa upp huvudnyckeln | TG1, TG6 | safeStorage (Keychain-ACL bunden till kodsignatur). Ingen klartextreserv. |
| D2 | Öppna användare: main dekrypterar `<uuid>.bin` och skickar till renderern (först efter Touch ID om låset är på) | TG2, TG6 | AES-GCM med AAD. Lås i main. Avsändarkontroll. |
| D3 | Spara: renderern skickar state, main validerar, krypterar och skriver atomiskt | TG2, TG6 | Schema, 200 MB gräns, låsvakt med 3 s respit, `.prev` |
| D4 | Import: användaren väljer en fil, main läser den (ändelselista, 50 MB), renderern tolkar (Excel i Worker) | TG2, TG3 | Storleksgränser, Worker med tidsgräns, ingen `eval` |
| D5 | Bankkoppling: main signerar en JWT med .pem, anropar Enable Banking och öppnar bankfönstret | TG4, TG5 | Nyckeln lämnar aldrig main. https, `state`, exakt redirect, egen tillfällig session |
| D6 | minpension.se: eget fönster, användaren loggar in med BankID, main läser sidan | TG4, TG5 | Bara https://minpension.se, sandlåda, egen session |
| D7 | Fråga Claude: main skickar frågan och en sammanfattning av ekonomin till api.anthropic.com | TG5 | Nyckeln bara i main. Avstängt utan nyckel. Högst 3 samtidiga. Data lämnar datorn. |
| D8 | Export och säkerhetskopia: main skriver en okrypterad fil där användaren väljer | TG6 | Omautentisering, 0600, varning i gränssnittet |
| D9 | Bygg och leverans: npm → Vite → electron-builder → signering → notarisering | A7 | Låsfil, `--ignore-scripts` i CI, SHA-låsta actions, Fuses, Hardened Runtime |

## 5. Hotscenarier (STRIDE)

| # | Scenario | STRIDE | Aktör | Skydd | Kvar |
|---|---|---|---|---|---|
| T1 | En stulen Mac: disken läses i en annan dator | I | A1 | FileVault, plus Saldos egen kryptering med nyckeln i Keychain | Förutsätter FileVault och ett starkt lösenord |
| T2 | Någon öppnar Saldo på en upplåst Mac | I, E | A2 | Touch ID-lås i main, låsning vid inaktivitet, skärmlås och viloläge, omautentisering för känsliga åtgärder | Utan Touch ID-hårdvara: inget skydd (R-04) |
| T3 | Kringgå låset via DevTools eller genom att ändra localStorage | E | A2 | Ingen DevTools i produktion. Låset och det privata låset ligger i main. Data skickas inte förrän upplåst. | — |
| T4 | Stäng locket så att Touch ID "saknas" och låset släpps | E | A2 | Bundet Touch ID godtar inte "otillgängligt" | — |
| T5 | Skadlig Excel ger prototype pollution eller ReDoS (xlsx) | T, D | A3 | Worker per fil, tidsgräns, storleksgräns | Biblioteket är fortfarande sårbart (R-01) |
| T6 | Skadlig backup-JSON skriver över `__proto__` eller lägger in skript | T, E | A3 | `safeParse` och `checkBackup`. CSP stoppar inline-skript. React escapar. | — |
| T7 | XSS i renderern via banktext, Claude-svar eller filnamn | E | A3, A9 | React escapar. Markdown-rendering utan HTML (testad). CSP utan inline. Även vid XSS: IPC-scheman och lås i main. | — |
| T8 | Sidan i bankfönstret försöker nå IPC eller navigera appen | E | A4 | Egna sessioner. Ingen preload med IPC. Sandlåda. Avsändarkontroll (fel fönster nekas). | — |
| T9 | Falsk omdirigering stjäl bankens kod | S | A4 | `state` (slumpad UUID), exakt ursprung och sökväg | — |
| T10 | MITM mot API:er | T, I | A5 | TLS (Chromium och Node), `redirect:'error'` | Ingen certifikatpinning |
| T11 | Program med samma användare ändrar `profiles/*.bin` | T | A6 | GCM-tagg och AAD: ändringen upptäcks, filen skrivs inte över, `.prev` finns kvar | Kan radera filer (tillgänglighet) |
| T12 | Program med samma användare startar Saldo med `--inspect`, `ELECTRON_RUN_AS_NODE` eller `NODE_OPTIONS` | E | A6 | Fuses av. Felsökningsflaggor tas bort. | — |
| T13 | Program med samma användare ändrar `app.asar` | T | A6 | asar-integritet (fuse) plus kodsignatur | Verifieras på macOS (R-07) |
| T14 | Program med samma användare ber Keychain om "Saldo Safe Storage" | I | A6 | Keychain-ACL: macOS frågar användaren om ett annat program begär posten | Användaren kan klicka "Tillåt" |
| T15 | Sökvägstraversering via `app://` eller `file:save` | T, I | A3, A6 | `resolveAppPath` med symlänkkontroll. Filändelselista. Dialogen väljer sökvägen. | — |
| T16 | Felsökningsexport eller loggar läcker data | I | — | Loggen saknar data och maskerar hemligheter. Felsökningsexporten kräver omautentisering och skrivs med 0600. | — |
| T17 | Komprometterat npm-paket i bygget | T, E | A7 | Låsfil, granskning via Dependabot och dependency review, `--ignore-scripts` i CI | Utvecklarens egen dator kör install-skript |
| T18 | Säkerhetskopia (okrypterad) hamnar i iCloud, Time Machine eller Spotlight | I | A1, A2 | Appens egen data är krypterad i alla kopior. Användaren varnas vid export. | Användarens exporter (se §6) |
| T19 | Förnekande: "jag tog inte bort användaren" | R | A2 | Säkerhetsloggen registrerar händelsen (inte innehållet) | Lokal logg, kan raderas av A6 |
| T20 | Fyllning av disk eller minne via enorma svar | D | A9, A3 | Svarsgräns 20 MB, filgräns 50 MB, datagräns 200 MB, högst 200 sidor transaktioner | — |

## 6. macOS-specifikt

- **Keychain**: huvudnyckeln ligger i inloggningsnyckelringen och följer med användarens konto. Posten är knuten till appens signatur. En osignerad eller ändrad app får en fråga.
- **FileVault**: grundskyddet för T1. Saldo kontrollerar inte att det är på; det står i dokumentationen.
- **Time Machine och iCloud Drive**: `~/Library/Application Support/Saldo` säkerhetskopieras av Time Machine. Filerna är krypterade, men `vault.key` är bara användbar tillsammans med Keychain, och iCloud-nyckelringen synkar inte safeStorage-posten. En återställning till en ny Mac kräver därför att Keychain också följer med (Migration Assistant). Det står här och i SECURITY_HARDENING.md, inte i appen.
- **Spotlight**: `.bin`-filerna är krypterade och kan inte indexeras. Exporter (CSV, JSON) som användaren sparar indexeras som vanliga filer.
- **Processisolering**: renderern är sandlådad (Chromium). Bank- och minpension-fönstren har egna sessioner. Excel tolkas i en Worker. Appen behöver aldrig admin- eller root-rättigheter. Entitlements: bara `allow-jit` (krävs av V8). Ingen kamera, mikrofon, plats, kontakter eller nätverksserver.
- **App Sandbox (Mac App Store)** används inte. Appen distribueras med Developer ID, och App Sandbox skulle kräva ett omtag av fil- och nätverksåtkomst. Det är en möjlig framtida förbättring.

## 7. Uttryckligen utanför modellen

- Root eller kernel, skadlig firmware, Apple.
- Säkerheten hos Enable Banking, bankerna, minpension.se och Anthropic.
- Användaren som själv lämnar ut exporter eller nycklar.
- Webbläget (`npm run dev:web`): bara för demo och utveckling. Det lagrar i klartext i localStorage.
