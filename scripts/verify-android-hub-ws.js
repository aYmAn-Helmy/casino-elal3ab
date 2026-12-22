'use strict';

const assert = require('node:assert/strict');
const WebSocket = require('ws');
const endpoint = 'ws://127.0.0.1:3000/ws';

async function newClient() {
  const ws = new WebSocket(endpoint, { headers: { Origin: 'http://127.0.0.1:3000' } });
  const inbox = [];
  const waiters = [];
  ws.on('message', raw => {
    const msg = JSON.parse(raw.toString());
    const idx = waiters.findIndex(w => w.matches(msg));
    if (idx >= 0) {
      const w = waiters.splice(idx, 1)[0];
      clearTimeout(w.timer);
      w.resolve(msg);
    } else inbox.push(msg);
  });
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  return {
    send(x) { ws.send(JSON.stringify(x)); },
    expect(predicate, ms = 6000) {
      const idx = inbox.findIndex(predicate);
      if (idx >= 0) return Promise.resolve(inbox.splice(idx, 1)[0]);
      return new Promise((resolve, reject) => {
        const waiter = { matches: predicate, resolve };
        waiter.timer = setTimeout(() => {
          const n = waiters.indexOf(waiter);
          if (n >= 0) waiters.splice(n, 1);
          reject(new Error('Timeout for Android Hub event'));
        }, ms);
        waiters.push(waiter);
      });
    },
    close() { ws.close(); }
  };
}

(async () => {
  const clients = [];
  try {
    const host = await newClient(), a = await newClient(), b = await newClient();
    clients.push(host, a, b);
    const initial = await host.expect(m => m.type === 'state');
    assert.equal(initial.state.questionStats.total, 1000);
    host.send({type:'host-login',pin:process.env.HUB_PIN});
    await host.expect(m => m.type === 'host-ok');
    a.send({type:'join',name:'أحمد'});
    const playerA = (await a.expect(m => m.type === 'joined')).player;
    b.send({type:'join',name:'سارة'});
    const playerB = (await b.expect(m => m.type === 'joined')).player;
    assert.notEqual(playerA.id, playerB.id);
    host.send({type:'host-action',action:'next-question',category:'وصف أكلة'});
    const question = await host.expect(m => m.type === 'host-question' && m.question?.category === 'وصف أكلة');
    assert.ok(question.question.answer, 'Only host sees the answer');
    const publicState = await b.expect(m => m.type === 'state' && m.state.question?.category === 'وصف أكلة');
    assert.equal(publicState.state.question.answer, undefined, 'No answer leaked to players');

    host.send({type:'host-action',action:'open'});
    const opened = await a.expect(m => m.type === 'state' && m.state.phase === 'open');
    a.send({type:'buzz',roundId:opened.state.roundId});
    assert.equal((await a.expect(m => m.type === 'buzz-result')).ok, true);
    b.send({type:'buzz',roundId:opened.state.roundId});
    assert.equal((await b.expect(m => m.type === 'buzz-result')).ok, false);
    host.send({type:'host-action',action:'correct'});
    const awarded = await a.expect(m => m.type === 'answer-correct');
    assert.equal(awarded.points, 1);
    const scored = await host.expect(m => m.type === 'state' && m.state.players.some(p => p.id === playerA.id && p.score === 1));
    assert.equal(scored.state.players.find(p => p.id === playerA.id).score, 1);

    host.send({type:'host-action',action:'open'});
    const next = await b.expect(m => m.type === 'state' && m.state.phase === 'open' && m.state.roundId > opened.state.roundId);
    a.send({type:'buzz',roundId:next.state.roundId});
    assert.equal((await a.expect(m => m.type === 'buzz-result' && m.ok)).ok, true);
    host.send({type:'host-action',action:'wrong'});
    const reopened = await b.expect(m => m.type === 'state' && m.state.phase === 'open' && m.state.roundId > next.state.roundId);
    assert.equal(reopened.state.players.find(p => p.id === playerA.id).score, 0);
    a.send({type:'buzz',roundId:reopened.state.roundId});
    assert.equal((await a.expect(m => m.type === 'buzz-result' && m.ok)).ok, true, 'same player re-buzzes after wrong');
    host.send({type:'host-action',action:'wrong'});
    await host.expect(m => m.type === 'state' && m.state.players.some(p => p.id === playerA.id && p.score === -1));

    a.send({type:'host-action',action:'yellow-card',playerId:playerB.id});
    const denied = await a.expect(m => m.type === 'error');
    assert.match(denied.message, /المذيع/);
    host.send({type:'host-action',action:'yellow-card',playerId:playerB.id});
    const yellow = await host.expect(m => m.type === 'state' && m.state.players.some(p => p.id === playerB.id && p.yellow_cards === 1));
    assert.equal(yellow.state.players.find(p => p.id === playerB.id).score, -1);
    host.send({type:'host-action',action:'red-card',playerId:playerB.id});
    const red = await host.expect(m => m.type === 'state' && m.state.players.some(p => p.id === playerB.id && p.red_cards === 1));
    assert.equal(red.state.players.find(p => p.id === playerB.id).score, -4);
    host.send({type:'host-action',action:'close'});
    await host.expect(m=>m.type==='state' && m.state.phase==='closed' && m.state.roundId===red.state.roundId);
    host.send({type:'host-action',action:'auto-start',count:5,category:'كورة وملاعب',level:2});
    await host.expect(m=>m.type==='state' && m.state.phase==='ready');
    const lateHost = await newClient();
    clients.push(lateHost);
    const first = (await a.expect(m=>m.type==='state' && m.state.phase==='open' && m.state.auto?.number===1, 9500)).state;
    assert.equal(first.partyBank.total,1008);
    assert.equal(first.question.options.length,4);
    assert.equal(first.question.level,2);
    assert.equal(first.auto.answer,undefined);
    assert.equal(first.question.answer,undefined);
    lateHost.send({type:'host-login',pin:process.env.HUB_PIN});
    assert.equal((await lateHost.expect(m=>m.type==='host-question')).question,null);
    host.send({type:'host-action',action:'correct'});
    await host.expect(m=>m.type==='error' && m.message.includes('التلقائي'));
    const answer = require('../questions/party.json').flatMap(g=>g.items).find(([q])=>q===first.question.text)[1];
    const choice = first.question.options.indexOf(answer);
    const roundId = first.roundId;
    a.send({type:'buzz',roundId});
    await a.expect(m=>m.type==='buzz-result' && m.ok);
    b.send({type:'answer',roundId,choice});
    await b.expect(m=>m.type==='error');
    a.send({type:'answer',roundId,choice:(choice+1)%4});
    const second = (await b.expect(m=>m.type==='state' && m.state.phase==='open' && m.state.auto?.attempt===2)).state;
    assert.equal(second.auto.answer,undefined);
    assert.equal(second.players.find(p=>p.id===playerA.id).score,-1);
    b.send({type:'buzz',roundId:second.roundId});
    await b.expect(m=>m.type==='buzz-result' && m.ok);
    b.send({type:'answer',roundId:second.roundId,choice});
    await b.expect(m=>m.type==='answer-correct' && m.points===1);
    const reveal = (await lateHost.expect(m=>m.type==='state' && m.state.phase==='reveal')).state;
    assert.equal(reveal.auto.answer,answer);
    assert.equal(reveal.players.find(p=>p.id===playerB.id).score,1);
    b.send({type:'answer',roundId:second.roundId,choice});
    await b.expect(m=>m.type==='error');
    await a.expect(m=>m.type==='state' && m.state.phase==='open' && m.state.auto?.number===2,8500);
    host.send({type:'host-action',action:'auto-stop'});
    await a.expect(m=>m.type==='state' && m.state.phase==='closed' && !m.state.auto && m.state.roundId>second.roundId);
    console.log('Hub WebSockets passed: manual buzzer, cards, private answers, timed referee, replay protection, rebuzz, next and stop.');
  } finally {
    for (const client of clients) client.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
