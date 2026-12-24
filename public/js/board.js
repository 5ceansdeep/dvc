const SLOTS = ['s-top', 's-left', 's-right', 's-bl'];

function tileHTML(t, pi, ti, mine) {
  const num = t.j ? '**' : t.n === null ? '??' : String(t.n).padStart(2, '0');
  const cls = ['tile', t.color === 'W' ? 'w' : 'b'];
  if (t.open) cls.push('open');
  if (t.fresh) cls.push('fresh');
  if (t.hot) cls.push('hot-' + t.hot);
  if (sel && sel.p === pi && sel.i === ti) cls.push('aim');
  const d = (!t.open && !mine ? ` data-p="${pi}" data-i="${ti}"` : '') + ` data-k="${pi}-${ti}"`;
  // 칸 밑에 번호 (채팅으로 "3번" 하거나 g 2 3 7 칠 때 그대로 쓰는 번호)
  return `<div class="cell"><div class="${cls.join(' ')}"${d}>${num}</div>`
    + `<div class="idx">${ti + 1}</div></div>`;
}

// 서버는 최근 14줄만 보낸다. 겹치는 꼬리를 찾아 새로 생긴 줄만 이어붙인다
function mergeLog(log) {
  if (log.length < prevLog.length) prevLog = [];   // 새 판 = 로그 초기화
  let k = Math.min(prevLog.length, log.length);
  while (k > 0 && !prevLog.slice(prevLog.length - k).every((v, i) => v === log[i])) k--;
  for (const t of log.slice(k)) feed.push({ k: 'log', text: t });
  if (feed.length > 60) feed = feed.slice(-60);
  prevLog = log.slice();
}

// 대화 줄에 붙는 빌드 태그. 같은 말이면 모두에게 같은 태그가 보이게 해시로 고른다
const TAGS = ['warn', 'error', 'fatal', 'notice', 'stderr', 'retry 1/3',
  'BUILD FAILED', 'deprecated', 'debug', 'W/System.err', 'hint', 'skipped'];
const tagOf = (s) => TAGS[[...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % TAGS.length];

// 성공/실패/대화가 한눈에 보이게 줄 색칠
function feedLine(e) {
  if (e.k === 'chat') {
    // 시각 + 무작위 빌드 태그 + 이름 (줄마다 달라서 로그에 섞여 보인다)
    const body = `<span class="dim">${e.at}  ${tagOf(e.name + e.text + e.at)}</span>  ${esc(e.name)}`
      + (e.to ? `<span class="dim"> -&gt; ${esc(e.to)}</span>` : '')
      + `<span class="dim">:</span> ${esc(e.text)}`;
    const me = S && S.players.find((p) => p.id === S.you);
    // 내가 쓴 줄은 상대 이름 위로 끌어다 놓을 수 있다
    return me && e.name === me.name
      ? `<span class="throwable" draggable="true" data-t="${esc(e.text)}">${body}</span>` : body;
  }
  const l = e.text;
  const c = /\.\.\. ok$/.test(l) || /BUILD SUCCESSFUL/.test(l) ? 'acc'
    : /FAILED|exited with code|exposed own|TIME OVER/.test(l) ? 'red'
    : /awaiting input/.test(l) ? 'cyan' : 'dim';
  return `<span class="${c}">${esc(l)}</span>`;
}

function seatHTML(p, i, slot) {
  const mine = p.id === S.you;
  const turn = p.id === S.turn;
  const head = `[${i + 1}] ${esc(p.name)}`
    + (mine ? ' <span class="cyan">(self)</span>' : '')
    + (p.id === S.host ? ' <span class="dim">(root)</span>' : '')
    + (lobby() && p.id !== S.host
      ? (p.ready ? ' <span class="acc">[ok]</span>' : ' <span class="dim">[  ]</span>')
      : '')
    + (S.game === 'yacht' && S.started ? ` <span class="acc">${p.total}</span>` : '')
    // 몇 장 남았는지 (안 깐 수 / 전체)
    + (S.game === 'code' && S.started && p.tiles.length
      ? ` <span class="dim">${p.tiles.filter((t) => !t.open).length}/${p.tiles.length}</span>` : '')
    + (p.errors ? ` <span class="red">${p.errors} err</span>` : '')
    + (!p.alive ? ' <span class="red">exit 1</span>' : '')
    + (!p.connected ? ' <span class="dim">(offline)</span>' : '');
  return `<div class="seat ${slot}" data-s="${i}"><h4><span class="${turn ? 'turn' : ''}">${head}</span></h4>`
    + `<div class="row${p.tiles.length > 5 ? ' big' : ''}" style="--k:${Math.min(1, 6 / Math.max(6, p.tiles.length)).toFixed(2)}">`
    // 받은 장을 꽂을 자리 (규칙상 가능한 곳만, 내 줄에만)
    + (mine && S.slots
      ? p.tiles.map((t, j) => gapHTML(j) + tileHTML(t, i, j, mine)).join('') + gapHTML(p.tiles.length)
      : p.tiles.map((t, j) => tileHTML(t, i, j, mine)).join(''))
    + `</div></div>`;   // 커지는 방향 화살표는 .row::after (자리 안 먹음)
}

const lobby = () => !S.started || S.winner;
// 꽂을 수 있는 자리만 누를 수 있게 (나머지는 자리만 차지)
const gapHTML = (j) => (S.slots.includes(j)
  ? `<span class="gap" data-g="${j}">+</span>` : '<span class="gap off">+</span>');

