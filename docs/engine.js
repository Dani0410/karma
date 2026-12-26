// KARMA – Spielregeln (läuft im Server und beim Üben im Browser)
// Karte: {id, r, s}; r = 2..14 (11 Bube, 12 Dame, 13 König, 14 Ass), 'B' schwarzer Joker, 'R' roter Joker
(function (root, make) {
  if (typeof module === 'object') module.exports = make(); else root.KarmaEngine = make();
})(typeof self !== 'undefined' ? self : this, function () {
  const isJoker = r => r === 'B' || r === 'R';
  const isSpecial = r => r === 2 || r === 10 || isJoker(r);

  // Decks: jeder braucht 9 Karten, daher die Höchstzahl an Spielern
  const DECKS = [1, 1.5, 2], SEATS = { 1: 6, 1.5: 9, 2: 12 };
  const SUITS = { 1: 'SHDC', 1.5: 'SHDCSH', 2: 'SHDCSHDC' };   // halbes Deck: Pik und Herz komplett
  const JOKERS = { 2: 'BR', 3: 'BBR', 4: 'BBRR' };
  // Was wirklich gespielt wird: genug Karten für alle, Joker frei wählbar nur bei einem Deck
  function setup(n, cfg = {}) {
    const want = DECKS.includes(cfg.deck) ? cfg.deck : 1, size = DECKS.find(d => d >= want && SEATS[d] >= n) || 2;
    return { deck: size, jokers: size === 1 ? (JOKERS[cfg.jokers] ? cfg.jokers : 2) : size === 1.5 ? 3 : 4 };
  }
  function deck(cfg) {
    const { deck: size, jokers } = setup(0, cfg), d = []; let id = 0;
    for (const s of SUITS[size]) for (let r = 2; r <= 14; r++) d.push({ id: id++, r, s });
    for (const r of JOKERS[jokers]) d.push({ id: id++, r });
    return d;
  }
  function shuffle(a, rnd) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  class Game {
    constructor(n, cfg, rnd = Math.random) {
      const d = shuffle(deck(setup(n, cfg)), rnd);
      this.p = Array.from({ length: n }, () => ({
        down: d.splice(0, 3), open: d.splice(0, 3), hand: d.splice(0, 3), out: false, swapped: false }));
      this.stock = d; this.pile = []; this.gone = [];
      this.dir = 1;          // 1 = im Uhrzeigersinn
      this.attack = null;    // Joker, der gerade auf den Spieler am Zug wirkt
      this.must = false;     // nach dem Aufnehmen: sofort eine Karte spielen
      this.rank = []; this.over = false;
      this.turn = Math.floor(rnd() * n);
      this.ev = [];          // Ereignisse für die Anzeige
    }
    get me() { return this.p[this.turn]; }
    zone(p = this.me) { return p.hand.length ? 'hand' : p.open.length ? 'open' : 'down'; }
    active() { return this.p.filter(x => !x.out).length; }
    emit(type, data = {}) { this.ev.push({ type, seat: this.turn, ...data }); }

    swap(seat, handId, openId) {
      const p = this.p[seat];
      if (p.swapped) throw Error('schon getauscht');
      const h = p.hand.findIndex(c => c.id === handId), o = p.open.findIndex(c => c.id === openId);
      if (h < 0 || o < 0) throw Error('Karte fehlt');
      [p.hand[h], p.open[o]] = [p.open[o], p.hand[h]];
      p.swapped = [handId, openId];
    }
    unswap(seat) { // Tausch zurücknehmen
      const p = this.p[seat]; if (!p.swapped) return;
      const [h, o] = p.swapped;
      p.swapped = false; this.swap(seat, o, h); p.swapped = false;
    }
    ok(r) {
      if (this.attack) return this.attack === 'B' && r === 'R';
      if (isSpecial(r) || r === 7 || !this.pile.length) return true;   // 2, 7, 10 und Joker gehen immer
      const top = this.pile[this.pile.length - 1].r;
      if (top === 2) return true;
      if (top === 7) return r <= 7;
      return r >= top;
    }
    legal() { const z = this.zone(); return z === 'down' ? [] : this.me[z].filter(c => this.ok(c.r)); }
    canPickup() { return !this.over && !this.must && this.pile.length > 0; }
    // Letzte offene Karte passt nicht: man darf sie mitnehmen oder liegen lassen
    openChoice() { return this.canPickup() && this.zone() === 'open' && this.me.open.length === 1 && !this.legal().length; }

    play(ids) {
      const p = this.me, z = this.zone();
      if (this.over || z === 'down') throw Error('geht nicht');
      const cs = [...new Set(ids)].map(i => p[z].find(c => c.id === i));
      if (!cs.length || cs.some(c => !c || c.r !== cs[0].r)) throw Error('ungültige Karten');
      if (z === 'open' && cs.length > 1) throw Error('offen nur eine Karte');
      if (!this.ok(cs[0].r)) throw Error('Karte passt nicht');
      p[z] = p[z].filter(c => !cs.includes(c));
      this.resolve(cs, false);
    }
    flip(i) {
      const p = this.me;
      if (this.over || this.zone() !== 'down' || !Number.isInteger(i) || !p.down[i]) throw Error('geht nicht');
      const [c] = p.down.splice(i, 1);
      if (this.ok(c.r)) return this.resolve([c], true);
      this.emit('flipfail', { cards: [c] });
      p.hand.push(c);
      this.take();
    }
    pickup(withOpen) {
      if (!this.canPickup()) throw Error('geht nicht');
      if (withOpen && this.openChoice()) {
        this.emit('takeopen', { cards: [this.me.open[0]] });
        this.me.hand.push(...this.me.open.splice(0));
      }
      this.take();
    }
    take() {
      const p = this.me, cards = this.pile.splice(0), joker = !!this.attack;
      // Ein Joker ist nach seinem Effekt aus dem Spiel
      const spent = joker ? cards.filter(c => isJoker(c.r)) : [];
      const got = cards.filter(c => !spent.includes(c));
      this.gone.push(...spent);
      p.hand.push(...got);
      this.attack = null; this.must = true;
      this.draw(p);
      this.emit('pickup', { n: got.length, joker });
    }
    draw(p) { while (p.hand.length < 3 && this.stock.length) p.hand.push(this.stock.pop()); }
    resolve(cs, blind) {
      const p = this.me, r = cs[0].r, before = this.active(), counter = !!this.attack;
      this.must = false; this.attack = null;
      this.pile.push(...cs);
      this.emit('play', { cards: cs, blind, counter });
      if (isJoker(r)) this.attack = r;
      if (r === 10) { const n = this.pile.length; this.gone.push(...this.pile.splice(0)); this.emit('burn', { n }); }
      if (r === 3) this.dir *= -1;   // mehrere 3er zählen als eine
      this.draw(p);
      const done = !p.hand.length && !p.open.length && !p.down.length;
      if (done) {
        p.out = true; this.rank.push(this.turn); this.emit('out', { place: this.rank.length });
        if (this.active() === 1) {
          this.over = true;
          const last = this.p.findIndex(x => !x.out);
          this.rank.push(last); this.ev.push({ type: 'lose', seat: last });
          return;
        }
      }
      if (r === 3 && before === 2 && !done) return this.emit('again');
      const n = this.p.length; let i = this.turn;
      do i = (i + this.dir + n) % n; while (this.p[i].out);
      this.turn = i;
    }
  }
  return { Game, deck, setup, isJoker, isSpecial, DECKS, SEATS };
});
