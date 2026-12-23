'use strict';

const groups = require('../questions/party.json');
const categories = [...new Set(groups.map(g => g.category))];
const questions = groups.flatMap(group => group.items.map(([text, answer]) => ({
  group, text, answer, category: group.category, level: group.level
})));
const catalogue = { categories, total: questions.length };
const QUESTION_MS = 30000;
const ANSWER_MS = 8000;
const WORD_SPEEDS = [200, 400, 600, 800];
const OPTION_SPEEDS = [500, 1000, 1500];

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

// History is independent of the presenter's imported questions and their usage.
class Deck {
  constructor(db) {
    db.exec('CREATE TABLE IF NOT EXISTS party_seen (text TEXT PRIMARY KEY)');
    this.seen = new Set(db.prepare('SELECT text FROM party_seen').all().map(row => row.text));
    this.record = db.prepare('INSERT OR IGNORE INTO party_seen(text) VALUES (?)');
    this.forget = db.prepare('DELETE FROM party_seen WHERE text=?');
  }
  prepare(category, level) {
    this.pool = questions.filter(q => (!category || q.category === category) && (!level || q.level === level));
    this.drawn = new Set();
    this.last = null;
    this.usedGroups = new Set();
    this.rotation = [];
  }
  draw() {
    let fresh = this.pool.filter(q => !this.seen.has(q.text) && !this.drawn.has(q));
    if (!fresh.length) {
      // Reset just the exhausted filter, retaining other categories and this match.
      for (const q of this.pool) if (!this.drawn.has(q)) {
        this.forget.run(q.text);
        this.seen.delete(q.text);
      }
      fresh = this.pool.filter(q => !this.drawn.has(q));
    }
    const available = new Set(fresh.map(q => q.category));
    this.rotation = this.rotation.filter(c => available.has(c));
    if (!this.rotation.length) {
      this.rotation = shuffle([...available]);
      if (this.rotation.length > 1 && this.rotation.at(-1) === this.last) this.rotation.unshift(this.rotation.pop());
    }
    this.last = this.rotation.pop();
    const byCategory = fresh.filter(q => q.category === this.last);
    const diverse = byCategory.filter(q => !this.usedGroups.has(q.group));
    const pool = diverse.length ? diverse : byCategory;
    const q = pool[Math.floor(Math.random() * pool.length)];
    this.record.run(q.text);
    this.seen.add(q.text);
    this.drawn.add(q);
    this.usedGroups.add(q.group);
    return { text: q.text, category: q.category, level: q.level, answer: q.answer,
      options: shuffle(q.group.items.map(pair => pair[1])) };
  }
}

// Only the server changes phase or awards points. Seconds on clients are a display.
class Referee {
  constructor(game, clock = () => performance.now()) {
    this.game = game;
    this.clock = clock;
    this.deck = new Deck(game.db);
    this.active = false;
  }
  start({ count = 10, category = '', level = 0, wordMs = 400, optionMs = 1000 }) {
    const g = this.game;
    if (this.active && g.phase !== 'finished') throw Error('فيه ماتش شغّال بالفعل');
    if (g.phase === 'answering' || g.phase === 'open') throw Error('اقفل الجولة اليدوية الأول');
    if (!g.connected.size) throw Error('لازم لاعب واحد على الأقل يدخل الأول');
    if (![5, 10, 15, 20].includes(count) || ![0, 1, 2, 3].includes(level) ||
        (category !== '' && !categories.includes(category)) ||
        !WORD_SPEEDS.includes(wordMs) || !OPTION_SPEEDS.includes(optionMs)) throw Error('راجع إعدادات الماتش');
    this.deck.prepare(category, level);
    this.count = count;
    this.wordMs = wordMs;
    this.optionMs = optionMs;
    this.questionLeft = 0;
    this.number = 0;
    this.current = null;
    this.attempt = 0;
    this.scores = new Map([...g.connected].map(id => [id, 0]));
    this.active = true;
    this.wait('ready', 5000, 'استعدوا لأول سؤال');
  }
  stop() {
    if (!this.active) throw Error('الحكم التلقائي مش شغّال');
    this.active = false;
    this.wait('closed', 0, 'رجعنا لوضع المذيع');
  }
  wait(phase, duration, message) {
    const g = this.game;
    g.phase = phase;
    g.winnerId = null;
    g.lastEvent = message;
    this.deadline = duration ? this.clock() + duration : 0;
  }
  join(id) {
    if (!this.active || this.game.phase === 'finished') return;
    if (!this.scores.has(id)) this.scores.set(id, 0);
    if (this.game.phase === 'waiting') this.wait('ready', 5000, 'نكمل الماتش بعد العد التنازلي');
  }
  next() {
    if (!this.game.connected.size) {
      this.current = null;
      return this.wait('waiting', 0, 'مستنيين رجوع اللاعبين');
    }
    this.current = this.deck.draw();
    this.number++;
    this.attempt = 1;
    this.game.roundId++;
    this.words = this.current.text.trim().split(/\s+/u);
    this.wordCount = 1;
    this.optionCount = 0;
    this.questionLeft = QUESTION_MS;
    this.wait('open', QUESTION_MS, 'اللي يعرف الإجابة يضرب الجرس');
  }
  // Reveal progress is a function only of the unpaused question clock.
  // The first word is visible immediately, the first choice one interval after the last word.
  progress(now) {
    const elapsed = Math.max(0, QUESTION_MS - (this.deadline - now));
    const words = Math.min(this.words.length, 1 + Math.floor(elapsed / this.wordMs));
    const choices = Math.min(4, Math.max(0, Math.floor(
      (elapsed - (this.words.length - 1) * this.wordMs) / this.optionMs)));
    const changed = words !== this.wordCount || choices !== this.optionCount;
    this.wordCount = words;
    this.optionCount = choices;
    return changed;
  }
  buzzed(now = this.clock()) {
    this.progress(now);
    this.questionLeft = Math.max(0, this.deadline - now);
    this.deadline = now + ANSWER_MS;
  }
  answer(id, roundId, choice) {
    const g = this.game;
    if (!this.active || g.phase !== 'answering' || g.winnerId !== id || roundId !== g.roundId ||
        this.clock() >= this.deadline) throw Error('الدور مش ليك أو وقت الإجابة خلص');
    if (!Number.isInteger(choice) || choice < 0 || choice > 3) throw Error('اختيار غير صالح');
    const correct = this.current.options[choice] === this.current.answer;
    this.judge(correct, false);
    return correct;
  }
  judge(correct, timeout) {
    const g = this.game;
    const id = g.winnerId;
    const name = g.getPlayer(id).name;
    const points = correct ? g.correctPoints : -g.wrongPoints;
    g.db.prepare('UPDATE players SET score = score + ? WHERE id = ?').run(points, id);
    this.scores.set(id, this.scores.get(id) + points);
    const verdict = correct ? 'جاوب صح' : timeout ? 'وقته خلص' : 'جاوب غلط';
    const result = name + ' ' + verdict + ' (' + (correct ? '+' : '') + points + ')';
    if (!correct && this.attempt < 3 && g.connected.size) {
      this.attempt++;
      g.roundId++;
      this.wait('open', this.questionLeft, result + ' · الجرس مفتوح للكل');
    } else this.wait('reveal', 4500, result);
  }
  tick() {
    if (!this.active || !this.deadline) return false;
    const now = this.clock();
    if (now < this.deadline) return this.game.phase === 'open' && this.progress(now);
    switch (this.game.phase) {
      case 'ready': this.next(); break;
      case 'open': this.wait('reveal', 4500, 'وقت الجرس خلص'); break;
      case 'answering': this.judge(false, true); break;
      case 'reveal':
        if (this.number === this.count) this.wait('finished', 0, 'انتهى الماتش');
        else this.next();
        break;
      default: return false;
    }
    return true;
  }
  view(players) {
    const g = this.game;
    if (!this.active) return { partyBank: catalogue, auto: null };
    const q = this.current;
    const show = g.phase === 'reveal' || g.phase === 'finished';
    const board = players.filter(p => this.scores.has(p.id))
      .map(p => ({ ...p, score: this.scores.get(p.id) })).sort((a,b) => b.score - a.score);
    return {
      partyBank: catalogue,
      players: board,
      question: q ? {
        text: show ? q.text : this.words.slice(0, this.wordCount).join(' '),
        category: q.category, level: q.level,
        options: show ? q.options : q.options.slice(0, this.optionCount)
      } : null,
      auto: { count: this.count, number: this.number, attempt: this.attempt,
        remainingMs: Math.max(0, Math.ceil(this.deadline - this.clock())),
        questionRemainingMs: g.phase === 'answering' ? Math.ceil(this.questionLeft) :
          g.phase === 'open' ? Math.max(0, Math.ceil(this.deadline - this.clock())) : 0,
        wordMs: this.wordMs, optionMs: this.optionMs,
        ...(show ? { answer: q.answer } : {}) }
    };
  }
}

module.exports = { Referee, catalogue };
