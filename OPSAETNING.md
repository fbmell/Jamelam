# Opsætning

Siden virker med det samme i prøvetilstand, men kun på én telefon. For at flere telefoner kan være i samme jam, skal den have en gratis Firebase-database. Det tager omkring ti minutter og er nemmest på en computer.

## Trin 1: Opret projektet

1. Gå til <https://console.firebase.google.com> og log ind med en Google-konto.
2. Opret et projekt, fx `jamelam`. Google Analytics er ikke nødvendigt.
3. Bliv på den gratis plan (Spark). Den kræver ikke betalingskort.

## Trin 2: Opret databasen og indsæt reglerne

1. Vælg **Databases & Storage**, derefter **Realtime Database** og **Create database**. Det er ikke Firestore.
2. Vælg placeringen i Belgien (`europe-west1`) og **Locked mode**.
3. Åbn fanen **Rules**, slet det, der står, og indsæt hele indholdet af [`database.rules.json`](database.rules.json).
4. Tryk **Publish**.

## Trin 3: Slå anonymt login til

1. Vælg **Security**, derefter **Authentication** og **Get started**.
2. Under **Sign-in method** slår du **Anonymous** til og gemmer.

Ingen skal oprette en bruger. Hver telefon får bare sit eget nummer, så reglerne kan kende dem fra hinanden.

## Trin 4: Indsæt opsætningen i `js/config.js`

1. Vælg **Project settings** (tandhjulet), rul ned til **Your apps**, og tryk på web-ikonet `</>`. Kald appen `Jamelam`. Firebase Hosting er ikke nødvendigt.
2. Firebase viser et stykke kode med `firebaseConfig`. Kopiér værdierne for `apiKey`, `authDomain`, `databaseURL`, `projectId` og `appId`.
3. Åbn [`js/config.js`](js/config.js) her på GitHub, tryk på blyanten, sæt værdierne ind mellem anførselstegnene, og gem.

Mangler `databaseURL`, står adressen øverst i Realtime Database. Den ender på `firebasedatabase.app`.

Værdierne må gerne ligge offentligt. De fortæller kun, hvilken database siden bruger. Det er reglerne fra trin 2, der bestemmer, hvem der kan hvad.

## Trin 5: Slå siden til på GitHub

1. Gå til **Settings** og **Pages** i dette repo.
2. Vælg **Deploy from a branch**, `main` og `/ (root)`, og gem.
3. Efter et par minutter ligger siden på <https://fbmell.github.io/Jamelam/>.

## Godt at vide

- **Koden er nøglen.** Alle med koden til et jam kan se og ændre sangene i det. Del den kun med dem, der er med.
- **Brug samme jam hver gang.** Sange, tonearter og tempoer bliver liggende under koden.
- **Gratisplanen** har plads til 100 telefoner på samme tid.
