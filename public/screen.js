'use strict';
const $ = (id) => document.getElementById(id);
const { connectGame, escapeHTML, phaseText } = window.GameUtil;
connectGame({
  onOpen(api) { api.send('screen-view'); $('connection').className = 'pill green'; $('connection').textContent = 'متصل مباشر'; },
  onClose() { $('connection').className = 'pill red'; $('connection').textContent = 'الاتصال مقطوع'; },
  onMessage(msg) {
    if (msg.type !== 'state') return;
    const s = msg.state;
    // The initial state of a new socket is intentionally controller-only.
    $('manualScreen').hidden = !!s.auto;
    Party.paint(s);
    $('room').textContent = s.roomName;
    $('phase').textContent = phaseText[s.phase];
    $('round').textContent = s.roundId;
    $('winner').textContent = s.winnerName ? `🔔 ${s.winnerName}` : 'جاهزين؟';
    $('event').textContent = s.auto && s.phase === 'answering' ? s.winnerName + ' بيجاوب دلوقتي' : s.lastEvent;
    $('questionCategory').textContent = s.question?.category || 'السؤال';
    $('questionText').textContent = s.question?.text || 'المذيع هيختار السؤال';
    $('scores').innerHTML = s.players.length ? s.players.map((p,i) => `<li><span>${i + 1}. ${escapeHTML(p.name)} <span class="card-tally" ${s.auto ? "hidden" : ""}>🟨${p.yellow_cards || 0} 🟥${p.red_cards || 0}</span></span><span class="score">${p.score}</span></li>`).join('') : '<li class="muted">مفيش لاعبين لسه</li>';
  }
});
