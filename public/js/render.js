function render() {
  if (!S) { $('#head').textContent = 'connecting...'; return; }
  const halli = S.game === 'halli' && S.started && !S.winner;
  sizeFor(halli ? 'halli' : 'code');            // 모드에 맞춰 창 크기
  document.body.classList.toggle('halli', halli);
  const myTurn = S.you && S.turn === S.you;
  $('#head').innerHTML = [
    `task <span class="cyan">${S.room}</span>`
      + (S.started && !S.winner ? '' : `  src ${esc(location.host)}/?r=${S.room}`),
    !lobby() ? (S.game === 'halli' ? `logs ${S.players.reduce((a, p) => a + p.down + p.up, 0)}`
      : S.game === 'yacht' ? `retry ${3 - S.rolls} left` : `queue ${S.deck}`)
      + `<span id="clock" class="yel">${clockText()}</span>`
      + (S.you ? '' : '   <span class="dim">watching</span>')   // 관전 중
      : (() => {
        const g = S.players.filter((p) => p.id !== S.host);
        const tail = `  target ${S.game}` + (S.limit ? `  timeout ${S.limit}s` : '  timeout off');
        if (!g.length) return `1 node attached - 'copy' to clipboard (2-5)` + tail;
        const r = g.filter((p) => p.ready).length;
        const me = S.players.find((p) => p.id === S.you);
        if (!me) return `nodes ready ${r}/${g.length}  read only` + tail;
        // 누르면 되는 버튼 (방장은 시작/재시작, 나머지는 준비)
        const btn = S.you === S.host
          ? `<span class="btn" data-cmd="start">[ ${S.winner ? 'restart' : 'start'} ]</span>`
          : `<span class="btn${me && me.ready ? ' on' : ''}" data-cmd="ready">[ ${me && me.ready ? 'ok' : 'ready'} ]</span>`;
        return `nodes ready ${r}/${g.length}  ${btn}` + tail;
      })(),
    !lobby() && myTurn && S.slots
      ? `<span class="acc">new frame${S.drawn && S.drawn.joker ? ' (blank - anywhere)' : ''} - slot it (+)</span>` : '',
    // 맞힌 뒤: 계속할지 끊을지 (원래 룰대로 둘 다 가능)
    !lobby() && myTurn && S.phase === 'chain'
      ? `<span class="acc">resolved - keep going or run 'stop'</span>` : '',
    S.winner ? `<span class="acc">BUILD SUCCESSFUL -- ${esc(S.winner)} (start to rerun)</span>` : '',
    notice ? `<span class="red">${esc(notice)}</span>` : '',
  ].filter(Boolean).join('\n');

  const me = S.players.find((p) => p.id === S.you);
  const others = S.players.map((p, i) => [p, i]).filter(([p]) => p.id !== S.you);
  // 꽂기 전엔 손에 없으니, 받은 장을 가운데에 보여준다 (나만 보임)
  const got = S.slots && S.drawn
    ? `<div class="tile ${S.drawn.color === 'W' ? 'w' : 'b'} fresh">`
      + `${S.drawn.joker ? '**' : String(S.drawn.n).padStart(2, '0')}</div>` : '';
  const deck = lobby() ? '<div class="seat s-deck"></div>' : `<div class="seat s-deck deckbox">`
    + `<div class="dim">QUEUE ${S.deck}</div>${got}`
    + `</div>`;

  $('#table').innerHTML = S.game === 'halli' && !lobby() ? halliHTML()
    : S.game === 'yacht' && !lobby() ? yachtHTML()
    : others.map(([p, i], k) => seatHTML(p, i, SLOTS[k] || 's-top')).join('')
      + deck + (me ? seatHTML(me, S.players.indexOf(me), 's-me') : '');

  // 대기 중엔 누적 로그 대신 노드별 상태 한 줄씩 (connected -> ok 로 바뀜)
  // 대기 중엔 노드 상태 + 최근 대화, 진행 중엔 로그/대화 한 줄기
  $('#log').innerHTML = S.started
    ? feed.filter((e) => e.k === 'log').slice(-5).map(feedLine).join('\n')
    : esc(S.players.map((p) => `${p.name} ${p.id === S.host ? 'root' : p.ready ? 'ok' : 'connected'}`).join('\n'));
  // 대화는 아래 칸에만 (로그와 섞이지 않게). 창이 크면 그만큼 더 보인다
  const says = feed.filter((e) => e.k === 'chat').slice(-14);
  $('#say').innerHTML = says.map(feedLine).join('\n');
  $('#say').style.display = says.length ? '' : 'none';
  // 마지막 줄이 잘리지 않게 항상 바닥으로 (스크롤바는 숨김)
  $('#stream').scrollTop = $('#stream').scrollHeight;
  $('#con').scrollTop = $('#con').scrollHeight;   // 판이 길어도 대화가 화면 밖으로 안 밀리게
  // 설치해서 띄우기 전까지 입력창에 회색 안내 (standalone 이면 사라짐)
  $('#cmd').placeholder = APP ? '' : "run 'install' to detach";
  $('#ps1').textContent = 'C:\\dev\\build>';
  $('#ps1').className = myTurn ? 'acc' : '';
  if (sel) placeBubble(); else hideBubble();
  drawLink();
  drawShot();
  showTip(null);   // 판이 다시 그려지면 설명 풍선은 닫는다
  spinDice();
  markFresh();
  halliFx();
}

// 남은 시간 (서버 상태 받은 시각 기준)
function clockText() {
  if (!S || S.left == null) return '';
  return '   ' + Math.max(0, Math.ceil((S.left - (Date.now() - gotAt)) / 1000));
}
// 할리갈리 멈춤 카운트다운 (상태를 더 안 받아도 줄어들어야 한다)
setInterval(() => { if (S && S.freeze > 0) { S.freeze = Math.max(0, S.freeze - 200); render(); } }, 200);

setInterval(() => {
  const e = $('#clock');
  if (!e) return;
  e.textContent = clockText();
  e.className = +e.textContent <= 3 ? 'red' : 'yel';   // 3 2 1 은 빨강
}, 250);

/* ---------- 조준선 (누가 어느 칸을 보고 있는지 실시간) ---------- */
// 방금 누가 어느 칸에 뭐라고 불렀는지 그 칸 위에 띄운다 (다음 차례까지 남음)
let lastShot = 0, blinkUntil = 0;
function drawShot() {
  const b = $('#shotbox');
  const a = S && S.aim, s = S && S.shot;
  // 치고 있는 중이면 그 값을 실시간으로, 아니면 방금 부른 값을
  const who = a && (S.players.find((p) => p.id === a.by) || {}).name;
  const cur = a ? { p: a.p, i: a.i, by: who || '?', n: a.v || '', live: true } : s;
  const to = cur && document.querySelector(`[data-k="${cur.p}-${cur.i}"]`);
  if (!to) { b.style.display = 'none'; return; }
  const r = to.getBoundingClientRect();
  b.className = cur.live ? 'live' : cur.ok ? 'ok' : 'miss';
  // 값만 띄운다 (누가 부르는지는 조준선이 알려준다. 긴 별명이 판을 가린다)
  b.textContent = cur.n === '' ? ' ' : String(cur.n);
  b.style.display = 'block';
  b.style.left = r.left + r.width / 2 + 'px';
  b.style.top = r.top + 'px';
  // 틀렸으면 그 칸을 빨갛게 두 번 깜빡 (중간에 다시 그려져도 유지되게 시간으로 관리)
  if (s && s.seq !== lastShot) {
    lastShot = s.seq;
    blinkUntil = s.ok ? 0 : Date.now() + 1200;
    if (!s.ok) setTimeout(drawShot, 1250);
  }
  if (!cur.live && Date.now() < blinkUntil) { b.classList.add('blink'); to.classList.add('blink'); }
}

function drawLink() {
  const sv = $('#link');
  const a = S && S.aim;
  const from = a && document.querySelector(`.seat[data-s="${S.players.findIndex((x) => x.id === a.by)}"] h4`);
  const to = a && document.querySelector(`[data-k="${a.p}-${a.i}"]`);
  if (!from || !to) { sv.innerHTML = ''; return; }
  const c = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const [x1, y1] = c(from), [x2, y2] = c(to);
  sv.innerHTML = `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/><circle cx="${x2}" cy="${y2}" r="3" fill="none" stroke="var(--acc)"/>`;
}

/* ---------- 말풍선 + 키패드 ---------- */
const bub = $('#bub');

function aimEl() { return sel ? document.querySelector(`[data-p="${sel.p}"][data-i="${sel.i}"]`) : null; }

function placeBubble() {
  const el = aimEl();
  if (!el) return hideBubble();
  const r = el.getBoundingClientRect();
  bub.style.display = 'block';
  bub.classList.add('pin');
  const half = bub.offsetWidth / 2 + 4;
  bub.style.left = Math.min(Math.max(r.left + r.width / 2, half), innerWidth - half) + 'px';
  // 위 공간이 모자라면 타일 아래로 뒤집어 붙임
  const below = r.top - 6 < bub.offsetHeight;
  bub.classList.toggle('below', below);
  bub.style.top = (below ? r.bottom + 6 : r.top - 6) + 'px';
  $('#bubval').textContent = buf;
}
function hideBubble() { bub.style.display = 'none'; bub.classList.remove('pin'); }

