// Online-Räume ohne eigenen Server: Der Browser des Hosts verwaltet die Partie,
// die anderen verbinden sich direkt mit ihm. PeerJS vermittelt nur den Aufbau.
(function (root) {
  const { Room, MAX } = root.KarmaRoom, { Game } = root.KarmaEngine;
  const Q = new URLSearchParams(location.search), LOCALHOST = ['localhost', '127.0.0.1'].includes(location.hostname);
  const PRE = 'karma-dani0410-' + (LOCALHOST ? 'test-' : ''), SLOT = PRE + 'lobby-', SLOTS = 6;
  const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ', LIMIT = LOCALHOST && +Q.get('limit') || 45000;
  const KEY = 'karma-hostraum', KEEP = 2 * 60 * 60 * 1000;
  const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), b => ABC[b % ABC.length]).join('');
  const validCode = c => /^[A-Z]{4}$/.test(c);
  const peer = id => id ? new root.Peer(id, { debug: 0 }) : new root.Peer({ debug: 0 });
  const put = (c, m) => { try { if (c.open) c.send(JSON.stringify(m)); } catch { /* Verbindung ist gerade weg */ } };

  // Daten von fremden Browsern: nur einfache Werte, keine HTML-Zeichen, begrenzte Größe
  const SWAP = { '<': '＜', '>': '＞', '"': '＂', '&': '＆' };
  function clean(x, depth = 0) {
    if (x === null || typeof x === 'boolean') return x;
    if (typeof x === 'number') return Number.isFinite(x) ? x : 0;
    if (typeof x === 'string') return x.slice(0, 160).replace(/[<>"&]/g, c => SWAP[c]);
    if (depth > 6 || typeof x !== 'object') return null;
    if (Array.isArray(x)) return x.slice(0, 120).map(y => clean(y, depth + 1));
    return Object.fromEntries(Object.entries(x).slice(0, 40).filter(([k]) => /^\w{1,16}$/.test(k) && k !== '__proto__').map(([k, y]) => [k, clean(y, depth + 1)]));
  }
  function parse(raw, max) {
    if (typeof raw !== 'string' || raw.length > max) return null;
    try { const m = JSON.parse(raw); return m && typeof m === 'object' && !Array.isArray(m) ? m : null; } catch { return null; }
  }
  // Fällt nur die Vermittlung aus, laufen bestehende Partien weiter. Neu anmelden, damit wieder jemand beitreten kann.
  function stayOnline(p) {
    p.on('disconnected', () => { setTimeout(() => { if (!p.destroyed && p.disconnected) try { p.reconnect(); } catch { /* beim nächsten Mal */ } }, 3000); });
  }

  /* ---------- Raum speichern, damit der Host neu laden kann ---------- */
  const save = r => { try {
    localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), code: r.code, open: r.open, cfg: r.cfg, seats: r.seats, phase: r.phase, game: r.game, events: r.events, seq: r.seq, round: r.round }));
  } catch { /* Speicher gesperrt */ } };
  const forget = () => { try { localStorage.removeItem(KEY); } catch { /* egal */ } };
  function saved(code) { try { const s = JSON.parse(localStorage.getItem(KEY)); return s && s.code === code && Date.now() - s.at < KEEP ? s : null; } catch { return null; } }

  /* ---------- Host ---------- */
  function host(hello, old) {
    const link = { readyState: 0, host: true, onopen: null, onmessage: null, onclose: null };
    const socks = new Map(); // token -> Verbindung
    let p = null, slot = null, slotNo = 0, slotT = 0, room = null, dead = false, wakes = 0;
    const tell = m => { if (!dead) link.onmessage?.({ data: JSON.stringify(m) }); };
    const count = () => [...socks.keys()].length;

    const info = () => ({ t: 'lobby', code: room.code, name: room.seats[room.seatOf(hello.token)]?.name || 'Gast', n: room.seats.length, phase: room.phase });
    function onChange() {
      if (dead) return;
      for (const [token, c] of socks) {
        const i = room.seatOf(token);
        if (i < 0) { put(c, { t: 'kicked' }); socks.delete(token); c.token = null; setTimeout(() => c.close(), 500); }
        else put(c, { t: 'state', v: { ...room.view(i), open: room.open } });
      }
      tell({ t: 'state', v: { ...room.view(room.seatOf(hello.token)), open: room.open } });
      if (slot) for (const c of slot.seen) put(c, info());
      save(room);
    }
    function build(code) {
      room = new Room(code, { limit: LIMIT, onChange: () => onChange() });
      room.open = old ? !!old.open : !!hello.open;
      room.set((old ? old.cfg : hello.cfg) || {});
      if (old) {
        Object.assign(room, { seats: old.seats, phase: old.phase, events: old.events, seq: old.seq, round: old.round,
          game: old.game ? Object.assign(Object.create(Game.prototype), old.game) : null });
        room.seats.forEach(s => { if (!s.bot) s.conn = false; });
      }
      room.join(hello.token, hello.name, hello.back);
    }
    function guest(c) {
      let budget = 40, last = Date.now();
      const beat = setInterval(() => { budget = 40; if (Date.now() - last > 25000) c.close(); }, 5000);
      const gone = () => {
        clearInterval(beat);
        if (c.token && socks.get(c.token) === c) { socks.delete(c.token); if (!dead) room.disconnect(c.token); }
        c.token = null;
      };
      c.on('close', gone); c.on('error', gone);
      c.on('data', raw => {
        if (dead || budget-- <= 0) return;
        const m = parse(raw, 2048); if (!m) return;
        last = Date.now();
        if (m.t === 'ping') return put(c, { t: 'pong' });
        try {
          if (m.t === 'enter') {
            // Mit dem Schlüssel des Hosts darf sich niemand anderes anmelden
            if (c.token || typeof m.token !== 'string' || !/^[\w-]{16,64}$/.test(m.token) || m.token === hello.token) return;
            if (count() >= 12) return;
            const before = socks.get(m.token);
            c.token = m.token; socks.set(m.token, c);
            try { room.join(m.token, m.name, m.back); }
            catch (e) { c.token = null; if (before) socks.set(m.token, before); else socks.delete(m.token); throw e; }
            if (before && before !== c) { before.token = null; put(before, { t: 'replaced' }); setTimeout(() => before.close(), 500); }
            return;
          }
          if (!c.token) return;
          const i = room.seatOf(c.token); if (i < 0) return;
          if (m.t === 'leave') { socks.delete(c.token); c.token = null; }
          room.act(i, m);
        } catch (e) {
          put(c, { t: 'error', msg: String(e.message).slice(0, 120) });
          const i = c.token ? room.seatOf(c.token) : -1;
          if (i >= 0) put(c, { t: 'state', v: { ...room.view(i), open: room.open } });
        }
      });
    }

    // Offene Räume belegen zusätzlich einen festen Platz in der Lobbyliste
    function list() {
      clearTimeout(slotT);
      if (dead || !room.open || slot) return;
      if (slotNo >= SLOTS) { slotNo = 0; slotT = setTimeout(list, 20000); tell({ t: 'note', msg: 'Die Lobbyliste ist gerade voll. Dein Raum geht trotzdem, schick den Link.' }); return; }
      const s = slot = peer(SLOT + ++slotNo); s.seen = new Set(); stayOnline(s);
      s.on('open', () => { s.ok = true; });
      s.on('connection', c => {
        if (s.seen.size >= 40) return c.close();
        c.on('open', () => { s.seen.add(c); put(c, info()); });
        c.on('close', () => s.seen.delete(c)); c.on('error', () => s.seen.delete(c));
      });
      s.on('error', e => { if (s !== slot || s.ok && !s.destroyed) return; slot = null; s.destroy(); slotT = setTimeout(list, e.type === 'unavailable-id' ? 50 : 8000); });
    }
    function unlist() { clearTimeout(slotT); const s = slot; slot = null; slotNo = 0; if (s) { for (const c of s.seen) put(c, { t: 'gone' }); setTimeout(() => s.destroy(), 200); } }

    function start(code) {
      const q = p = peer(PRE + code); stayOnline(q);
      q.on('open', () => {
        if (dead || q !== p || link.readyState === 1) return;
        build(code); link.readyState = 1; onChange(); list();
      });
      q.on('connection', c => { if (room) guest(c); else c.close(); });
      q.on('error', e => {
        if (dead || q !== p || link.readyState === 1) return;
        q.destroy();
        // Beim Neuladen ist die alte Anmeldung manchmal noch ein paar Sekunden belegt
        if (e.type === 'unavailable-id' && (!old || ++wakes < 25)) return setTimeout(() => !dead && start(old ? code : newCode()), old ? 3000 : 100);
        finish(true);
      });
    }
    function finish(notify) {
      if (dead) return; dead = true; link.readyState = 3;
      if (room) clearTimeout(room.timer);
      unlist(); const q = p; setTimeout(() => q?.destroy(), 300);
      if (notify) link.onclose?.();
    }
    link.send = raw => {
      const m = parse(raw, 4096); if (!m || !room || dead) return;
      if (m.t === 'open') { room.open = !!m.v; if (room.open) list(); else unlist(); return onChange(); }
      if (m.t === 'leave') { for (const c of socks.values()) put(c, { t: 'closed' }); forget(); return finish(false); }
      try { room.act(room.seatOf(hello.token), m); } catch (e) { tell({ t: 'error', msg: e.message }); onChange(); }
    };
    link.close = () => finish(false);
    link.others = () => count();
    link.drop = () => { p?.destroy(); slot?.destroy(); };
    start(old ? old.code : newCode());
    return link;
  }

  /* ---------- Gast ---------- */
  function join(hello, code) {
    const link = { readyState: 0, onmessage: null, onclose: null };
    const p = peer(); let c = null, last = Date.now(), dead = false;
    const end = (m) => {
      if (dead) return; dead = true; link.readyState = 3; clearInterval(beat); clearTimeout(slow);
      setTimeout(() => p.destroy(), 200);
      if (m) link.onmessage?.({ data: JSON.stringify(m) }); link.onclose?.();
    };
    const slow = setTimeout(() => { if (link.readyState !== 1) end({ t: 'blocked' }); }, 20000);
    const beat = setInterval(() => { if (link.readyState === 1) { put(c, { t: 'ping' }); if (Date.now() - last > 16000) end(); } }, 5000);
    p.on('open', () => {
      if (dead || c) return;
      c = p.connect(PRE + code, { reliable: true });
      c.on('open', () => { link.readyState = 1; last = Date.now(); clearTimeout(slow); put(c, { t: 'enter', token: hello.token, name: hello.name, back: hello.back }); });
      c.on('data', raw => {
        if (dead) return; last = Date.now();
        const m = clean(parse(raw, 60000)); if (!m || m.t === 'pong') return;
        if (m.t === 'state' && (!m.v || !Array.isArray(m.v.seats) || !Array.isArray(m.v.events))) return;
        if (m.t === 'state') m.v.code = code;
        link.onmessage?.({ data: JSON.stringify(m) });
      });
      c.on('close', () => end()); c.on('error', () => end());
    });
    p.on('error', e => { if (e.type === 'peer-unavailable') end({ t: 'noroom' }); else if (link.readyState !== 1) end(); });
    link.send = raw => c && (() => { try { c.send(raw); } catch { /* weg */ } })();
    link.close = () => end();
    link.drop = () => p.destroy();
    return link;
  }

  /* ---------- Offene Lobbys suchen ---------- */
  function browse(onList) {
    const found = new Map(), busy = new Map(); let dead = false, t = 0, first = true;
    const p = peer(); stayOnline(p);
    const show = () => { if (!dead) onList([...found.values()].map(f => f.v).filter(v => v), !first); };
    const free = i => { const b = busy.get(i); busy.delete(i); if (b) { clearTimeout(b.t); b.c.close(); } if (found.delete(i)) show(); if (first && !busy.size) { first = false; show(); } };
    function probe() {
      clearTimeout(t); if (dead) return;
      if (p.open && !document.hidden) for (let i = 1; i <= SLOTS; i++) {
        if (busy.has(i)) continue;
        const c = p.connect(SLOT + i, { reliable: true }); if (!c) continue;
        const b = { c, t: setTimeout(() => free(i), 12000) }; busy.set(i, b);
        const mine = () => busy.get(i) === b;
        c.on('open', () => { clearTimeout(b.t); b.t = setTimeout(() => mine() && !found.has(i) && free(i), 4000); });
        c.on('data', raw => {
          if (!mine()) return;
          const m = clean(parse(raw, 1000));
          if (!m || m.t !== 'lobby' || !validCode(m.code)) return free(i);
          found.set(i, { v: { code: m.code, name: String(m.name || 'Gast').slice(0, 16), n: Math.min(MAX, Math.max(1, m.n | 0)), phase: String(m.phase) } });
          first = false; show();
        });
        c.on('close', () => mine() && free(i)); c.on('error', () => mine() && free(i));
      }
      t = setTimeout(probe, 30000);
    }
    p.on('open', probe);
    p.on('error', e => {
      const m = e.type === 'peer-unavailable' && /lobby-(\d+)/.exec(e.message);
      if (m) return free(+m[1]);
      if (p.destroyed) { first = false; show(); }
    });
    const vis = () => { if (!document.hidden) probe(); };
    document.addEventListener('visibilitychange', vis);
    return { again: probe, stop() { dead = true; clearTimeout(t); document.removeEventListener('visibilitychange', vis); for (const b of busy.values()) clearTimeout(b.t); p.destroy(); } };
  }

  root.KarmaNet = {
    browse, validCode, hosting: code => !!saved(code),
    open(hello, code) { const old = code && saved(code); return !code || old ? host(hello, old) : join(hello, code); }
  };
})(self);
