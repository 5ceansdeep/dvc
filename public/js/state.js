const $ = (s) => document.querySelector(s);
const APP = location.hash === '#app' || matchMedia('(display-mode: standalone)').matches;

// 게임마다 창 크기가 다르다 (요트는 점수표, 할리갈리는 커서 움직일 공간이 필요)
// 다빈치·요트는 한 줌 cmd 창 그대로, 할리갈리만 커서 움직일 공간이 필요해서 크게
const SIZES = { code: [340, 300], yacht: [340, 300], halli: [560, 440] };
let W = 340, H = 300, tries = 0;
// 크기를 딱 못 맞추는 환경(배율 등)에서 resize -> fit -> resize 로 무한 루프가 돌면
// 렌더러가 죽는다. 오차를 허용하고 시도 횟수도 막는다
function fit() {
  if (!APP || tries > 8) return;
  if (Math.abs(outerWidth - W) < 12 && Math.abs(outerHeight - H) < 12) return;
  tries++;
  try { resizeTo(W, H); } catch { /* 브라우저가 막으면 CSS 고정 크기로만 유지 */ }
}
// 모드가 바뀌면 창도 따라 바뀐다
function sizeFor(game) {
  const [w, h] = SIZES[game] || SIZES.code;
  if (w === W && h === H) return;
  [W, H] = [w, h];
  tries = 0;
  document.documentElement.style.setProperty('--win-w', w + 'px');
  document.documentElement.style.setProperty('--win-h', h - 4 + 'px');
  fit();
  for (const ms of [60, 250, 700]) setTimeout(fit, ms);
}
window.refit = () => { tries = 0; fit(); };
if (APP) {
  document.body.classList.add('app');
  // 설치해서 띄운 창은 크롬이 저장해둔 크기로 열린다. 열리고 나서도 몇 번 더 줄인다
  fit();
  addEventListener('load', fit);
  addEventListener('resize', fit);
  for (const ms of [50, 200, 600, 1500]) setTimeout(fit, ms);
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// web+dvc://TEAM 로 열면 ?r=web+dvc://TEAM 로 들어온다
let roomCode = (new URLSearchParams(location.search).get('r') || '')
  .replace(/^web\+dvc:\/*/i, '').toUpperCase();
// 주소 없이 열면(설치된 아이콘) 마지막에 있던 방으로. 새 방은 'cd' 로
if (!roomCode && !/[?&]new=/.test(location.search)) roomCode = localStorage.getItem('dvc:last') || '';
// 토큰은 탭 단위(sessionStorage): 새로고침 = 같은 자리 복귀, 새 창 = 새 플레이어
let token = roomCode ? sessionStorage.getItem('dvc:' + roomCode) : null;
let S = null, notice = '', sel = null, buf = '', gotAt = 0;
let noticeUntil = 0;   // 알림은 잠깐 남겨둔다 (상태가 갱신돼도 안 지워지게)
function say(msg, ms = 4000) { notice = msg; noticeUntil = Date.now() + ms; }
let pick = null;   // 요트: 지금 노리는 칸
let feed = [], prevLog = [];   // 로그 + 채팅을 한 줄기로
// 단축키는 이 브라우저에만 저장 (로그인 없음)
let alias = {};
try { alias = JSON.parse(localStorage.getItem('dvc:alias') || '{}'); } catch { alias = {}; }

const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
const send = (o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
ws.onopen = () => send({ type: 'join', room: roomCode, token, name: localStorage.getItem('dvc:name') || '' });
ws.onclose = () => { notice = 'connection lost - reload'; render(); };
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.type === 'joined') {
    roomCode = m.room;
    localStorage.setItem('dvc:last', roomCode);
    if (m.token) sessionStorage.setItem('dvc:' + roomCode, m.token);
    history.replaceState(null, '', '?r=' + roomCode + (APP ? '#app' : ''));
  } else if (m.type === 'err') { say('! ' + m.msg); render(); }
  else if (m.type === 'chat') chat(m.name, m.text, m.to);
  else if (m.type === 'throw') fly(m.from, m.to, m.text);
  else if (m.type === 'cur') drawCursors(m.a);
  else { S = m; gotAt = Date.now(); if (Date.now() > noticeUntil) notice = ''; mergeLog(m.log); render(); }
};

function chat(name, text, to) {
  const d = new Date();
  const at = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  feed.push({ k: 'chat', name, text, to, at });
  if (feed.length > 60) feed.shift();
  render();
}
