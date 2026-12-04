package org.learningfromexperience.eclipse.agentdebug.mcp;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.learningfromexperience.agentdebug.report.ReportEvent;
import org.learningfromexperience.agentdebug.report.ReportEvent.StepKind;
import org.learningfromexperience.agentdebug.report.ReportEvent.StepStatus;
import org.learningfromexperience.agentdebug.report.format.Json;

/**
 * Unit tests (JUnit 5) for the model form of {@link ActivityForwarder} (AFM-U1 to AFM-U3, VS Code delivery 1a): with
 * {@code AGENTDEBUG_LIVE_FORMAT=model} every event is followed by one {@code ACTIVITY_MODEL} command carrying the whole
 * live model; the event form (Eclipse) is unchanged. No IDE needed.
 *
 * @author Ayan Dutta
 */
class ActivityForwarderModelTest {

    private final List<String> sent = new ArrayList<>();
    private final PrintStream log = new PrintStream(new ByteArrayOutputStream(), true, StandardCharsets.UTF_8);

    private static Map<String, Object> model(String command) {
        assertTrue(command.startsWith("ACTIVITY_MODEL "), command);
        String json = new String(Base64.getUrlDecoder().decode(command.substring("ACTIVITY_MODEL ".length())),
                StandardCharsets.UTF_8);
        return Json.obj(Json.parse(json));
    }

    @Test
    @DisplayName("AFM-U1 model form: each event sends the whole model, which grows step by step")
    void afmU1() {
        ActivityForwarder forwarder = new ActivityForwarder(c -> { sent.add(c); return "{\"status\":\"success\"}"; }, log, true);
        assertTrue(forwarder.modelForm());
        Instant at = Instant.parse("2026-11-30T10:00:00Z");
        forwarder.investigationStarted(new ReportEvent.InvestigationStarted("inv-1", at, "NORMAL", "claude-code",
                "Why is the total wrong?", true));
        forwarder.stepRecorded(new ReportEvent.StepRecorded("inv-1", at, StepKind.STOP, StepStatus.OK,
                "Stopped at breakpoint: OrderService.quote, line 24", List.of("rate  int  0"), List.of(), 37));
        forwarder.investigationFinished(new ReportEvent.InvestigationFinished("inv-1", at, ReportEvent.Outcome.FINISHED,
                "The rate is 0.", List.of("JVM ended: true"), Path.of("debug-reports", "Orders.html")));

        assertEquals(3, sent.size(), "one command per event");
        Map<String, Object> first = model(sent.get(0));
        assertEquals("inv-1", first.get("id"));
        assertEquals(Boolean.TRUE, first.get("live"));
        Map<String, Object> second = model(sent.get(1));
        assertEquals(1, ((List<?>) second.get("steps")).size(), "the step is in the next model");
        Map<String, Object> last = model(sent.get(2));
        assertEquals("FINISHED", last.get("outcome"));
        assertTrue(String.valueOf(last.get("reportFile")).endsWith("Orders.html"), "Open report knows the file: " + last);
    }

    @Test
    @DisplayName("AFM-U2 model form: an IDE that does not know ACTIVITY_MODEL stops the sending, said once")
    void afmU2() {
        ActivityForwarder forwarder = new ActivityForwarder(c -> { sent.add(c);
            return "{\"status\":\"error\",\"message\":\"Unknown command\"}"; }, log, true);
        Instant at = Instant.parse("2026-11-30T10:00:00Z");
        forwarder.investigationStarted(new ReportEvent.InvestigationStarted("inv-2", at, "NORMAL", "x", "y", true));
        forwarder.stepStarted(new ReportEvent.StepStarted("inv-2", at, StepKind.STOP, "Waiting"));
        assertEquals(1, sent.size());
        assertTrue(forwarder.unsupported());
    }

    @Test
    @DisplayName("AFM-U3 event form (Eclipse) unchanged: the two-argument constructor sends ACTIVITY_EVENT")
    void afmU3() {
        ActivityForwarder forwarder = new ActivityForwarder(c -> { sent.add(c); return "{\"status\":\"success\"}"; }, log);
        assertFalse(forwarder.modelForm());
        forwarder.investigationStarted(new ReportEvent.InvestigationStarted("inv-3", Instant.now(), "NORMAL", "x", "y", true));
        assertTrue(sent.get(0).startsWith("ACTIVITY_EVENT "), sent.get(0));
    }
}
