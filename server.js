// Apex Stadium online server. No dependencies: plain Node.js (v16 or newer).
// Serves the game at "/" and relays each player's state to the others in the same room over WebSockets.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const MAX_ROOM = 12;                 // players per room
const MAX_PAYLOAD = 16 * 1024;       // bytes per message
const ROOM_RE = /^[a-z0-9][a-z0-9_.-]{0,47}$/;
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const rooms = new Map();             // roomName -> Map(id -> {sock, p})

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  if (url === '/' || url === '/index.html') {
    // looks for public/index.html first, then index.html next to server.js
    const file = [path.join(__dirname, 'public', 'index.html'), path.join(__dirname, 'index.html')].find(f => fs.existsSync(f));
    fs.readFile(file || '', (err, data) => {
      if (err) { res.writeHead(500); return res.end('index.html missing'); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(data);
    });
    return;
  }
  res.writeHead(404); res.end('Not found');
});

// ---------------------------------------------------------------- minimal WebSocket (RFC 6455)
function sendFrame(sock, op, payload) {
  if (sock.destroyed) return;
  const len = payload.length;
  let head;
  if (len < 126) head = Buffer.from([0x80 | op, len]);
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  sock.write(Buffer.concat([head, payload]));
}
const sendJSON = (sock, obj) => sendFrame(sock, 1, Buffer.from(JSON.stringify(obj)));

function parseFrames(sock, onMessage) {
  for (;;) {
    const b = sock.buf;
    if (b.length < 2) return;
    const op = b[0] & 15, masked = (b[1] & 128) !== 0;
    let len = b[1] & 127, off = 2;
    if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (b.length < 10) return; const big = b.readBigUInt64BE(2); if (big > BigInt(MAX_PAYLOAD)) return sock.destroy(); len = Number(big); off = 10; }
    if (len > MAX_PAYLOAD) return sock.destroy();
    if (!masked) return sock.destroy();                    // clients must mask
    if (b.length < off + 4 + len) return;
    const mask = b.slice(off, off + 4);
    const data = Buffer.from(b.slice(off + 4, off + 4 + len));
    for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
    sock.buf = b.slice(off + 4 + len);
    if (op === 8) { sendFrame(sock, 8, Buffer.alloc(0)); return sock.end(); }
    if (op === 9) { sendFrame(sock, 10, data); continue; }
    if (op === 10) { sock.alive = true; continue; }
    if (op === 1) onMessage(data.toString('utf8'));
  }
}

// ---------------------------------------------------------------- rooms
function broadcast(room, exceptId, obj) {
  const r = rooms.get(room);
  if (!r) return;
  const frame = Buffer.from(JSON.stringify(obj));
  r.forEach((m, id) => { if (id !== exceptId) sendFrame(m.sock, 1, frame); });
}

function leave(sock) {
  if (!sock.room) return;
  const r = rooms.get(sock.room);
  if (r) {
    r.delete(sock.id);
    broadcast(sock.room, sock.id, { t: 'left', id: sock.id });
    if (r.size === 0) rooms.delete(sock.room);
  }
  sock.room = null;
}

function onMessage(sock, text) {
  // simple rate limit: 90 messages per second
  const now = Date.now();
  if (now - sock.win > 1000) { sock.win = now; sock.count = 0; }
  if (++sock.count > 90) return;
  let m;
  try { m = JSON.parse(text); } catch (e) { return; }
  if (!m || typeof m !== 'object') return;

  if (m.t === 'join' && !sock.room) {
    const name = String(m.room || '');
    if (!ROOM_RE.test(name)) return;
    let r = rooms.get(name);
    if (!r) { r = new Map(); rooms.set(name, r); }
    if (r.size >= MAX_ROOM) { sendJSON(sock, { t: 'full' }); return sock.end(); }
    sock.id = crypto.randomBytes(5).toString('hex');
    sock.room = name;
    const peers = {};
    r.forEach((mem, id) => { peers[id] = mem.p; });
    r.set(sock.id, { sock, p: {} });
    sendJSON(sock, { t: 'hello', id: sock.id, peers });
  } else if (m.t === 'pres' && sock.room) {
    const p = m.p;
    if (!p || typeof p !== 'object' || Array.isArray(p)) return;
    if (JSON.stringify(p).length > 4096) return;
    const mem = rooms.get(sock.room) && rooms.get(sock.room).get(sock.id);
    if (!mem) return;
    mem.p = p;
    broadcast(sock.room, sock.id, { t: 'pres', id: sock.id, p });
  }
}

server.on('upgrade', (req, sock) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade).toLowerCase() !== 'websocket') return sock.destroy();
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  sock.setNoDelay(true);
  sock.buf = Buffer.alloc(0); sock.alive = true; sock.win = 0; sock.count = 0; sock.room = null;
  sock.on('data', d => { sock.buf = Buffer.concat([sock.buf, d]); parseFrames(sock, t => onMessage(sock, t)); });
  sock.on('close', () => leave(sock));
  sock.on('error', () => { leave(sock); sock.destroy(); });
});

// keep connections alive through proxies and drop dead ones
setInterval(() => {
  rooms.forEach(r => r.forEach(m => {
    if (!m.sock.alive) return m.sock.destroy();
    m.sock.alive = false;
    sendFrame(m.sock, 9, Buffer.alloc(0));
  }));
}, 25000);

server.listen(PORT, () => console.log('Apex Stadium online on port ' + PORT));
