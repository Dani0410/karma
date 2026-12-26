// Ein Spielraum: Plätze, Zeitlimit, Bots, Ansicht pro Spieler
(function (root, make) {
  if (typeof module === 'object') module.exports = make(require('./engine.js')); else root.KarmaRoom = make(root.KarmaEngine);
})(typeof self !== 'undefined' ? self : this, function ({ Game, isSpecial, setup, DECKS }) {
  const MAX = 12;
  const BOTS = ['Franzi', 'Sepp', 'Resi', 'Poldi', 'Vroni', 'Gustl', 'Loisl', 'Burgi', 'Xaver', 'Zenzi', 'Ferdl'];
  const BACKS = ['rot', 'blau', 'gruen', 'schwarz'];
  const weight = r => r === 2 ? 20 : r === 7 ? 19 : r === 10 ? 21 : typeof r === 'string' ? 22 : r === 3 ? 3.5 : r;
  const cleanName = s => String(s || '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 16) || 'Gast';

  class Room {
    constructor(code, { limit = 45000, botDelay = 1300, undo = 3000, onChange = () => {} } = {}) {
      Object.assign(this, { code, limit, botDelay, undo, onChange });
      this.seats = []; this.phase = 'lobby'; this.game = null; this.events = []; this.seq = 0;
      this.timer = null; this.deadline = 0; this.round = 0; this.cfg = { deck: 1, jokers: 2 };
    }
    seatOf(token) { return this.seats.findIndex(s => s.token && s.token === token); }
    host() {
      const i = this.seats.findIndex(s => s.creator && s.conn);
      return i >= 0 ? i : this.seats.findIndex(s => !s.bot && s.conn);
    }
    join(token, name, back) {
      let i = this.seatOf(token);
      if (i >= 0) {
        const s = this.seats[i];
        s.conn = true; s.left = false;
        if (this.phase === 'lobby' || !this.game?.p[i]) { s.name = this.unique(cleanName(name), i); s.back = BACKS.includes(back) ? back : s.back; }
        if (s.auto && s.auto !== 'pause') this.setAuto(i, null);
        this.kick(); return i;
      }
      if (this.phase === 'swap' || this.phase === 'play') throw Error('Die Runde läuft schon. Versuch es nach dieser Runde nochmal.');
      if (this.seats.length >= MAX) throw Error('Der Raum ist voll (12 Spieler).');
      this.seats.push({ token, name: this.unique(cleanName(name), -1), back: BACKS.includes(back) ? back : 'rot',
        conn: true, bot: false, auto: null, left: false, creator: !this.seats.length, wins: 0, losses: 0 });
      this.kick();
      return this.seats.length - 1;
    }
    unique(name, self) {
      let n = name, k = 2;
      while (this.seats.some((s, i) => i !== self && s.name === n)) n = name.slice(0, 13) + ' ' + k++;
      return n;
    }
    disconnect(token) { const s = this.seats[this.seatOf(token)]; if (s) { s.conn = false; this.kick(); } }
    addBot() {
      if (this.phase !== 'lobby' || this.seats.length >= MAX) return;
      const name = BOTS.map(b => 'Bot ' + b).find(b => !this.seats.some(s => s.name === b));
      this.seats.push({ name, back: BACKS[this.seats.length % 4], conn: true, bot: true, auto: null, wins: 0, losses: 0 });
    }
    set(m) {
      if (DECKS.includes(m.deck)) this.cfg.deck = m.deck;
      if ([2, 3, 4].includes(m.jokers)) this.cfg.jokers = m.jokers;
    }
    log(e) { this.events.push({ ...e, n: ++this.seq, name: this.seats[e.seat]?.name }); if (this.events.length > 40) this.events.shift(); }
    setAuto(i, why) {
      const s = this.seats[i]; if (s.bot || s.auto === why) return;
      const was = s.auto; s.auto = why;
      if (this.game && (!was || !why)) this.log({ type: why ? 'auto' : 'back', seat: i, why });
    }

    // Aktion eines Spielers
    act(i, m) {
      const s = this.seats[i], g = this.game, isHost = i === this.host();
      if (!s) return;
      switch (m.t) {
        case 'bot': if (isHost) this.addBot(); break;
        case 'kick':
          if (isHost && this.phase === 'lobby' && Number.isInteger(m.i) && m.i !== i && this.seats[m.i]) this.seats.splice(m.i, 1);
          break;
        case 'start': if (isHost && (this.phase === 'lobby' || this.phase === 'end' || this.onlyBots())) this.start(); break;
        case 'lobby': if (isHost && (this.phase === 'end' || this.onlyBots())) { this.phase = 'lobby'; this.game = null; this.clean(); } break;
        case 'set': if (isHost && this.phase === 'lobby') this.set(m); break;
        case 'back': if (BACKS.includes(m.v)) s.back = m.v; break;
        case 'leave':
          if (this.phase === 'lobby') this.seats.splice(i, 1); else { s.conn = false; s.left = true; if (g?.p[i]) this.setAuto(i, 'left'); }
          break;
        case 'pause': if (g?.p[i] && !g.p[i].out) this.setAuto(i, 'pause'); break;
        case 'resume': this.setAuto(i, null); break;
        case 'swap':
          if (this.phase !== 'swap' || !g.p[i] || g.p[i].ready) throw Error('geht gerade nicht');
          if (m.hand != null) g.swap(i, m.hand, m.open);
          g.p[i].ready = true; g.p[i].undoTill = Date.now() + this.undo; break;
        case 'unswap': { // kurz nach der Entscheidung darf man zurück
          const p = g?.p[i];
          if (this.phase !== 'swap' || !p?.ready || !(p.undoTill > Date.now()) || this.swapEnds && this.swapEnds < Date.now()) throw Error('Zu spät, es geht schon weiter');
          g.unswap(i); p.ready = false; p.undoTill = 0; break;
        }
        case 'play': case 'flip': case 'pickup':
          if (this.phase !== 'play' || g.turn !== i) throw Error('Du bist nicht dran');
          if (s.auto) this.setAuto(i, null);
          const duo3 = m.t === 'play' && g.active() === 2 && Array.isArray(m.ids) && g.me[g.zone()].find(c => c.id === m.ids[0])?.r === 3;
          this.move(() => m.t === 'play' ? g.play(Array.isArray(m.ids) ? m.ids.slice(0, 8) : []) : m.t === 'flip' ? g.flip(m.i) : g.pickup(!!m.open));
          // Zu zweit: nach dem Dreier gleich die mitgewählte Karte legen
          if (duo3 && this.phase === 'play' && g.turn === i && Array.isArray(m.then) && m.then.length)
            try { this.move(() => g.play(m.then.slice(0, 8))); } catch { /* passt nicht: der Spieler ist einfach nochmal dran */ }
          break;
        default: return;
      }
      this.kick();
    }
    move(fn) {
      const g = this.game; fn();
      for (const e of g.ev.splice(0)) this.log(e.cards ? { ...e, cards: e.cards.map(c => ({ r: c.r, s: c.s })) } : e);
      this.key = null;
      if (g.over) {
        this.phase = 'end';
        this.seats[g.rank[0]].wins++; this.seats[g.rank[g.rank.length - 1]].losses++;
      }
    }
    clean() { this.seats = this.seats.filter(s => !s.left); this.seats.forEach(s => { if (s.auto && s.auto !== 'pause') s.auto = null; }); }
    start() {
      this.clean();
      if (this.seats.length < 2) throw Error('Ihr braucht mindestens 2 Spieler.');
      this.game = new Game(this.seats.length, this.cfg); this.phase = 'swap'; this.events = []; this.key = null; this.swapEnds = 0; this.round++;
    }
    onlyBots() { return this.phase === 'play' && this.game.p.every((p, i) => p.out || this.seats[i].bot || this.seats[i].auto === 'left'); }
    isAuto(i) { const s = this.seats[i]; return s.bot || !!s.auto; }

    // Timer neu stellen und alle informieren
    kick() {
      const g = this.game;
      if (this.phase === 'swap') {
        g.p.forEach((p, i) => { if (!p.ready && this.isAuto(i)) this.botSwap(i); });
        if (g.p.every(p => p.ready)) {
          const wait = Math.max(...g.p.map(p => p.undoTill || 0)) - Date.now();
          if (wait > 0) { // alle fertig, aber jemand darf noch zurück
            clearTimeout(this.timer); this.key = 'undo'; this.deadline = 0;
            this.timer = setTimeout(() => this.kick(), wait + 20);
            return this.onChange(this);
          }
          this.phase = 'play'; this.key = null;
        }
      }
      const watching = this.seats.some(s => !s.bot && s.conn);
      if (!watching || (this.phase !== 'swap' && this.phase !== 'play')) { clearTimeout(this.timer); this.key = null; this.deadline = 0; this.swapEnds = 0; }
      else {
        const auto = this.phase === 'play' && this.isAuto(g.turn);
        const key = this.phase + g.turn + (auto ? 'a' : 'h');
        if (this.key !== key) {
          this.key = key; clearTimeout(this.timer); this.deadline = 0;
          const wait = auto ? (this.onlyBots() ? this.botDelay / 2 : this.botDelay) : this.phase === 'swap' && this.swapEnds ? Math.max(this.limit && 1000, this.swapEnds - Date.now()) : this.limit;
          if (wait) { if (!auto) this.deadline = Date.now() + wait; if (this.phase === 'swap') this.swapEnds = this.deadline; this.timer = setTimeout(() => this.expire(auto), wait); }
        }
      }
      this.onChange(this);
    }
    expire(auto) {
      this.key = null;
      if (this.phase === 'swap') this.game.p.forEach((p, i) => { p.ready = true; if (!this.seats[i].conn) this.setAuto(i, 'time'); });
      else if (this.phase === 'play') { if (auto) this.move(() => this.botMove()); else this.setAuto(this.game.turn, 'time'); }
      this.kick();
    }
    botSwap(i) {
      const p = this.game.p[i], by = (a, b) => weight(a.r) - weight(b.r);
      const h = [...p.hand].sort(by).pop(), o = [...p.open].sort(by)[0];
      if (weight(h.r) > weight(o.r)) this.game.swap(i, h.id, o.id);
      p.ready = true;
    }
    botMove() {
      const g = this.game, z = g.zone();
      if (z === 'down') return g.attack && Math.random() < .6 ? g.pickup() : g.flip(Math.floor(Math.random() * g.me.down.length));
      const l = g.legal().sort((a, b) => weight(a.r) - weight(b.r));
      if (!l.length) return g.pickup(true);
      const c = Math.random() < .12 ? l[Math.floor(Math.random() * l.length)] : l[0];
      const same = z === 'hand' && !isSpecial(c.r) ? l.filter(x => x.r === c.r) : [c];
      g.play(same.map(x => x.id));
    }

    // Nur das, was dieser Spieler sehen darf
    view(i) {
      const g = this.game, s = this.seats[i], v = {
        code: this.code, phase: this.phase, you: i, host: this.host(), limit: this.limit, round: this.round, ...setup(this.phase === 'lobby' ? this.seats.length : g?.p.length || 0, this.cfg),
        rem: this.deadline ? Math.max(0, this.deadline - Date.now()) : 0, onlyBots: this.onlyBots(), // Eine falsch aufgedeckte Karte sieht nur, wer sie aufgedeckt hat
        events: this.events.slice(-14).map(e => e.type === 'flipfail' && e.seat !== i ? { ...e, cards: null } : e),
        seats: this.seats.map((x, k) => {
          const o = { name: x.name, back: x.back, conn: x.conn, bot: x.bot, auto: x.auto, wins: x.wins, losses: x.losses }, p = g?.p[k];
          return p ? { ...o, in: true, handN: p.hand.length, open: p.open, downN: p.down.length, out: p.out, ready: !!p.ready, place: g.rank.indexOf(k) + 1 } : o;
        }) };
      if (!g) return v;
      Object.assign(v, { dir: g.dir, turn: this.phase === 'play' ? g.turn : -1, attack: g.attack, must: g.must,
        stock: g.stock.length, gone: g.gone.length, pile: g.pile.slice(-4), pileN: g.pile.length, rank: this.phase === 'end' ? g.rank : null });
      const p = g.p[i];
      if (p && s) {
        v.hand = p.hand; v.zone = g.zone(p);
        if (this.phase === 'swap' && p.ready) { v.undoRem = Math.max(0, (p.undoTill || 0) - Date.now()); v.didSwap = !!p.swapped; }
        if (v.turn === i) Object.assign(v, { legal: g.legal().map(c => c.id), canPickup: g.canPickup(), openChoice: g.openChoice() });
      }
      return v;
    }
  }
  return { Room, BACKS, MAX, cleanName };
});
