const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { MAX, rooms, newRoom, freeName, log, cur, view, push, kill, passHost, seatSpectators, endTurn, handle } = require('./game.js');

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const HTML = path.join(PUB, 'index.html');

// 창 없이(주소창/탭 없이) 뜨게 하려면 설치형(PWA)이어야 한다
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#0c0c0c"/><rect x="2" y="3" width="28" height="26" rx="2" fill="#101010" stroke="#6e6e6e" stroke-width="1.5"/><rect x="2.75" y="3.75" width="26.5" height="4.5" fill="#2b2b2b"/><text x="5" y="19" font-family="Consolas,monospace" font-size="11" fill="#f2f2f2">C:\</text><rect x="5" y="22" width="7" height="2" fill="#f2f2f2"/></svg>`;
const MANIFEST = JSON.stringify({
  name: 'cmd.exe', short_name: 'cmd', start_url: '.', scope: '/',
  display: 'standalone', background_color: '#0c0c0c', theme_color: '#0c0c0c',
  // 링크를 눌러도 설치된 창으로 열리게 (크롬 앱별 '지원되는 링크 열기' 기본값)
  handle_links: 'preferred',
  launch_handler: { client_mode: 'focus-existing' },
  // 설치해 두면 web+dvc://TEAM 링크가 브라우저 탭이 아니라 설치된 창으로 간다
  protocol_handlers: [{ protocol: 'web+dvc', url: '/?r=%s' }],
  icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
});

const server = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u === '/manifest.webmanifest') {
    res.writeHead(200, { 'Content-Type': 'application/manifest+json' });
    return res.end(MANIFEST);
  }
  if (u === '/icon.svg') {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
    return res.end(ICON);
  }
  // public 안의 css/js 는 그대로 내보낸다 (경로 벗어나는 요청은 무시하고 index 로)
  const TYPE = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
  const ext = path.extname(u);
  if (TYPE[ext]) {
    const file = path.join(PUB, u);
    if (file.startsWith(PUB) && fs.existsSync(file)) {
      res.writeHead(200, { 'Content-Type': TYPE[ext] + '; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(fs.readFileSync(file));
    }
  }
  // 갱신이 바로 보이게 (캐시된 옛날 화면 방지)
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(HTML));
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  let room = null;
  let me = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'join') {
      // 원하는 이름이 있으면 그 이름 그대로 만들거나 들어감 (코드 공유 없이 약속한 이름으로 모이기)
      const want = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      room = (want && rooms.get(want)) || newRoom(want);
      me = (msg.token && room.players.find((p) => p.token === msg.token)) || null;
      if (me) {
        if (me.ws && me.ws !== ws) try { me.ws.terminate(); } catch {} // 새로고침: 낡은 소켓 정리
        me.ws = ws;
        if (!room.hostId) room.hostId = me.id;
      } else if ((!room.started || room.winner) && room.players.length < MAX) {
        // 판이 끝난 방에도 바로 앉을 수 있다 (진행 중이면 아래로 떨어져 관전)
        me = {
          id: crypto.randomUUID(),
          token: crypto.randomUUID(),
          name: String(msg.name || '').slice(0, 10).trim() || freeName(room),
          tiles: [], sheet: {}, alive: true, ready: false, ws,
          hue: room.players.length % 7,          // 커서 색은 안 겹치게 돌려쓴다
        };
        room.players.push(me);
        if (!room.hostId) room.hostId = me.id;
        log(room, `${me.name} connected`);
      } else {
        room.spectators.push(ws); // 정원 초과 / 진행 중 = 관전
      }
      ws.send(JSON.stringify({ type: 'joined', room: room.code, token: me ? me.token : null }));
      push(room);
      return;
    }

    if (!room || !me) return;

    // 방 나가기: 대기 중이면 자리 삭제, 진행 중이면 그 자리는 탈락 처리
    if (msg.type === 'leave') {
      log(room, `${me.name} detached`);
      passHost(room, me);
      if (room.started && !room.winner && me.alive) {
        const wasTurn = cur(room).id === me.id;
        room.aim = null;
        kill(room, me);
        if (wasTurn && !room.winner) endTurn(room);
      } else if (!room.started || room.winner) {
        room.players = room.players.filter((p) => p !== me);
      }
      me.ws = null;
      const gone = me;
      me = null;
      push(room);
      if (!room.players.some((p) => p.ws) && !room.spectators.length) { clearTimeout(room.timer); rooms.delete(room.code); }
      void gone;
      return;
    }

    // 내 말 한 줄을 상대에게 던지기 (전원이 날아가는 걸 본다)
    if (msg.type === 'throw') {
      const to = room.players[msg.to];
      const text = String(msg.text || '').trim().slice(0, 120);
      if (!to || !text || to === me) return;
      const out = JSON.stringify({ type: 'throw', from: room.players.indexOf(me), to: msg.to, text });
      for (const p of room.players) if (p.ws && p.ws.readyState === 1) p.ws.send(out);
      for (const sp of room.spectators) if (sp.readyState === 1) sp.send(out);
      return;
    }

    if (msg.type === 'chat') {
      const text = String(msg.text || '').trim().slice(0, 120);
      if (!text) return;
      // to 가 있으면 귓속말: 당사자 둘만
      const to = Number.isInteger(msg.to) ? room.players[msg.to] : null;
      if (Number.isInteger(msg.to) && !to) return err(ws, 'no such node');
      const out = JSON.stringify({ type: 'chat', name: me.name, text, to: to ? to.name : null });
      const send1 = (w) => { if (w && w.readyState === 1) w.send(out); };
      if (to) { send1(to.ws); if (to.ws !== ws) send1(ws); return; }
      for (const p of room.players) send1(p.ws);
      for (const sp of room.spectators) send1(sp);
      return;
    }

    // 커서는 전체 상태 대신 가벼운 메시지로만 (초당 20번씩 오니까)
    if (handle(room, me, msg, ws) !== 'quiet') push(room);
  });

  ws.on('close', () => {
    if (!room) return;
    if (!me) room.spectators = room.spectators.filter((s) => s !== ws);
    // 새 소켓이 이미 이 자리를 넘겨받았으면 낡은 close는 무시
    else if (me.ws !== ws) return;
    else me.ws = null;
    // 대기 중에 끊기면 자리와 방장을 넘긴다 (판 중엔 새로고침일 수 있어 그대로 둔다)
    if (!room.started && me) {
      passHost(room, me);
      room.players = room.players.filter((p) => p !== me);
    }
    if (!room.players.some((p) => p.ws) && !room.spectators.length) { clearTimeout(room.timer); rooms.delete(room.code); }
    else push(room);
  });
});

// 서버 안 봇: 80ms 마다 한 번씩 움직인다
const bots = require('./bots.js');
setInterval(bots.tick, 80);

// 할리갈리: 서로의 커서를 60ms 마다 한 번에 묶어서 중계한다
setInterval(() => {
  for (const room of rooms.values()) {
    if (room.game !== 'halli' || !room.started || room.winner) continue;
    const a = room.players.map((p, i) => (p.cur ? [i, +p.cur.x.toFixed(3), +p.cur.y.toFixed(3)] : null)).filter(Boolean);
    if (!a.length) continue;
    const out = JSON.stringify({ type: 'cur', a });
    for (const p of room.players) if (p.ws && p.ws.readyState === 1) p.ws.send(out);
    for (const sp of room.spectators) if (sp.readyState === 1) sp.send(out);
  }
}, 60);

server.listen(PORT, () => console.log(`http://localhost:${PORT}`));
