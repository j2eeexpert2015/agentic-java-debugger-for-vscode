package org.learningfromexperience.eclipse.agentdebug.mcp;

import java.util.ArrayList;
import java.util.List;

/**
 * 30 Nov (Agent Activity message flow): what one tool call actually sent to Eclipse, for the report's technical
 * details. Records, on the thread that runs the tool, the bridge command names it sent and whether Eclipse said a
 * command used the debugged JVM ({@code "targetVm":true}, added by the plugin's bridge). That mark is removed from the
 * reply, so the agent sees the reply as before. Tools run one per thread; {@link #begin()} starts a call,
 * {@link #end()} returns what it sent and forgets it.
 *
 * @author Ayan Dutta
 */
final class BridgeTrace {

    /** What one tool call sent. */
    record Sent(List<String> commands, boolean targetVm) {
        static final Sent NONE = new Sent(List.of(), false);

        /** The technical detail lines: "Bridge: A, B" and "TargetVM: used"; none when nothing was sent. */
        List<String> lines() {
            List<String> lines = new ArrayList<>();
            if (!commands.isEmpty()) lines.add("Bridge: " + String.join(", ", commands));
            if (targetVm) lines.add("TargetVM: used");
            return lines;
        }
    }

    private static final String MARK = "\"targetVm\":true";
    private static final ThreadLocal<List<String>> COMMANDS = new ThreadLocal<>();
    private static final ThreadLocal<Boolean> USED = new ThreadLocal<>();

    private BridgeTrace() {
    }

    static void begin() {
        COMMANDS.set(new ArrayList<>());
        USED.remove();
    }

    static Sent end() {
        List<String> commands = COMMANDS.get();
        boolean used = Boolean.TRUE.equals(USED.get());
        COMMANDS.remove();
        USED.remove();
        return commands == null ? Sent.NONE : new Sent(List.copyOf(commands), used);
    }

    /**
     * Notes one command and its reply, and returns the reply without the plugin's mark. Commands sent outside a tool
     * call, and the unauthenticated PING, are not noted. Never throws.
     */
    static String note(String command, String response, boolean authenticated) {
        try {
            List<String> commands = COMMANDS.get();
            if (commands != null && authenticated && command != null) {
                int space = command.indexOf(' ');
                String name = space < 0 ? command : command.substring(0, space);
                if (!name.isEmpty() && !commands.contains(name)) commands.add(name);
            }
            if (response == null || !response.contains(MARK)) return response;
            if (commands != null) USED.set(Boolean.TRUE);
            return strip(response);
        } catch (RuntimeException e) {
            return response;
        }
    }

    /** The reply without {@code "targetVm":true}, as the plugin put it: the first field of the object. */
    static String strip(String response) {
        String r = response.replace(MARK + ",", "");
        return r.replace("{" + MARK + "}", "{}").replace(MARK, "");
    }
}
