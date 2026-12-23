package com.ayman.casinohub;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** The phone is the authority. Invoked under HubServer's lock, even on timer ticks. */
final class AutoReferee {
    interface Clock { long now(); }
    interface Records {
        Set<String> seenQuestions();
        void markSeen(String text);
        void forgetSeen(List<String> texts);
        void adjustScore(String id, int points) throws Exception;
        JSONObject getPlayer(String id) throws Exception;
    }
    private static final class Question {
        final String text, answer, category;
        final int level, group;
        final List<String> options;
        Question(JSONArray pair, String category, int level, int group, List<String> options) throws Exception {
            this.text = pair.getString(0);
            this.answer = pair.getString(1);
            this.category = category;
            this.level = level;
            this.group = group;
            this.options = options;
        }
    }
    private final BuzzerRules rules;
    private final Records records;
    private final Set<String> connected;
    private final Clock clock;
    private final List<Question> bank = new ArrayList<>(), pool = new ArrayList<>();
    private final Set<String> categories = new LinkedHashSet<>(), seen;
    private final Set<Question> drawn = new HashSet<>();
    private final Set<Integer> usedGroups = new HashSet<>();
    private final List<String> rotation = new ArrayList<>();
    private final Map<String,Integer> scores = new HashMap<>();
    private String last;
    private int count, number, attempt;
    private Question current;
    private List<String> choices;
    private final Map<Integer,String> wrongChoices = new java.util.LinkedHashMap<>();
    private static final int QUESTION_MS = 30000, ANSWER_MS = 8000;
    private long deadline, questionLeft;
    private int wordMs, optionMs, wordCount, optionCount;
    private String[] words;

    boolean active;

    AutoReferee(BuzzerRules rules, Records records, Set<String> connected, Clock clock, InputStream source) throws Exception {
        this.rules = rules;
        this.records = records;
        this.connected = connected;
        this.clock = clock;
        seen = records.seenQuestions();
        StringBuilder json = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(source, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) json.append(line);
        }
        JSONArray groups = new JSONArray(json.toString());
        for (int i = 0; i < groups.length(); i++) {
            JSONObject group = groups.getJSONObject(i);
            String category = group.getString("category");
            categories.add(category);
            JSONArray items = group.getJSONArray("items");
            List<String> answers = new ArrayList<>();
            for (int j = 0; j < items.length(); j++) answers.add(items.getJSONArray(j).getString(1));
            for (int j = 0; j < items.length(); j++) {
                bank.add(new Question(items.getJSONArray(j), category, group.getInt("level"), i, answers));
            }
        }
    }
    int size() { return bank.size(); }

    static int integer(JSONObject obj, String key, int fallback) {
        if (!obj.has(key)) return fallback;
        Object value = obj.opt(key);
        if (!(value instanceof Number)) return -1;
        Number n = (Number) value;
        return n.doubleValue() == n.intValue() ? n.intValue() : -1;
    }
    void start(JSONObject msg) throws Exception {
        if (active && !"finished".equals(rules.phase)) throw new IllegalStateException("فيه ماتش شغّال بالفعل");
        if ("answering".equals(rules.phase) || "open".equals(rules.phase))
            throw new IllegalStateException("اقفل الجولة اليدوية الأول");
        if (connected.isEmpty()) throw new IllegalStateException("لازم لاعب واحد على الأقل يدخل الأول");
        int total = integer(msg, "count", 10);
        int level = integer(msg, "level", 0);
        int wordSpeed = integer(msg, "wordMs", 400);
        int optionSpeed = integer(msg, "optionMs", 1000);
        String category = msg.has("category") ? msg.getString("category") : "";
        if ((total != 5 && total != 10 && total != 15 && total != 20) || level < 0 || level > 3 ||
                (!category.isEmpty() && !categories.contains(category)) ||
                (wordSpeed != 200 && wordSpeed != 400 && wordSpeed != 600 && wordSpeed != 800) ||
                (optionSpeed != 500 && optionSpeed != 1000 && optionSpeed != 1500))
            throw new IllegalArgumentException("راجع إعدادات الماتش");
        pool.clear();
        for (Question q : bank) {
            if ((category.isEmpty() || category.equals(q.category)) && (level == 0 || level == q.level)) pool.add(q);
        }
        drawn.clear();
        usedGroups.clear();
        rotation.clear();
        last = null;
        count = total;
        wordMs = wordSpeed;
        optionMs = optionSpeed;
        questionLeft = 0;
        number = attempt = 0;
        current = null;
        wrongChoices.clear();
        scores.clear();
        for (String id : connected) scores.put(id, 0);
        active = true;
        transition("ready", 5000, "استعدوا لأول سؤال");
    }
    void stop() {
        if (!active) throw new IllegalStateException("الحكم التلقائي مش شغّال");
        active = false;
        transition("closed", 0, "رجعنا لوضع المذيع");
    }
    void join(String id) {
        if (!active || "finished".equals(rules.phase)) return;
        if (!scores.containsKey(id)) scores.put(id, 0);
        if ("waiting".equals(rules.phase)) transition("ready", 5000, "نكمل الماتش بعد العد التنازلي");
    }
    private void transition(String phase, int duration, String message) {
        rules.phase = phase;
        rules.winnerId = null;
        rules.lastEvent = message;
        deadline = duration == 0 ? 0 : clock.now() + duration;
    }
    private Question draw() {
        List<Question> fresh = new ArrayList<>();
        for (Question q : pool) if (!seen.contains(q.text) && !drawn.contains(q)) fresh.add(q);
        if (fresh.isEmpty()) {
            List<String> expired = new ArrayList<>();
            for (Question q : pool) if (!drawn.contains(q)) {
                expired.add(q.text);
                fresh.add(q);
            }
            records.forgetSeen(expired);
            seen.removeAll(expired);
        }
        Set<String> available = new HashSet<>();
        for (Question q : fresh) available.add(q.category);
        rotation.retainAll(available);
        if (rotation.isEmpty()) {
            rotation.addAll(available);
            Collections.shuffle(rotation);
            if (rotation.size() > 1 && rotation.get(rotation.size() - 1).equals(last)) Collections.rotate(rotation, 1);
        }
        last = rotation.remove(rotation.size() - 1);
        List<Question> byCategory = new ArrayList<>(), diverse = new ArrayList<>();
        for (Question q : fresh) if (q.category.equals(last)) {
            byCategory.add(q);
            if (!usedGroups.contains(q.group)) diverse.add(q);
        }
        List<Question> pick = diverse.isEmpty() ? byCategory : diverse;
        Collections.shuffle(pick);
        Question q = pick.get(0);
        records.markSeen(q.text);
        seen.add(q.text);
        drawn.add(q);
        usedGroups.add(q.group);
        return q;
    }
    private void next() {
        if (connected.isEmpty()) {
            current = null;
            transition("waiting", 0, "مستنيين رجوع اللاعبين");
            return;
        }
        current = draw();
        wrongChoices.clear();
        choices = new ArrayList<>(current.options);
        Collections.shuffle(choices);
        number++;
        attempt = 1;
        rules.roundId++;
        words = current.text.trim().split("\\s+");
        wordCount = 1;
        optionCount = 0;
        questionLeft = QUESTION_MS;
        transition("open", QUESTION_MS, "اللي يعرف الإجابة يضرب الجرس");
    }
    private boolean progress(long now) {
        long elapsed = Math.max(0, QUESTION_MS - (deadline - now));
        int shownWords = (int) Math.min(words.length, 1 + elapsed / wordMs);
        int shownOptions = (int) Math.min(4, Math.max(0,
                (elapsed - (words.length - 1L) * wordMs) / optionMs));
        boolean changed = shownWords != wordCount || shownOptions != optionCount;
        wordCount = shownWords;
        optionCount = shownOptions;
        return changed;
    }
    String buzz(String id, int round) {
        long now = clock.now();
        if (active && now >= deadline) return "انتهى وقت الجرس";
        String rejected = rules.buzz(id, round);
        if (active && rejected == null) {
            progress(now);
            questionLeft = Math.max(0, deadline - now);
            deadline = now + ANSWER_MS;
        }
        return rejected;
    }
    boolean answer(String id, int round, int choice) throws Exception {
        if (!active || !"answering".equals(rules.phase) || !id.equals(rules.winnerId)
                || round != rules.roundId || clock.now() >= deadline)
            throw new IllegalArgumentException("الدور مش ليك أو وقت الإجابة خلص");
        if (choice < 0 || choice > 3) throw new IllegalArgumentException("اختيار غير صالح");
        boolean correct = current.answer.equals(choices.get(choice));
        if (!correct) wrongChoices.put(choice, records.getPlayer(id).getString("name"));
        judge(correct, false);
        return correct;
    }
    private void judge(boolean correct, boolean timeout) throws Exception {
        String id = rules.winnerId;
        String name = records.getPlayer(id).getString("name");
        int points = correct ? 1 : -1;
        records.adjustScore(id, points);
        scores.put(id, scores.get(id) + points);
        String verdict = correct ? "جاوب صح" : timeout ? "وقته خلص" : "جاوب غلط";
        String result = name + " " + verdict + (correct ? " (+1)" : " (-1)");
        if (!correct && attempt < 3 && !connected.isEmpty()) {
            attempt++;
            rules.roundId++;
            transition("open", (int) questionLeft, result + " · الجرس مفتوح للكل");
        } else transition("reveal", 4500, result);
    }
    boolean tick() throws Exception {
        if (!active || deadline == 0) return false;
        long now = clock.now();
        if (now < deadline) return "open".equals(rules.phase) && progress(now);
        switch (rules.phase) {
            case "ready": next(); break;
            case "open": transition("reveal", 4500, "وقت الجرس خلص"); break;
            case "answering": judge(false, true); break;
            case "reveal":
                if (number == count) transition("finished", 0, "انتهى الماتش");
                else next();
                break;
            default: return false;
        }
        return true;
    }
    private static String visibleWords(String[] words, int count) {
        StringBuilder text = new StringBuilder();
        for (int i = 0; i < count; i++) {
            if (i > 0) text.append(' ');
            text.append(words[i]);
        }
        return text.toString();
    }
    void decorate(JSONObject data) throws Exception {
        data.put("partyBank", new JSONObject().put("total", size()).put("categories", new JSONArray(categories)));
        if (!active) {
            data.put("auto", JSONObject.NULL);
            return;
        }
        JSONArray players = data.getJSONArray("players");
        List<JSONObject> board = new ArrayList<>();
        for (int i = 0; i < players.length(); i++) {
            JSONObject p = players.getJSONObject(i);
            Integer score = scores.get(p.getString("id"));
            if (score != null) board.add(p.put("score", score));
        }
        Collections.sort(board, (a,b) -> Integer.compare(b.optInt("score"), a.optInt("score")));
        data.put("players", new JSONArray(board));
        JSONObject match = new JSONObject().put("count", count).put("number", number)
                .put("attempt", attempt).put("remainingMs", Math.max(0L, deadline - clock.now()))
                .put("questionRemainingMs", "answering".equals(rules.phase) ? questionLeft :
                        "open".equals(rules.phase) ? Math.max(0L, deadline - clock.now()) : 0)
                .put("wordMs", wordMs).put("optionMs", optionMs);
        data.put("question", JSONObject.NULL);
        if (current != null) {
            boolean show = "reveal".equals(rules.phase) || "finished".equals(rules.phase);
            String visible = show ? current.text : visibleWords(words, wordCount);
            data.put("question", new JSONObject().put("text", visible).put("category", current.category)
                    .put("level", current.level).put("options", new JSONArray(show ? choices : choices.subList(0, optionCount))));
            if (show) match.put("answer", current.answer);
        }
        JSONArray wrong = new JSONArray();
        for (Map.Entry<Integer,String> entry : wrongChoices.entrySet()) wrong.put(new JSONObject().put("choice", entry.getKey()).put("name", entry.getValue()));
        match.put("wrongChoices", wrong);
        data.put("auto", match);
    }
}
