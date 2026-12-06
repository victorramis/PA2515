# Säkerhetspolicy

## Rapportera en sårbarhet

Rapportera **inte** sårbarheter i öppna issues eller pull requests.

- Använd GitHubs **privata sårbarhetsrapportering**: fliken *Security* → *Report a vulnerability*. Ägaren behöver slå på den, se SECURITY_HARDENING.md §7.
- Beskriv vad som påverkas, hur det återskapas (med syntetisk data) och vilken version eller commit det gäller.
- Skicka aldrig riktiga personuppgifter, nycklar eller lösenord i en rapport.

**Mål för svarstider (enskild utvecklare, bästa förmåga):**

| Steg | Mål |
|---|---|
| Bekräftelse | inom 7 dagar |
| Första bedömning | inom 14 dagar |
| Rättning, Kritisk eller Hög | inom 30 dagar |
| Rättning, Medel eller Låg | nästa ordinarie version |

Vi ber om samordnat offentliggörande: vänta tills en rättad version finns, eller högst 90 dagar.

## Versioner som får säkerhetsrättningar

| Komponent | Version | Stöd |
|---|---|---|
| Saldo (macOS) | senaste versionen på standardgrenen | Ja |
| Saldo, äldre versioner | — | Nej. Uppdatera. |
| Saldo, webbläget (`dev:web`) | — | Nej. Bara för demo, och lagrar okrypterat. |
| CanteenManagemenWebApp | — | **Nej**. Föråldrad (2013). Ska inte köras i produktion. |

Saldo följer Electrons stödda versioner. En Electron-version utan stöd ska uppgraderas inom 30 dagar efter att stödet upphört.

## Underhåll

- Dependabot (npm och GitHub Actions) varje vecka.
- Säkerhetsflödet (`.github/workflows/security.yml`) och CodeQL körs vid push och PR, och dessutom varje vecka.
- Kända undantag (t.ex. `xlsx`, se SECURITY_AUDIT.md R-01) gås igenom varje månad.
- Ny IPC, nya externa tjänster och nya filformat kräver en uppdatering av hotmodellen och E2E-testerna.

## Incidenthantering

1. **Upptäck och bekräfta.** Källor: rapport, Dependabot, CodeQL, secret scanning eller säkerhetsloggen (`~/Library/Application Support/Saldo/logs/security.log`). Spara bevis utan att sprida personuppgifter.
2. **Begränsa**:
   - Läckt nyckel eller lösenord: **rotera först**, rensa sedan. Gäller Anthropic-nyckel (console.anthropic.com), Enable Banking-nyckel (skapa en ny applikation och ta bort den gamla) och Azure SQL.
   - Läckt Apple-signeringscertifikat: återkalla det via Apple Developer.
   - Sårbar version: dra tillbaka DMG:n och publicera en varning.
3. **Åtgärda**: rätta koden, lägg till ett test som fångar felet, och bygg, signera och notarisera.
4. **Återställ**: ny version. Instruera användarna att uppdatera och, om det behövs, att byta egna nycklar.
5. **Informera**: berörda användare. Vid personuppgiftsincident gäller GDPR art. 33 och 34 (anmälan till IMY inom 72 timmar när det är tillämpligt).
6. **Efterhand**: kort genomgång. Uppdatera SECURITY_AUDIT.md och THREAT_MODEL.md.

## Hemligheter

- Inga nycklar, lösenord, certifikat eller `.env`-filer i repot (se `.gitignore`). CI söker efter vanliga mönster.
- Uppgifter för signering och notarisering förvaras bara i byggdatorns nyckelring eller i CI-hemligheter med begränsad åtkomst.
- Kända historiska läckor: se SECURITY_AUDIT.md A-01 och A-02.
