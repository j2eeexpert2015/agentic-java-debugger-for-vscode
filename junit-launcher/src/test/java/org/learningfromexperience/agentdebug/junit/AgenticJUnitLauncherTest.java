package org.learningfromexperience.agentdebug.junit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Collectors;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class AgenticJUnitLauncherTest {

    private static List<String> run(Path dir, String... extra) throws Exception {
        Path results = dir.resolve("results.jsonl");
        String[] args = new String[4 + extra.length];
        args[0] = "--results";
        args[1] = results.toString();
        args[2] = "--class";
        args[3] = CasesSample.class.getName();
        System.arraycopy(extra, 0, args, 4, extra.length);
        assertEquals(0, AgenticJUnitLauncher.run(args));
        return Files.readAllLines(results, StandardCharsets.UTF_8);
    }

    private static List<String> finished(List<String> lines) {
        return lines.stream().filter(l -> l.startsWith("{\"event\":\"testFinished\"")).collect(Collectors.toList());
    }

    private static String line(List<String> lines, String methodName) {
        return finished(lines).stream().filter(l -> l.contains("\"methodName\":\"" + methodName + "\""))
                .findFirst().orElseThrow(() -> new AssertionError("no result for " + methodName + " in " + lines));
    }

    @Test
    @DisplayName("JL-U1 a whole class: every outcome, a tag the build excludes does not matter, last line runFinished")
    void jlU1(@TempDir Path dir) throws Exception {
        List<String> lines = run(dir);
        assertTrue(lines.get(0).startsWith("{\"event\":\"runStarted\""), lines.get(0));
        assertTrue(lines.get(lines.size() - 1).startsWith("{\"event\":\"runFinished\""), lines.get(lines.size() - 1));
        assertTrue(line(lines, "passes").contains("\"status\":\"PASSED\""));
        String failed = line(lines, "failsWithValues");
        assertTrue(failed.contains("\"status\":\"FAILED\""), failed);
        assertTrue(failed.contains("\"expected\":\"100\""), failed);
        assertTrue(failed.contains("\"actual\":\"120\""), failed);
        assertTrue(failed.contains("\"exceptionClass\":\"org.opentest4j.AssertionFailedError\""), failed);
        assertTrue(failed.contains("CasesSample.failsWithValues"), "trace names the test: " + failed);
        String error = line(lines, "throwsError");
        assertTrue(error.contains("\"status\":\"ERROR\"") && error.contains("\"message\":\"boom\""), error);
        assertTrue(line(lines, "disabled").contains("\"status\":\"SKIPPED\""));
        assertTrue(line(lines, "evenOnly[1]").contains("\"status\":\"FAILED\""));
        assertTrue(line(lines, "evenOnly[2]").contains("\"status\":\"PASSED\""));
        assertTrue(line(lines, "evenOnly[3]").contains("\"status\":\"FAILED\""));
    }

    @Test
    @DisplayName("JL-U2 one method, also a parameterized one (found by name, not by a no-argument signature)")
    void jlU2(@TempDir Path dir) throws Exception {
        List<String> lines = run(dir, "--method", "evenOnly");
        assertEquals(3, finished(lines).size(), lines.toString());
        assertTrue(finished(lines).stream().allMatch(l -> l.contains("\"methodName\":\"evenOnly[")), lines.toString());
    }

    @Test
    @DisplayName("JL-U3 a missing class or method gives runError, not runFinished")
    void jlU3(@TempDir Path dir) throws Exception {
        Path results = dir.resolve("r.jsonl");
        int code = AgenticJUnitLauncher.run(new String[] {"--results", results.toString(), "--class", "no.such.Test"});
        assertEquals(2, code);
        List<String> lines = Files.readAllLines(results, StandardCharsets.UTF_8);
        assertTrue(lines.get(1).startsWith("{\"event\":\"runError\"") && lines.get(1).contains("not on the test class path"),
                lines.toString());
        assertFalse(lines.stream().anyMatch(l -> l.contains("runFinished")));
        List<String> noMethod = run2(dir, "missingMethod");
        assertTrue(noMethod.get(1).contains("No method named missingMethod"), noMethod.toString());
    }

    private static List<String> run2(Path dir, String method) throws Exception {
        Path results = dir.resolve("m.jsonl");
        AgenticJUnitLauncher.run(new String[] {"--results", results.toString(), "--class",
                CasesSample.class.getName(), "--method", method});
        return Files.readAllLines(results, StandardCharsets.UTF_8);
    }

    @Test
    @DisplayName("JL-U4 JSON text is escaped (quotes, backslashes, line breaks, control characters)")
    void jlU4() {
        java.util.Map<String, Object> m = new java.util.LinkedHashMap<>();
        m.put("a", "x\"y\\z\n\u0001");
        m.put("n", 3);
        m.put("skip", null);
        assertEquals("{\"a\":\"x\\\"y\\\\z\\n\\u0001\",\"n\":3}", Results.json(m));
    }
}
