package com.ayman.casinohub;

import java.io.FileInputStream;
import java.util.*;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import static org.junit.Assert.*;

public class AutoRefereeTest implements AutoReferee.Records {
    private final Set<String> history = new HashSet<>();
    private final Set<String> connected = new HashSet<>(Arrays.asList("A", "B"));
    private final Map<String,Integer> totals = new HashMap<>();
    private final BuzzerRules rules = new BuzzerRules();
    private AutoReferee ref;
    private long now;
    @Override public Set<String> seenQuestions() { return new HashSet<>(history); }
    @Override public void markSeen(String text) { history.add(text); }
    @Override public void forgetSeen(List<String> texts) { history.removeAll(texts); }
    @Override public void adjustScore(String id, int points) { totals.put(id, totals.get(id) + points); }
    @Override public JSONObject getPlayer(String id) throws Exception {
        return new JSONObject().put("id", id).put("name", id).put("score", totals.get(id));
    }

    @Before public void setup() throws Exception {
        totals.put("A", 0);
        totals.put("B", 0);
        ref = new AutoReferee(rules, this, connected, () -> now, new FileInputStream("../../questions/party.json"));
    }
    private JSONObject state() throws Exception {
        JSONObject s = new JSONObject().put("players", new JSONArray().put(getPlayer("A")).put(getPlayer("B")));
        ref.decorate(s);
        return s;
    }
    private void advance(int ms) throws Exception {
        now += ms;
        assertTrue(ref.tick());
    }
    private int correctChoice() throws Exception {
        JSONObject q = state().getJSONObject("question");
        JSONArray opts = q.getJSONArray("options");
        String correct = null;
        JSONArray bank = new JSONArray(new String(java.nio.file.Files.readAllBytes(
                java.nio.file.Paths.get("../../questions/party.json")), java.nio.charset.StandardCharsets.UTF_8));
        for(int i=0;i<bank.length();i++) {
            JSONArray pairs = bank.getJSONObject(i).getJSONArray("items");
            for(int j=0;j<4;j++) {
                JSONArray item = pairs.getJSONArray(j);
                if (item.get(0).equals(q.get("text"))) correct = item.getString(1);
            }
        }
        for (int i=0; i<4; i++) if(opts.get(i).equals(correct)) return i;
        throw new AssertionError("No correct option");
    }
    @Test public void refereeOwnsClockChoicesAndScores() throws Exception {
        assertEquals(1008, ref.size());
        ref.start(new JSONObject().put("count", 5));
        assertNotNull(ref.buzz("A", 0));
        now += 4999;
        assertFalse(ref.tick());
        advance(1);
        advance(15000);
        int round = rules.roundId;
        assertNull(ref.buzz("A", round));
        assertNotNull(ref.buzz("B", round));
        assertFalse(state().getJSONObject("auto").has("answer"));
        assertFalse(state().getJSONObject("question").has("answer"));
        int choice = correctChoice();
        assertThrows(IllegalArgumentException.class, () -> ref.answer("B",round,choice));
        assertThrows(IllegalArgumentException.class, () -> ref.answer("A",round,-1));
        assertFalse(ref.answer("A",round,(choice+1)%4));
        assertEquals(-1, (int) totals.get("A"));
        assertNotNull(ref.buzz("A",round));
        assertNull(ref.buzz("A",rules.roundId));
        assertThrows(IllegalArgumentException.class, () -> ref.answer("A",round,choice));
        assertTrue(ref.answer("A", rules.roundId,choice));
        assertEquals(0, (int) totals.get("A"));
        assertTrue(state().getJSONObject("auto").has("answer"));
        assertThrows(IllegalArgumentException.class, () -> ref.answer("A",rules.roundId,choice));
        advance(4500);
        for(int i=0;i<3;i++) {
            assertNull(ref.buzz("B",rules.roundId));
            now += 8000;
            assertThrows(IllegalArgumentException.class, () -> ref.answer("B",rules.roundId,0));
            assertTrue(ref.tick());
        }
        assertEquals("reveal", rules.phase);
        assertEquals(-3, (int) totals.get("B"));
        connected.clear();
        advance(4500);
        assertEquals("waiting", rules.phase);
        connected.add("A");
        ref.join("A");
        advance(5000);
        for (int i=0;i<3;i++) { advance(30000); advance(4500); }
        assertEquals("finished",rules.phase);
        assertEquals(5,history.size());
        ref.stop();
        assertTrue(state().isNull("auto"));
        assertFalse(ref.tick());
    }
    @Test public void filteredRematchesDoNotRepeatWithinMatch() throws Exception {
        for(int n=0;n<2;n++) {
            ref.start(new JSONObject().put("category","كورة وملاعب").put("level",3).put("count",20));
            Set<String> match = new HashSet<>();
            advance(5000);
            for (int i=0;i<20;i++) {
                advance(15000);
                JSONObject q = state().getJSONObject("question");
                assertEquals("كورة وملاعب",q.get("category"));
                assertEquals(3,q.getInt("level"));
                assertTrue(match.add(q.getString("text")));
                advance(15000);
                advance(4500);
            }
            assertEquals("finished",rules.phase);
        }
    }

    @Test public void progressiveRevealFreezesAndResumesAtExactPosition() throws Exception {
        ref.start(new JSONObject().put("count",5).put("wordMs",400).put("optionMs",1000));
        advance(5000);
        JSONObject first = state().getJSONObject("question");
        assertEquals(1,first.getString("text").split("\\s+").length);
        assertEquals(0,first.getJSONArray("options").length());
        assertEquals(30000,state().getJSONObject("auto").getInt("questionRemainingMs"));
        advance(450);
        JSONObject two = state().getJSONObject("question");
        assertEquals(2,two.getString("text").split("\\s+").length);
        assertNull(ref.buzz("A",rules.roundId));
        now += 5000;
        assertFalse(ref.tick());
        assertEquals(two.toString(),state().getJSONObject("question").toString());
        assertEquals(29550,state().getJSONObject("auto").getInt("questionRemainingMs"));
        advance(3000);
        assertEquals("open",rules.phase);
        assertEquals(two.toString(),state().getJSONObject("question").toString());
        assertEquals(29550,state().getJSONObject("auto").getInt("questionRemainingMs"));
        // Find the exact first-option boundary, independently of the randomly drawn question length.
        while(state().getJSONObject("question").getJSONArray("options").length()==0) {
            now += 50;
            ref.tick();
        }
        JSONObject one = state().getJSONObject("question");
        assertEquals(1,one.getJSONArray("options").length());
        int left = state().getJSONObject("auto").getInt("questionRemainingMs");
        assertNull(ref.buzz("B",rules.roundId));
        now += 5000;
        assertFalse(ref.tick());
        assertEquals(one.toString(),state().getJSONObject("question").toString());
        advance(3000);
        assertEquals(left,state().getJSONObject("auto").getInt("questionRemainingMs"));
        assertEquals(one.toString(),state().getJSONObject("question").toString());
        now += 949;
        assertFalse(ref.tick());
        advance(51);
        assertEquals(2,state().getJSONObject("question").getJSONArray("options").length());
        advance(2000);
        int choice=correctChoice();
        assertNull(ref.buzz("A",rules.roundId));
        assertTrue(ref.answer("A",rules.roundId,choice));
        assertEquals("reveal",rules.phase);
        assertEquals(0,(int) totals.get("A"));
        assertEquals(-1,(int) totals.get("B"));
    }
}
