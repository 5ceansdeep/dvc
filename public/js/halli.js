/* ---------- 할리갈리 ---------- */
// 커서 색 (빨주노초파남보) — 터미널에 맞춰 톤 다운
const HUE = ['#e05561', '#d19a66', '#e5c07b', '#98c379', '#61afef', '#7b8cde', '#c678dd'];
const HUENAME = ['red', 'orange', 'yellow', 'green', 'blue', 'indigo', 'violet'];
// 카드: 종류는 글자 + ASCII 농도, 개수는 기호 반복 (색 안 씀)
const HMARK = { ERR: '@', WARN: '#', INFO: '%', DBG: '&' };
const HCLS = { ERR: 'e', WARN: 'w', INFO: 'i', DBG: 'd' };

// 기호만. 종류와 기호는 항상 짝이 고정이다 (ERR #, WARN =, INFO :, DBG .)
function cardHTML(c) {
  if (!c) return '<span class="dim">-</span>';
  return `<span class="ty">${c.ty}</span> <span class="blk ${HCLS[c.ty]}">`
    + `${esc(HMARK[c.ty].repeat(c.n))}</span>`;
}

function halliHTML() {
  // 카드 칸은 전원 같은 크기로 한 줄에, 벨은 아래 전용 구역에 (카드를 가리지 않게)
  const pane = (p, i) => `<div class="pane${p.id === S.turn ? ' on' : ''}`
    + `${p.id === S.you ? ' mine' : ''}${!p.alive ? ' out' : ''}" data-s="${i}">`
    + `<span class="cap">${esc(p.name.slice(0, 8))}${p.id === S.you ? '*' : ''}</span>`
    + `<div class="card">${cardHTML(p.top)}</div>`
    + `<div class="foot"><span class="deck dim">${p.down + p.up}${!p.alive ? ' exit' : ''}</span>`
    + (p.id === S.you && p.alive
      ? `<span class="flip${p.id === S.turn && !S.freeze ? '' : ' off'}">&gt; flip</span>` : '')
    + '</div></div>';

  const panes = S.players.map(pane).join('');
  const b = S.bell || { x: 0.5, y: 0.5 };
  const lock = S.locked > 0;
  const ack = `<div id="ack" class="${lock ? 'lock' : ''}${S.ring ? (S.ring.ok ? ' hit' : ' miss') : ''}"`
    + ` style="left:${(b.x * 100).toFixed(1)}%; top:${(b.y * 100).toFixed(1)}%">`
    + `[ ${lock ? Math.ceil(S.locked / 1000) + 's' : 'ACK'} ]</div>`
    // 누가 눌렀는지 벨 바로 밑에, 그 사람 커서 색으로
    + (S.ring ? `<div id="ringby" class="${S.ring.ok ? 'hit' : 'miss'}" style="left:${(b.x * 100).toFixed(1)}%;`
      + ` top:${(b.y * 100).toFixed(1)}%; color:${HUE[S.ring.hue]}">`
      + `${esc(S.ring.by)} ${S.ring.ok ? 'got it' : 'missed'}</div>` : '')
    + (S.freeze ? `<div id="hold">collecting... ${(S.freeze / 1000).toFixed(1)}s</div>` : '');
  return `<div id="grid"><div class="panes n${S.players.length}">${panes}</div>`
    + `<div id="zone"><span class="cap">trigger</span>${ack}</div></div>`;
}

/* 커서: 내 것은 20Hz 로 올리고, 받은 건 판 위에 그린다 */
let curSent = 0;
function sendCur(e) {
  if (!S || S.game !== 'halli' || !S.started || S.winner || !S.you) return;
  const g = $('#zone') || $('#grid');
  if (!g || Date.now() - curSent < 50) return;
  curSent = Date.now();
  const r = g.getBoundingClientRect();
  send({ type: 'cur', x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
}
addEventListener('mousemove', sendCur);

function drawCursors(list) {
  const g = $('#zone') || $('#grid');
  if (!g || !S) return;
  const r = g.getBoundingClientRect();
  for (const [i, x, y] of list) {
    const p = S.players[i];
    if (!p) continue;
    let el = document.querySelector(`.cur[data-c="${i}"]`);
    if (!el) {
      el = document.createElement('div');
      el.className = 'cur' + (p.id === S.you ? ' me' : '');
      el.dataset.c = i;
      el.innerHTML = `<b>✚</b> ${esc(p.name)}@tty<i></i>`;
      g.append(el);
    }
    el.style.color = HUE[p.hue || 0];          // 색은 매번 (바꿀 수 있으니)
    el.style.left = (x * r.width).toFixed(0) + 'px';
    el.style.top = (y * r.height).toFixed(0) + 'px';
    el.querySelector('i').textContent = ` x:${Math.round(x * r.width)} y:${Math.round(y * r.height)}`;
  }
}

/* ACK 를 누르면: 맞으면 흔들림 + 조각, 틀리면 빨강 두 번 */
let lastLog = 0;
function halliFx() {
  if (!S || S.game !== 'halli') return;
  const n = S.log.length;
  if (n === lastLog) return;
  lastLog = n;
  const last = S.log[n - 1] || '';
  const ack = $('#ack');
  if (/SUCCESS/.test(last)) {
    document.body.classList.add('shake');
    setTimeout(() => document.body.classList.remove('shake'), 320);
    if (ack) { const r = ack.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2); }
  }
  if (/bad trigger/.test(last) && ack) {
    ack.classList.add('blink');
    setTimeout(() => ack.classList.remove('blink'), 1000);
  }
}
