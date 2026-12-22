const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const HTML = path.join(__dirname, 'public', 'index.html');

// 룰: ultraboardgames.com/davinci-code (Coda 기본판)
// 타일 24장(흑 0-11, 백 0-11), 조커/스크램블 제외
// 배분: 2~3인 4장, 4~5인 3장 (5인은 공식 룰 없음 -> 4인 규칙 적용)
const DEAL = { 2: 4, 3: 4, 4: 3, 5: 3 };
const MAX = 5;

const show = (t) => (t.color === 'B' ? 'd' : 'l') + t.n;
const cmp = (a, b) => a.n - b.n || (a.color === 'B' ? -1 : 1); // 동수면 흑이 왼쪽

function makeDeck() {
  const d = [];
  for (const color of ['B', 'W']) for (let n = 0; n <= 11; n++) d.push({ n, color, open: false });
  for (let i = d.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

const rooms = new Map();

function newRoom(want) {
  let code = want;
  while (!code || rooms.has(code)) {
    code = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[crypto.randomInt(24)]).join('');
  }
  const room = {
    code, players: [], spectators: [], deck: [], started: false,
    turn: 0, drawn: null, phase: 'guess', log: [], hostId: null, winner: null, aim: null,
    limit: 0, deadline: null, timer: null,
  };
  rooms.set(code, room);
  return room;
}

const alive = (r) => r.players.filter((p) => p.alive);
const cur = (r) => r.players[r.turn];

function log(room, line) {
  room.log.push(line);
  if (room.log.length > 200) room.log.shift();
}

function view(room, me) {
  return {
    type: 'state',
    room: room.code,
    started: room.started,
    winner: room.winner,
    you: me ? me.id : null,
    host: room.hostId,
    phase: room.phase,
    aim: room.aim,
    limit: room.limit,
    left: room.deadline ? Math.max(0, room.deadline - Date.now()) : null,
    turn: room.started && !room.winner ? cur(room).id : null,
    drawn: me && room.started && !room.winner && cur(room).id === me.id ? room.drawn : null,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      alive: p.alive,
      ready: !!p.ready,
      errors: p.errors || 0,
      connected: !!p.ws,
      tiles: p.tiles.map((t) => ({
        color: t.color,
        open: t.open,
        fresh: !!t.fresh,
        hot: t.hot || null,
        // 판이 끝나면 전부 공개
        n: t.open || room.winner || (me && p.id === me.id) ? t.n : null,
      })),
    })),
    deck: room.deck.length,
    log: room.log.slice(-14),
  };
}

function push(room) {
  const send = (ws, data) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(data)); };
  for (const p of room.players) send(p.ws, view(room, p));
  for (const s of room.spectators) send(s, view(room, null));
}

const err = (ws, m) => ws.send(JSON.stringify({ type: 'err', msg: m }));

// 오답/시간초과 공통 벌칙: 버퍼가 있으면 공개하며 손에, 없으면 가장 왼쪽 비공개 공개
function penalize(room, p) {
  p.errors = (p.errors || 0) + 1;
  const hit = room.drawn || p.tiles.find((t) => !t.open);
  if (hit) {
    hit.open = true;
    hit.hot = 'fail';
    log(room, `${p.name} exposed own ${show(hit)}`);
  }
  room.drawn = null;
  if (p.tiles.every((t) => t.open)) {
    p.alive = false;
    log(room, `${p.name} exited with code 1`);
    checkWin(room);
  }
}

function checkWin(room) {
  const a = alive(room);
  if (a.length <= 1) {
    room.winner = a[0] ? a[0].name : 'none';
    log(room, `BUILD SUCCESSFUL -- ${room.winner}`);
    clearTimeout(room.timer);
    room.timer = null;
    room.deadline = null;
  }
}

// 차례 시작 시 더미에서 자동으로 한 장 (뽑기 버튼 제거)
// 한 차례 제한시간. 넘기면 오답과 같은 벌칙 후 차례 넘김
function armTimer(room) {
  clearTimeout(room.timer);
  room.timer = null;
  room.deadline = null;
  if (!room.limit || !room.started || room.winner) return;
  room.deadline = Date.now() + room.limit * 1000;
  room.timer = setTimeout(() => {
    if (room.winner) return;
    const p = cur(room);
    log(room, `${p.name} timeout after ${room.limit}s`);
    penalize(room, p);
    endTurn(room);
    push(room);
  }, room.limit * 1000);
}

function autoDraw(room) {
  room.aim = null;
  // 표시는 그 사람 차례가 다시 올 때까지 남긴다 (한 바퀴 동안 보임)
  for (const t of cur(room).tiles) { t.fresh = false; t.hot = null; }
  const t = room.deck.length ? room.deck.pop() : null;
  if (t) {
    t.fresh = true;            // 이번에 받은 장 (손에 바로 꽂힘)
    cur(room).tiles.push(t);
    cur(room).tiles.sort(cmp);
  }
  room.drawn = t;
  room.phase = 'guess';
  armTimer(room);
}

function startGame(room) {
  const n = room.players.length;
  // 차례 순서 무작위
  for (let i = n - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [room.players[i], room.players[j]] = [room.players[j], room.players[i]];
  }
  room.deck = makeDeck();
  for (const p of room.players) {
    p.tiles = [];
    p.alive = true;
    p.ready = false;
    p.errors = 0;
    for (let i = 0; i < DEAL[n]; i++) p.tiles.push(room.deck.pop());
    p.tiles.sort(cmp);
  }
  room.started = true;
  room.winner = null;
  room.turn = 0;
  room.log = [];
  autoDraw(room);
  log(room, `> build start: ${n} nodes, ${DEAL[n]} frames each`);
  log(room, `[${cur(room).name}] awaiting input`);
}

function endTurn(room) {
  if (room.winner) return;
  for (let i = 0; i < room.players.length; i++) {
    room.turn = (room.turn + 1) % room.players.length;
    if (cur(room).alive) break;
  }
  autoDraw(room);
  log(room, `[${cur(room).name}] awaiting input${room.drawn ? '' : ' (queue empty)'}`);
}

function handle(room, me, msg, ws) {
  if (msg.type === 'name') {
    me.name = String(msg.name || '').slice(0, 10).trim() || me.name;
    return;
  }

  if (msg.type === 'ready') {
    if (room.started && !room.winner) return err(ws, 'already running');
    if (me.id === room.hostId) return err(ws, 'root node: use start');
    me.ready = !me.ready;
    log(room, `${me.name} ${me.ready ? 'ok' : 'pending'}`);
    return;
  }

  if (msg.type === 'limit') {
    if (room.started && !room.winner) return err(ws, 'already running');
    if (me.id !== room.hostId) return err(ws, 'permission denied');
    const v = Math.floor(Number(msg.sec));
    if (!Number.isFinite(v) || v < 0 || v > 600) return err(ws, 'timeout 0-600');
    room.limit = v;
    log(room, v ? `timeout set ${v}s` : 'timeout disabled');
    return;
  }

  if (msg.type === 'start') {
    if (room.started && !room.winner) return err(ws, 'already running');
    if (me.id !== room.hostId) return err(ws, 'permission denied');
    const n = room.players.length;
    if (n < 2 || n > MAX) return err(ws, 'need 2-5 nodes');
    const notReady = room.players.filter((p) => p.id !== room.hostId && !p.ready).map((p) => p.name);
    if (notReady.length) return err(ws, `not ready: ${notReady.join(', ')}`);
    startGame(room);
    return;
  }

  if (!room.started || room.winner) return err(ws, 'not running');
  if (cur(room).id !== me.id) return err(ws, 'locked by another node');

  if (msg.type === 'aim') {
    room.aim = Number.isInteger(msg.p) ? { by: me.id, p: msg.p, i: msg.i } : null;
    return;
  }

  if (msg.type === 'stop') {
    if (room.phase !== 'chain') return err(ws, 'nothing to commit');
    log(room, room.drawn ? `${me.name} commit (1 frame, private)` : `${me.name} commit`);
    endTurn(room);
    return;
  }

  if (msg.type !== 'guess') return;

  const tgt = room.players[msg.p];
  if (!tgt) return err(ws, 'no such node');
  if (tgt.id === me.id) return err(ws, 'self ref');
  if (!tgt.alive) return err(ws, 'node is down');
  const tile = tgt.tiles[msg.i];
  if (!tile) return err(ws, 'index out of range');
  if (tile.open) return err(ws, 'already resolved');
  const n = Number(msg.n);
  if (!Number.isInteger(n) || n < 0 || n > 11) return err(ws, 'value 0-11');

  room.aim = null;
  const label = `${tgt.name}[${msg.i + 1}${tile.color === 'B' ? 'd' : 'l'}]`;

  if (tile.n === n) {
    tile.open = true;
    tile.hot = 'ok';
    log(room, `${me.name} resolve ${label} ${n} ... ok`);
    if (tgt.tiles.every((t) => t.open)) {
      tgt.alive = false;
      log(room, `${tgt.name} exited with code 1`);
      checkWin(room);
      if (room.winner) return;
    }
    room.phase = 'chain';
    // 남은 대상 없으면 턴 종료
    if (!alive(room).some((p) => p.id !== me.id && p.tiles.some((t) => !t.open))) endTurn(room);
    return;
  }

  log(room, `${me.name} resolve ${label} ${n} ... FAILED`);
  // ponytail: 더미 소진 후 오답 페널티는 공식 룰에 없음. 가장 왼쪽 비공개 타일 공개로 고정.
  penalize(room, me);
  if (room.winner) return;
  endTurn(room);
}

// 창 없이(주소창/탭 없이) 뜨게 하려면 설치형(PWA)이어야 한다
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#0c0c0c"/><rect x="2" y="3" width="28" height="26" rx="2" fill="#101010" stroke="#6e6e6e" stroke-width="1.5"/><rect x="2.75" y="3.75" width="26.5" height="4.5" fill="#2b2b2b"/><text x="5" y="19" font-family="Consolas,monospace" font-size="11" fill="#f2f2f2">C:\</text><rect x="5" y="22" width="7" height="2" fill="#f2f2f2"/></svg>`;
const MANIFEST = JSON.stringify({
  name: 'cmd.exe', short_name: 'cmd', start_url: '.', scope: '/',
  display: 'standalone', background_color: '#0c0c0c', theme_color: '#0c0c0c',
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
      } else if (!room.started && room.players.length < MAX) {
        me = {
          id: crypto.randomUUID(),
          token: crypto.randomUUID(),
          name: String(msg.name || '').slice(0, 10).trim() || `P${room.players.length + 1}`,
          tiles: [], alive: true, ready: false, ws,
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

    handle(room, me, msg, ws);
    push(room);
  });

  ws.on('close', () => {
    if (!room) return;
    if (!me) room.spectators = room.spectators.filter((s) => s !== ws);
    // 새 소켓이 이미 이 자리를 넘겨받았으면 낡은 close는 무시
    else if (me.ws !== ws) return;
    else me.ws = null;
    if (!room.started && me) {
      room.players = room.players.filter((p) => p !== me);
      if (room.hostId === me.id) room.hostId = room.players[0] ? room.players[0].id : null;
    }
    if (!room.players.some((p) => p.ws) && !room.spectators.length) { clearTimeout(room.timer); rooms.delete(room.code); }
    else push(room);
  });
});

server.listen(PORT, () => console.log(`http://localhost:${PORT}`));
