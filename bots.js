// 서버 안에서 도는 봇. server.js 가 80ms 마다 tick() 을 부른다.
// 사람처럼 보이게: 생각하는 시간, 할리갈리는 커서를 움직여서 벨까지 간다.
const G = require('./game.js');

const rnd = (a, b) => a + Math.random() * (b - a);
// 반응속도: easy(기본) / normal / hard
const LV = { easy: [800, 1500, 0.11], normal: [500, 1000, 0.16], hard: [180, 650, 0.22] };
const lv = (room) => LV[room.botLevel || 'easy'];

function tick() {
  for (const room of G.rooms.values()) {
    const bots = room.players.filter((p) => p.bot);
    if (!bots.length) continue;
    let dirty = false;
    for (const b of bots) {
      if (!room.started || room.winner) { b.ready = true; continue; }
      if (!b.alive) continue;
      if (room.game === 'halli') dirty = halli(room, b) || dirty;
      else if (Date.now() >= b.bot.at && G.cur(room).id === b.id) {
        dirty = (room.game === 'yacht' ? yacht(room, b) : code(room, b)) || dirty;
      }
    }
    if (dirty) G.push(room);
  }
}

/* ---------- 할리갈리 ---------- */
function halli(room, b) {
  const s = b.bot;
  const bell = room.bell || { x: 0.5, y: 0.5 };
  const five = G.bellOk(room);
  const frozen = room.freeze > Date.now();
  const [r0, r1, k] = lv(room);

  // 커서 (멈춰 있는 동안엔 가만히)
  if (!frozen) {
    if (five) {
      if (!s.react) s.react = Date.now() + rnd(r0, r1);
      if (Date.now() > s.react) { s.tx = bell.x; s.ty = bell.y; }
    } else {
      s.react = 0;
      if (Math.hypot(s.tx - s.cx, s.ty - s.cy) < 0.04) {
        s.tx = 0.1 + Math.random() * 0.8;
        s.ty = 0.15 + Math.random() * 0.7;
      }
    }
    const move = five ? k : 0.05;
    s.cx += (s.tx - s.cx) * move;
    s.cy += (s.ty - s.cy) * move;
    b.cur = { x: s.cx, y: s.cy };
  }
  if (frozen) return false;

  const locked = room.locked && room.locked[b.id] > Date.now();
  if (five && !locked && Math.hypot(s.cx - bell.x, s.cy - bell.y) < 0.05) {
    G.halliRing(room, b);
    return true;
  }
  if (!five && !locked && Math.random() < 0.0015) { G.halliRing(room, b); return true; }
  // 내 차례면 한 장 깐다
  if (G.cur(room).id === b.id && Date.now() >= s.at) {
    if (!s.flipAt) { s.flipAt = Date.now() + rnd(600, 1400); return false; }
    if (Date.now() < s.flipAt) return false;
    s.flipAt = 0;
    G.halliFlip(room, b);
    return true;
  }
  if (G.cur(room).id !== b.id) s.flipAt = 0;
  return false;
}

/* ---------- 요트 ---------- */
function yacht(room, b) {
  const s = b.bot;
  if (room.rolls < 3 && Math.random() < 0.8) {
    const cnt = {};
    for (const d of room.dice) cnt[d] = (cnt[d] || 0) + 1;
    const keep = +Object.keys(cnt).sort((a, c) => cnt[c] - cnt[a] || c - a)[0];
    for (let i = 0; i < 5; i++) room.held[i] = room.dice[i] === keep;
    room.dice = room.dice.map((d, i) => (room.held[i] ? d : 1 + Math.floor(Math.random() * 6)));
    room.rolls++;
    s.at = Date.now() + rnd(700, 1500);
    return true;
  }
  const open = G.CATS.filter((c) => b.sheet[c] === undefined);
  if (!open.length) return false;
  const scored = open.map((c) => [c, G.catScore(c, room.dice)]).sort((a, c) => c[1] - a[1]);
  const [cat, v] = scored[0][1] > 0 ? scored[0] : scored[scored.length - 1];
  b.sheet[cat] = v;
  G.log(room, `${b.name} write ${cat} = ${v}`);
  s.at = Date.now() + rnd(500, 1000);
  G.endTurn(room);
  return true;
}

/* ---------- 다빈치코드 ---------- */
function code(room, b) {
  const s = b.bot;
  // 받은 장 꽂기
  if (room.phase === 'place' && room.drawn) {
    const ok = G.legalSlots(b, room.drawn);
    G.placeDrawn(room, ok[Math.floor(Math.random() * ok.length)]);
    s.at = Date.now() + rnd(600, 1300);
    return true;
  }
  const targets = [];
  room.players.forEach((p, pi) => {
    if (p === b || !p.alive) return;
    p.tiles.forEach((t, ti) => { if (!t.open) targets.push([pi, ti]); });
  });
  if (!targets.length) { G.endTurn(room); return true; }
  const [pi, ti] = targets[Math.floor(Math.random() * targets.length)];

  // 아는 것만으로 후보 좁히기 (공개된 값 + 내 패 + 정렬 순서)
  const seen = {};
  for (const p of room.players) {
    for (const t of p.tiles) if (t.open || p === b) seen[t.color + t.n] = 1;
  }
  const row = room.players[pi].tiles;
  const col = row[ti].color;
  let lo = 0, hi = 11;
  for (let j = ti - 1; j >= 0; j--) if (row[j].open && !row[j].joker) { lo = row[j].n; break; }
  for (let j = ti + 1; j < row.length; j++) if (row[j].open && !row[j].joker) { hi = row[j].n; break; }
  const key = `${pi}-${ti}`;
  s.tried[key] = s.tried[key] || [];
  const pool = [];
  for (let n = lo; n <= hi; n++) if (!seen[col + n] && !s.tried[key].includes(n)) pool.push(n);
  if (!s.tried[key].includes('j')) pool.push('j');
  const guess = pool.length ? pool[Math.floor(Math.random() * pool.length)] : 'j';
  s.tried[key].push(guess);

  G.handle(room, b, { type: 'aim', p: pi, i: ti, v: String(guess) }, null);
  G.handle(room, b, { type: 'guess', p: pi, i: ti, n: guess }, { send() {} });
  s.at = Date.now() + rnd(900, 1800);
  // 맞혔으면 반반으로 끊는다
  if (room.phase === 'chain' && G.cur(room).id === b.id && Math.random() < 0.5) G.endTurn(room);
  return true;
}

module.exports = { tick };
