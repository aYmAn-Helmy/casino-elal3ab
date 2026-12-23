## Match protocol in v0.3.0

A player socket can also log in as a host. Start a match with at least one connected player and no open manual round.

- Authenticated host sends `{"type":"host-action","action":"auto-start","count":10,"category":"","level":0}`. Counts are 5, 10, 15 or 20. An empty category and level 0 select all, otherwise use `state.partyBank.categories` and levels 1 to 3.
- `state.auto` is null in manual play. During a match it contains count, number, attempt and remainingMs measured at send time. Public question data includes text, category, level and shuffled options. Even an authenticated host gets a null host-question in this mode.
- Phases run from ready to open, answering and reveal. A new roundId is assigned on every opening. Buzz normally, then only the active socket of the winning player may send `{"type":"answer","roundId":1,"choice":0}` with the latest roundId and a zero-based choice. No client time or points are accepted.
- Only reveal and finished expose `state.auto.answer`. The player list shows match scores until the host sends `{"type":"host-action","action":"auto-stop"}`. The finished phase also allows another auto-start. With everyone offline the next draw waits in waiting.
- Legacy imports, cards and manual adjudication are disabled during a match. `/api/health` returns manual questions and autoQuestions separately.

# Casino Party LAN — WebSocket protocol (MVP)

Connect to: `ws://CASAOS_IP:3000/ws` on the local LAN. For browser origins, connect from the same host; non-browser mobile clients may have no Origin header.

Each message is a single JSON object (`type` field required). All clients receive `{ "type": "state", "state": {...} }` on connect and whenever game state changes. The server, not clients, decides the winner.

## Player actions

```json
{ "type": "join", "name": "Ahmed", "token": "" }
```

Server responds:

```json
{ "type": "joined", "player": { "id": "UUID", "name": "Ahmed", "score": 0, "token": "64_HEX_CHARS" } }
```

Save `token` securely per installation and send it on the next `join` to restore the same player's score. Never share it with other players.

When `state.phase == "open"`, send the **last server-announced** round ID:

```json
{ "type": "buzz", "roundId": 1 }
```

Server responds to sender with `{ "type": "buzz-result", "ok": true|false, "reason": "..." }` and broadcasts `state` if the buzz succeeds. The first accepted message at the server wins; client timestamps are **not** trusted.

## Host actions

```json
{ "type": "host-login", "pin": "PRIVATE_ADMIN_PIN" }
```

Responds `{ "type": "host-ok" }` on success. Only this authorized socket can send:

```json
{ "type": "host-action", "action": "open" }
```

Actions: `open`, `correct`, `wrong`, `close`, `reset-scores`, `clear-players`. Correct adds `CORRECT_POINTS`. Wrong deducts `WRONG_POINTS` and reopens the buzzer for other connected players. Every reopening increases `roundId` to reject delayed packets.

State fields: `roomName`, `phase` (`idle`, `open`, `answering`, `closed`), `roundId`, `winnerId`, `winnerName`, `players` (`id`, `name`, `score`, `connected`, `excluded`), `correctPoints`, `wrongPoints`, `lastEvent`, `serverTime`.

## HTTP endpoints

- `/` — landing
- `/play` — mobile-friendly player UI (already usable without APK)
- `/admin` — host dashboard (PIN required for control)
- `/screen` — public live scores/TV view
- `/download` — APK binary only **after** an `.apk` file is placed in the CasaOS `/DATA/AppData/casino-party-lan/apk` folder; responds 404 otherwise
- `/api/health` — health and APK readiness

## Network/security notes

- Put all devices on the same Wi-Fi/LAN. Disable AP/client isolation on the router.
- Do **not** forward port 3000 to the public internet. HTTP and WS are unencrypted on the local network.
- Restrict the admin PIN to the host. Repeated failed logins on one connection are limited.
- No remote code execution, Docker socket mount, privileged container, or public API key is required.
- Winner is **first arrival at server**, not necessarily the first physical touch if Wi-Fi latency differs.
## Question-bank actions (host only)

After `host-login` succeeds:

```json
{ "type": "questions-import", "questions": [{ "text": "سؤال", "answer": "الإجابة", "category": "عام", "source": "مصدر المستخدم", "reference": "مرجع اختياري" }] }
```

Import atomically replaces the whole bank; 1–1000 distinct questions. Required string fields: text, answer, category; optional: source, reference. The host receives `import-ok` and a private `host-question` message. All users see only `state.question` (id, text, category) and `state.questionStats` (total, remaining), never the answer.

Additional host commands: `{ "type": "host-action", "action": "next-question" }` and `{ "type": "host-action", "action": "reset-question-usage" }`.

No third-party commercial questions are bundled.


## Player-only scoring notification (v0.1.2)

When the host sends `{ "type": "host-action", "action": "correct" }` for the player who currently has the answering right, the server commits the score update and **only then** sends to that player's connected WebSocket:

```json
{ "type": "answer-correct", "playerId": "UUID", "roundId": 7, "points": 10 }
```

This notification is **not** sent when a buzzer is won (`buzz-result.ok`) or when the host marks an answer wrong; only a correct answer and awarded points should cause the player-side reward chime. The tap bell stays local to the tap gesture. There are no lock sounds.

## Score policy and referee cards — v0.1.3

The default configuration is `CORRECT_POINTS=1`, `WRONG_POINTS=1`.
Wrong answer subtracts 1 and immediately opens a new buzzer `roundId` for **all connected players**, including the player who was just marked wrong.
No player is excluded after a wrong answer.

Authenticated host commands:

```json
{ "type": "host-action", "action": "yellow-card", "playerId": "<player UUID>" }
```
```json
{ "type": "host-action", "action": "red-card", "playerId": "<player UUID>" }
```

Yellow deducts 1 and increments `players[].yellow_cards`; red deducts 3 and increments `players[].red_cards`. No kick/ban implied. `reset-scores` also clears both card counts.

Optional real bell: `GET /bell.mp3` serves `DATA_DIR/bell.mp3`, or 404 if unavailable; browser falls back to procedural bell.


## Automatic referee and progressive TV display (v0.4.0)

Authorized start command:
```json
{ "type": "host-action", "action": "auto-start", "count": 10, "category": "", "level": 0, "wordMs": 400, "optionMs": 1000 }
```
Supported speeds: wordMs 200/400/600/800, optionMs 500/1000/1500. Stop with host-action auto-stop.
A separate, unjoined TV socket sends `{"type":"screen-view"}`. Only such sockets receive question text and progressively revealed choices in automatic mode. All player/host controller sockets receive question:null and no auto.answer; the manual mode protocol is unchanged. The display route is public on the local network, not an anti-cheating security boundary.
The opening countdown is 5 seconds. The first word appears as the buzzer opens and subsequent words are emitted progressively. Once text completes, options appear in stable order. The server owns the 30-second active question clock; while answering, it freezes question progress and questionRemainingMs and starts the 8-second answering clock (remainingMs). A wrong or missed answer subtracts configured WRONG_POINTS and reopens for all with a new roundId and the remaining question clock, up to three attempts. The TV receives the full question, choices and auto.answer at reveal. Only the current buzzer winner may send `{"type":"answer","roundId":7,"choice":0}`, where choices 0–3 correspond to أ، ب، ج، د.
