/* Game server with no dependencies: serves the files and relays online matches.
 *   node tools/serve.js         this computer only
 *   node tools/serve.js --lan   also reachable by others on your network
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const root = path.resolve(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const PUBLIC = ['index.html', 'js', 'css'];
const MAX_MESSAGE = 32 * 1024;
const rooms = new Map(); // code -> { bombs, players: [], ready: Set }

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const file = path.join(root, url.pathname === '/' ? 'index.html' : url.pathname);
  const top = path.relative(root, file).split(path.sep)[0];
  if (!PUBLIC.includes(top) || !types[path.extname(file)]) {
    res.writeHead(404);
    return res.end();
  }
  fs.readFile(file, (err, data) => {
    res.writeHead(err ? 404 : 200, { 'Content-Type': types[path.extname(file)], 'Cache-Control': 'no-store' });
    res.end(err ? '' : data);
  });
});

/* ---------- minimal WebSocket (RFC 6455), text frames only ---------- */
function frame(opcode, payload) {
  const n = payload.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, n]) : Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]);
  return Buffer.concat([head, payload]);
}

function accept(req, socket) {
  const key = req.headers['sec-websocket-key'];
  const origin = req.headers.origin;
  let sameOrigin = false;
  try { sameOrigin = new URL(origin).host === req.headers.host; } catch (e) { /* no origin */ }
  if (req.url !== '/ws' || !key || !sameOrigin) return socket.destroy();

  const digest = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
    + `Sec-WebSocket-Accept: ${digest}\r\n\r\n`);
  socket.setNoDelay(true);

  const client = {
    room: null,
    alive: true,
    send(obj) {
      if (!socket.destroyed) socket.write(frame(1, Buffer.from(JSON.stringify(obj))));
    },
  };
  let buffer = Buffer.alloc(0);
  const drop = () => {
    if (!client.alive) return;
    client.alive = false;
    leave(client);
    socket.destroy();
  };

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const fin = buffer[0] & 0x80, opcode = buffer[0] & 0x0f, masked = buffer[1] & 0x80;
      let len = buffer[1] & 0x7f, at = 2;
      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        at = 4;
      }
      // Browsers always mask, and game messages are small and unfragmented.
      if (!masked || !fin || len === 127 || len > MAX_MESSAGE) return drop();
      if (buffer.length < at + 4 + len) return;
      const mask = buffer.subarray(at, at + 4);
      const data = Buffer.from(buffer.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
      buffer = buffer.subarray(at + 4 + len);
      if (opcode === 8) return drop();
      if (opcode === 9) socket.write(frame(10, data.subarray(0, 125)));
      if (opcode !== 1) continue;
      let msg;
      try { msg = JSON.parse(data.toString()); } catch (e) { return drop(); }
      if (msg && typeof msg.t === 'string') handle(client, msg);
    }
  });
  socket.on('close', drop);
  socket.on('error', drop);
}

/* ---------- rooms ---------- */
const peerOf = (client) => client.room && client.room.players.find((p) => p !== client);

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do code = Array.from({ length: 4 }, () => letters[crypto.randomInt(letters.length)]).join('');
  while (rooms.has(code));
  return code;
}

function startRound(room) {
  room.ready.clear();
  const seed = crypto.randomInt(1e9);
  room.players.forEach((p, i) => p.send({ t: 'start', seed, bombs: room.bombs, host: i === 0 }));
}

function leave(client) {
  const room = client.room;
  if (!room) return;
  const peer = peerOf(client);
  client.room = null;
  rooms.delete(room.code);
  if (peer) {
    peer.room = null;
    peer.send({ t: 'left' });
  }
}

function handle(client, msg) {
  if (msg.t === 'create') {
    leave(client);
    const room = { code: newCode(), bombs: msg.bombs !== false, players: [client], ready: new Set() };
    rooms.set(room.code, room);
    client.room = room;
    client.send({ t: 'room', code: room.code });
  } else if (msg.t === 'join') {
    const room = rooms.get(String(msg.code).toUpperCase());
    if (!room || room.players.length !== 1 || room.players[0] === client) {
      return client.send({ t: 'error', msg: 'No open room with that code' });
    }
    leave(client);
    room.players.push(client);
    client.room = room;
    startRound(room);
  } else if (msg.t === 'rematch') {
    const peer = peerOf(client);
    if (!peer) return;
    client.room.ready.add(client);
    if (client.room.ready.size === 2) startRound(client.room);
    else peer.send({ t: 'rematch' });
  } else if (['snap', 'ev', 'attack', 'end'].includes(msg.t)) {
    const peer = peerOf(client);
    if (peer) peer.send(msg);
  }
}

server.on('upgrade', accept);

const lan = process.argv.includes('--lan');
const port = Number(process.env.PORT) || 5173;
server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`Tetris War is running at http://localhost:${port}`);
  if (!lan) return console.log('Add --lan to let another computer on your network join.');
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list) {
      if (net.family === 'IPv4' && !net.internal) console.log(`Friend opens:  http://${net.address}:${port}`);
    }
  }
});
