package org.learningfromexperience.agentdebug.report;

/**
 * The IDE's look as the IDE last reported it (1 Dec 2026, Ayan: the report follows Eclipse's light or dark theme), so
 * the HTML report opens in the same look as the IDE and its live view.
 *
 * <p>The IDE adds {@code "ideLook":"dark"} or {@code "ideLook":"light"} to its answer to each live activity event; the
 * MCP server's forwarder hands that answer to {@link #seen(String)}. The report writer asks {@link #dark()} when it
 * writes. Nothing reported (an older plugin, live events off, the IDE not reachable): light.
 *
 * <p>OPEN-95: the IDE also adds its build stamp ({@code "ideBuild":"3f2c1a9"}, {@link BuildStamp}), so the report can
 * name the plugin build next to the MCP server's own. Nothing reported: unknown.
 *
 * @author Ayan Dutta
 */
public final class IdeLook {

    /** The field the IDE adds to its answer. */
    public static final String FIELD = "ideLook";

    /** The field with the IDE's build stamp (OPEN-95). */
    public static final String BUILD_FIELD = "ideBuild";

    private static volatile Boolean dark;
    private static volatile String build;

    private IdeLook() {
    }

    /** Takes the look from one IDE answer; an answer without the field changes nothing. */
    public static void seen(String reply) {
        if (reply == null) return;
        if (reply.contains("\"" + FIELD + "\":\"dark\"")) dark = Boolean.TRUE;
        else if (reply.contains("\"" + FIELD + "\":\"light\"")) dark = Boolean.FALSE;
        String key = "\"" + BUILD_FIELD + "\":\"";
        int at = reply.indexOf(key);
        if (at >= 0) {
            int end = reply.indexOf('"', at + key.length());
            String stamp = end < 0 ? "" : reply.substring(at + key.length(), end);
            if (stamp.matches("unknown|[0-9a-f]{7,40}( \\+ changes)?")) build = stamp;
        }
    }

    /** The IDE's build stamp as it last reported it; null when it said nothing (OPEN-95). */
    public static String build() {
        return build;
    }

    /** True when the IDE last said dark; false when it said light or said nothing. */
    public static boolean dark() {
        return Boolean.TRUE.equals(dark);
    }

    /** Forgets what the IDE said (for tests). */
    public static void reset() {
        dark = null;
        build = null;
    }
}
