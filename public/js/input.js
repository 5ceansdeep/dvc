// 점수판 칸에 올리면 필요한 모양이 뜬다 (클릭해도 같이 뜸)
$('#table').addEventListener('mouseover', (e) => {
  const cell = e.target.closest('#sheet [data-c]');
  showTip(cell, cell && (cell.dataset.c || cell.textContent.trim().split(' ')[0]));
});
$('#table').addEventListener('mouseleave', () => showTip(null));

// 머리줄의 [ start ] / [ ready ] 버튼
$('#head').addEventListener('click', (e) => {
  const b = e.target.closest('.btn');
  if (b) send({ type: b.dataset.cmd });
});

$('#table').addEventListener('click', (e) => {
  if (e.target.closest('.flip')) return send({ type: 'flip' });
  if (e.target.closest('#ack')) return send({ type: 'ring' });
  const die = e.target.closest('.tile.die');
  if (die) return send({ type: 'hold', i: [+die.dataset.d] });
  const cell = e.target.closest('#sheet [data-c]');
  if (cell) showTip(cell, cell.dataset.c || cell.textContent.trim().split(' ')[0]);
  const gap = e.target.closest('.gap');
  if (gap) return send({ type: 'place', i: +gap.dataset.g });
  // 요트: 빈 칸을 눌러 고르고 Enter 로 확정 (같은 칸 다시 누르면 해제)
  const slot = e.target.closest('.slot');
  if (slot) {
    pick = pick === slot.dataset.c ? null : slot.dataset.c;
    send({ type: 'aim', cat: pick });
    return render();
  }
  const t = e.target.closest('.tile[data-p]');
  if (!t) return;
  if (S.slots) { say('! slot your new frame first (+)'); return render(); }
  sel = { p: +t.dataset.p, i: +t.dataset.i };
  buf = '';
  send({ type: 'aim', p: sel.p, i: sel.i, v: '' });
  render();
});

function commit() {
  if (!sel || buf === '') { say('! value required'); return render(); }
  send({ type: 'guess', p: sel.p, i: sel.i, n: buf === 'j' ? 'j' : +buf });
  sel = null; buf = '';
}

/* 방 주소를 클립보드로. http(비보안)에선 clipboard API가 막혀서 execCommand로 폴백 */
function copyUrl(app) {
  if (!S) return;
  // app: 설치한 사람이 누르면 탭이 아니라 설치된 창으로 열리는 링크
  const url = app ? 'web+dvc://' + S.room : location.origin + '/?r=' + S.room;
  const done = () => { say('copied: ' + url, 8000); render(); };
  const fallback = () => {
    const t = document.createElement('textarea');
    t.value = url;
    t.style.cssText = 'position:fixed;opacity:0';
    document.body.append(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    t.remove();
    $('#cmd').focus();
    if (ok) done();
    else { say(url, 15000); render(); }
  };
  if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, fallback);
  else fallback();
}

/* ---------- 설치 (주소창 없는 창으로) ---------- */
let installer = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installer = e;
  render();   // 안내는 head 에 상주시킨다 (notice 는 다음 상태에 덮여서 사라짐)
});
function detach() {
  if (installer) { installer.prompt(); installer = null; return; }
  // 설치가 안 되는 환경이면 팝업 창으로 (탭/북마크바 없음)
  open(location.href, 'dvc', 'popup=1,width=340,height=300');
}

/* ---------- 입력 ---------- */
const HELP = `cd <TASK> | copy | ready | start | stop | rename <id> | timeout <s> | mode | install | ?
install = detach into its own window (no tabs, no address bar)
mode code / yacht / halli = pick the target (root only, before start)
 bot 2 / bot 2 hard / bot off = server-side bots (root, before start)
       levels: easy (default) normal hard
 color 1-7 = your cursor color (red orange yellow green blue indigo violet)
 halli: CLICK '> flip' to push a log, then CLICK [ ACK ] when one kind totals 5
        both are mouse-only on purpose: the cursor has to travel
        wrong [ ACK ] = 1 log to everyone else + 2s lockout. the button moves every push
yacht: roll = reroll, h 1 3 = keep #1 #3 (or click them), s 4k = write slot
slots 1..6 ch 4k fh ss ls yc,  yellow = points if you write it now
timeout 30 = 30s per lock (root only, before start), default off
cd ABCD = join that task, cd (alone) = new task, exit = leave this task
copy app = link that opens straight in the installed window (after 'install')
all nodes 'ready', then root runs 'start'
click a frame, type the value, Enter.  asc order, dark before light on tie.
blank frames (**) have no value: call them with j.  you place yours anywhere.
ok -> keep resolving or 'stop'.  FAILED -> buffer flushed, lock passes.
anything else you type is sent as a message.  w <n> <msg> = private.
alias k <text> then !k = send it in one keystroke.  Esc = hide
drag one of your lines onto a node to throw it at them`;

addEventListener('keydown', (e) => {
  // 아래 입력줄에 뭔가 치고 있으면 그건 채팅/명령이다. 게임 키로 가로채지 않는다
  if (document.activeElement === $('#cmd') && $('#cmd').value !== '' && e.key !== 'Escape') return;
  if (sel) { // 말풍선 활성 중엔 키패드 입력
    // 치는 걸 그대로 중계 (지웠다 다시 쓰는 것도 남들에게 보인다)
    const relay = () => { $('#bubval').textContent = buf; send({ type: 'aim', p: sel.p, i: sel.i, v: buf }); };
    if (/^[0-9]$/.test(e.key)) {
      const next = (buf + e.key).slice(-2);
      buf = (buf !== 'j' && +next >= 0 && +next <= 11) ? String(+next) : e.key;
      relay(); e.preventDefault(); return;
    }
    if (e.key === 'j' || e.key === 'J') {   // 조커를 부를 때
      buf = 'j'; relay(); e.preventDefault(); return;
    }
    if (e.key === 'Backspace') { buf = ''; relay(); e.preventDefault(); return; }
    if (e.key === 'Enter') { commit(); render(); e.preventDefault(); return; }
    if (e.key === 'Escape') { sel = null; buf = ''; send({ type: 'aim', p: null }); render(); e.preventDefault(); return; }
  }
  // 받은 장 꽂기: 입력줄이 비어 있으면 어디에 포커스가 있든 엔터로 꽂힌다
  if (e.key === 'Enter' && !sel && !pick && S && S.slots && !$('#cmd').value.trim()) {
    send({ type: 'place', i: S.slots[0] });
    e.preventDefault(); return;
  }
  if (pick) {   // 요트: 고른 칸 확정 / 취소
    if (e.key === 'Enter') { send({ type: 'score', cat: pick }); pick = null; e.preventDefault(); return render(); }
    if (e.key === 'Escape') { pick = null; send({ type: 'aim', cat: null }); e.preventDefault(); return render(); }
  }
  // 할리갈리 벨은 반드시 [ ACK ] 를 마우스로 눌러야 한다 (키로 되면 에임 싸움이 사라진다)
  if (e.key === 'Escape') document.body.classList.toggle('panic');
});

// 지금 치는 게 명령인지 대화인지 바로 보이게 (명령=초록, 대화=흰색)
const CMDS = ['?', 'help', 'cd', 'join', 'new', 'copy', 'cp', 'install', 'detach', 'alias', 'unalias', 'color', 'bot', 'exit', 'leave', 'quit', 'fit',
  'w', 'pm', 'mode', 'roll', 'rr', 'hold', 'h', 's', 'score', 'ready', 'r', 'start',
  'timeout', 'limit', 'stop', 'x', 'name', 'rename', 'g', 'guess'];
$('#cmd').addEventListener('input', (e) => {
  const v = e.target.value.trim();
  const isCmd = !v || v[0] === '!' || CMDS.includes(v.split(/\s+/)[0].toLowerCase());
  e.target.style.color = isCmd ? 'var(--acc)' : 'var(--fg)';
});

$('#cmd').addEventListener('keydown', (e) => {
  // 칸을 찍어둔 상태여도, 입력줄에 친 게 있으면 그건 채팅/명령이다
  if (e.key !== 'Enter') return;
  const raw = e.target.value.trim(); e.target.value = ''; e.target.style.color = 'var(--acc)';
  // 여기서 처리했으면 게임 키 처리까지 가지 않게 (입력줄을 비운 뒤라 전역 쪽에서 빈 줄로 보인다)
  if (raw) e.stopPropagation();
  // 빈 줄 엔터로 꽂는 건 전역 키 처리에서 이미 한다
  if (!raw) return;
  // !키 = 저장해둔 문장을 바로 발사 (치는 게 안 보임)
  if (raw[0] === '!') {
    const t = alias[raw.slice(1).toLowerCase()];
    if (!t) { say('! no such alias: ' + raw.slice(1)); return render(); }
    return send({ type: 'chat', text: t });
  }
  const [c, ...a] = raw.split(/\s+/);
  const k = c.toLowerCase();
  if (k === '?' || k === 'help') { say(HELP, 20000); return render(); }
  if ((k === 'cd' || k === 'join') && a.length) { location.href = '?r=' + a[0].toUpperCase() + (APP ? '#app' : ''); return; }
  // 방 나가기 = 빈 새 방으로 (진행 중이던 판에선 자리가 비고 남은 사람끼리 계속한다)
  if (k === 'exit' || k === 'leave' || k === 'quit') {
    send({ type: 'leave' });                       // 자리를 비우고 나간다
    setTimeout(() => { location.href = '/?new=1' + (APP ? '#app' : ''); }, 120);
    return;
  }
  if (k === 'cd' || k === 'new') { location.href = '/?new=1' + (APP ? '#app' : ''); return; }
  if (k === 'copy' || k === 'cp') return copyUrl(/^app$/i.test(a[0] || ''));
  if (k === 'install' || k === 'detach') return detach();
  // 창이 커졌을 때 다시 cmd 창 크기로
  if (k === 'fit') { if (window.refit) refit(); else { try { resizeTo(340, 300); } catch {} } return; }
  // 단축키: 이 브라우저에만 저장, 남에게 안 보임
  if (k === 'alias') {
    if (a.length >= 2) alias[a[0].toLowerCase()] = a.slice(1).join(' ');
    localStorage.setItem('dvc:alias', JSON.stringify(alias));
    const list = Object.entries(alias).map(([x, t]) => `  !${x}  ${t}`);
    say(list.length ? 'local aliases (this machine only)\n' + list.join('\n')
      : 'alias <key> <text>   then send it with !<key>', 15000);
    return render();
  }
  if (k === 'unalias' && a.length) {
    delete alias[a[0].toLowerCase()];
    localStorage.setItem('dvc:alias', JSON.stringify(alias));
    say('removed !' + a[0]);
    return render();
  }
  if ((k === 'w' || k === 'pm') && a.length >= 2) {
    return send({ type: 'chat', to: +a[0] - 1, text: a.slice(1).join(' ') });
  }
  if (k === 'mode' && a.length) return send({ type: 'mode', game: a[0].toLowerCase() });
  if (k === 'bot') {
    const lvs = ['easy', 'normal', 'hard'];
    const lv = a.find((x) => lvs.includes(x.toLowerCase()));
    const n = a.find((x) => /^(off|\d+)$/i.test(x));
    return send({ type: 'bot', n: n === undefined ? (lv ? 0 : 1) : n, lv });
  }
  if (k === 'color' && a.length) return send({ type: 'color', c: a[0] });
  if (k === 'color') { say('color 1-7  ' + HUENAME.map((n, j) => (j + 1) + ':' + n).join('  '), 12000); return render(); }
  if (k === 'roll' || k === 'rr') return send({ type: 'roll' });
  if (k === 'hold' || k === 'h') return send({ type: 'hold', i: a.map((x) => +x - 1) });
  if ((k === 's' || k === 'score') && a.length) return send({ type: 'score', cat: a[0] });
  if (k === 'ready' || k === 'r') return send({ type: 'ready' });
  if (k === 'start') return send({ type: 'start' });
  if ((k === 'timeout' || k === 'limit') && a.length) {
    return send({ type: 'limit', sec: /^(off|no|0)$/i.test(a[0]) ? 0 : +a[0] });
  }
  if (k === 'stop' || k === 'x') return send({ type: 'stop' });
  if ((k === 'name' || k === 'rename') && a.length) {
    localStorage.setItem('dvc:name', a.join(' '));
    return send({ type: 'name', name: a.join(' ') });
  }
  if ((k === 'g' || k === 'guess') && a.length >= 3) {
    return send({ type: 'guess', p: +a[0] - 1, i: +a[1] - 1, n: +a[2] });
  }
  send({ type: 'chat', text: raw });
});

