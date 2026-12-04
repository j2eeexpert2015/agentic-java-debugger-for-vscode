package org.learningfromexperience.agentdebug.report.activity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * Real runs played back event by event (30 Nov 2026). Each file in {@code activity-runs/} holds the events of one
 * recorded investigation, in the order and with the titles the MCP server sends them, and the steps the view must end
 * up with. Two runs broke the page before activity-app-20 (a wait that ends without a pause, two calls in parallel);
 * the other three always worked and must keep working. The same files drive the Eclipse UI test UI-06, which checks
 * the drawing in the real Agent Activity window.
 */
class ActivityRunsTest {

    /** One recorded run: its events, what it must give, and the steps it must end with. */
    record Run(String name, List<String> events, int calls, int pauses, String outcome, String id, List<String> steps) {
    }

    static Run load(String name) throws IOException {
        List<String> events = new ArrayList<>(), steps = new ArrayList<>();
        int calls = -1, pauses = -1;
        String outcome = null, id = null;
        try (InputStream in = ActivityRunsTest.class.getResourceAsStream("/activity-runs/" + name + ".txt")) {
            assertNotNull(in, "activity-runs/" + name + ".txt");
            for (String line : new String(in.readAllBytes(), StandardCharsets.UTF_8).split("\n")) {
                line = line.strip();
                if (line.isEmpty()) continue;
                if (line.startsWith("#expect ")) {
                    Matcher m = Pattern.compile("calls=(\\d+) pauses=(\\d+) outcome=(\\S+) id=(\\S+)").matcher(line);
                    assertTrue(m.find(), line);
                    calls = Integer.parseInt(m.group(1));
                    pauses = Integer.parseInt(m.group(2));
                    outcome = m.group(3);
                    id = m.group(4);
                } else if (line.startsWith("#step ")) {
                    steps.add(line.substring(6));
                } else if (!line.startsWith("#")) {
                    events.add(line);
                }
            }
        }
        return new Run(name, events, calls, pauses, outcome, id, steps);
    }

    private static String describe(ActivityStore.Step s) {
        return s.kind() + "|" + s.status() + "|" + s.title();
    }

    @ParameterizedTest(name = "AR-U1 {0}")
    @ValueSource(strings = {"spring-parallel-and-timeout", "spring-wait-ends-program-ended", "java-orderbatch",
            "spring-four-pauses", "spring-one-pause"})
    @DisplayName("AR-U1: a recorded run played back gives every step once, finished, in start order, nothing left running")
    void arU1(String name) throws IOException {
        Run run = load(name);
        ActivityStore store = new ActivityStore();
        int maxRunning = 0;
        for (String e : run.events()) {
            assertEquals("{\"status\":\"success\"}", store.accept(e), "every event is taken");
            ActivityStore.Investigation now = store.current();
            assertNotNull(now);
            maxRunning = Math.max(maxRunning, (int) now.steps().stream().filter(ActivityStore.Step::running).count());
            // While it runs, the model the page gets has a start for every step (the page draws from it).
            String model = ActivityApp.model(now, 0, true, null);
            assertFalse(model.contains("\"start\":0,"), "a step without a start: " + name);
        }
        ActivityStore.Investigation inv = store.current();
        assertEquals(run.id(), inv.id());
        assertEquals(run.outcome(), inv.outcome());
        assertEquals(run.calls(), inv.steps().size(), "each call is one step: " + name);
        assertEquals(run.steps(), inv.steps().stream().map(ActivityRunsTest::describe).toList(), "the steps, in order");
        assertTrue(inv.steps().stream().noneMatch(ActivityStore.Step::running), "nothing left running");
        assertEquals(run.pauses(), inv.steps().stream().filter(s -> s.title().startsWith("Paused")).count());
        Instant previous = Instant.EPOCH;
        for (ActivityStore.Step s : inv.steps()) {
            Instant start = Instant.parse(s.startedAt()), end = Instant.parse(s.finishedAt());
            assertFalse(start.isBefore(previous), "start order: " + s.title());
            assertFalse(end.isBefore(start), "ends after it starts: " + s.title());
            previous = start;
        }
        String model = ActivityApp.model(inv, 0, false, null);
        assertEquals(run.calls(), Pattern.compile("\"start\":\\d{13},").matcher(model).results().count(),
                "the report's model has a start for every step");
        if (name.startsWith("spring-parallel") || name.startsWith("spring-wait"))
            assertEquals(2, maxRunning, "this run really had two calls running at once");
    }

    @ParameterizedTest(name = "AR-U2 {0}")
    @ValueSource(strings = {"spring-parallel-and-timeout", "spring-wait-ends-program-ended"})
    @DisplayName("AR-U2: the wait that ends without a pause keeps its own start and result, not the next call's")
    void arU2(String name) throws IOException {
        ActivityStore store = new ActivityStore();
        for (String e : load(name).events()) store.accept(e);
        List<ActivityStore.Step> steps = store.current().steps();
        ActivityStore.Step wait = steps.get(6);
        assertEquals("STOP", wait.kind());
        assertTrue(wait.title().startsWith(name.contains("ended") ? "Program ended" : "Waiting for a breakpoint"), wait.title());
        assertEquals("FAILED", steps.get(5).status(), "the refused resume before it stays FAILED");
        assertTrue(Instant.parse(steps.get(7).startedAt()).isAfter(Instant.parse(wait.finishedAt())), "the next call starts after it");
    }

    @ParameterizedTest(name = "AR-U3 {0}")
    @ValueSource(strings = {"spring-parallel-and-timeout"})
    @DisplayName("AR-U3: two reads in parallel, the second answering first: each result goes to its own read")
    void arU3(String name) throws IOException {
        ActivityStore store = new ActivityStore();
        for (String e : load(name).events()) store.accept(e);
        List<ActivityStore.Step> steps = store.current().steps();
        ActivityStore.Step error = steps.get(10), cause = steps.get(11);
        assertEquals("Expanded variable: error", error.title());
        assertEquals("Expanded variable: error.cause", cause.title());
        assertTrue(Instant.parse(error.startedAt()).isBefore(Instant.parse(cause.startedAt())), "error was asked first");
        assertTrue(Instant.parse(error.finishedAt()).isAfter(Instant.parse(cause.finishedAt())), "and answered last");
    }
}
