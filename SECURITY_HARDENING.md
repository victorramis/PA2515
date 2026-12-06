# Säkerhetshärdning – kontroller, arkitektur och drift

Det här dokumentet beskriver vad som är infört i Saldo, hur det fungerar och vad ägaren själv måste göra. Fynden finns i [SECURITY_AUDIT.md](SECURITY_AUDIT.md).

## 1. Kontroller i översikt

| Område | Kontroll | Kod |
|---|---|---|
| Lagring | AES-256-GCM per fil, HKDF-nycklar, AAD, atomisk skrivning, 0600/0700, `.prev`, ingen symlänk | `src/main/vault.ts` |
| Nycklar | Huvudnyckel (32 slumpade byte) inslagen med safeStorage/Keychain. Ingen klartextreserv. | `src/main/keystore.ts` |
| Migrering | ENC1 och klartext → SLD2 vid start. Verifieras före ersättning. En oläsbar fil skrivs aldrig över. | `keystore.ts`, `profiles.ts` |
| Lås | Avgörs i main. Touch ID. Inaktivitet, skärmlås och viloläge. Tröttnar efter 5 fel. Omautentisering. | `src/main/auth.ts` |
| IPC | Avsändarkontroll (fönster, toppram, ursprung), strikta scheman, vakter | `src/main/security.ts`, `validate.ts` |
| Renderer | sandbox, contextIsolation, ingen Node, CSP, inga webviews, inga nya fönster | `security.ts`, `index.ts` |
| Protokoll | `app://saldo` med traverserings- och symlänkskydd. `.map` ger 404 i paketet. | `security.ts` |
| Nätverk | Bara https, `redirect:'error'`, tidsgränser, storleksgränser | `enablebanking.ts`, `claude.ts`, `minpension.ts` |
| Indata | Storleksgränser. Excel i Worker. JSON-validering med djupgräns. | `lib/sheets*.ts`, `lib/safe-json.ts` |
| Logg | Säkerhetslogg utan data, maskerade hemligheter, 0600, rotation | `src/main/seclog.ts` |
| Paket | Electron 45, Fuses, asar, Hardened Runtime, minimala entitlements, notarisering | `package.json`, `build/entitlements.mac.plist` |
| Leveranskedja | CI med minsta behörighet, SHA-låsta actions, CodeQL, Dependabot, SBOM | `.github/`, `saldo/docs/security/` |

## 2. Krypteringsarkitektur

```
Keychain "Saldo Safe Storage" (macOS, bunden till kodsignatur)
        │  safeStorage.encryptStringAsync / decryptStringAsync
        ▼
vault.key  = safeStorage( base64(huvudnyckel 32 B) )               0600
        │
        │  HKDF-SHA256(huvudnyckel, salt="saldo-vault-v1", info="<syfte>:<ägare>")
        ▼
filnyckel 32 B  ──► AES-256-GCM(nonce 12 B slump, AAD="saldo|v1|<syfte>|<ägare>")
        ▼
fil = "SLD2" | 0x01 | nonce(12) | tagg(16) | chiffertext
```

- **Syften**: `index` (användarlistan), `data` (en användares ekonomi), `eb-key` (Enable Banking .pem) och `claude-key` (API-nyckel). Ägaren är användarens UUID.
- **AAD** binder en fil till sitt syfte och sin ägare. Om man byter plats på två användares filer, eller lägger en nyckelfil på dataplatsen, misslyckas dekrypteringen.
- **Nonce**: 96 bitar slump per skrivning. Med en ny filnyckel per syfte och ägare och högst några tusen skrivningar om dagen är risken för upprepning försumbar.
- **Saknad Keychain**: appen startar, men vägrar läsa och spara och visar ett fel. Den skapar ingen ny huvudnyckel om det redan finns krypterade filer, eftersom de då skulle bli oläsbara.
- **Linux** (bara utveckling och test): kräver libsecret eller kwallet. Läget `basic_text` godtas inte.
- **Nyckelbyte**: Keychain kan begära ny inslagning (`shouldReEncrypt`), och då görs den automatiskt. Huvudnyckeln roteras inte automatiskt. Det kräver att alla filer krypteras om och är en framtida åtgärd.

## 3. Autentisering och lås

- Inställningen **"Lås med Touch ID"** per användare sparas i den krypterade användarlistan, inte i renderern.
- **Öppna**: om låset är på öppnas användaren låst. Main skickar ingen data förrän `systemPreferences.promptTouchID` har lyckats.
- **Bundet Touch ID**: första gången Touch ID fungerar för en användare på datorn sparas det. Efter det godtas inte "Touch ID saknas" (t.ex. stängt lock); appen förblir låst. Innan dess släpps användaren in med en loggad varning, så att ingen blir utelåst på en Mac utan Touch ID.
- **Automatisk låsning**: efter systemets inaktivitetstid (5, 15 eller 60 min), när skärmen låses och vid viloläge. Renderern släpper datan och main nekar anrop. Sparande tillåts i 3 s efter låsning så att sista ändringen hinner skrivas.
- **Omautentisering** (60 s fönster) krävs före export, import och borttagning av nycklar, borttagning och namnbyte av en annan användare, och felsökningsexport.
- **Att lätta på låset** (stänga av det eller förlänga tiden) kräver Touch ID. Att skärpa det gäller direkt.
- **Tröttning**: efter 5 misslyckanden växer väntetiden från 30 s upp till högst 15 min.
- **Det privata låset** (dölj privata delar för andra i hushållet) ligger i main och kräver alltid Touch ID för att låsas upp.

## 4. Fuses och paketering

```jsonc
"electronFuses": {
  "runAsNode": false,                       // ELECTRON_RUN_AS_NODE ignoreras
  "enableCookieEncryption": true,
  "enableNodeOptionsEnvironmentVariable": false,
  "enableNodeCliInspectArguments": false,   // --inspect ignoreras
  "enableEmbeddedAsarIntegrityValidation": true,
  "onlyLoadAppFromAsar": true,
  "loadBrowserProcessSpecificV8Snapshot": false,
  "grantFileProtocolExtraPrivileges": false
}
```

- **mac**: `hardenedRuntime: true`, `entitlements` med bara `com.apple.security.cs.allow-jit`, `notarize: true` och `minimumSystemVersion: 12.0`.
- **Entitlements som inte används**: `allow-unsigned-executable-memory`, `disable-library-validation` och `allow-dyld-environment-variables`. De är medvetet utelämnade.
- **Innehåll**: asar innehåller bara `out/` och `package.json`. Det finns inga `node_modules`, eftersom allt är buntat. Källkartor ingår inte.

## 5. Bygga och leverera (macOS)

**Förutsättningar (manuella):**

1. Ett Apple Developer Program-konto och ett certifikat av typen **Developer ID Application** i byggdatorns nyckelring.
2. Uppgifter för notarisering, som miljövariabler och aldrig i repot:
   - `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` och `APPLE_TEAM_ID`, eller
   - `APPLE_API_KEY`, `APPLE_API_KEY_ID` och `APPLE_API_ISSUER`.

**Bygg:**

```sh
cd saldo
npm ci
npm run typecheck && npm test
npm run dist:mac            # signerar, notariserar och häftar
```

**Kontrollera efteråt:**

```sh
codesign --verify --deep --strict --verbose=2 dist/mac*/Saldo.app
codesign -d --entitlements :- dist/mac*/Saldo.app          # bara allow-jit
spctl --assess --type execute -vv dist/mac*/Saldo.app        # "Notarized Developer ID"
xcrun stapler validate dist/*.dmg
npx @electron/fuses read --app dist/mac*/Saldo.app
```

`npm run dist:mac:unsigned` är bara för lokala test. En osignerad app ger ingen asar-integritet och ingen Keychain-bindning till signaturen.

## 6. Rekommendationer till användaren

- Ha **FileVault** på och ett starkt lösenord för macOS-kontot.
- Slå på **"Lås med Touch ID"** och en kort låstid.
- Exporter och säkerhetskopior är **okrypterade**. Spara dem på en krypterad volym, inte i en delad mapp, och radera dem när de inte behövs.
- **Time Machine**: säkerhetskopiera gärna. Appens filer är krypterade. Vid återställning till en ny Mac måste nyckelringen följa med (Migration Assistant), annars kan data inte läsas.
- **Fråga Claude** skickar en sammanfattning av ekonomin till Anthropic. Använd det bara om det är okej.

## 7. GitHub-inställningar (manuellt, ägaren)

Kan inte göras från repot. Rekommenderas:

| Inställning | Var | Värde |
|---|---|---|
| Secret scanning | Settings → Code security | På |
| Push protection | Settings → Code security | På |
| Dependabot alerts och security updates | Settings → Code security | På |
| CodeQL | Workflowen `codeql.yml` finns. Slå även på "Code scanning". | På |
| Grenskydd för `main` | Settings → Rules → Rulesets | Kräv PR, 1 granskning, statuskontroller (`Säkerhet`, `CodeQL`), inga force-push, ingen radering, linjär historik |
| Actions-behörighet | Settings → Actions → General | "Read repository contents" som standard. Tillåt bara actions från GitHub och verifierade skapare. Kräv godkännande för PR från forks. |
| Privat sårbarhetsrapportering | Settings → Code security | På (se SECURITY.md) |
| 2FA | Konto och organisation | Krav |

## 8. Om git-historiken

Historiken innehåller personuppgifter (äldre commits, bl.a. 7581964) och Canteen-lösenordet. **Den har inte skrivits om**, eftersom det kräver force-push och ett uttryckligt beslut.

Om ägaren beslutar att göra det:

1. Rotera Azure-lösenordet **först**. Omskrivning hjälper inte mot kopior som redan finns.
2. Använd `git filter-repo` med en lista över filer och strängar som ska bort, och force-pusha alla grenar och taggar.
3. Be GitHub Support rensa cachade vyer och PR-referenser. Alla kloner måste klonas om.

## 9. Underhåll

| Hur ofta | Vad |
|---|---|
| Varje vecka (automatiskt) | Dependabot, `security.yml` (schemalagd), CodeQL |
| Vid varje Electron-säkerhetsrelease | Uppgradera, kör `npm test`, `npm run test:security-e2e` och röktest. Bygg och notarisera. |
| Varje månad | Kör `npm audit` och gå igenom kvarstående fynd (R-01, R-02). Generera SBOM: `npm run sbom`. |
| Vid varje ny IPC-kanal | Använd `handle()` med schema och rätt vakt. Lägg till ett fall i `security-e2e.mjs`. |
| Vid ny extern tjänst | Bara https, tidsgräns, storleksgräns. Uppdatera hotmodellen och CSP:n (`connect-src` gäller inte main). |
| Varje år | Gå igenom hotmodellen och den här filen |
