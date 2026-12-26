# KARMA online

Unser Kartenspiel als Website für 2 bis 12 Leute: https://dani0410.github.io/karma/

## So funktioniert es

- GitHub Pages liefert den Ordner `docs` aus. Einen eigenen Server gibt es nicht.
- Der Browser des Hosts verwaltet die Partie, die anderen verbinden sich direkt mit ihm (WebRTC). PeerJS (https://peerjs.com) vermittelt nur den Verbindungsaufbau.
- Der Host muss die Seite offen lassen. Lädt er neu, geht die Runde weiter. Verlässt er den Raum, schließt er für alle.
- Offene Lobbys stehen mit dem Namen des Hosts auf der Startseite, höchstens 6 gleichzeitig. Private Räume gehen nur mit Code oder Link.

- Karten: 1 Deck (bis 6 Spieler, wahlweise 2, 3 oder 4 Joker), 1,5 Decks (bis 9, 3 Joker) oder 2 Decks (bis 12, 4 Joker).

## Am eigenen PC testen

`python -m http.server 3000 -d docs`, dann http://localhost:3000 öffnen.

## Anpassen

- Regeln: `docs/engine.js`, Räume und Bots: `docs/room.js`, Verbindung und Lobbyliste: `docs/net.js`, Aussehen: `docs/style.css`

Schrift: Zilla Slab, SIL Open Font License 1.1. PeerJS: MIT.

Nach Änderungen die Nummer `?v=` in `docs/index.html` erhöhen, damit alle sofort die neue Version laden.
