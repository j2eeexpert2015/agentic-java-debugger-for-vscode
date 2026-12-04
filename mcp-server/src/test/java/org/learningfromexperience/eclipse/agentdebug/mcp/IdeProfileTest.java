package org.learningfromexperience.eclipse.agentdebug.mcp;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import io.modelcontextprotocol.server.McpServerFeatures.SyncToolSpecification;
import io.modelcontextprotocol.spec.McpSchema.CallToolResult;
import io.modelcontextprotocol.spec.McpSchema.Tool;

/**
 * Unit tests (JUnit 5) for {@link IdeProfile} (IP-U1 to IP-U6, VS Code delivery 1a): Eclipse keeps every tool and
 * text; VS Code gets only the tools it supports, with its own name. No IDE needed.
 *
 * @author Ayan Dutta
 */
class IdeProfileTest {

    private static final String VSCODE_REPLY = "{\"status\":\"success\",\"ide\":\"VS Code\",\"ideVersion\":\"1.106.0\","
            + "\"commands\":[\"BEGIN_INVESTIGATION\",\"FINISH_INVESTIGATION\",\"SET_BREAKPOINT\",\"GET_THREADS\"]}";

    private static SyncToolSpecification tool(String name, String description) {
        Tool tool = Tool.builder(name, Map.of("type", "object")).description(description).build();
        return new SyncToolSpecification(tool, (exchange, request) -> CallToolResult.builder().build());
    }

    private static List<SyncToolSpecification> tools() {
        return List.of(
                tool("ping", "Checks whether the MCP server is running"),
                tool("begin_debug_investigation", "Start a debugging investigation in Eclipse."),
                tool("set_breakpoint", "Sets a Java line breakpoint in Eclipse."),
                tool("start_junit_test", "Start an Eclipse JUnit test."),
                tool("wait_for_debug_pause", "Legacy wait."),
                tool("get_investigation_report", "Report path."));
    }

    private static List<String> names(List<SyncToolSpecification> specs) {
        return specs.stream().map(s -> s.tool().name()).toList();
    }

    @Test
    @DisplayName("IP-U1 Eclipse answers 'Unknown command': every tool, every text unchanged (same objects)")
    void ipU1() {
        IdeProfile eclipse = IdeProfile.from("{\"status\":\"error\",\"message\":\"Unknown command\"}", Map.of());
        assertEquals("Eclipse", eclipse.ide());
        assertEquals("eclipse-debugger", eclipse.serverName());
        List<SyncToolSpecification> original = tools();
        List<SyncToolSpecification> adapted = eclipse.adapt(original);
        assertEquals(names(original), names(adapted));
        for (int i = 0; i < original.size(); i++) assertSame(original.get(i), adapted.get(i), "not even rebuilt");
        assertEquals(DebugMcpServer.INSTRUCTIONS, eclipse.text(DebugMcpServer.INSTRUCTIONS));
    }

    @Test
    @DisplayName("IP-U2 VS Code: only supported tools, plus the tools that need no IDE command")
    void ipU2() {
        IdeProfile vscode = IdeProfile.from(VSCODE_REPLY, Map.of());
        assertEquals("VS Code", vscode.ide());
        assertEquals(List.of("ping", "begin_debug_investigation", "set_breakpoint", "wait_for_debug_pause",
                "get_investigation_report"), names(vscode.adapt(tools())), "start_junit_test is not offered");
        assertFalse(vscode.supports("start_junit_test"));
        assertTrue(vscode.supports("get_investigation_report"));
    }

    @Test
    @DisplayName("IP-U3 VS Code: the IDE and server names appear in tool texts and the instructions")
    void ipU3() {
        IdeProfile vscode = IdeProfile.from(VSCODE_REPLY, Map.of("AGENTDEBUG_SERVER_NAME", "vscode-debugger"));
        SyncToolSpecification begin = vscode.adapt(tools()).get(1);
        assertEquals("Start a debugging investigation in VS Code.", begin.tool().description());
        String instructions = vscode.text(DebugMcpServer.INSTRUCTIONS);
        assertFalse(instructions.contains("Eclipse"), instructions);
        assertFalse(instructions.contains("eclipse-debugger"), instructions);
        assertTrue(instructions.startsWith("vscode-debugger debugs"), instructions);
        assertEquals("vscode-debugger", vscode.serverName());
    }

    @Test
    @DisplayName("IP-U4 IDE not reachable: the environment names the IDE, every tool is offered")
    void ipU4() {
        IdeProfile notRunning = IdeProfile.fetch(Map.of("AGENTDEBUG_IDE", "VS Code"), command -> {
            throw new IOException("Connection refused");
        });
        assertEquals("VS Code", notRunning.ide());
        assertTrue(notRunning.supports("start_junit_test"), "unknown commands: nothing filtered");
        assertEquals("Eclipse", IdeProfile.fetch(Map.of(), command -> null).ide());
    }

    @Test
    @DisplayName("IP-U5 an unreadable reply never throws and gives the environment's profile")
    void ipU5() {
        IdeProfile odd = IdeProfile.from("{\"status\":\"success\", broken", Map.of("AGENTDEBUG_IDE", "VS Code"));
        assertEquals("VS Code", odd.ide());
        assertTrue(odd.supports("start_junit_test"));
    }

    @Test
    @DisplayName("IP-U6 token folder: AGENTDEBUG_TOKEN_DIR when set, ~/.eclipse-agentdebug otherwise")
    void ipU6() {
        assertEquals(Path.of(System.getProperty("user.home"), ".eclipse-agentdebug"), DebugMcpServer.tokenDirectory(null));
        assertEquals(Path.of(System.getProperty("user.home"), ".eclipse-agentdebug"), DebugMcpServer.tokenDirectory(" "));
        assertEquals(Path.of("C:/Users/me/.vscode-agentdebug"), DebugMcpServer.tokenDirectory("C:/Users/me/.vscode-agentdebug"));
    }
}
