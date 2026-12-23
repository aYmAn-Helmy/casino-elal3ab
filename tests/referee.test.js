'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Game } = require('../server/game');
const { catalogue } = require('../server/referee');
const groups = require('../questions/party.json');

function fixture(t, config={}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'casino-auto-'));
  const game = new Game({ dataDir: dir, ...config });
  t.after(() => { game.stop(); fs.rmSync(dir, {recursive:true,force:true}); });
  const a = game.join('أيمن'), b = game.join('سارة');
  for (const p of [a,b]) game.setConnected(p.id, true);
  let n = 10;
  const ref = game.referee;
  ref.clock = () => n;
  return { g:game, ref, a:a.id, b:b.id,
    advance: ms => { n += ms; return ref.tick(); },
    correct: () => ref.current.options.indexOf(ref.current.answer) };
}

test('1,008 distinct prompts, 14 themes × 3 levels × 24, four unique answers per set', () => {
  assert.equal(catalogue.total, 1008);
  assert.equal(catalogue.categories.length,14);
  const texts = new Set(), sizes = {};
  const normalize = s => s.normalize('NFKC').replace(/[ً-ْـ ؟.!،]/gu,'').replace(/[أإآ]/gu,'ا').toLowerCase();
  for (const group of groups) {
    const key = group.category + group.level;
    sizes[key] = (sizes[key] || 0) + group.items.length;
    assert.equal(group.items.length,4);
    assert.equal(new Set(group.items.map(i=>normalize(i[1]))).size,4);
    for (const [text,answer] of group.items) {
      assert.ok(text && text.length <= 125 && answer && answer.length <= 48);
      assert.equal(text,text.trim());
      assert.equal(answer,answer.trim());
      assert.ok(!texts.has(normalize(text)),text);
      texts.add(normalize(text));
    }
  }
  for (const c of catalogue.categories) for (const l of [1,2,3]) assert.equal(sizes[c+l],24);
});

test('first buzz wins, hidden answer, no forgery, replay or duplicate points, custom scoring', t => {
  const {g,ref,a,b,advance,correct}=fixture(t,{correctPoints:5,wrongPoints:2});
  ref.start({});
  assert.equal(g.buzz(a,g.roundId).ok,false);
  assert.equal(advance(4999),false);
  advance(1);
  const first = g.roundId;
  assert.equal(g.buzz(a,first).ok,true);
  assert.equal(g.buzz(b,first).ok,false);
  assert.equal(g.state().auto.answer,undefined);
  assert.deepEqual(Object.keys(g.state().question).sort(),['category','level','options','text']);
  for(const args of [[b,first,correct()],[a,first+1,0],[a,first,'1'],[a,first,4]]) assert.throws(()=>ref.answer(...args));
  assert.equal(ref.answer(a,first,(correct()+1)%4),false);
  assert.equal(g.getPlayer(a).score,-2);
  assert.equal(g.state().auto.answer,undefined);
  assert.equal(g.buzz(a,first).ok,false);
  assert.equal(g.buzz(a,g.roundId).ok,true);
  assert.throws(()=>ref.answer(a,first,correct()));
  assert.equal(ref.answer(a,g.roundId,correct()),true);
  assert.throws(()=>ref.answer(a,g.roundId,correct()));
  assert.equal(g.state().auto.answer,ref.current.answer);
  assert.equal(g.getPlayer(a).score,3);
  advance(4500);
  assert.equal(g.phase,'open');
  assert.equal(g.state().auto.number,2);
});

test('late or absent answers, disconnect, and three attempts terminate reliably',t=>{
  const {g,ref,a,b,advance,correct}=fixture(t);
  ref.start({count:5}); advance(5000);
  const text = g.state().question.text;
  for (let i=1; i<=3; i++) {
    assert.equal(g.state().auto.attempt,i);
    assert.equal(g.state().question.text,text);
    assert.ok(g.buzz(a,g.roundId).ok);
    g.setConnected(a,false);
    advance(8000);
    g.setConnected(a,true);
    assert.throws(()=>ref.answer(a,g.roundId,correct()));
    assert.equal(g.getPlayer(a).score,-i);
  }
  assert.equal(g.phase,'reveal');
  for (const id of [a,b]) g.setConnected(id,false);
  advance(4500); assert.equal(g.phase,'waiting');
  g.setConnected(b,true); advance(5000); assert.equal(g.phase,'open');
  advance(30000); assert.equal(g.phase,'reveal');
  assert.equal(g.getPlayer(b).score,0);
  ref.stop(); advance(999999); assert.equal(g.phase,'closed');
  assert.equal(g.state().auto,null);
});

test('each category rotates, full match ends, rematch resets match points and keeps totals',t=>{
  const {g,ref,a,advance,correct}=fixture(t);
  assert.throws(()=>ref.start({category:'?'})); assert.throws(()=>ref.start({count:11}));
  ref.start({count:15}); assert.throws(()=>ref.start({}));
  const cats=new Set();
  advance(5000);
  for(let i=0;i<15;i++){
    const q=g.state().question;
    if(i<14) cats.add(q.category);
    assert.ok(g.buzz(a,g.roundId).ok); ref.answer(a,g.roundId,correct()); advance(4500);
  }
  assert.equal(cats.size,14);
  assert.equal(g.phase,'finished');
  assert.equal(g.state().players[0].score,15);
  ref.start({count:5});
  assert.ok(g.state().players.every(p=>p.score===0));
  assert.equal(g.getPlayer(a).score,15);
});

test('all filtered decks can serve 20 rounds, even across exhaustion, without repeats or changing imports',t=>{
  const {g,ref,advance}=fixture(t);
  g.replaceQuestions([{text:'سؤال خاص',answer:'إجابة خاصة',category:'خاص'}]);
  for (const category of catalogue.categories) for (const level of [1,2,3]) {
    const seen = new Set();
    for (let j=0;j<2;j++) {
      ref.start({count:20,category,level});
      advance(5000);
      const match = new Set();
      for(let i=0;i<20;i++){
        const q=ref.current;
        assert.equal(q.level,level); assert.equal(q.category,category);
        assert.ok(q.options.includes(q.answer));
        if (seen.size < 24) assert.ok(!seen.has(q.text));
        seen.add(q.text); match.add(q.text);
        advance(30000); advance(4500);
      }
      assert.equal(match.size,20);
    }
    assert.equal(seen.size,24);
  }
  ref.stop();g.nextQuestion();
  assert.equal(g.questions.hostCurrent().answer,'إجابة خاصة');
});


test('words and choices pause at buzz and continue on the remaining 30-second clock', t => {
  const {g,ref,a,b,advance,correct}=fixture(t);
  assert.throws(()=>ref.start({wordMs:0}));
  ref.start({wordMs:400,optionMs:1000});
  ref.deck.draw=()=>({text:'واحد اثنين ثلاثة أربعة',options:['الأول','الثاني','الثالث','الرابع'],answer:'الثاني',category:'اختبار',level:1});
  advance(5000);
  assert.equal(g.state().question.text,'واحد');
  assert.equal(g.state().auto.questionRemainingMs,30000);
  assert.deepEqual(g.state().question.options,[]);
  advance(450);
  assert.equal(g.state().question.text,'واحد اثنين');
  assert.ok(g.buzz(a,g.roundId).ok);
  const frozen=g.state().question;
  assert.equal(g.state().auto.questionRemainingMs,29550);
  assert.equal(advance(5000),false);
  assert.deepEqual(g.state().question,frozen);
  advance(3000);
  assert.deepEqual(g.state().question,frozen);
  assert.equal(g.state().auto.questionRemainingMs,29550);
  assert.equal(g.getPlayer(a).score,-1);
  advance(349);
  assert.equal(g.state().question.text,'واحد اثنين');
  advance(1);
  assert.equal(g.state().question.text,'واحد اثنين ثلاثة');
  advance(1400);
  assert.equal(g.state().question.text,'واحد اثنين ثلاثة أربعة');
  assert.deepEqual(g.state().question.options,['الأول']);
  advance(250);
  assert.ok(g.buzz(b,g.roundId).ok);
  const frozenChoices=g.state().question;
  assert.equal(g.state().auto.questionRemainingMs,27550);
  assert.equal(advance(2500),false);
  assert.deepEqual(g.state().question,frozenChoices);
  assert.equal(ref.answer(b,g.roundId,0),false);
  assert.deepEqual(g.state().question,frozenChoices);
  advance(749);
  assert.deepEqual(g.state().question.options,['الأول']);
  advance(1);
  assert.deepEqual(g.state().question.options,['الأول','الثاني']);
  advance(2000);
  assert.equal(g.state().question.options.length,4);
  assert.ok(g.buzz(a,g.roundId).ok);
  assert.equal(ref.answer(a,g.roundId,correct()),true);
  assert.equal(g.state().auto.answer,'الثاني');
  assert.equal(g.getPlayer(a).score,0);
  assert.equal(g.getPlayer(b).score,-1);
});
