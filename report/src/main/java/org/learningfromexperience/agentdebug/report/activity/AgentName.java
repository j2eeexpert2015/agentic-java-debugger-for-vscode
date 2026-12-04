package org.learningfromexperience.agentdebug.report.activity;

import java.util.Locale;

/**
 * The agent's name in brackets (Ayan 2 Dec 2026 17:42, mockup {@code agent-name-and-tabs-mockup.html}): "the agent
 * (Claude)", "the agent (GitHub Copilot)", taken from the MCP client Eclipse knows ({@code claude-code 2.1.334}). The
 * same rule as {@code agWho()} in activity-app.js: a client with "claude" in its name is Claude, one with "copilot" is
 * GitHub Copilot, any other is shown by its own name, capitalised, without the version; unknown: no name.
 *
 * @author Ayan Dutta
 */
public final class AgentName {

    private AgentName() {
    }

    /** "Claude", "GitHub Copilot", the client's own name, or null when the client is unknown. */
    public static String of(String client) {
        if (client == null || client.isBlank()) return null;
        String c = client.trim();
        String lower = c.toLowerCase(Locale.ROOT);
        if (lower.contains("claude")) return "Claude";
        if (lower.contains("copilot")) return "GitHub Copilot";
        // Any other client: its id without the version, words capitalised ("cursor 1.0" → "Cursor"), as agentName() in
        // the page.
        int space = c.indexOf(' ');
        String id = space > 0 ? c.substring(0, space) : c;
        StringBuilder name = new StringBuilder();
        for (String word : id.split("[-_]")) {
            if (word.isEmpty()) continue;
            if (name.length() > 0) name.append(' ');
            name.append(Character.toUpperCase(word.charAt(0))).append(word.substring(1));
        }
        return name.length() == 0 ? null : name.toString();
    }

    /** "Agent (Claude)", or "Agent" when the client is unknown. */
    public static String agent(String client) {
        String name = of(client);
        return name == null ? "Agent" : "Agent (" + name + ")";
    }
}
