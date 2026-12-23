/* ---------- 집어던지기: 내 말 한 줄 -> 상대 이름 ---------- */
let dragText = '';
$('#say').addEventListener('dragstart', (e) => {
  const t = e.target.closest('.throwable');
  if (!t) return;
  dragText = t.dataset.t;
  e.dataTransfer.setData('text/plain', dragText);
  // 끌려오는 그림은 말 내용만 (시각·태그까지 끌려오면 너무 길다)
  const g = document.createElement('div');
  g.className = 'fly drag';
  g.textContent = stone(dragText);
  document.body.append(g);
  e.dataTransfer.setDragImage(g, g.offsetWidth / 2, g.offsetHeight / 2);
  setTimeout(() => g.remove(), 0);
});
const unmark = () => document.querySelectorAll('.drop').forEach((n) => n.classList.remove('drop'));
// 히트박스 = 이름표 + 그 사람 칸 묶음 전체
$('#table').addEventListener('dragover', (e) => {
  const seat = e.target.closest('[data-s]');
  if (!seat || !dragText || S.players[+seat.dataset.s].id === S.you) return;
  e.preventDefault();
  if (!seat.classList.contains('drop')) { unmark(); seat.classList.add('drop'); }
});
$('#table').addEventListener('dragleave', (e) => { if (!e.relatedTarget || !$('#table').contains(e.relatedTarget)) unmark(); });
addEventListener('dragend', () => { unmark(); dragText = ''; });
$('#table').addEventListener('drop', (e) => {
  const seat = e.target.closest('[data-s]');
  const text = e.dataTransfer.getData('text/plain') || dragText;
  unmark();
  if (!seat || !text) return;
  e.preventDefault();
  const to = +seat.dataset.s;
  if (S.players[to] && S.players[to].id !== S.you) send({ type: 'throw', to, text });
});

// 돌멩이처럼 깎은 모양
const stone = (t) => '˗ˏˋ ' + t.slice(0, 20) + ' ˎˊ˗';
const seatEl = (i) => {
  const n = document.querySelector(`[data-s="${i}"]`);
  return n && (n.querySelector('h4') || n);
};
function burst(x, y) {
  for (let i = 0; i < 14; i++) {
    const p = document.createElement('i');
    p.className = 'px';
    p.style.left = x + 'px';
    p.style.top = y + 'px';
    const ang = Math.random() * Math.PI * 2, dist = 12 + Math.random() * 26;
    p.style.setProperty('--dx', Math.cos(ang) * dist + 'px');
    p.style.setProperty('--dy', Math.sin(ang) * dist + 20 + 'px'); // 끝엔 아래로 떨어지게
    document.body.append(p);
    setTimeout(() => p.remove(), 700);
  }
}
function fly(from, to, text) {
  const a = seatEl(from), b = seatEl(to);
  if (!a || !b) return;
  const r1 = a.getBoundingClientRect(), r2 = b.getBoundingClientRect();
  const x1 = r1.left + r1.width / 2, x2 = r2.left + r2.width / 2;
  const d = document.createElement('div');
  d.className = 'fly';
  d.textContent = stone(text);
  d.style.left = x1 + 'px';
  d.style.top = r1.top + 'px';
  document.body.append(d);
  // 던질 때마다 떨어지는 자리를 조금씩 비껴서 (여러 개 겹쳐도 다 읽히게)
  const jx = (Math.random() * 2 - 1) * 26, jy = (Math.random() * 2 - 1) * 16;
  const deg = (Math.random() * 2 - 1) * 20;
  requestAnimationFrame(() => {
    d.style.transform = `translate(calc(-50% + ${x2 - x1 + jx}px), ${r2.top - r1.top + jy}px) rotate(${deg.toFixed(1)}deg)`;
  });
  setTimeout(() => {
    burst(x2 + jx, r2.top + r2.height / 2 + jy);
    document.body.classList.add('shake');
    setTimeout(() => document.body.classList.remove('shake'), 320);
    d.classList.add('land');            // 떨어진 자리에 2초쯤 남았다가 사라짐
    setTimeout(() => d.remove(), 900);
  }, 600);
}

addEventListener('resize', () => { sel && placeBubble(); drawLink(); drawShot(); });
$('#con').addEventListener('scroll', () => sel && placeBubble());
$('#cmd').focus();
