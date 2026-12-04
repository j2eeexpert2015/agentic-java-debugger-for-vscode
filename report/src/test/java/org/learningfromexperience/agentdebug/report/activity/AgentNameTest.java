package org.learningfromexperience.agentdebug.report.activity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * Unit tests (JUnit 5) for the agent's name in brackets (Ayan 2 Dec 2026, {@link AgentName}).
 *
 * @author Ayan Dutta
 */
class AgentNameTest {

    @Test
    @DisplayName("AN-U1 Claude Code is Claude, GitHub Copilot for Eclipse is GitHub Copilot, others by their own name")
    void anU1() {
        assertEquals("Claude", AgentName.of("claude-code 2.1.334"));
        assertEquals("GitHub Copilot", AgentName.of("Eclipse/copilot-eclipse 4.41.0.v20260828-1142/0.22.0.202611251609_nightly"));
        assertEquals("Cursor", AgentName.of("cursor 1.0"));
        assertEquals("Some Agent", AgentName.of("some-agent 3"));
        assertNull(AgentName.of(null));
        assertNull(AgentName.of("  "));
        assertEquals("Agent (Claude)", AgentName.agent("claude-code"));
        assertEquals("Agent", AgentName.agent(null), "unknown: no brackets");
    }
}
