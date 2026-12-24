# Jamelam

Alle i jammet ser det samme akkordark på deres telefon, i samme toneart og på samme takt. Når I skifter sang, skifter alles telefoner.

Siden: <https://fbmell.github.io/Jamelam/>. Første gang skal den [sættes op](OPSAETNING.md).

## Det kan den

- **Fælles jam:** Gå med via QR-kode, link eller en kode på seks tegn.
- **Næste sang:** Læg sange i kø, stem om rækkefølgen, eller lad Jamelam vælge en sang, som flest af de fremmødte kan.
- **Arket følger med:** I takt og tempo, efter mikrofonen eller styret af én person med scroll eller bluetooth-pedal.
- **Fælles toneart, egen capo:** Tonearten skifter for alle. Capo og greb vælger hver især, til guitar eller klaver.
- **Solo:** Viser de toner, der passer til tonearten, og fremhæver akkorden, der spilles lige nu.
- **Mere:** Indtælling på alle telefoner, gentagelse af en del, tabs, tap-tempo og fælles link til en udgave på nettet.

## Sådan skriver man et ark

```
[Vers]
G D Em C x2

[Omkvæd]
| C D | G | C D | Em |

[Vers]
[Omkvæd x2]
```

| Skriv | Betydning |
|---|---|
| `G D Em C` | Hver akkord er en hel takt |
| `\| C D \| G \|` | To akkorder deler den første takt |
| `\| G . . C \|` | G i tre slag, C i ét |
| `G:2` | G i to slag |
| `%` | Samme takt en gang til |
| `x2` | Gentag linjen |
| `[Vers]` uden noget under | Gentag det vers, der allerede er skrevet |
| Egne ord på linjen under akkorderne | Vises under akkorderne |
| `Ny [G]linje [C]her` | Akkorder inde i egne ord |
| `e\|--0--2--\|` | Tab. Båndene flyttes med tonearten |
| `// stille start` | En note, der ikke tæller med i takten |

Jamelam henter ikke noget fra Ultimate Guitar eller andre sider. Et link til en sang åbner bare den samme side hos alle.

## For udviklere

Ingen byggetrin. Siden er almindelig HTML, CSS og JavaScript.

```
python -m http.server 8000
npm test
```

| Fil | Indhold |
|---|---|
| `js/sheet.js`, `js/music.js`, `js/shapes.js` | Ark, akkorder, skalaer og greb |
| `js/playback.js` | Fælles position, kø og valg af sang |
| `js/follower.js`, `js/mic.js` | Følger akkorderne via mikrofonen |
| `js/sync.js`, `database.rules.json` | Firebase og adgangsregler |
| `js/app.js`, `js/render-sheet.js`, `css/app.css` | Selve siden |

Mikrofonfølgeren er målt på kunstigt lavet lyd, ikke på et rigtigt band.

Skrifttyperne Bagel Fat One og Familjen Grotesk er under SIL Open Font License 1.1. `vendor/firebase.js` er Firebase JS SDK 13.5.1 (Apache 2.0), og `vendor/qrcode.js` er qrcode-generator 2.0.4 (MIT).
