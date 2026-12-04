package org.learningfromexperience.eclipse.agentdebug.mcp;

import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.learningfromexperience.agentdebug.report.format.Json;

import io.modelcontextprotocol.server.McpServerFeatures.SyncToolSpecification;
import io.modelcontextprotocol.spec.McpSchema.Tool;

/**
 * Which IDE is at the other end of the bridge, and which bridge commands it supports (VS Code extension, delivery 1a).
 *
 * <p>At start the MCP server asks the IDE once, {@code GET_CAPABILITIES}. The VS Code extension answers with its name
 * and the commands it implements; the server then
 * <ul>
 *   <li>offers only the tools whose bridge command the IDE supports, so an agent never sees a tool that can only fail;</li>
 *   <li>names the IDE in the tool texts and instructions ("VS Code's debugger", not "Eclipse's debugger").</li>
 * </ul>
 * <b>Eclipse is unchanged:</b> its plugin answers {@code GET_CAPABILITIES} with "Unknown command", which (like an IDE
 * that is not running yet, or any other failure) gives the Eclipse profile: every tool, the texts as they are.
 * {@code AGENTDEBUG_IDE} (set by the VS Code launcher) still names the IDE when it cannot be asked.
 *
 * <p>Plain Java apart from the MCP types; unit-tested by {@code IdeProfileTest}.
 *
 * @author Ayan Dutta
 */
final class IdeProfile {

    static final String ECLIPSE = "Eclipse";
    static final String ENV_IDE = "AGENTDEBUG_IDE";
    static final String ENV_SERVER_NAME = "AGENTDEBUG_SERVER_NAME";
    static final String DEFAULT_SERVER_NAME = "eclipse-debugger";
    static final String COMMAND = "GET_CAPABILITIES";
    /** Socket read timeout of the one question at start: short, so an agent's start is never held up long. */
    static final int TIMEOUT_MILLIS = 3_000;

    /**
     * The bridge command behind each tool. A tool not listed here (ping, get_investigation_report, the opt-in fixture
     * tools) does not depend on one IDE command and is always offered.
     */
    static final Map<String, String> TOOL_COMMANDS = Map.ofEntries(
            Map.entry("list_debug_sessions", "LIST_DEBUG_SESSIONS"),
            Map.entry("list_breakpoints", "LIST_BREAKPOINTS"),
            Map.entry("set_breakpoint", "SET_BREAKPOINT"),
            Map.entry("begin_debug_investigation", "BEGIN_INVESTIGATION"),
            Map.entry("finish_debug_investigation", "FINISH_INVESTIGATION"),
            Map.entry("remove_breakpoint", "REMOVE_BREAKPOINT"),
            Map.entry("set_conditional_breakpoint", "SET_CONDITIONAL_BREAKPOINT"),
            Map.entry("set_exception_breakpoint", "SET_EXCEPTION_BREAKPOINT"),
            Map.entry("list_exception_breakpoints", "LIST_EXCEPTION_BREAKPOINTS"),
            Map.entry("remove_exception_breakpoint", "REMOVE_EXCEPTION_BREAKPOINT"),
            Map.entry("set_tracepoint", "SET_TRACEPOINT"),
            Map.entry("list_junit_tests", "LIST_JUNIT_TESTS"),
            Map.entry("start_junit_test", "START_JUNIT_TEST"),
            Map.entry("get_junit_results", "GET_JUNIT_RESULTS"),
            Map.entry("expand_frame_variable", "EXPAND_VARIABLE"),
            Map.entry("restart_debug_session", "RESTART_DEBUG"),
            Map.entry("configure_step_filters", "SET_STEP_FILTERS"),
            Map.entry("list_run_configurations", "LIST_RUN_CONFIGURATIONS"),
            Map.entry("list_java_applications", "LIST_JAVA_APPLICATIONS"),
            Map.entry("start_java_application", "START_JAVA_APPLICATION"),
            Map.entry("start_debug_session", "START_DEBUG"),
            Map.entry("show_debug_location", "SHOW_DEBUG_LOCATION"),
            Map.entry("get_bridge_operation", "GET_OPERATION"),
            Map.entry("get_bridge_diagnostics", "GET_BRIDGE_DIAGNOSTICS"),
            Map.entry("get_debug_status", "GET_DEBUG_STATE"),
            Map.entry("get_debug_threads", "GET_THREADS"),
            Map.entry("get_stack_frames", "GET_STACK"),
            Map.entry("get_frame_variables", "GET_VARIABLES"),
            Map.entry("evaluate_expression", "EVALUATE_EXPRESSION"),
            Map.entry("control_debug_session", "CONTROL_DEBUG"),
            Map.entry("wait_for_stop", "WAIT_FOR_STOP"),
            Map.entry("get_process_output", "GET_PROCESS_OUTPUT"),
            Map.entry("wait_for_debug_pause", "GET_THREADS"));

    /** Sends one authenticated bridge command and returns the reply line. */
    @FunctionalInterface
    interface Bridge {
        String send(String command) throws IOException;
    }

    private final String ide;
    private final String serverName;
    /** Supported bridge commands; null = not known, every tool is offered (Eclipse). */
    private final Set<String> commands;

    IdeProfile(String ide, String serverName, Set<String> commands) {
        this.ide = ide == null || ide.isBlank() ? ECLIPSE : ide.strip();
        this.serverName = serverName == null || serverName.isBlank() ? DEFAULT_SERVER_NAME : serverName.strip();
        this.commands = commands == null ? null : Set.copyOf(commands);
    }

    /** Asks the IDE once; never throws. Any failure gives the profile from the environment (Eclipse by default). */
    static IdeProfile fetch(Map<String, String> env, Bridge bridge) {
        String reply = null;
        try {
            reply = bridge == null ? null : bridge.send(COMMAND);
        } catch (IOException | RuntimeException notAvailable) {
            // Not running yet, or an older IDE plugin: the environment decides.
        }
        return from(reply, env);
    }

    /** The profile for one reply (null when the IDE could not be asked). Pure; the unit tests use this. */
    static IdeProfile from(String reply, Map<String, String> env) {
        String envIde = env == null ? null : env.get(ENV_IDE);
        String server = env == null ? null : env.get(ENV_SERVER_NAME);
        if (reply == null || !reply.contains("\"status\":\"success\"")) return new IdeProfile(envIde, server, null);
        try {
            Map<String, Object> parsed = Json.obj(Json.parse(reply));
            String ide = Json.str(parsed.get("ide"));
            Set<String> supported = null;
            if (parsed.get("commands") instanceof List<?> list) {
                supported = new LinkedHashSet<>();
                for (Object item : list) if (item instanceof String name) supported.add(name);
            }
            return new IdeProfile(ide != null ? ide : envIde, server, supported);
        } catch (RuntimeException unreadable) {
            return new IdeProfile(envIde, server, null);
        }
    }

    String ide() {
        return ide;
    }

    String serverName() {
        return serverName;
    }

    /** True when the tool can work with this IDE (always for a tool that needs no specific command). */
    boolean supports(String toolName) {
        if (commands == null) return true;
        String command = TOOL_COMMANDS.get(toolName);
        return command == null || commands.contains(command);
    }

    /** The text with this IDE's name and server name; unchanged for Eclipse with the default server name. */
    String text(String text) {
        if (text == null) return null;
        String result = text;
        if (!DEFAULT_SERVER_NAME.equals(serverName)) result = result.replace(DEFAULT_SERVER_NAME, serverName);
        if (!ECLIPSE.equals(ide)) result = result.replace(ECLIPSE, ide);
        return result;
    }

    /** The tools this IDE supports, with its name in their descriptions; order and call handlers unchanged. */
    List<SyncToolSpecification> adapt(List<SyncToolSpecification> tools) {
        List<SyncToolSpecification> adapted = new ArrayList<>(tools.size());
        for (SyncToolSpecification spec : tools) {
            Tool tool = spec.tool();
            if (!supports(tool.name())) continue;
            String description = text(tool.description());
            if (description == null || description.equals(tool.description())) {
                adapted.add(spec);
                continue;
            }
            Tool renamed = new Tool(tool.name(), tool.title(), description, tool.inputSchema(), tool.outputSchema(),
                    tool.annotations(), tool.meta(), tool.icons());
            adapted.add(new SyncToolSpecification(renamed, spec.callHandler()));
        }
        return adapted;
    }
}
