'use strict';
window.GameUtil = (() => {
  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const phaseText = { ready: 'استعد', waiting: 'مستنيين اللاعبين', reveal: 'الإجابة الصحيحة', finished: 'انتهى الماتش', idle: 'في انتظار أول جولة', open: 'الجرس مفتوح', answering: 'فيه لاعب بيجاوب', closed: 'الجرس مقفول' };
  function connectGame({ onOpen = () => {}, onMessage = () => {}, onClose = () => {} }) {
    let socket = null; let stopped = false; let retry = 500;
    const api = {
      send(type, data = {}) {
        if (socket && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type, ...data })); return true;
        }
        return false;
      },
      close() { stopped = true; if (socket) socket.close(); }
    };
    function open() {
      if (stopped) return;
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(`${protocol}//${location.host}/ws`);
      socket.onopen = () => { retry = 500; onOpen(api); };
      socket.onmessage = (event) => {
        try { onMessage(JSON.parse(event.data), api); } catch (error) { console.error('Invalid server message', error); }
      };
      socket.onclose = () => {
        onClose();
        if (!stopped) { setTimeout(open, retry); retry = Math.min(8000, retry * 1.7); }
      };
      socket.onerror = () => {};
    }
    open(); return api;
  }
  return { escapeHTML, phaseText, connectGame };
})();

// Both the TV and phones paint only the server's public, shuffled options.
window.Party = (() => {
  const $ = id => document.getElementById(id);
  const esc = GameUtil.escapeHTML;
  const labels = ['متنوع', 'سهل', 'متوسط', 'صعب'];
  const choices = ['أ', 'ب', 'ج', 'د'];
  const stage = $('partyStage');
  let until, shown;
  function updateClock() {
    const timer = $('countdown');
    if (!timer) return;
    const left = Math.max(0, Math.ceil((until - performance.now()) / 1000));
    if (left === shown) return;
    shown = left;
    timer.textContent = left + ' ث';
    timer.classList.toggle('urgent', left <= 3);
    if (!left) {
      for (const b of stage.querySelectorAll('button')) b.disabled = true;
      if ($('buzzer')) $('buzzer').disabled = true;
    }
  }
  if (stage) setInterval(updateClock, 120);
  function paint(s, canPick = false) {
    const a = s.auto;
    stage.hidden = !a;
    document.body.classList.toggle('auto', !!a);
    $('boardTitle').textContent = a ? 'ترتيب الماتش' : 'ترتيب اللاعبين';
    if (!a) { stage.replaceChildren(); return; }
    const q = s.question;
    const done = s.phase === 'finished';
    const clock = a.remainingMs > 0 ? '<strong id="countdown" aria-label="الوقت المتبقي"></strong>' : '';
    const info = a.number ? 'سؤال ' + a.number + ' من ' + a.count : a.count + ' أسئلة';
    let main = '';
    if (done) {
      const top = s.players.filter(p => p.score === s.players[0].score);
      const names = top.map(p => esc(p.name)).join('، ');
      main = '<div class="champions"><span>🏆</span><p>' + (top.length > 1 ? 'تعادل في المركز الأول' : 'بطل الماتش') +
        '</p><h2>' + names + '</h2><strong>' + (top[0]?.score ?? 0) + ' نقطة</strong></div>' +
        '<p class="muted">آخر إجابة صحيحة · ' + esc(a.answer) + '</p>';
    } else if (q) {
      const list = q.options.map((answer, i) => {
        const right = a.answer === answer;
        return '<button type="button" class="choice' + (right ? ' right' : '') + '" data-choice="' + i +
          '" data-round="' + s.roundId + '"' + (canPick ? '' : ' disabled') + '><b>' +
          (right ? '✓' : choices[i]) + '</b><bdi>' + esc(answer) + '</bdi></button>';
      }).join('');
      main = '<div class="topic">' + esc(q.category) + ' · ' + labels[q.level] + '</div>' +
        '<h2 class="prompt">' + esc(q.text) + '</h2><div class="answers">' + list + '</div>';
      if (a.answer) main += '<p class="reveal">الإجابة الصح · ' + esc(a.answer) + '</p>';
    } else {
      main = '<h2 class="prompt">' + esc(s.lastEvent) + '</h2><p class="muted">اضرب الجرس الأول، وبعدها اختار إجابة خلال ٨ ثواني.</p>';
    }
    stage.innerHTML = '<div class="row between strip"><span>الحكم التلقائي</span><span>' + info + '</span>' + clock + '</div>' + main;
    until = performance.now() + a.remainingMs;
    shown = null;
    updateClock();
  }
  function setup(container, send, isPlayer) {
    const options = (values, selected) => values.map(([v,name]) =>
      '<option value="' + v + '"' + (v === selected ? ' selected' : '') + '>' + name + '</option>').join('');
    container.innerHTML = '<p class="muted small" id="bankInfo"></p>' +
      '<form id="autoForm"><div id="settings"><label>نوع الأسئلة<select id="autoCategory"><option value="">كل الأقسام</option></select></label>' +
      '<div class="pair"><label>المستوى<select id="autoLevel">' + options(labels.map((l,i) => [i,l]), 0) +
      '</select></label><label>عدد الأسئلة<select id="autoCount">' + options([5,10,15,20].map(n => [n,n]),10) +
      '</select></label></div><p class="muted small" id="rulesHint"></p></div>' +
      '<label id="authField" hidden>رمز المذيع لصاحب الغرفة<input id="matchPin" type="password" autocomplete="off" minlength="8" placeholder="ADMIN_PIN"></label>' +
      '<button id="launch" class="action primary block">ابدأ الماتش</button></form>' +
      '<button type="button" id="stopAuto" class="action secondary block" hidden>رجوع للوضع اليدوي</button>' +
      '<p class="notice" role="status" id="matchError"></p>';
    $('autoForm').onsubmit = e => {
      e.preventDefault();
      $('matchError').textContent = '';
      send({ action:'auto-start', count: Number($('autoCount').value), level: Number($('autoLevel').value),
        category: $('autoCategory').value }, $('matchPin').value);
    };
    $('stopAuto').onclick = () => {
      if (!confirm('ترجع للوضع اليدوي؟ ترتيب الماتش هيختفي وإجمالي النقاط محفوظ.')) return;
      send({action:'auto-stop'}, $('matchPin').value);
    };
    return (s, host) => {
      const auto = !!s.auto, playing = auto && s.phase !== 'finished';
      const available = !!s.partyBank;
      if (!available) { container.hidden = true; return; }
      container.hidden = false;
      if ($('autoCategory').options.length === 1) {
        for (const c of s.partyBank.categories) $('autoCategory').add(new Option(c,c));
      }
      $('bankInfo').textContent = playing ? 'الحكم شغّال · سؤال ' + s.auto.number + ' من ' + s.auto.count :
        s.partyBank.total + ' سؤال · ' + s.partyBank.categories.length + ' قسم · ٣ مستويات';
      $('rulesHint').textContent = 'الصح +' + s.correctPoints + '، الغلط أو انتهاء وقت الإجابة −' + s.wrongPoints +
        '. الجرس بيتفتح للكل لحد ٣ محاولات للسؤال. الماتش بيبدأ من صفر ونقاطه بتتحفظ في الإجمالي.';
      $('settings').hidden = playing;
      $('authField').hidden = host || !isPlayer;
      $('matchPin').required = !host && isPlayer;
      $('launch').hidden = playing;
      $('launch').textContent = auto ? 'العب ماتش جديد' : 'ابدأ الماتش';
      $('stopAuto').hidden = !auto;
    };
  }
  return { paint, setup };
})();
