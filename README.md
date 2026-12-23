# GuitarLab 🎸

*Sviluppato da Flavio Rossoni*

Una PWA (Progressive Web App) per chi suona la **chitarra acustica ed elettrica**. Funziona su **Android, iPhone/iPad e computer**, si installa sulla schermata Home e funziona anche **offline**.

## Funzioni

La barra in basso porta alle 4 sezioni principali; le altre sono sotto **Altro**.

| Sezione | Cosa fa |
|---|---|
| **Accordatore** | Accordatore cromatico tramite microfono (algoritmo YIN), dal Si della 7 corde fino ai tasti alti. 10 accordature: standard, Drop D, mezzo tono e un tono sotto, Drop C, Open G, Open D, Open E, DADGAD, 7 corde. Tocchi una corda e senti la nota di riferimento. |
| **Metronomo** | 30–300 BPM, tap tempo, tempi 2/4 → 12/8, accenti modificabili, suddivisioni, 3 suoni, allenamento velocità e battute mute. |
| **Basi ritmiche** | Drum machine con 12 stili, swing, fill e griglia a 16 step modificabile. |
| **Accordi e ritmiche** | 11 giri di accordi in tutte le tonalità × 10 ritmiche (pop, ottavi, fingerpicking, folk con basso alternato, power chord, shuffle blues, reggae, funk, bossa nova, jazz). Diagrammi delle posizioni, schema della ritmica che scorre a tempo, **capotasto**, suono **acustico, elettrico pulito o distorto**, basso e batteria di accompagnamento. **Editor** per creare e salvare giri di accordi e ritmiche. |
| **Looper e registratore** | Loop a strati sincronizzati, sovraincisioni, registrazione libera sopra la base, registrazioni salvate e scaricabili in WAV, compensazione della latenza. |
| **Rallentatore** | Brani dal 25% al 150% senza cambiare intonazione, cambio di tonalità, loop A–B, filtri: esalta la chitarra, solo medi, togli il centro (voce, basso, cassa), abbassa i medi per suonarci sopra. |
| **Allenamento orecchio** | Intervalli, accordi e gradi della scala, con suono di piano o di chitarra. |
| **Scale e tastiera** | Manico interattivo a 6 o 7 corde con 19 scale/arpeggi ed esercizio a tempo. |
| **Dizionario accordi** | 14 tipi di accordo in tutte le tonalità, con posizioni aperte e barré, note e intervalli. |
| **Diario di pratica** | Minuti di studio, obiettivo giornaliero, serie di giorni, record di BPM, cronometro, backup. |

## Pubblicazione su GitHub Pages

Si pubblica esattamente come BassLab (vedi la *Guida alla pubblicazione su GitHub*): repository pubblico (ad esempio `guitarlab`), contenuto della cartella caricato nella radice, **Settings → Pages → Deploy from a branch → main → / (root)**. L'indirizzo sarà `https://NOMEUTENTE.github.io/guitarlab/`.

GuitarLab e BassLab possono stare sullo stesso account GitHub: dati e file salvati sul telefono restano separati.

## Aggiornare l'app

1. Dopo ogni modifica, apri `sw.js` e aumenta il numero in `VERSION` (es. da `guitarlab-v2` a `guitarlab-v3`). Senza questo cambio i telefoni continuano a usare la versione che hanno già.
2. Carica i file su GitHub e aspetta che la pubblicazione finisca (spunta verde nella scheda **Actions**).
3. Chi apre l'app con internet scarica la nuova versione in sottofondo e vede il riquadro **Nuova versione disponibile**: toccando **Aggiorna** l'app si riavvia già aggiornata. Se tocca **Più tardi**, la nuova versione parte alla prossima riapertura dell'app.

Il numero di versione si vede in **⚙️ Impostazioni → Versione dell'app**; il pulsante **Cerca aggiornamenti** controlla subito se ce n'è una nuova. Diario, impostazioni e registrazioni non vengono toccati dagli aggiornamenti.

## Struttura del progetto

```
index.html, manifest.webmanifest, sw.js, css/style.css, icons/
js/app.js            navigazione e impostazioni
js/audio.js          motore audio: scheduler, batteria, chitarra (Karplus-Strong), basso, click
js/theory.js         note, accordature, scale
js/chordlib.js       posizioni degli accordi e diagrammi
js/chords.js         accordi e ritmiche (PROGRESSIONS e STRUMS) con editor
js/dictionary.js     dizionario accordi
js/tuner.js, metronome.js, drums.js, looper.js, rec-worklet.js, slowdown.js, stretch-worker.js, ear.js, scales.js, diary.js, db.js, util.js, settings.js
```

### Aggiungere una ritmica
In `js/chords.js`, aggiungi una voce a `STRUMS` con eventi `[step, colpo, intensità]` su 16 sedicesimi. Colpi: `D` giù, `d` giù sulle corde alte, `U` su, `X` stoppato, `K` staccato, `B` basso, `A` basso alternato, `1`–`4` singole corde, `P` power chord col palmo, `S5`/`S6`/`S7` bicordi dello shuffle.
