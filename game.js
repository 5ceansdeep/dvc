// 방 상태와 게임 규칙 (다빈치코드 / 요트). 통신·정적 파일은 server.js 가 맡는다
const crypto = require('crypto');

// 룰: ultraboardgames.com/davinci-code (Coda 기본판)
// 타일 26장: 흑 0-11, 백 0-11 + 흑백 조커 1장씩. 조커는 숫자가 없고 아무 자리에나 꽂는다
// 배분: 2~3인 4장, 4~5인 3장 (5인은 공식 룰 없음 -> 4인 규칙 적용)
const DEAL = { 2: 4, 3: 4, 4: 3, 5: 3 };
const MAX = 5;

const show = (t) => (t.color === 'B' ? 'd' : 'l') + (t.joker ? '*' : t.n);
const cmp = (a, b) => a.n - b.n || (a.color === 'B' ? -1 : 1); // 동수면 흑이 왼쪽

// 조커 자리는 그대로 두고 숫자 타일만 다시 줄 세운다
function sortHand(p) {
  const out = new Array(p.tiles.length);
  p.tiles.forEach((t, i) => { if (t.joker) out[i] = t; });
  const rest = p.tiles.filter((t) => !t.joker).sort(cmp);
  let k = 0;
  for (let i = 0; i < out.length; i++) if (!out[i]) out[i] = rest[k++];
  p.tiles = out;
}

// ---- 요트 다이스 (같은 방, 'mode yacht') ----
const CATS = ['1', '2', '3', '4', '5', '6', 'ch', '4k', 'fh', 'ss', 'ls', 'yc'];
function catScore(cat, d) {
  const c = [0, 0, 0, 0, 0, 0, 0];
  for (const v of d) c[v]++;
  const sum = d.reduce((a, b) => a + b, 0);
  const has = (n) => c[n] > 0;
  if (/^[1-6]$/.test(cat)) return c[+cat] * +cat;
  if (cat === 'ch') return sum;
  if (cat === '4k') return c.some((x) => x >= 4) ? sum : 0;
  if (cat === 'fh') return c.some((x) => x === 5) || (c.some((x) => x === 3) && c.some((x) => x === 2)) ? sum : 0;
  if (cat === 'ss') return [1, 2, 3].some((s) => [0, 1, 2, 3].every((k) => has(s + k))) ? 15 : 0;
  if (cat === 'ls') return [1, 2].some((s) => [0, 1, 2, 3, 4].every((k) => has(s + k))) ? 30 : 0;
  return c.some((x) => x === 5) ? 50 : 0; // yc
}
const sheetTotal = (p) => {
  const s = p.sheet || {};
  const up = ['1', '2', '3', '4', '5', '6'].reduce((a, k) => a + (s[k] || 0), 0);
  return Object.values(s).reduce((a, b) => a + b, 0) + (up >= 63 ? 35 : 0);
};
const full = (p) => CATS.every((c) => (p.sheet || {})[c] !== undefined);

function makeDeck() {
  const d = [];
  for (const color of ['B', 'W']) {
    for (let n = 0; n <= 11; n++) d.push({ n, color, open: false });
    d.push({ n: null, color, joker: true, open: false });
  }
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
    limit: 60, deadline: null, timer: null,   // 기본 한 차례 60초 (timeout off 로 해제)
    game: 'code', dice: [0, 0, 0, 0, 0], held: [false, false, false, false, false], rolls: 0,
  };
  rooms.set(code, room);
  return room;
}

const alive = (r) => r.players.filter((p) => p.alive);
// 안 겹치는 기본 이름
function freeName(room) {
  for (let i = room.players.length + 1; ; i++) {
    const n = `P${i}`;
    if (!room.players.some((p) => p.name === n)) return n;
  }
}
const cur = (r) => r.players[r.turn];

// ---- 서버 안에서 도는 봇 ('bot' 명령어) ----
function addBot(room) {
  if (room.players.length >= MAX) return null;
  let n = 1;
  while (room.players.some((p) => p.name === `bot${n}`)) n++;
  const b = {
    id: crypto.randomUUID(), token: null, name: `bot${n}`, ws: null,
    bot: { at: 0, cx: 0.5, cy: 0.5, tx: 0.5, ty: 0.5, react: 0, tried: {} },
    tiles: [], sheet: {}, down: [], up: [], alive: true, ready: true,
    hue: room.players.length % 7,
  };
  room.players.push(b);
  log(room, `${b.name} connected`);
  return b;
}
function dropBots(room) {
  if (room.started && !room.winner) return 0;
  const n = room.players.filter((p) => p.bot).length;
  room.players = room.players.filter((p) => !p.bot);
  if (n) log(room, `${n} bot(s) detached`);
  return n;
}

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
    game: room.game,
    dice: room.dice, held: room.held, rolls: room.rolls,
    // 빈 칸에 지금 주사위를 넣으면 몇 점인지 (내 차례일 때만)
    preview: room.game === 'yacht' && room.started && !room.winner && me && cur(room).id === me.id
      ? Object.fromEntries(CATS.filter((c) => me.sheet[c] === undefined).map((c) => [c, catScore(c, room.dice)]))
      : null,
    turn: room.started && !room.winner ? cur(room).id : null,
    drawn: me && room.started && !room.winner && cur(room).id === me.id ? room.drawn : null,
    // 꽂을 수 있는 자리 (주인에게만)
    slots: me && room.phase === 'place' && room.drawn && cur(room).id === me.id
      ? legalSlots(me, room.drawn) : null,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      alive: p.alive,
      ready: !!p.ready,
      errors: p.errors || 0,
      connected: !!p.ws || !!p.bot,
      sheet: p.sheet || {},
      total: sheetTotal(p),
      // 할리갈리: 보이는 건 맨 위 카드와 장수뿐
      hue: p.hue || 0,
      down: p.down ? p.down.length : 0,
      up: p.up ? p.up.length : 0,
      top: topOf(p),
      cur: p.cur || null,
      tiles: p.tiles.map((t) => ({
        color: t.color,
        open: t.open,
        fresh: !!t.fresh,
        hot: t.hot || null,
        // 판이 끝나면 전부 공개
        n: t.open || room.winner || (me && p.id === me.id) ? t.n : null,
        j: (t.open || room.winner || (me && p.id === me.id)) && !!t.joker,
      })),
    })),
    shot: room.shot || null,
    bell: room.bell || null,
    ring: room.ring || null,
    freeze: room.freeze > Date.now() ? room.freeze - Date.now() : 0,
    locked: me && room.locked && room.locked[me.id] > Date.now() ? room.locked[me.id] - Date.now() : 0,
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
  // 안 꽂은 채로 시간이 지났으면 규칙상 맞는 자리에 꽂고 그걸 깐다
  if (room.phase === 'place' && room.drawn) placeDrawn(room, legalSlots(p, room.drawn)[0]);
  const hit = room.drawn || p.tiles.find((t) => !t.open);
  if (hit) {
    hit.open = true;
    hit.hot = 'fail';
    log(room, `${p.name} exposed own ${show(hit)}`);
  }
  room.drawn = null;
  if (p.tiles.every((t) => t.open)) kill(room, p);
}

// 탈락: 더 이상 차례가 안 오므로 "방금 받은/까인" 표시를 여기서 지운다
function kill(room, p) {
  p.alive = false;
  for (const t of p.tiles) { t.fresh = false; t.hot = null; }
  log(room, `${p.name} exited with code 1`);
  checkWin(room);
}

// 방장이 빠지면 다음 사람에게 넘긴다 (붙어 있는 사람 우선)
function passHost(room, gone) {
  if (room.hostId !== gone.id) return;
  const next = room.players.find((p) => p !== gone && p.ws) || room.players.find((p) => p !== gone);
  room.hostId = next ? next.id : null;
  if (next) log(room, `${next.name} promoted to root`);
}

// 판이 끝나면 구경하던 사람을 자리에 앉힌다 (다음 판부터 같이)
function seatSpectators(room) {
  // 방장이 나가 있으면 붙어 있는 사람에게 넘긴다 (안 그러면 아무도 시작을 못 한다)
  const host = room.players.find((p) => p.id === room.hostId);
  if (!host || !host.ws) {
    const next = room.players.find((p) => p.ws);
    if (next) { room.hostId = next.id; log(room, `${next.name} promoted to root`); }
  }
  for (const ws of room.spectators.slice()) {
    if (room.players.length >= MAX || ws.readyState !== 1) continue;
    const p = {
      id: crypto.randomUUID(), token: crypto.randomUUID(),
      name: freeName(room), tiles: [], sheet: {}, alive: true, ready: false, ws,
      hue: room.players.length % 7,
    };
    room.players.push(p);
    room.spectators = room.spectators.filter((s) => s !== ws);
    if (!room.hostId) room.hostId = p.id;
    ws.send(JSON.stringify({ type: 'joined', room: room.code, token: p.token }));
    log(room, `${p.name} connected`);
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
    seatSpectators(room);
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
    log(room, `${p.name} TIME OVER -- lock passes`);
    if (room.game === 'halli') { halliFlip(room, p); push(room); return; }
    if (room.game === 'yacht') {
      p.errors = (p.errors || 0) + 1;
      const cat = CATS.find((c) => p.sheet[c] === undefined);
      if (cat) { p.sheet[cat] = catScore(cat, room.dice); log(room, `${p.name} write ${cat} = ${p.sheet[cat]}`); }
    } else penalize(room, p);
    endTurn(room);
    push(room);
  }, room.limit * 1000);
}

function autoDraw(room) {
  room.aim = null;
  // 표시(shot 포함)는 그 사람 차례가 다시 올 때까지 남긴다 (한 바퀴 동안 보임)
  for (const t of cur(room).tiles) { t.fresh = false; t.hot = null; }
  const t = room.deck.length ? room.deck.pop() : null;
  room.drawn = t;
  // 받은 장은 주인이 직접 꽂는다. 숫자 타일은 규칙상 들어갈 수 있는 자리만,
  // 조커는 아무 데나. (조커일 때만 멈추면 조커 뽑은 게 들키므로 매번 똑같이 꽂는다)
  if (t) { t.fresh = true; room.phase = 'place'; } else room.phase = 'guess';
  armTimer(room);
}

// 들어갈 수 있는 자리 (작은 수가 왼쪽, 동수면 흑이 왼쪽. 조커는 어디든)
function legalSlots(p, t) {
  const out = [];
  for (let i = 0; i <= p.tiles.length; i++) {
    if (t.joker) { out.push(i); continue; }
    const left = p.tiles.slice(0, i).filter((x) => !x.joker).pop();
    const right = p.tiles.slice(i).find((x) => !x.joker);
    if ((!left || cmp(left, t) <= 0) && (!right || cmp(t, right) <= 0)) out.push(i);
  }
  return out;
}

function placeDrawn(room, i) {
  const p = cur(room);
  const t = room.drawn;
  if (room.phase !== 'place' || !t) return false;
  const ok = legalSlots(p, t);
  p.tiles.splice(ok.includes(i) ? i : ok[0], 0, t);
  room.phase = 'guess';
  return true;
}

// 요트: 차례가 오면 5개를 자동으로 한 번 굴려둔다 (남은 굴림 2회)
function yachtTurn(room) {
  room.aim = null;
  room.held = [false, false, false, false, false];
  room.dice = room.dice.map(() => crypto.randomInt(6) + 1);
  room.rolls = 1;
  armTimer(room);
}

function yachtFinish(room) {
  const best = room.players.slice().sort((a, b) => sheetTotal(b) - sheetTotal(a))[0];
  room.winner = `${best.name} ${sheetTotal(best)}`;
  log(room, `BUILD SUCCESSFUL -- ${room.winner}`);
  clearTimeout(room.timer);
  room.timer = null;
  room.deadline = null;
  seatSpectators(room);
}

// ---- 할리갈리 (같은 방, 'mode halli') ----
// 룰: ultraboardgames.com/halli-galli — 56장, 보이는 맨 위 카드들의 같은 종류 합이 정확히 5면 벨,
// 맞히면 앞면 더미 전부를 내 뒷면 더미 밑으로, 틀리면 다른 전원에게 1장씩, 카드 떨어지면 탈락
// ponytail: 종류별 장수 분포는 공식 자료를 못 찾아 56장 안에서 임의 배정 (5가 제일 귀함)
const HTYPES = ['ERR', 'WARN', 'INFO', 'DBG'];
const HOWMANY = { 1: 5, 2: 3, 3: 3, 4: 2, 5: 1 };   // 종류당 14장 x 4종 = 56장
function makeHalli() {
  const d = [];
  for (const ty of HTYPES) {
    for (const n of Object.keys(HOWMANY)) {
      for (let k = 0; k < HOWMANY[n]; k++) d.push({ ty, n: +n });
    }
  }
  for (let i = d.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}
// 커서 색 (빨주노초파남보) — 할리갈리에서 서로 구분용
const HUES = ['red', 'orange', 'yellow', 'green', 'blue', 'indigo', 'violet'];
const freeHue = (room, me) => {
  const used = room.players.filter((p) => p !== me).map((p) => p.hue);
  for (let i = 0; i < HUES.length; i++) if (!used.includes(i)) return i;
  return 0;
};
const topOf = (p) => (p.up && p.up.length ? p.up[p.up.length - 1] : null);
const cards = (p) => (p.down ? p.down.length : 0) + (p.up ? p.up.length : 0);
// 벨을 쳐도 되는 상황인가: 보이는 맨 위 카드들의 같은 종류 합이 정확히 5
function bellOk(room) {
  const sum = {};
  for (const p of room.players) {
    const t = topOf(p);
    if (t) sum[t.ty] = (sum[t.ty] || 0) + t.n;
  }
  return Object.values(sum).some((v) => v === 5);
}
// ACK 버튼 위치를 매번 옮긴다 (한 자리에 커서 올려두고 기다리는 걸 막는다)
function moveBell(room) {
  room.bell = { x: 0.14 + crypto.randomInt(720) / 1000, y: 0.18 + crypto.randomInt(640) / 1000 };
}
function halliStart(room) {
  const deck = makeHalli();
  room.players.forEach((p, i) => {
    p.down = deck.filter((_, k) => k % room.players.length === i);
    p.up = [];
  });
  room.turn = 0;
  moveBell(room);
  armTimer(room);
}
// 한 장 깔기
function halliFlip(room, p) {
  if (!p.down.length) {
    log(room, `${p.name} no frames to push`);
  } else {
    const c = p.down.pop();
    p.up.push(c);
    log(room, `${p.name} pushed ${c.ty} x${c.n}`);
  }
  room.ring = null;      // 새 장이 깔리면 누가 눌렀는지 표시는 지운다
  moveBell(room);
  halliNext(room);
}
function halliNext(room) {
  for (let i = 0; i < room.players.length; i++) {
    room.turn = (room.turn + 1) % room.players.length;
    if (cur(room).alive) break;
  }
  armTimer(room);
}
function halliRing(room, me) {
  room.ringSeq = (room.ringSeq || 0) + 1;
  if (room.locked && room.locked[me.id] > Date.now()) return 'locked';
  const ok = bellOk(room);
  if (ok) {
    // 맞힌 판을 3초 보여주고 나서 카드를 옮긴다 (뭐가 5였는지 다 같이 보게)
    const won = room.players.reduce((a, p) => a + p.up.length, 0);
    log(room, `[SUCCESS] 5 matched -- ${me.name} +${won} logs`);
    room.ring = { by: me.name, hue: me.hue || 0, ok: true, seq: room.ringSeq };
    room.freeze = Date.now() + 3000;
    clearTimeout(room.timer);
    room.timer = null;
    room.deadline = null;
    setTimeout(() => {
      if (!rooms.has(room.code) || room.winner || !me.alive) return;
      const take = [];
      for (const p of room.players) { take.push(...p.up); p.up = []; }
      me.down.unshift(...take);              // 가져간 카드는 내 뒷면 더미 밑으로
      room.freeze = 0;
      room.ring = null;
      room.turn = room.players.indexOf(me);  // 맞힌 사람이 다음 라운드를 연다
      moveBell(room);
      armTimer(room);
      for (const p of room.players.slice()) if (p.alive && !cards(p)) kill(room, p);
      push(room);
    }, 3000);
    return 'hit';
  }
  {
    me.errors = (me.errors || 0) + 1;
    room.locked = room.locked || {};
    room.locked[me.id] = Date.now() + 2000;  // 헛손질하면 2초간 본인만 잠김
    let paid = 0;
    for (const p of room.players) {
      if (p === me || !p.alive) continue;
      const c = me.down.pop() || me.up.shift();
      if (!c) break;
      p.down.unshift(c);
      paid++;
    }
    log(room, `[FATAL] bad trigger -- ${me.name} -${paid} frames`);
    room.ring = { by: me.name, hue: me.hue || 0, ok: false, seq: room.ringSeq };
  }
  // 카드가 다 떨어진 사람은 탈락
  for (const p of room.players.slice()) if (p.alive && !cards(p)) kill(room, p);
  return ok ? 'hit' : 'miss';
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
    p.sheet = {};
    p.down = [];
    p.up = [];
    p.alive = true;
    p.ready = false;
    p.errors = 0;
    if (room.game === 'code') {
      for (let i = 0; i < DEAL[n]; i++) p.tiles.push(room.deck.pop());
      // ponytail: 처음 받은 조커 자리는 서버가 무작위로 정한다 (시작 전에 고르게 하면 흐름이 길어짐)
      const jok = p.tiles.filter((t) => t.joker);
      p.tiles = p.tiles.filter((t) => !t.joker).sort(cmp);
      for (const j of jok) p.tiles.splice(crypto.randomInt(p.tiles.length + 1), 0, j);
    }
  }
  room.started = true;
  room.winner = null;
  room.turn = 0;
  room.log = [];
  room.shot = null;
  if (room.game === 'halli') {
    halliStart(room);
    log(room, `> build start: ${n} nodes, 56 logs`);
  } else if (room.game === 'yacht') {
    yachtTurn(room);
    log(room, `> build start: ${n} nodes, 12 slots each`);
  } else {
    autoDraw(room);
    log(room, `> build start: ${n} nodes, ${DEAL[n]} frames each`);
  }
  log(room, `[${cur(room).name}] awaiting input`);
}

function endTurn(room) {
  if (room.winner) return;
  if (room.game === 'halli') return halliNext(room);
  for (let i = 0; i < room.players.length; i++) {
    room.turn = (room.turn + 1) % room.players.length;
    if (cur(room).alive) break;
  }
  if (room.game === 'yacht') {
    if (room.players.every(full)) return yachtFinish(room);
    yachtTurn(room);
    return log(room, `[${cur(room).name}] awaiting input`);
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

  if (msg.type === 'bot') {
    if (room.started && !room.winner) return err(ws, 'already running');
    if (me.id !== room.hostId) return err(ws, 'permission denied');
    if (String(msg.n) === 'off') { dropBots(room); return; }
    const LVS = ['easy', 'normal', 'hard'];
    const lv = LVS.includes(String(msg.lv)) ? String(msg.lv) : null;
    if (lv) { room.botLevel = lv; log(room, `bot level ${lv}`); }
    const want = Math.max(0, Math.min(4, Math.floor(Number(msg.n) || 0)));
    for (let i = 0; i < want; i++) if (!addBot(room)) return err(ws, 'room is full');
    if (!want && !lv) return err(ws, 'bot 2 / bot 2 hard / bot off');
    return;
  }

  if (msg.type === 'color') {
    const v = String(msg.c || '').toLowerCase();
    const i = /^[1-7]$/.test(v) ? +v - 1 : HUES.indexOf(v);
    if (i < 0) return err(ws, 'color 1-7 or ' + HUES.join('/'));
    me.hue = i;
    log(room, `${me.name} cursor ${HUES[i]}`);
    return;
  }

  if (msg.type === 'mode') {
    if (room.started && !room.winner) return err(ws, 'already running');
    if (me.id !== room.hostId) return err(ws, 'permission denied');
    room.game = ['yacht', 'halli'].includes(msg.game) ? msg.game : 'code';
    log(room, `target set ${room.game}`);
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

  // 할리갈리: 벨과 커서는 차례와 상관없이 아무 때나
  if (room.game === 'halli') {
    if (msg.type === 'cur') {
      const f = (v) => Math.max(0, Math.min(1, Number(v) || 0));
      me.cur = { x: f(msg.x), y: f(msg.y) };
      return 'quiet';                       // 커서는 전체 상태를 다시 뿌리지 않는다
    }
    if (msg.type === 'ring') {
      if (!me.alive) return err(ws, 'node is down');
      if (room.freeze > Date.now()) return;
      halliRing(room, me);
      return;
    }
    if (msg.type === 'flip') {
      if (room.freeze > Date.now()) return err(ws, 'hold');
      if (cur(room).id !== me.id) return err(ws, 'locked by another node');
      halliFlip(room, me);
      return;
    }
    return;
  }

  if (cur(room).id !== me.id) return err(ws, 'locked by another node');

  if (room.game === 'yacht') {
    if (msg.type === 'roll') {
      if (room.rolls >= 3) return err(ws, 'no retries left');
      room.dice = room.dice.map((d, i) => (room.held[i] ? d : crypto.randomInt(6) + 1));
      room.rolls++;
      return;
    }
    // 어느 칸을 노리는지 전원에게 (다빈치의 조준선과 같은 역할)
    if (msg.type === 'aim') {
      room.aim = CATS.includes(msg.cat) ? { by: me.id, cat: msg.cat } : null;
      return;
    }
    if (msg.type === 'hold') {
      for (const i of msg.i || []) if (Number.isInteger(i) && i >= 0 && i < 5) room.held[i] = !room.held[i];
      return;
    }
    if (msg.type === 'score') {
      const cat = String(msg.cat || '').toLowerCase();
      if (!CATS.includes(cat)) return err(ws, 'no such slot');
      if (me.sheet[cat] !== undefined) return err(ws, 'slot taken');
      me.sheet[cat] = catScore(cat, room.dice);
      log(room, `${me.name} write ${cat} = ${me.sheet[cat]}`);
      endTurn(room);
      return;
    }
    return;
  }

  if (msg.type === 'aim') {
    // v = 지금 치고 있는 값 (지웠다 다시 쓰는 것까지 그대로 중계)
    room.aim = Number.isInteger(msg.p)
      ? { by: me.id, p: msg.p, i: msg.i, v: String(msg.v || '').slice(0, 2) } : null;
    return;
  }

  if (msg.type === 'place') {
    if (!placeDrawn(room, Number(msg.i) || 0)) return err(ws, 'nothing to slot');
    return;
  }

  if (room.phase === 'place') return err(ws, 'slot the new frame first');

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
  const jk = String(msg.n).toLowerCase() === 'j';     // 조커를 부른 경우
  const n = jk ? 'j' : Number(msg.n);
  if (!jk && (!Number.isInteger(n) || n < 0 || n > 11)) return err(ws, 'value 0-11 or j');

  room.aim = null;
  const label = `${tgt.name}[${msg.i + 1}${tile.color === 'B' ? 'd' : 'l'}]`;
  // 누가 어느 칸에 뭐라고 불렀는지 모두에게 잠깐 보여준다
  room.shotSeq = (room.shotSeq || 0) + 1;
  room.shot = { by: me.name, p: msg.p, i: msg.i, n: String(n), seq: room.shotSeq,
    ok: jk ? !!tile.joker : tile.n === n };

  if (jk ? tile.joker : tile.n === n) {
    tile.open = true;
    tile.hot = 'ok';
    log(room, `${me.name} resolve ${label} ${n} ... ok`);
    if (tgt.tiles.every((t) => t.open)) {
      kill(room, tgt);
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

module.exports = {
  MAX, rooms, newRoom, freeName, log, cur, view, push, err, kill, passHost, seatSpectators, endTurn, handle,
  // 봇 구동에 필요한 것들
  addBot, dropBots, bellOk, halliFlip, halliRing, moveBell, placeDrawn, legalSlots, catScore, CATS, cards,
};
