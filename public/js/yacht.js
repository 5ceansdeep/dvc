/* ---------- 요트 다이스 ---------- */
// 방금 적힌 칸을 2초 초록으로 (누가 뭘 먹었는지 바로 보이게)
let seenSheet = {}, freshCell = null;
function markFresh() {
  if (!S || S.game !== 'yacht') { seenSheet = {}; freshCell = null; return; }
  for (const p of S.players) {
    const was = seenSheet[p.id] || {};
    for (const c of CATS) {
      if (p.sheet[c] !== undefined && was[c] === undefined && Object.keys(was).length) {
        freshCell = { id: p.id, c, until: Date.now() + 2000 };
        setTimeout(render, 2100);
      }
    }
    seenSheet[p.id] = { ...p.sheet };
  }
}
const CATS = ['1', '2', '3', '4', '5', '6', 'ch', '4k', 'fh', 'ss', 'ls', 'yc'];
function yachtHTML() {
  const me = S.players.find((p) => p.id === S.you);
  const myTurn = S.you && S.turn === S.you;
  // 지금 차례인 사람의 점수판을 보여준다 (요트는 전부 공개 정보)
  const who = S.players.find((p) => p.id === S.turn) || me;
  const mySheet = who.id === (me && me.id);
  const names = S.players.map((p, i) => `<span data-s="${i}" class="`
    + `${p.id === S.turn ? 'turn' : p.id === S.you ? '' : 'dim'}">`
    + `[${i + 1}] ${esc(p.name)} ${p.total}</span>`).join('  ');
  const dice = S.dice.map((d, i) => `<div class="dcell"><div class="tile die${S.held[i] ? ' held' : ''}" data-d="${i}">${d}</div>`
    + `<div class="lk">${S.held[i] ? 'LOCK' : ''}</div></div>`).join('');
  // 주사위 줄에는 "커지는 방향" 화살표가 의미 없다
  const aimCat = S.aim && S.aim.cat;
  const cells = CATS.map((c) => {
    const v = who && who.sheet[c];
    // 내가 이미 채운 칸이어도, 남이 거길 노리면 표시는 보여야 한다
    const hot = freshCell && freshCell.id === who.id && freshCell.c === c && Date.now() < freshCell.until;
    if (v !== undefined) return `<b class="dim${aimCat === c ? ' aiming' : ''}${hot ? ' hot' : ''}">${c} ${v}</b>`;
    // 남의 차례엔 그 사람 빈 칸만 보여준다 (노리는 칸은 초록)
    if (!mySheet) return `<b class="dim${aimCat === c ? ' aiming' : ''}">${c} <span class="dim">-</span></b>`;
    const pv = S.preview ? S.preview[c] : null;
    const cls = ['slot', myTurn ? '' : 'dim', aimCat === c ? 'aiming' : ''].filter(Boolean).join(' ');
    return `<b class="${cls}" data-c="${c}">${c} <span class="${pv ? 'yel' : 'dim'}">${pv == null ? '-' : pv > 0 ? '+' + pv : '0'}</span></b>`;
  }).join('');
  return `<div class="seat s-me"><h4>${names}</h4>`
    + `<div class="row dice">${dice}</div>`
    + `<div class="dim" style="text-align:center">${mySheet ? 'your slots' : esc(who.name) + ' slots'}</div>`
    + `<div id="sheet">${cells}</div>`
    + (myTurn ? `<div class="dim" style="text-align:center">${pick
      ? `write <span class="acc">${pick}</span>? Enter to commit, Esc to cancel`
      : 'click a slot, or roll again'}</div>` : '')
    + `</div>`;
}

/* 칸에 올리면 필요한 주사위 모양을 작게 보여준다 */
const SHAPE = {
  1: [['1', '1', '1', '.', '.'], '1 의 개수 x 1'],
  2: [['2', '2', '2', '.', '.'], '2 의 개수 x 2'],
  3: [['3', '3', '3', '.', '.'], '3 의 개수 x 3'],
  4: [['4', '4', '4', '.', '.'], '4 의 개수 x 4'],
  5: [['5', '5', '5', '.', '.'], '5 의 개수 x 5'],
  6: [['6', '6', '6', '.', '.'], '6 의 개수 x 6'],
  ch: [['.', '.', '.', '.', '.'], '아무거나, 전부 합'],
  '4k': [['4', '4', '4', '4', '.'], '같은 눈 4개, 전부 합'],
  fh: [['3', '3', '3', '5', '5'], '3개 + 2개, 전부 합'],
  ss: [['2', '3', '4', '5', '.'], '연속 4개 = 15'],
  ls: [['2', '3', '4', '5', '6'], '연속 5개 = 30'],
  yc: [['6', '6', '6', '6', '6'], '5개 같음 = 50'],
};
function showTip(el, cat) {
  const t = $('#tip');
  const sh = SHAPE[cat];
  if (!el || !sh) { t.style.display = 'none'; return; }
  t.innerHTML = sh[0].map((d) => `<span class="pip${d === '.' ? ' any' : ''}">${d}</span>`).join('')
    + `<span class="cap">${sh[1]}</span>`;
  const r = el.getBoundingClientRect();
  t.style.display = 'block';
  const half = t.offsetWidth / 2 + 4;
  t.style.left = Math.min(Math.max(r.left + r.width / 2, half), innerWidth - half) + 'px';
  t.style.top = r.top - 2 + 'px';
}

/* 주사위 굴러가는 모션: 상태가 바뀌면 안 잡은 주사위만 잠깐 돌린다 */
let spinKey = '';
function spinDice() {
  if (!S || S.game !== 'yacht' || lobby()) { spinKey = ''; return; }
  const key = S.turn + ':' + S.rolls;
  if (key === spinKey) return;
  spinKey = key;
  const els = [...document.querySelectorAll('.tile.die')].filter((e) => !S.held[+e.dataset.d]);
  if (!els.length) return;
  for (const e of els) e.classList.add('spin');
  let n = 0;
  const iv = setInterval(() => {
    for (const e of els) e.textContent = 1 + Math.floor(Math.random() * 6);
    if (++n < 8) return;
    clearInterval(iv);
    for (const e of els) { e.textContent = S.dice[+e.dataset.d]; e.classList.remove('spin'); }
  }, 55);
}
