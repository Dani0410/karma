# KARMA online

Euer Kartenspiel als Website für 2 bis 6 Leute. Der Server verwaltet die Partien, es muss also niemand einen Tab offen lassen.

## Kostenlos online stellen (einmalig, am besten am PC)

1. Entpacke die ZIP-Datei.
2. Lege auf https://github.com ein neues Repository an, zum Beispiel `karma`.
3. Klick dort auf "uploading an existing file" und zieh den **Inhalt** des Ordners hinein (auch den Ordner `public`). Dann "Commit changes".
4. Melde dich auf https://render.com mit deinem GitHub-Konto an.
5. Klick auf New, dann Web Service, und wähle das Repository aus.
6. Einstellungen: Build Command `npm install`, Start Command `npm start`, Instance Type `Free`.
7. Nach dem Start zeigt Render oben deine Adresse an (`https://….onrender.com`). Die schickst du deinen Freunden.

## Gut zu wissen

- Nach 15 Minuten ohne Besucher schläft der Gratis-Server ein. Der erste Aufruf danach dauert ungefähr eine Minute.
- Räume liegen nur im Arbeitsspeicher. Startet der Server neu oder schläft er ein, sind laufende Räume weg.
- Leere Räume werden nach einer Stunde gelöscht.

## Am eigenen PC starten

Mit installiertem Node.js 20 oder neuer: `npm install`, dann `npm start`, dann http://localhost:3000 öffnen.

## Anpassen

- Zeitlimit: Umgebungsvariable `ZEITLIMIT_MS` (Standard 45000)
- Zeit zum Zurückgehen beim Tauschen: `UNDO_MS` (Standard 3000)
- Bot-Tempo: `BOT_MS` (Standard 1300)
- Regeln: `public/engine.js`, Räume und Bots: `public/room.js`, Aussehen: `public/style.css`

Schrift: Zilla Slab, SIL Open Font License 1.1.
