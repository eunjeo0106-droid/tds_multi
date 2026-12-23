const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const MAX = 4, MAX_ROOMS = 20, rooms = new Map();
const page = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
const server = http.createServer((req, res) => {
  if (req.url === '/health') return res.end('ok');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(page);
});
const wss = new WebSocketServer({ server, maxPayload: 64 * 1024, perMessageDeflate: false });
const send = (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
const all = (r, m) => r.players.forEach(p => send(p, m));
const lobby = r => all(r, { t: 'room', code: r.code, count: r.players.size });

wss.on('connection', ws => {
  ws.alive = true; ws.on('pong', () => ws.alive = true); ws.on('error', () => {});
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m) return;
    const r = ws.room;
    if (m.t === 'create' && !r) {
      if (rooms.size >= MAX_ROOMS) return send(ws, { t: 'error', msg: '서버에 방이 가득 찼습니다.' });
      let code; do code = String(1000 + Math.random() * 9000 | 0); while (rooms.has(code));
      const room = { code, started: false, players: new Map([[0, ws]]) };
      rooms.set(code, room); ws.room = room; ws.pid = 0;
      send(ws, { t: 'joined', pid: 0 }); lobby(room);
    } else if (m.t === 'join' && !r) {
      const room = rooms.get(String(m.code));
      const why = !room ? '방이 없습니다.' : room.started ? '이미 시작한 방입니다.' : room.players.size >= MAX ? '방이 가득 찼습니다 (최대 4명).' : null;
      if (why) return send(ws, { t: 'error', msg: why });
      const pid = [1, 2, 3].find(i => !room.players.has(i));
      room.players.set(pid, ws); ws.room = room; ws.pid = pid;
      send(ws, { t: 'joined', pid }); lobby(room);
    } else if (!r) return;
    else if (m.t === 'start' && ws.pid === 0 && !r.started) {
      r.started = true; // 인원수는 서버가 확정
      all(r, { t: 'start', n: r.players.size, pids: [...r.players.keys()], mode: String(m.mode), map: String(m.map) });
    } else if (m.t === 'cmd' && r.started && ws.pid !== 0) {
      send(r.players.get(0), { t: 'cmd', pid: ws.pid, c: m.c });
    } else if (m.t === 'snap' && r.started && ws.pid === 0) {
      const s = JSON.stringify(m);
      r.players.forEach((p, id) => { if (id && p.readyState === 1 && p.bufferedAmount < 256 * 1024) p.send(s); });
    }
  });
  ws.on('close', () => {
    const r = ws.room; if (!r) return;
    r.players.delete(ws.pid);
    if (ws.pid === 0) { all(r, { t: 'closed', msg: '방장이 나가 게임이 종료되었습니다.' }); r.players.forEach(p => p.room = null); rooms.delete(r.code); }
    else if (!r.started) lobby(r);
  });
});
setInterval(() => wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); }), 30000);
server.listen(process.env.PORT || 3000);
