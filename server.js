// KARMA – kleiner Spielserver. Start: npm install && npm start
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { Room } = require('./public/room.js');
const PORT = process.env.PORT || 3000, PUB = path.join(__dirname, 'public');
const LIMIT = +process.env.ZEITLIMIT_MS || 45000, BOT = +process.env.BOT_MS || 1300, UNDO = +process.env.UNDO_MS || 3000;
const EMPTY = 60 * 60 * 1000; // leere Räume nach einer Stunde löschen

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const files = new Map();
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, f.name);
    if (f.isDirectory()) walk(full);
    else if (TYPES[path.extname(f.name)]) files.set('/' + path.relative(PUB, full).split(path.sep).join('/'), { body: fs.readFileSync(full), type: TYPES[path.extname(f.name)] });
  }
})(PUB);
const index = files.get('/index.html');
index.body = Buffer.from(index.body.toString().replace('name="karma-online" content="0"', 'name="karma-online" content="1"'));

const server = http.createServer((req, res) => {
  const p = req.url.split('?')[0], f = files.get(p === '/' ? '/index.html' : p);
  if (!f) { res.writeHead(404); return res.end('Nicht gefunden'); }
  res.writeHead(200, { 'Content-Type': f.type, 'X-Content-Type-Options': 'nosniff',
    'Cache-Control': /webp|woff2/.test(f.type) ? 'public, max-age=604800' : 'no-cache' });
  res.end(f.body);
});

const rooms = new Map();
function newRoom() {
  if (rooms.size >= 300) throw Error('Gerade sind zu viele Räume offen. Versuch es später nochmal.');
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; let code;
  do code = Array.from({ length: 4 }, () => abc[crypto.randomInt(abc.length)]).join(''); while (rooms.has(code));
  const room = new Room(code, { limit: LIMIT, botDelay: BOT, undo: UNDO, onChange: broadcast });
  room.socks = new Map(); room.used = Date.now(); rooms.set(code, room);
  return room;
}
function broadcast(room) {
  for (const [token, ws] of room.socks) {
    const i = room.seatOf(token);
    if (i < 0) { send(ws, { t: 'kicked' }); room.socks.delete(token); ws.room = null; }
    else send(ws, { t: 'state', v: room.view(i) });
  }
}
const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };

const wss = new WebSocketServer({ server, maxPayload: 2048 });
wss.on('connection', ws => {
  ws.alive = true; ws.budget = 40;
  ws.on('pong', () => ws.alive = true);
  ws.on('error', () => {});
  ws.on('message', raw => {
    if (ws.budget-- <= 0) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'ping') return send(ws, { t: 'pong' });
    try {
      if (m.t === 'enter') {
        if (ws.room || typeof m.token !== 'string' || !/^[\w-]{16,64}$/.test(m.token)) return;
        const room = m.code ? rooms.get(String(m.code).toUpperCase()) : newRoom();
        if (!room) return send(ws, { t: 'noroom' });
        const old = room.socks.get(m.token);
        // erst Platz prüfen, dann Verbindung eintragen
        room.join(m.token, m.name, m.back);
        if (old && old !== ws) { old.room = null; send(old, { t: 'replaced' }); old.close(); }
        ws.room = room; ws.token = m.token; room.socks.set(m.token, ws); room.used = Date.now();
        return send(ws, { t: 'state', v: room.view(room.seatOf(m.token)) });
      }
      const room = ws.room; if (!room) return;
      room.used = Date.now();
      room.act(room.seatOf(ws.token), m);
      if (m.t === 'leave') { room.socks.delete(ws.token); ws.room = null; }
    } catch (e) { send(ws, { t: 'error', msg: String(e.message).slice(0, 120) }); if (ws.room) send(ws, { t: 'state', v: ws.room.view(ws.room.seatOf(ws.token)) }); }
  });
  ws.on('close', () => {
    const room = ws.room;
    if (room && room.socks.get(ws.token) === ws) { room.socks.delete(ws.token); room.used = Date.now(); room.disconnect(ws.token); }
  });
});
setInterval(() => { for (const ws of wss.clients) ws.budget = 40; }, 5000).unref();
setInterval(() => {
  for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
  for (const [c, r] of rooms) if (!r.socks.size && Date.now() - r.used > EMPTY) { clearTimeout(r.timer); rooms.delete(c); }
}, 20000).unref();
server.listen(PORT, () => console.log('KARMA läuft auf Port ' + PORT));
