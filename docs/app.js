{
const { Room, BACKS, MAX } = KarmaRoom, { setup, SEATS } = KarmaEngine;
const ONLINE = document.querySelector('meta[name=karma-online]').content === '1';
const $ = q => document.querySelector(q), app = $('#app');
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const store = { get(k) { try { return localStorage.getItem('karma-' + k); } catch { return null; } }, set(k, v) { try { localStorage.setItem('karma-' + k, v); } catch {} } };
const BACKN = { rot: 'Rot', blau: 'Blau', gruen: 'Grün', schwarz: 'Schwarz' };
const RANK = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const WORD = { 11: 'Bube', 12: 'Dame', 13: 'König', 14: 'Ass', B: 'schwarzer Joker', R: 'roter Joker' };
const SUIT = { S: 'Pik', H: 'Herz', D: 'Karo', C: 'Kreuz' };
const word = r => WORD[r] || String(r);

let token = store.get('token');
if (!token) { token = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''); store.set('token', token); }
let me = { name: store.get('name') || '', back: BACKS.includes(store.get('back')) ? store.get('back') : 'rot' };
let bots = Math.min(MAX - 1, Math.max(1, +store.get('bots') || 2));
const cfg = { deck: +store.get('deck') || 1, jokers: +store.get('jokers') || 2 }; // zuletzt gewählte Karten
let v = null, sel = new Set(), openSel = null, seen = 0, round = 0, ends = 0, undoEnds = 0, sure = 0, ghost = null;
let ws = null, local = null, code = null, want = false, tries = 0, status = '';
let openRoom = false, finder = null, lobbies = [], looked = false;

/* ---------- Karten zeichnen ---------- */
const X = [34, 51.5, 69], Y = { t: 27, a: 52, m: 77.5, b: 103, u: 128, h: 43, i: 112 };
const L = [[1, 't'], [1, 'u']], C4 = [[0, 't'], [2, 't'], [0, 'u'], [2, 'u']], R4 = [[0, 't'], [2, 't'], [0, 60.500], [2, 60.500], [0, 94.500], [2, 94.500], [0, 'u'], [2, 'u']];
const PIPS = { 2: L, 3: [...L, [1, 'm']], 4: C4, 5: [...C4, [1, 'm']], 6: [...C4, [0, 'm'], [2, 'm']], 7: [...C4, [0, 'm'], [2, 'm'], [1, 'a']],
  8: [...C4, [0, 'm'], [2, 'm'], [1, 'a'], [1, 'b']], 9: [...R4, [1, 'm']], 10: [...R4, [1, 'h'], [1, 'i']] };
function face(c, { cls = '', tag = 'div', attr = '', st = '' } = {}) {
  const label = c.s ? `${SUIT[c.s]} ${word(c.r)}` : word(c.r), mini = /mini|small/.test(cls);
  const open = `<${tag} class="card ${c.s || 'img'} ${c.r === 10 ? 'ten' : ''} ${cls}" ${attr} ${tag === 'div' ? 'role="img"' : ''} aria-label="${label}" style="${st}${c.s ? '' : `;background-image:url(img/${c.r === 'B' ? 'B' : 'R'}.webp)`}"`;
  if (!c.s) return `${open}></${tag}>`;
  const t = RANK[c.r] || c.r;
  let g;
  if (mini) g = `<text x="51" y="66">${t}</text><use href="#${c.s}" x="24" y="82" width="56" height="56"/>`;
  else {
    const idx = `<text x="13" y="23">${t}</text><use href="#${c.s}" x="5.500" y="27" width="15" height="15"/>`;
    g = idx + `<g transform="rotate(180 51.500 77.500)">${idx}</g>`;
    if (c.r === 14) g += c.s === 'S' ? '<image href="img/AS.webp" x="22" y="41" width="59" height="74.700"/>' : `<use href="#${c.s}" x="32.500" y="58" width="38" height="38"/>`;
    else if (c.r > 10) g += `<image href="img/${t}${c.s}.webp" x="25" y="17" width="53" height="121" preserveAspectRatio="none"/><path d="M25 17h53v121h-53z" fill="none" stroke="#23335e" stroke-width="1"/>`;
    else g += PIPS[c.r].map(([x, y]) => {
      const cy = typeof y === 'number' ? y : Y[y], p = `<use href="#${c.s}" x="${X[x] - 9}" y="${cy - 9}" width="18" height="18"/>`;
      return cy > 78 ? `<g transform="rotate(180 ${X[x]} ${cy})">${p}</g>` : p; }).join('');
  }
  return `${open}><svg viewBox="0 0 103 155" aria-hidden="true">${g}</svg></${tag}>`;
}
const back = (b, { cls = '', tag = 'div', attr = '' } = {}) => `<${tag} class="card back ${cls}" ${attr} style="background-image:url(img/back-${BACKS.includes(b) ? b : 'rot'}.webp)"></${tag}>`;

/* ---------- Verbindung ---------- */
function toast(t, ms = 2600) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), ms); }
function send(m) {
  if (local) { try { local.act(0, m); } catch (e) { toast(e.message); got(local.view(0)); } }
  else if (ws?.readyState === 1) ws.send(JSON.stringify(m)); else toast('Keine Verbindung. Ich versuche es weiter.');
}
function reset() { v = null; sel.clear(); openSel = null; seen = 0; round = 0; ghost = null; ends = 0; }
function practice() {
  reset();
  local = new Room('', { limit: 0, botDelay: 1300, onChange: r => { if (r === local) got(r.view(0)); } });
  local.set(cfg);
  local.join(token, me.name || 'Du', me.back);
  for (let i = 0; i < bots; i++) local.addBot();
  send({ t: 'start' });
}
function connect(c) {
  want = true; code = c || null; status = v ? 'Verbinde neu …' : 'Verbinde …'; render();
  const s = ws = KarmaNet.open({ token, name: me.name, back: me.back, open: openRoom, cfg }, code);
  s.onmessage = e => {
    if (s !== ws) return;
    const m = JSON.parse(e.data);
    if (m.t === 'state') { tries = 0; status = ''; code = m.v.code; history.replaceState(null, '', '?raum=' + code); got(m.v); }
    else if (m.t === 'error') { toast(m.msg, 4000); if (!v) home(); }
    else if (m.t === 'note') toast(m.msg, 5000);
    else if (m.t === 'noroom') { if (!v || tries > 25) { home(); toast('Diesen Raum gibt es nicht (mehr).', 4000); } }
    else if (m.t === 'blocked') { if (!v) { home(); toast('Keine direkte Verbindung möglich. Versuch ein anderes WLAN oder mobile Daten.', 7000); } }
    else if (m.t === 'closed') { home(); toast('Der Host hat den Raum geschlossen.', 5000); }
    else if (m.t === 'kicked') { home(); toast('Du bist nicht mehr in diesem Raum.', 4000); }
    else if (m.t === 'replaced') { home(true); toast('Du spielst jetzt in einem anderen Fenster weiter.', 5000); }
  };
  s.onclose = () => {
    if (s !== ws || !want) return;
    ws = null; tries++;
    status = v && !s.host ? 'Warte auf den Host …' : 'Verbinde neu …';
    render(); clearTimeout(connect.t); connect.t = setTimeout(() => want && connect(code), Math.min(4000, 700 * tries));
  };
}
function home(keep) {
  want = false; tries = 0; clearTimeout(connect.t); const s = ws; ws = null; if (s) s.close();
  if (local) { clearTimeout(local.timer); local = null; }
  code = keep ? code : null; status = ''; reset();
  if (ONLINE && !keep) history.replaceState(null, '', location.pathname);
  render();
}
// Beim Schließen sofort abmelden, dann merken es die anderen gleich
addEventListener('pagehide', () => { ws?.drop(); finder?.stop(); finder = null; });
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
// Bildschirm anlassen, solange man in einem Raum ist
let lock = null;
async function awake() {
  if (!ws || !v) { lock?.release().catch(() => {}); lock = null; return; }
  if (lock && !lock.released || document.hidden || !navigator.wakeLock || awake.busy) return;
  awake.busy = true; try { lock = await navigator.wakeLock.request('screen'); } catch { lock = null; } awake.busy = false;
}
document.addEventListener('visibilitychange', awake);
// Offene Lobbys nur auf der Startseite suchen
function find(on) {
  if (on && !finder) { looked = false; lobbies = []; finder = KarmaNet.browse((l, done) => { lobbies = l; looked = done; const e = $('#lobbies'); if (e) e.innerHTML = viewLobbies(); }); }
  else if (!on && finder) { finder.stop(); finder = null; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && want && !ws) { clearTimeout(connect.t); connect(code); } });

/* ---------- Neuer Stand ---------- */
function said(e) {
  const you = e.seat === v.you, w = you ? 'Du' : e.name, a = (x, y) => you ? x : y;
  const cs = e.cards ? (e.cards.length > 1 ? e.cards.length + '× ' : '') + word(e.cards[0].r) : '';
  switch (e.type) {
    case 'play': return `${w} ${a('legst', 'legt')} ${cs}${e.counter ? ' und ' + a('konterst', 'kontert') : ''}`;
    case 'burn': return `Stapel weg: ${e.n} ${e.n === 1 ? 'Karte' : 'Karten'} raus`;
    case 'pickup': return e.n ? `${w} ${a('nimmst', 'nimmt')} ${e.n} ${e.n === 1 ? 'Karte' : 'Karten'} auf` : `Joker verpufft: Der Stapel war leer`;
    case 'flipfail': return `${w} ${a('deckst', 'deckt')} ${cs || 'eine Karte'} auf. Passt nicht!`;
    case 'takeopen': return `${w} ${a('nimmst', 'nimmt')} die letzte offene Karte mit`;
    case 'again': return `${w} ${a('bist', 'ist')} nochmal dran`;
    case 'out': return e.place === 1 ? `${w} ${a('hast', 'hat')} gewonnen!` : `${w} ${a('bist', 'ist')} fertig (Platz ${e.place})`;
    case 'auto': return e.why === 'left' ? `${w} ${a('bist', 'ist')} gegangen, ein Bot übernimmt` : `Bot übernimmt für ${you ? 'dich' : w}`;
    case 'back': return `${w} ${a('bist', 'ist')} zurück`;
  }
}
const mineNow = () => v.phase === 'play' && v.turn === v.you;
const myOpen = () => v.seats[v.you]?.open || [];
const picked = () => [...(v.hand || []), ...myOpen()].filter(c => sel.has(c.id));
// Nur noch zu zweit und ein Dreier ausgewählt: die nächste Karte darf gleich mit
const with3 = () => mineNow() && v.seats.filter(s => s.in && !s.out).length === 2 && picked().some(c => c.r === 3 && v.legal.includes(c.id));
// Alle Handkarten sind ausgewählte Dreier: danach kämen die offenen Karten dran
const openNext = () => with3() && v.zone === 'hand' && !v.stock && v.hand.every(c => c.r === 3 && sel.has(c.id));
function prune() { // Auswahl aufräumen, die nicht (mehr) geht
  const hand = new Set((v.hand || []).map(c => c.id)), op = new Set(myOpen().map(c => c.id));
  for (const id of sel) if (!hand.has(id) && !op.has(id)) sel.delete(id);
  if (mineNow() && !with3()) for (const id of sel) if (!v.legal.includes(id)) sel.delete(id);
  if (v.phase !== 'swap' && v.zone !== 'open' && !openNext()) for (const id of sel) if (op.has(id)) sel.delete(id);
}
function got(n) {
  const first = !v; v = n;
  if (v.round !== round) { round = v.round; sel.clear(); openSel = null; seen = 0; }
  ends = v.rem ? Date.now() + v.rem : 0;
  undoEnds = v.undoRem ? Date.now() + v.undoRem : 0;
  prune();
  if (v.turn !== v.you) sure = 0;
  const news = v.events.filter(e => e.n > seen); if (v.events.length) seen = v.events.at(-1).n;
  if (!first) for (const e of news) {
    if (e.type === 'burn' || e.type === 'flipfail') {
      const src = e.type === 'burn' ? news.find(x => x.type === 'play') : e;
      if (src) { ghost = src.cards ? src.cards[0] : { back: v.seats[e.seat]?.back }; clearTimeout(got.g); got.g = setTimeout(() => { ghost = null; render(); }, 1250); }
    }
    if (v.phase !== 'end' && ['out', 'auto', 'back', 'flipfail', 'takeopen'].includes(e.type)) toast(said(e));
  }
  document.title = v.phase === 'play' && v.turn === v.you ? 'Du bist dran! Karma' : 'Karma Kartenspiel';
  render();
}

/* ---------- Ansichten ---------- */
function viewLobbies() {
  if (!lobbies.length) return `<p class="note">${looked ? 'Gerade ist keine Lobby offen. Mach einfach selbst eine auf.' : 'Suche offene Lobbys …'}</p>`;
  return `<ul class="people">${lobbies.map(l => { const full = l.n >= MAX, run = l.phase === 'swap' || l.phase === 'play';
    return `<li><span>Raum von ${esc(l.name)}<small>${l.n} von ${MAX} Spielern${run ? ', Runde läuft' : ''}</small></span><button class="line" data-do="join" data-v="${esc(l.code)}" ${full || run ? 'disabled' : ''} aria-label="Raum von ${esc(l.name)} beitreten">${full ? 'Voll' : run ? 'Läuft' : 'Beitreten'}</button></li>`; }).join('')}</ul>`;
}
const pickBack = () => `<div class="backs" role="group" aria-label="Kartenrücken">${BACKS.map(b => back(b, { tag: 'button', attr: `data-do="back" data-v="${b}" aria-label="Rückseite ${BACKN[b]}" aria-pressed="${me.back === b}"` })).join('')}</div>`;
const DECKN = { 1: '1 Deck', 1.5: '1,5 Decks', 2: '2 Decks' }, JOKN = { 2: '1 schwarzer, 1 roter', 3: '2 schwarze, 1 roter', 4: '2 schwarze, 2 rote' };
function viewDecks(n, now) { // n Spieler, now = was damit wirklich gespielt wird
  const seg = (k, list, on, off, name) => `<div class="seg" role="group" aria-label="${k === 'deck' ? 'Decks' : 'Joker'}">${list.map(x => `<button data-do="${k}" data-v="${x}" aria-pressed="${on === x}" ${off(x) ? 'disabled' : ''}>${name(x)}</button>`).join('')}</div>`;
  return `<div class="field"><span>Karten</span>${seg('deck', [1, 1.5, 2], now.deck, d => SEATS[d] < n, d => DECKN[d])}</div>
  <div class="field"><span>Joker</span>${now.deck === 1 ? seg('jokers', [2, 3, 4], now.jokers, () => false, j => j) : ''}<p class="note">${now.jokers} Joker: ${JOKN[now.jokers]}</p></div>${n > 6 ? `<p class="note">${n > 9 ? 'Ab 10 Spielern braucht ihr 2 Decks.' : 'Ab 7 Spielern braucht ihr mindestens 1,5 Decks.'}</p>` : ''}`;
}
function viewHome() {
  const invited = ONLINE && new URLSearchParams(location.search).get('raum');
  const fan = [{ r: 'B' }, { r: 14, s: 'S' }, { r: 13, s: 'H' }, { r: 12, s: 'C' }, { r: 'R' }];
  const online = !ONLINE ? '' : invited ? `<div class="box"><h2>Du bist in Raum ${esc(invited.slice(0, 4).toUpperCase())} eingeladen</h2><button class="main" data-do="join" data-v="${esc(invited.slice(0, 4))}">Mitspielen</button><button class="line" data-do="home">Etwas anderes machen</button></div>`
    : `<div class="box"><h2>Mit Freunden</h2><button class="main" data-do="create" data-v="1">Offene Lobby aufmachen</button><button class="line" data-do="create" data-v="0">Privaten Raum aufmachen</button><p class="note">Eine offene Lobby sehen alle, die diese Seite öffnen, samt deinem Namen. In einen privaten Raum kommt man nur mit Code oder Link.</p><div class="row"><input id="code" maxlength="4" placeholder="Raumcode" aria-label="Raumcode" autocomplete="off" autocapitalize="characters"><button class="line" data-do="joincode">Beitreten</button></div></div><div class="box"><h2>Offene Lobbys</h2><div id="lobbies" aria-live="polite">${viewLobbies()}</div><button class="line" data-do="refresh">Neu suchen</button></div>`;
  return `<div class="home"><div class="fan" aria-hidden="true">${fan.map((c, i) => face(c, { st: `transform:rotate(${(i - 2) * 11}deg)` })).join('')}</div>
  <h1>Karma</h1>
  <div class="field"><label for="name">Dein Name</label><input id="name" maxlength="16" value="${esc(me.name)}" autocomplete="nickname" placeholder="So sehen dich die anderen"></div>
  <div class="field"><span>Deine Kartenrückseite</span>${pickBack()}</div>
  ${online}
  <div class="box"><h2>Gegen den Computer üben</h2><div class="stepper"><button data-do="bots" data-v="-1" aria-label="Weniger Gegner">−</button><span><b>${bots}</b> Gegner</span><button data-do="bots" data-v="1" aria-label="Mehr Gegner">+</button></div>${viewDecks(bots + 1, setup(bots + 1, cfg))}<button class="${ONLINE ? 'line' : 'main'}" data-do="practice">Üben starten</button>${ONLINE ? '' : '<p class="note">Online-Räume für deine Freunde gibt es auf der eigenen Website, nicht in dieser Vorschau.</p>'}</div>
  <button class="line" data-do="rules">Regeln ansehen</button></div>`;
}
function viewLobby() {
  const host = v.you === v.host;
  return `<div class="home"><div class="box"><p style="text-align:center">Raumcode</p><p class="code">${esc(v.code)}</p><button class="main" data-do="copy">Einladungslink kopieren</button>
  <p class="note">${v.open ? 'Offene Lobby: Alle auf der Startseite können beitreten.' : 'Privater Raum: Beitreten geht nur mit Code oder Link.'}</p>${host ? `<button class="line" data-do="open-room" data-v="${v.open ? 0 : 1}">${v.open ? 'Auf privat stellen' : 'Für alle öffnen'}</button><p class="note">Lass diese Seite offen, solange ihr spielt. Der Raum läuft auf deinem Gerät.</p>` : ''}</div>
  <div class="box"><h2>${v.seats.length} von ${MAX} Spielern</h2><ul class="people">${v.seats.map((s, i) => `<li>${back(s.back)}<span>${esc(s.name)}${i === v.you ? ' (du)' : ''}<small>${[i === v.host ? 'Startet die Runde' : '', s.conn ? '' : 'Gerade nicht verbunden', s.wins ? s.wins + '× gewonnen' : '', s.losses ? s.losses + '× verloren' : ''].filter(Boolean).join(', ')}</small></span>${host && i !== v.you ? `<button class="kick line" data-do="kick" data-v="${i}" aria-label="${esc(s.name)} entfernen">Entfernen</button>` : ''}</li>`).join('')}</ul>
  ${host && v.seats.length < MAX ? '<button class="line" data-do="bot">Bot dazusetzen</button>' : ''}</div>
  <div class="box">${host ? viewDecks(v.seats.length, v) : `<p>Gespielt wird mit ${DECKN[v.deck] || ''} und ${v.jokers} Jokern (${JOKN[v.jokers] || ''}).</p>`}</div>
  ${pickBack()}
  ${host ? `<button class="main" data-do="start" ${v.seats.length < 2 ? 'disabled' : ''}>${v.seats.length < 2 ? 'Warte auf Mitspieler' : 'Spiel starten'}</button>` : `<p>Warte, bis ${esc(v.seats[v.host]?.name || 'jemand')} startet.</p>`}
  <div class="row"><button class="line" data-do="rules">Regeln</button><button class="line" data-do="leave">Raum verlassen</button></div></div>`;
}
function viewEnd() {
  const host = v.you === v.host, late = v.seats.filter(s => !s.in);
  const mine = v.rank.indexOf(v.you), last = v.rank.length - 1;
  return `<div class="home"><h1 style="font-size:clamp(38px,11vw,56px)">${mine === 0 ? 'Du hast gewonnen!' : mine === last ? 'Schlechtes Karma!' : mine > 0 ? `Platz ${mine + 1} für dich` : 'Runde vorbei'}</h1>
  <div class="box"><ul class="people">${v.rank.map((i, k) => { const s = v.seats[i]; return `<li>${back(s.back)}<span>${k + 1}. ${esc(s.name)}<small>${[k === last ? 'Verliert diese Runde' : '', `Gesamt: ${s.wins}× gewonnen, ${s.losses}× verloren`].filter(Boolean).join('. ')}</small></span></li>`; }).join('')}</ul>${late.length ? `<p class="note">Nächste Runde dabei: ${late.map(s => esc(s.name)).join(', ')}</p>` : ''}</div>
  ${host ? `<button class="main" data-do="start">Neue Runde</button>${local ? '' : '<button class="line" data-do="lobby">Mitspieler ändern</button>'}` : `<p>Warte, bis ${esc(v.seats[v.host]?.name || 'jemand')} die nächste Runde startet.</p>`}
  <button class="line" data-do="leave">${local ? 'Zum Start' : 'Raum verlassen'}</button></div>`;
}
function tableCards(s, o = {}) { // offene Karten liegen auf den verdeckten
  let h = '';
  for (let i = 0; i < 3; i++) {
    const d = i < s.downN, c = s.open[i];
    h += `<div class="stack">${d ? (o.flip ? back(s.back, { tag: 'button', cls: 'can', attr: `data-do="flip" data-v="${i}" aria-label="Verdeckte Karte ${i + 1} aufdecken"` }) : back(s.back, { cls: o.cls || '' })) : c ? '' : `<div class="slot ${o.cls || ''}"></div>`}${c ? (o.pick ? face(c, { tag: 'button', cls: o.pick(c), attr: `data-do="open" data-v="${c.id}"` }) : face(c, { cls: o.cls || '' })) : ''}</div>`;
  }
  return `<div class="tab">${h}</div>`;
}
function hint() {
  const t = v.pile.at(-1)?.r;
  if (v.attack) return v.attack === 'B' ? 'Schwarzer Joker! Nur der rote kontert' : 'Roter Joker! Da hilft kein Konter';
  if (v.must) return 'Spiel sofort eine beliebige Karte';
  if (!v.pileN || t === 2) return 'Du darfst alles legen';
  if (t === 7) return '3 bis 7, 2, 10 oder Joker';
  return `Mindestens ${word(t)}, oder 2, 7, 10, Joker`;
}
function viewGame() {
  const s = v.seats[v.you], mine = v.turn === v.you, n = v.seats.filter(x => x.in).length, swap = v.phase === 'swap';
  const order = Array.from({ length: n - 1 }, (_, k) => (v.you + 1 + k) % n);
  const opp = order.map(i => { const o = v.seats[i];
    const st = o.out ? `Fertig, Platz ${o.place}` : !o.bot && o.auto ? 'Bot spielt' : !o.conn ? 'Verbindung weg' : `${o.handN} auf der Hand`;
    return `<div class="opp ${v.turn === i ? 'on' : ''} ${o.out ? 'fin' : ''}"><b>${esc(o.name)}</b><small>${st}</small>${o.out ? '' : tableCards(o, { cls: 'mini' })}</div>`; }).join('');
  const last = v.events.filter(e => ['play', 'burn', 'pickup', 'flipfail', 'again'].includes(e.type)).slice(-1)[0];
  const legal = new Set(v.legal || []);
  const w3 = with3(), more = picked().filter(c => c.r !== 3), oNext = openNext(), use = swap || v.zone !== 'hand' || oNext;
  let say;
  if (swap) say = s.ready ? undoing() ? `<b>${v.didSwap ? 'Karte getauscht' : 'Du lässt alles so'}</b><small>Verdrückt? Du kannst noch zurück</small>` : '<b>Gleich geht es los</b><small>Warte auf die anderen</small>' : '<b>Eine Karte tauschen?</b><small>Tippe eine Handkarte und eine offene Karte an</small>';
  else if (s.out) say = `<b>Du bist fertig, Platz ${s.place}!</b><small>${last ? esc(said(last)) : ''}</small>`;
  else if (mine) say = `<b>${s.auto ? 'Der Bot zieht für dich' : v.zone === 'down' && !v.attack ? 'Deck eine Karte blind auf' : 'Du bist dran'}</b><small>${w3 && sel.size === picked().filter(c => c.r === 3).length ? 'Tippe gleich noch eine Karte für danach an' : hint()}</small>`;
  else say = `<b>${esc(v.seats[v.turn]?.name)} ist dran</b><small>${last ? esc(said(last)) : ''}</small>`;
  const pile = v.pile.map((c, i) => face(c, { cls: i === v.pile.length - 1 && render.top !== c.id ? 'drop' : '', st: `transform:rotate(${(c.id * 37 % 13) - 6}deg)` })).join('');
  render.top = v.pile.at(-1)?.id;
  const pickO = c => swap ? (openSel === c.id ? 'sel' : '') : (v.zone === 'open' || oNext) && mine ? (sel.has(c.id) ? 'sel' : legal.has(c.id) || w3 ? 'can' : 'no') : '';
  const hand = [...(v.hand || [])].sort((a, b) => ord(a.r) - ord(b.r) || a.id - b.id);
  let acts = '';
  if (s.auto && !s.out) acts = `<div class="botbar"><span>Der Bot spielt gerade für dich.</span><button class="main" data-do="resume">Ich bin zurück</button></div>`;
  else if (swap && !s.ready) acts = `<button class="line" data-do="keep">So lassen</button><button class="main" data-do="swap" ${sel.size === 1 && openSel != null ? '' : 'disabled'}>Tauschen</button>`;
  else if (swap && undoing()) acts = `<button class="line" data-do="unswap">Zurück (<span id="undo">${undoLeft()}</span>)</button>`;
  else if (mine) {
    const take = v.openChoice ? `<button class="line" data-do="pickup">Nur Stapel nehmen</button><button class="main" data-do="pickupopen">Stapel und offene Karte</button>`
      : v.canPickup ? `<button class="${legal.size || v.zone === 'down' && !v.attack ? 'line' : 'main'}" data-do="pickup">${sure ? 'Wirklich aufnehmen?' : v.attack && v.pile.filter(c => !c.s).length === v.pileN ? 'Joker annehmen' : `Aufnehmen (${v.pileN - (v.attack ? v.pile.filter(c => !c.s).length : 0)})`}</button>` : '';
    acts = take + (legal.size ? `<button class="main" data-do="play" ${sel.size ? '' : 'disabled'}>${w3 && more.length ? `${sel.size - more.length > 1 ? sel.size - more.length + '× ' : ''}3, dann ${more.length > 1 ? more.length + '× ' : ''}${word(more[0].r)}` : sel.size > 1 ? sel.size + ' Karten legen' : 'Legen'}</button>` : '');
  } else if (v.onlyBots && v.you === v.host) acts = '<button class="main" data-do="start">Neue Runde starten</button>';
  return `<div class="game ${swap ? 'swapping' : ''} ${n > 6 ? 'crowd' : ''}"><div class="bar"><button data-do="leave">${local ? 'Beenden' : 'Verlassen'}</button><span class="sp">${status ? esc(status) : v.code ? esc(v.code) : 'Übungsspiel'}</span><button data-do="rules" aria-label="Regeln">?</button>${s.out || s.auto || swap ? '' : '<button data-do="pause">Bot übernimmt</button>'}</div>
  <div class="opps ${n > 6 ? 'many' : ''}">${opp}</div>
  <div class="mid"><div class="piles" ${swap ? 'hidden' : ''}><div class="pile">${v.stock ? back(s.back) : '<div class="slot"></div>'}<p>${v.stock ? 'Noch ' + v.stock : 'Leer'}</p></div>
  <div class="pile" data-pile>${pile || '<div class="slot"></div>'}${ghost ? ghost.back ? back(ghost.back, { cls: 'ghost' }) : face(ghost, { cls: 'ghost' }) : ''}<p>Stapel: ${v.pileN}</p></div>
  <svg class="arrow ${v.dir < 0 ? 'rev' : ''}" viewBox="0 0 24 24" role="img" aria-label="${v.dir > 0 ? 'Im Uhrzeigersinn' : 'Gegen den Uhrzeigersinn'}"><path d="M20 12a8 8 0 1 1-2.500-5.800M20 2.500v4.500h-4.500"/></svg></div></div>
  <div><div class="say">${say}</div><div class="time" id="time"><i></i></div></div>
  <div class="mine ${use ? 'use' : ''}">${s.out ? '' : tableCards(s, { cls: use ? '' : 'small', flip: mine && v.zone === 'down' && !s.auto, pick: !s.auto && (swap && !s.ready || mine && (v.zone === 'open' || oNext)) ? pickO : null })}
  <div class="hand" id="hand">${hand.map(c => face(c, { tag: 'button', cls: sel.has(c.id) ? 'sel' : mine && !s.auto && !w3 && !legal.has(c.id) ? 'no' : '', attr: `data-do="hand" data-v="${c.id}"` })).join('')}</div></div>
  <div class="acts">${acts}</div></div>`;
}
const undoing = () => undoEnds > Date.now(), undoLeft = () => Math.max(1, Math.ceil((undoEnds - Date.now()) / 1000));
const ord = r => r === 'B' ? 20 : r === 'R' ? 21 : r;
function layout() {
  const h = $('#hand'); if (!h) return;
  const cs = [...h.children], W = h.clientWidth; if (!cs.length) { h.style.height = '0'; return; }
  const w = cs[0].offsetWidth, H = cs[0].offsetHeight, per = Math.max(3, Math.floor((W - w) / (w * .5)) + 1), rows = Math.ceil(cs.length / per), k = Math.ceil(cs.length / rows);
  cs.forEach((c, i) => {
    const row = Math.floor(i / k), inRow = Math.min(k, cs.length - row * k), step = Math.min(w + 6, inRow > 1 ? (W - w) / (inRow - 1) : 0);
    c.style.left = (W - w - step * (inRow - 1)) / 2 + (i % k) * step + 'px'; c.style.top = 14 + row * H * .42 + 'px';
  });
  h.style.height = 14 + H + (rows - 1) * H * .42 + 4 + 'px';
}
let mode = '';
function render() {
  const old = document.activeElement?.dataset?.do ? `[data-do="${document.activeElement.dataset.do}"]${document.activeElement.dataset.v != null ? `[data-v="${CSS.escape(document.activeElement.dataset.v)}"]` : ''}` : null;
  const sc = $('#hand')?.scrollTop || 0, nm = $('#name') ? $('#name').value : null, cd = $('#code')?.value;
  if (nm !== null) me.name = nm;
  const now = !v ? (want ? 'wait' : 'home') : v.phase === 'lobby' ? 'lobby' : v.phase === 'end' || !v.seats[v.you]?.in ? 'end' : 'game';
  app.innerHTML = now === 'wait' ? `<div class="home"><h1>Karma</h1><p>${esc(status || 'Verbinde …')}</p><button class="line" data-do="home">Abbrechen</button></div>`
    : now === 'home' ? viewHome() : now === 'lobby' ? viewLobby() : now === 'end' ? viewEnd() : viewGame();
  if (cd && $('#code')) $('#code').value = cd;
  if (now !== mode) { scrollTo(0, 0); mode = now; }
  find(ONLINE && now === 'home' && !new URLSearchParams(location.search).get('raum')); awake();
  layout(); if ($('#hand')) $('#hand').scrollTop = sc;
  const on = $('.many .opp.on'); if (on) on.parentElement.scrollTop = on.offsetTop - on.parentElement.offsetTop - 4; // wer dran ist, bleibt sichtbar
  if (old) $(old)?.focus({ preventScroll: true });
  clock();
}
function clock() {
  const u = $('#undo'); if (u) { if (undoing()) u.textContent = undoLeft(); else return render(); }
  const t = $('#time'); if (!t || !ends || !v?.limit) return;
  const f = Math.max(0, (ends - Date.now()) / v.limit); t.style.visibility = 'visible';
  t.firstChild.style.transform = `scaleX(${Math.min(1, f)})`; t.classList.toggle('hot', f < .25);
}
setInterval(clock, 250);
addEventListener('resize', layout);
document.fonts?.ready.then(layout);

/* ---------- Bedienung ---------- */
function saveMe() { const n = $('#name'); if (n) me.name = n.value.trim(); store.set('name', me.name); store.set('back', me.back); }
function needName() { saveMe(); if (me.name) return true; toast('Gib zuerst deinen Namen ein.'); $('#name').focus(); return false; }
function tapHand(id) {
  const c = v.hand.find(c => c.id === id); if (!c) return;
  if (v.phase === 'swap') { if (v.seats[v.you].ready) return; sel = new Set(sel.has(id) ? [] : [id]); return render(); }
  const all = c.s ? v.hand.filter(x => x.r === c.r).map(x => x.id) : [id] /* Joker einzeln */, w3 = with3();
  if (!sel.has(id) && mineNow() && !v.legal.includes(id) && !w3) { sel.clear(); toast('Passt gerade nicht. ' + hint()); return render(); }
  if (sel.has(id)) sel.delete(id);
  else if (v.hand.some(x => sel.has(x.id) && x.r === c.r)) sel.add(id);
  else { // gleiche Karten sind sofort alle ausgewählt
    const old = picked().map(x => x.id); sel = new Set([...old, ...all]);
    if (c.r === 3 ? !with3() : true) sel = new Set(w3 && c.r !== 3 ? [...picked().filter(x => x.r === 3).map(x => x.id), ...all] : all);
  }
  prune();
  render();
}
app.addEventListener('click', async e => {
  const b = e.target.closest('[data-do]'); if (!b || b.disabled) return;
  const d = b.dataset.do, x = b.dataset.v; if (d !== 'pickup') sure = 0;
  switch (d) {
    case 'back': me.back = x; saveMe(); if (v) send({ t: 'back', v: x }); render(); break;
    case 'bots': saveMe(); bots = Math.min(MAX - 1, Math.max(1, bots + +x)); store.set('bots', bots); render(); break;
    case 'deck': case 'jokers': cfg[d] = +x; store.set(d, x); if (v) send({ t: 'set', [d]: +x }); else { saveMe(); render(); } break;
    case 'practice': saveMe(); practice(); break;
    case 'create': if (needName()) { openRoom = x === '1'; connect(); } break;
    case 'refresh': finder?.again(); toast('Suche läuft …', 1500); break;
    case 'open-room': send({ t: 'open', v: x === '1' }); break;
    case 'join': if (needName()) connect(x.toUpperCase()); break;
    case 'joincode': { const c = $('#code').value.trim().toUpperCase(); if (!KarmaNet.validCode(c)) return toast('Der Raumcode hat 4 Buchstaben.'); if (needName()) connect(c); break; }
    case 'home': saveMe(); home(); break;
    case 'rules': $('#rules').showModal(); break;
    case 'copy': { const u = location.origin + location.pathname + '?raum=' + v.code; try { await navigator.clipboard.writeText(u); toast('Link kopiert. Schick ihn deinen Freunden.'); } catch { toast(u, 8000); } break; }
    case 'kick': send({ t: 'kick', i: +x }); break;
    case 'unswap': send({ t: 'unswap' }); break;
    case 'bot': case 'start': case 'lobby': case 'pause': case 'resume': send({ t: d }); break;
    case 'leave':
      if (ws?.host && ws.others() && leaveT < Date.now()) { leaveT = Date.now() + 3000; return toast('Nochmal tippen zum Verlassen. Der Raum schließt dann für alle.'); }
      if (v.phase === 'play' && !v.seats[v.you].out && !local && !ws?.host && leaveT < Date.now()) { leaveT = Date.now() + 3000; return toast('Nochmal tippen zum Verlassen. Ein Bot spielt dann für dich.'); }
      if (!local && ws) send({ t: 'leave' }); home(); break;
    case 'hand': tapHand(+x); break;
    case 'open':
      if (v.phase === 'swap') { openSel = openSel === +x ? null : +x; return render(); }
      if (sel.has(+x)) sel.delete(+x);
      else if (with3()) { // Dreier behalten, genau eine offene Karte dazu
        const three = v.zone === 'open' ? [picked().find(c => c.r === 3 && v.legal.includes(c.id)).id] : v.hand.map(c => c.id);
        sel = new Set([...three, +x]);
      } else if (!(v.legal || []).includes(+x)) return toast('Passt gerade nicht. ' + hint());
      else sel = new Set([+x]);
      prune(); render(); break;
    case 'keep': send({ t: 'swap' }); sel.clear(); openSel = null; break;
    case 'swap': { const h = [...sel][0], o = openSel; sel.clear(); openSel = null; send({ t: 'swap', hand: h, open: o }); break; }
    case 'play': { let cs = picked(), then = [];
      if (with3() && cs.length > 1) { // Dreier zuerst, dann die andere Karte
        const first = v.zone === 'open' ? [cs.find(c => c.r === 3)] : v.hand.filter(c => c.r === 3 && sel.has(c.id));
        then = cs.filter(c => !first.includes(c)).map(c => c.id); cs = first;
      }
      sel.clear(); send({ t: 'play', ids: cs.map(c => c.id), then }); break; }
    case 'flip': send({ t: 'flip', i: +x }); break;
    case 'pickup':
      if (((v.legal || []).length || v.zone === 'down' && !v.attack) && !sure) { sure = 1; return render(); }
      sure = 0; sel.clear(); send({ t: 'pickup' }); break;
    case 'pickupopen': sel.clear(); send({ t: 'pickup', open: true }); break;
  }
});
let leaveT = 0;
app.addEventListener('keydown', e => { if (e.key !== 'Enter') return; if (e.target.id === 'code') $('[data-do=joincode]').click(); else if (e.target.id === 'name') e.target.blur(); });
$('#closeRules').onclick = () => $('#rules').close();
$('#rules').onclick = e => { if (e.target.id === 'rules') e.target.close(); };
// Hat der Host neu geladen, geht sein Raum von selbst weiter
const again = (new URLSearchParams(location.search).get('raum') || '').toUpperCase();
if (ONLINE && me.name && KarmaNet.hosting(again)) connect(again); else render();
}
