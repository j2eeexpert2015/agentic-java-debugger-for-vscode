package org.learningfromexperience.agentdebug.report.activity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.ZoneId;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.learningfromexperience.agentdebug.report.format.Json;

/**
 * {@link ActivityApp#liveModel}: the model an IDE without Java draws itself (the VS Code extension, OPEN-VS-1a). It must
 * be the same model as {@link ActivityApp#update}, plain JSON, plus the report file once there is one.
 *
 * @author Ayan Dutta
 */
class ActivityAppLiveModelTest {

    private static ActivityStore.Investigation inv(String reportFile) {
        return new ActivityStore.Investigation("eef84716-1111-2222-3333-444455556666", "NORMAL", "claude-code 2.1.332",
                "Why is the <b>total</b> wrong?", true, "2026-11-29T08:31:30Z", List.of(), 0,
                reportFile == null ? null : "FINISHED", null, List.of(), reportFile,
                reportFile == null ? null : "2026-11-29T08:31:52Z", ActivityStore.PROGRAM_ENDED, null,
                "2026-11-29T08:31:50Z", null, "vscode-debugger 0.1.0", "claude-sonnet-5-5", null);
    }

    @Test
    @DisplayName("ALM-U1: the live model is the update call's model, as plain JSON")
    void almU1() {
        ActivityStore.Investigation running = inv(null);
        String update = ActivityApp.update(running, 3, ZoneId.of("UTC"), ActivityApp.buildsLine());
        String model = ActivityApp.liveModel(running, 3);
        assertEquals("adUpdate(" + model + ");", update, "same model as the Eclipse view gets, with the builds line");
        Map<String, Object> parsed = Json.obj(Json.parse(model));
        assertEquals(Boolean.TRUE, parsed.get("live"));
        assertFalse(parsed.containsKey("reportFile"), "no report yet");
        assertFalse(model.contains("<"), "still safe inside a script");
    }

    @Test
    @DisplayName("ALM-U2: once the report is written, the model names its file")
    void almU2() {
        String model = ActivityApp.liveModel(inv("C:\\work\\debug-reports\\Orders <1>.html"), 0);
        Map<String, Object> parsed = Json.obj(Json.parse(model));
        assertEquals("C:\\work\\debug-reports\\Orders <1>.html", parsed.get("reportFile"));
        assertFalse(model.contains("<"), "the path is escaped like every other string");
    }

    @Test
    @DisplayName("ALM-U4 (4 Dec 2026): with a host IDE other than Eclipse, the model names it and the builds line names the product")
    void almU4() {
        try {
            ActivityApp.host("VS Code", "Agentic Debugger for Java");
            Map<String, Object> parsed = Json.obj(Json.parse(ActivityApp.liveModel(inv(null), 0)));
            assertEquals("VS Code", parsed.get("ide"));
            assertTrue(String.valueOf(parsed.get("builds")).startsWith("Agentic Debugger for Java \u00b7 extension build "),
                    String.valueOf(parsed.get("builds")));
            assertEquals("VS Code", Json.obj(Json.parse(ActivityApp.liveModel(null, 0))).get("ide"),
                    "the waiting page knows the IDE too");
            ActivityApp.host("Eclipse", null);
            assertFalse(ActivityApp.liveModel(inv(null), 0).contains("\"ide\""), "Eclipse: unchanged model");
        } finally {
            ActivityApp.host(null, null);
        }
    }

    @Test
    @DisplayName("ALM-U3: no investigation gives the waiting page's model")
    void almU3() {
        assertEquals("{\"live\":true,\"dropped\":0,\"none\":true}", ActivityApp.liveModel(null, 0));
        assertTrue(Json.obj(Json.parse(ActivityApp.liveModel(null, 0))).containsKey("none"));
    }
}
