'use strict';
const $ = (id) => document.getElementById(id);
const { connectGame, escapeHTML, phaseText } = window.GameUtil;
const sounds = window.GameSounds;
const SOUND_KEY = 'casino_sound_enabled';
let soundEnabled = localStorage.getItem(SOUND_KEY) !== 'false';
sounds.setEnabled(soundEnabled);
function updateSoundUI() {
  $('soundToggle').textContent = soundEnabled ? '🔊 الصوت شغال' : '🔇 الصوت مكتوم';
  $('soundToggle').setAttribute('aria-pressed', String(soundEnabled));
  $('soundHint').textContent = sounds.isSupported
    ? 'الجرس بيشتغل مع الضغطة، ونغمة الفوز بعد الإجابة الصح.'
    : 'الجرس هيشتغل من غير صوت في المتصفح ده.';
}
updateSoundUI();
$('soundToggle').addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  localStorage.setItem(SOUND_KEY, String(soundEnabled));
  sounds.setEnabled(soundEnabled);
  updateSoundUI();
});
let player = null; let state = null; let socketUp = false; let lastBuzzRound = -1;
let authorized = false, pendingAction = null, sessionPin = '', submitted = null;
let clockUntil = 0;
$('autoBox').open = location.hash === '#auto';
const showSettings = Party.setup($('matchForm'), (action, pin) => {
  if (!socketUp) return;
  if (authorized) ws.send('host-action', action);
  else if (pin) {
    pendingAction = action;
    sessionPin = pin;
    ws.send('host-login', { pin });
  } else $('matchError').textContent = 'اكتب رمز المذيع الأول';
}, true);
// Called by the host phone only on its own loopback player page.
window.openLocalMatch = pin => {
  sessionPin = pin;
  $('autoBox').open = true;
  if (socketUp) ws.send('host-login', { pin });
};
let savedName = localStorage.getItem('casino_name') || '';
let savedToken = localStorage.getItem('casino_token') || '';
$('name').value = savedName;
function render() {
  if (state) {
    $('room').textContent = state.auto ? 'ماتش الجرس' : state.roomName;
    $('online').textContent = state.players.filter(p => p.connected).length + ' متصل';
    $('intro').textContent = state.auto ? 'الحكم التلقائي شغّال. ادخل باسمك وشارك من موبايلك.' : 'ادخل باسمك واستنى الجرس. لو إنت صاحب الغرفة تقدر تشغّل الحكم التلقائي وتلعب مع أصحابك.';
    showSettings(state, authorized);
    $('autoBox').hidden = !state.partyBank || (!!state.auto && state.phase !== 'finished' && !authorized);
    $('standings').hidden = !!state.auto && state.phase !== 'finished';
    $('autoBox').querySelector('summary').textContent = state.auto ?
      (state.phase === 'finished' ? 'العب تاني · إعدادات الماتش' : 'إدارة الماتش لصاحب الغرفة') : 'حكم تلقائي · العب مع أصحابك';
    const mine = state.players.find((p) => player && p.id === player.id);
    if (mine) $('score').textContent = `${mine.score} نقطة`;
    $('scores').innerHTML = state.players.length ? state.players.map((p) => `<li><span><span class="dot ${p.connected ? 'online' : ''}"></span>${escapeHTML(p.name)} ${p.id === state.winnerId ? '🔔' : ''} <span class="card-tally" ${state.auto ? "hidden" : ""}>🟨${p.yellow_cards || 0} 🟥${p.red_cards || 0}</span></span><span class="score">${p.score}</span></li>`).join('') : '<li class="muted">لسه محدش دخل</li>';
  }
  $('joinPanel').hidden = !!player;
  $('gamePanel').hidden = !player;
  if (!player) return;
  $('playerName').textContent = player.name;
  const mine = state?.players.find((p) => p.id === player.id);
  const allowed = !!(socketUp && state && state.phase === 'open' && mine && !mine.excluded && lastBuzzRound !== state.roundId);
  $('buzzer').disabled = !allowed;
  $('status').textContent = state ? phaseText[state.phase] : 'جاري الاتصال';
  if (state) Party.paint(state.auto ? {...state, auto:{...state.auto, remainingMs: Math.max(0, clockUntil - performance.now())}} : state,
    socketUp && state.phase === 'answering' && state.winnerId === player.id &&
    submitted !== state.roundId && performance.now() < clockUntil, true);
  $('buzzWrap').hidden = !!state?.auto && ((state.phase === 'answering' && state.winnerId === player.id) || state.phase === 'finished');
  $('messageArea').hidden = !!state?.auto && ['ready','waiting'].includes(state.phase) && socketUp;
  if (state?.auto) {
    const turn = state.winnerId === player.id;
    if (performance.now() >= clockUntil) $('buzzer').disabled = true;
    $('status').textContent = !socketUp ? 'جاري إعادة الاتصال' :
      state.phase === 'answering' ? (turn ? 'دورك! اختار إجابة' : state.winnerName + ' بيجاوب') :
      state.phase === 'open' ? 'الجرس مفتوح' :
      state.phase === 'finished' ? 'انتهى الماتش' : '';
    $('detail').textContent = state.phase === 'finished' ? 'شوف الترتيب النهائي على شاشة العرض' : state.phase === 'answering' ? (turn ? 'دوس على اختيار واحد بس' : 'استنى نتيجة الإجابة') : state.lastEvent;
    $('buzzer').textContent = '🔔 اضرب الجرس';
    return;
  }
  $('buzzer').textContent = '🔔 الجرس';
  if (!socketUp) $('detail').textContent = 'الاتصال بالسيرفر مقطوع، جاري إعادة المحاولة';
  else if (state?.winnerId === player.id) $('detail').textContent = '🎉 أنت أول واحد وصل للسيرفر! اتفضل جاوب';
  else if (state?.phase === 'answering') $('detail').textContent = `${state.winnerName} كسب الجرس، مستنيين الإجابة`;
  else $('detail').textContent = state?.lastEvent || 'استنى المذيع يفتح الجرس';
}
const ws = connectGame({
  onOpen(api) {
    socketUp = true; player = null; lastBuzzRound = -1; submitted = null;
    if (sessionPin) api.send('host-login', {pin: sessionPin});
    $('connection').textContent = 'متصل بالسيرفر';
    $('connection').className = 'pill green';
    if (savedName) api.send('join', { name: savedName, token: savedToken });
    render();
  },
  onClose() {
    socketUp = false; authorized = false; pendingAction = null;
    $('connection').textContent = 'الاتصال مقطوع';
    $('connection').className = 'pill red';
    render();
  },
  onMessage(msg) {
    if (msg.type === 'state') {
      const next = msg.state;
      if (next.auto && (state?.roundId !== next.roundId || state?.phase !== next.phase)) {
        $('feedback').textContent = '';
        if (next.phase === 'ready') {
          $('autoBox').open = false;
          window.scrollTo(0, 0);
        }
        if (next.phase === 'finished' && authorized) $('autoBox').open = true;
      }
      if (state?.auto && !next.auto) $('feedback').textContent = '';
      state = next;
      clockUntil = performance.now() + (state.auto?.remainingMs || 0);
      render();
    } else if (msg.type === 'host-ok') {
      authorized = true;
      $('matchPin').value = '';
      if (pendingAction) ws.send('host-action', pendingAction);
      pendingAction = null;
      render();
    }
    else if (msg.type === 'joined') {
      player = msg.player; savedName = player.name; savedToken = player.token;
      localStorage.setItem('casino_name', savedName);
      localStorage.setItem('casino_token', savedToken);
      $('feedback').textContent = 'أنت داخل الغرفة، بالتوفيق!';
      render();
    } else if (msg.type === 'buzz-result') {
      $('feedback').textContent = msg.ok ? (state?.auto ? '' : '🔔 كسبت حق الإجابة! جاوب واستنى تحكيم المذيع.') : msg.reason;
      if (msg.ok && navigator.vibrate) navigator.vibrate([100, 50, 100]);
      render();
    } else if (msg.type === 'answer-correct') {
      // Sound is reserved for a host-verified correct answer with awarded points.
      // Buzzer priority alone never plays this chime.
      if (player && msg.playerId === player.id && msg.points > 0) {
        sounds.win();
        $('feedback').textContent = `✅ إجابة صح! اتضافت لك ${msg.points} نقطة. مبروك!`;
        render();
      }
    } else if (msg.type === 'kicked') {
      player = null; savedToken = ''; localStorage.removeItem('casino_token');
      $('feedback').textContent = msg.message; render();
    } else if (msg.type === 'error') {
      if (pendingAction || !authorized) { sessionPin = ''; pendingAction = null; }
      if ($('autoBox').open) $('matchError').textContent = msg.message;
      else $('feedback').textContent = msg.message;
      if (!player) window.alert(msg.message);
    }
  }
});
$('joinForm').addEventListener('submit', (event) => {
  event.preventDefault(); savedName = $('name').value.trim();
  if (!socketUp) { alert('السيرفر مش متصل، حاول تاني'); return; }
  ws.send('join', { name: savedName, token: savedToken });
});
$('buzzer').addEventListener('click', () => {
  if (!state || !player || $('buzzer').disabled) return;
  // Local sound plays in the user's tap gesture, before sending to the server.
  sounds.tap();
  lastBuzzRound = state.roundId;
  $('feedback').textContent = 'استلمنا الضغطة على الموبايل؛ مستنيين نتيجة السيرفر...';
  ws.send('buzz', { roundId: state.roundId }); render();
});
$('rename').addEventListener('click', () => {
  const value = prompt('الاسم الجديد:', savedName);
  if (value && value.trim()) ws.send('join', { name: value.trim(), token: savedToken });
});

$('partyStage').addEventListener('click', e => {
  const b = e.target.closest('button[data-choice]');
  if (!b || b.disabled || !state?.auto || !socketUp || player?.id !== state.winnerId ||
      Number(b.dataset.round) !== state.roundId || submitted === state.roundId || performance.now() >= clockUntil) return;
  if (ws.send('answer', { roundId: state.roundId, choice: Number(b.dataset.choice) })) {
    submitted = state.roundId;
    for (const button of $('partyStage').querySelectorAll('button')) button.disabled = true;
  }
});
