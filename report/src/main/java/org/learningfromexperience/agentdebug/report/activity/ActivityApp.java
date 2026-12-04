package org.learningfromexperience.agentdebug.report.activity;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;

import org.learningfromexperience.agentdebug.report.BuildStamp;
import org.learningfromexperience.agentdebug.report.IdeLook;
import org.learningfromexperience.agentdebug.report.format.Json;

/**
 * The Agent Activity page and the HTML report drawn by one script (Ayan, 29 Nov 2026: "it would go as an activity as
 * well as HTML report"). The layout was settled in the live mockups of 29 Nov (docs/design/activity-layout.md):
 * the status line and the prompt at the top; on the left the Timeline (one block per stage, the current pause
 * blinking, the conclusion open at the end); on the right the agent diagram (Agent, MCP server, Eclipse plugin,
 * Target VM, live) with its call log beside it, and the Runtime sequence (Pauses / Call path) below them. A click on
 * a block, a box or a call-log row opens a movable, resizable popup with the details; a call-log row also marks its
 * Timeline block. After the finish, the call log's replay goes back through the run and moves the whole page.
 *
 * <p>Java only turns an {@link ActivityStore.Investigation} into a JSON model ({@link #model}); the page draws
 * everything from it ({@code activity-app.js}, {@code activity-app.css}, next to this class).
 * <ul>
 *   <li>Agent Activity view: {@link #shell} once, then {@link #update} ({@code adUpdate(model)}) on every change.
 *       The page calls back into Eclipse through {@code adAction} (open, openReport, stop, theme), as before.</li>
 *   <li>HTML report: {@link #report}, one self-contained file with the final model in it. Without a script (a mail
 *       preview), a {@code noscript} block shows the earlier report page ({@link ActivityPage#report}), so the
 *       report still reads and the trials' REPORT CHECK still finds the request, the conclusion and the cleanup.</li>
 * </ul>
 *
 * @author Ayan Dutta
 */
public final class ActivityApp {

    private ActivityApp() {
    }

    private static final String CSS = resource("activity-app.css");

    /**
     * VS Code repository addition (4 Dec 2026, report/ORIGIN.md): the IDE at the other end of the bridge and the
     * product name, set once by the MCP server. For any IDE but Eclipse the model carries {@code ide}, so the page names
     * that IDE's parts ("VS Code extension", "Java debugger"), and the builds line names the product. Unset (Eclipse):
     * nothing changes.
     */
    private static volatile String hostIde;
    private static volatile String hostProduct;

    public static void host(String ide, String product) {
        hostIde = ide == null || ide.isBlank() ? null : ide.strip();
        hostProduct = product == null || product.isBlank() ? null : product.strip();
    }

    private static boolean otherHost() {
        return hostIde != null && !"Eclipse".equals(hostIde);
    }

    /** The line under the page naming the builds: the IDE part's build and the MCP server's (OPEN-95). */
    static String buildsLine() {
        if (otherHost()) {
            return BuildStamp.line(hostProduct == null ? "Agentic Debugger" : hostProduct, "extension",
                    IdeLook.build(), BuildStamp.current());
        }
        return BuildStamp.line(IdeLook.build(), BuildStamp.current());
    }
    private static final String SCRIPT = resource("activity-app.js");

    /** The view's page, loaded once; light unless the user chose dark. Filled by {@link #update}. */
    public static String shell(boolean dark) {
        return "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><style>" + CSS + "</style></head><body"
                + (dark ? "" : " class=\"light\"") + ">" + body() + "<script>" + SCRIPT + "</script></body></html>";
    }

    /** The script call that shows this state of the investigation (no investigation yet: a waiting page). */
    public static String update(ActivityStore.Investigation inv, long droppedEvents, ZoneId zone) {
        return update(inv, droppedEvents, zone, null);
    }

    /**
     * The same, with the line under the page that names the builds (OPEN-95, {@link BuildStamp#line}); null: no line.
     */
    public static String update(ActivityStore.Investigation inv, long droppedEvents, ZoneId zone, String builds) {
        return "adUpdate(" + model(inv, droppedEvents, true, null, builds) + ");";
    }

    /**
     * The live view's model as plain JSON, for an IDE that draws the view itself from {@code activity-app.js} (the VS Code
     * extension: the MCP server builds the model and sends it with {@code ACTIVITY_MODEL}). The same model as
     * {@link #update}, plus {@code reportFile} (full path, once the report is written), so the view's "Open report"
     * button knows the file. Never throws on a missing investigation (gives the waiting page's model).
     */
    public static String liveModel(ActivityStore.Investigation inv, long droppedEvents) {
        String model = model(inv, droppedEvents, true, null, inv == null ? null : buildsLine());
        if (inv == null || inv.reportFile() == null) return model;
        StringBuilder field = new StringBuilder(",");
        string(field, "reportFile");
        field.append(':');
        string(field, inv.reportFile());
        return model.substring(0, model.length() - 1) + field + "}";
    }

    /**
     * The debugging session report: one file, nothing loaded from anywhere. Light, with a Dark button.
     *
     * @param product shown next to "Debugging session report" (the report setting's project name)
     */
    public static String report(ActivityStore.Investigation inv, long droppedEvents, ZoneId zone, String product) {
        return report(inv, droppedEvents, zone, product, false);
    }

    /**
     * The debugging session report in the IDE's look (1 Dec 2026, Ayan: the report follows Eclipse's theme): dark when
     * {@code dark}, light otherwise; its button switches it either way.
     */
    public static String report(ActivityStore.Investigation inv, long droppedEvents, ZoneId zone, String product,
                                boolean dark) {
        String legacy = ActivityPage.report(inv, droppedEvents, zone, product);
        String title = between(legacy, "<title>", "</title>");
        String legacyCss = between(legacy, "<style>", "</style>");
        int bodyStart = legacy.indexOf('>', legacy.indexOf("<body")) + 1;
        String legacyBody = legacy.substring(bodyStart, legacy.lastIndexOf("</body>"))
                .replaceAll("(?s)<script>.*?</script>", "");
        return "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>" + title + "</title>"
                + "<style>" + CSS + "</style></head><body" + (dark ? "" : " class=\"light\"") + ">" + body()
                + "<noscript><style>" + legacyCss + "</style><div class=\"report dark\">" + legacyBody + "</div></noscript>"
                + "<script>window.AD_MODEL=" + model(inv, droppedEvents, false, product, buildsLine()) + ";" + SCRIPT
                + "</script>"
                + "</body></html>";
    }

    private static String body() {
        return "<div id=\"top\"></div><main id=\"app\"></main><div id=\"pop\" role=\"dialog\"></div>";
    }

    /**
     * The page's model, as JSON (every {@code <} written as {@code <}, so it is safe inside a script):
     * the investigation's identity, the agent's details, its steps (kind, title, status, details lines, start and
     * end as epoch milliseconds; a step still running has no end), the outcome, conclusion, cleanup and the agent's
     * structured findings, and what Eclipse sees of the program now.
     */
    static String model(ActivityStore.Investigation inv, long droppedEvents, boolean live, String product) {
        return model(inv, droppedEvents, live, product, null);
    }

    /** @param builds OPEN-95: the line under the page naming the plugin and MCP server builds; null: none */
    static String model(ActivityStore.Investigation inv, long droppedEvents, boolean live, String product,
                        String builds) {
        StringBuilder o = new StringBuilder("{");
        field(o, "live", live);
        field(o, "dropped", droppedEvents);
        if (product != null) field(o, "product", product);
        if (otherHost()) field(o, "ide", hostIde);
        if (inv == null) {
            field(o, "none", true);
            return close(o);
        }
        field(o, "id", inv.id());
        if (builds != null) field(o, "builds", builds);
        field(o, "mode", inv.mode());
        field(o, "client", inv.client());
        field(o, "request", inv.request());
        field(o, "requestExact", inv.requestExact());
        field(o, "skill", inv.skill());
        field(o, "model", inv.model());
        field(o, "effort", inv.effort());
        field(o, "title", ActivityPage.title(inv));
        field(o, "startedAt", epoch(inv.startedAt()));
        if (inv.finished()) field(o, "finishedAt", Math.max(epoch(inv.finishedAt()), epoch(inv.startedAt())));
        field(o, "outcome", inv.outcome());
        field(o, "conclusion", inv.conclusion());
        o.append("\"cleanup\":");
        value(o, inv.cleanup() == null ? List.of() : inv.cleanup());
        o.append(',');
        if (inv.analysis() != null) {
            Object analysis;
            try {
                analysis = Json.parse(inv.analysis());
            } catch (RuntimeException unreadable) {
                analysis = null;
            }
            if (analysis != null) {
                o.append("\"analysis\":");
                value(o, analysis);
                o.append(',');
            }
        }
        field(o, "program", inv.program());
        field(o, "programWhere", inv.programWhere());
        // When the last event arrived: only for the live view (a report rebuilt from its events must come out the same).
        if (live) field(o, "lastActivity", epoch(inv.lastActivity()));
        field(o, "hasReport", live && inv.reportFile() != null);
        // The report file, for the end notice's Open and Copy path (activity-app-24); only live, never inside a report.
        if (live && inv.reportFile() != null) field(o, "reportPath", inv.reportFile());
        field(o, "droppedSteps", inv.droppedSteps());
        o.append("\"steps\":[");
        boolean first = true;
        for (ActivityStore.Step s : inv.steps()) {
            if (!first) o.append(',');
            first = false;
            StringBuilder step = new StringBuilder("{");
            field(step, "kind", s.kind());
            field(step, "title", s.title());
            field(step, "status", s.status());
            field(step, "ms", s.durationMs());
            field(step, "start", epoch(s.startedAt()));
            if (!s.running()) field(step, "end", epoch(s.finishedAt()));
            step.append("\"details\":");
            value(step, s.details() == null ? List.of() : s.details());
            o.append(step).append('}');
        }
        o.append("],");
        return close(o);
    }

    private static String close(StringBuilder o) {
        if (o.charAt(o.length() - 1) == ',') o.setLength(o.length() - 1);
        return o.append('}').toString();
    }

    private static void field(StringBuilder o, String name, Object v) {
        if (v == null) return;
        string(o, name);
        o.append(':');
        value(o, v);
        o.append(',');
    }

    private static void value(StringBuilder o, Object v) {
        if (v == null) o.append("null");
        else if (v instanceof Boolean || v instanceof Integer || v instanceof Long) o.append(v);
        else if (v instanceof Number n) {
            double d = n.doubleValue();
            o.append(Double.isFinite(d) ? (d == Math.rint(d) && Math.abs(d) < 1e15 ? Long.toString((long) d) : Double.toString(d)) : "null");
        } else if (v instanceof Map<?, ?> m) {
            o.append('{');
            boolean first = true;
            for (Map.Entry<?, ?> e : m.entrySet()) {
                if (!first) o.append(',');
                first = false;
                string(o, String.valueOf(e.getKey()));
                o.append(':');
                value(o, e.getValue());
            }
            o.append('}');
        } else if (v instanceof List<?> l) {
            o.append('[');
            for (int i = 0; i < l.size(); i++) {
                if (i > 0) o.append(',');
                value(o, l.get(i));
            }
            o.append(']');
        } else string(o, String.valueOf(v));
    }

    /** A JSON string that is also safe in an HTML script element: {@code <}, {@code >}, {@code &} and the line separators escaped. */
    static void string(StringBuilder o, String text) {
        o.append('"');
        for (char c : text.toCharArray()) {
            switch (c) {
                case '"' -> o.append("\\\"");
                case '\\' -> o.append("\\\\");
                case '\n' -> o.append("\\n");
                case '\r' -> o.append("\\r");
                case '\t' -> o.append("\\t");
                case '<' -> o.append("\\u003c");
                case '>' -> o.append("\\u003e");
                case '&' -> o.append("\\u0026");
                case ' ' -> o.append("\\u2028");
                case ' ' -> o.append("\\u2029");
                default -> {
                    if (c < 0x20) o.append(String.format("\\u%04x", (int) c));
                    else o.append(c);
                }
            }
        }
        o.append('"');
    }

    private static long epoch(String isoInstant) {
        try {
            return isoInstant == null ? 0 : Instant.parse(isoInstant).toEpochMilli();
        } catch (RuntimeException unparsable) {
            return 0;
        }
    }

    private static String between(String text, String from, String to) {
        int a = text.indexOf(from);
        int b = a < 0 ? -1 : text.indexOf(to, a + from.length());
        return a < 0 || b < 0 ? "" : text.substring(a + from.length(), b);
    }

    private static String resource(String name) {
        try (InputStream in = ActivityApp.class.getResourceAsStream(name)) {
            if (in == null) throw new IllegalStateException("Missing resource " + name + " next to " + ActivityApp.class.getName());
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
