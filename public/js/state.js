const $ = (s) => document.querySelector(s);
const APP = location.hash === '#app' || matchMedia('(display-mode: standalone)').matches;
if (APP) {
  document.body.classList.add('app');
  // 창을 키우면 원래 크기로 되돌림 (크롬이 막으면 CSS 고정 크기로만 유지됨)
  const W = 340, H = 300;
  // 크기를 딱 못 맞추는 환경(배율 등)에서 resize -> fit -> resize 로 무한 루프가 돌면
  // 렌더러가 죽는다. 오차를 허용하고 시도 횟수도 막는다
  let tries = 0;
  const fit = () => {
    if (tries > 8) return;
    if (Math.abs(outerWidth - W) < 10 && Math.abs(outerHeight - H) < 10) return;
    tries++;
    try { resizeTo(W, H); } catch { /* 브라우저가 막으면 CSS 고정 크기로만 유지 */ }
  };
  window.refit = () => { tries = 0; fit(); };
  // 설치해서 띄운 창은 크롬이 저장해둔 크기로 열린다. 열리고 나서도 몇 번 더 줄인다
  fit();
  addEventListener('load', fit);
  addEventListener('resize', fit);
  // 크롬이 저장해둔 큰 크기로 열렸다가 뒤늦게 복원하는 경우가 있어 몇 번 더 시도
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
  } else if (m.type === 'err') { notice = '! ' + m.msg; render(); }
  else if (m.type === 'chat') chat(m.name, m.text, m.to);
  else if (m.type === 'throw') fly(m.from, m.to, m.text);
  else { S = m; gotAt = Date.now(); notice = ''; mergeLog(m.log); render(); }
};

function chat(name, text, to) {
  const d = new Date();
  const at = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  feed.push({ k: 'chat', name, text, to, at });
  if (feed.length > 60) feed.shift();
  render();
}
