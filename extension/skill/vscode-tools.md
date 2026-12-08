# vscode-debugger tools (preview 1b)

The tools of the `vscode-debugger` MCP server in VS Code. The server offers only the tools VS Code supports; the
tool names are the same as in the Eclipse version.

| Need | Tool | Notes |
|---|---|---|
| Is VS Code connected? | `eclipse_ping` | Name kept for compatibility; answers `PONG` from VS Code |
| What to run | `list_java_applications`, `list_run_configurations`, `list_junit_tests` | Main classes; saved launch.json configurations (read only); test methods |
| Start or end an investigation | `begin_debug_investigation`, `finish_debug_investigation` | `finish` cleans up only what the investigation created |
| Breakpoints | `set_breakpoint`, `set_conditional_breakpoint`, `set_tracepoint`, `remove_breakpoint`, `list_breakpoints` | `typeName` is the fully qualified class name; existing breakpoints are never changed |
| Exception breakpoints | `set_exception_breakpoint`, `list_exception_breakpoints`, `remove_exception_breakpoint` | Only in the investigation's own programs; exact class; VS Code's own exception settings are not changed |
| Start the program | `start_java_application`, `start_debug_session`, `restart_debug_session` | Inline configuration (launch.json is never written) or a saved one; `launchName` in the reply |
| Tests | `start_junit_test`, `get_junit_results` | `runner` ide (default, like the IDE's Debug Test, JUnit 5) or build (Maven/Gradle with the build's configuration); `mode=run` without the debugger; `wait_for_stop` returns the result when a debug run ends |
| Wait for a stop | `wait_for_stop` | Reason, thread, top frames, locals in one call |
| Look around | `get_debug_status`, `get_debug_threads`, `get_stack_frames`, `get_frame_variables`, `expand_frame_variable` | Read-only |
| Run code | `evaluate_expression` | Runs in the program; `allowSideEffects=true` |
| Move | `control_debug_session` | `RESUME`, `PAUSE`, `STEP_INTO`, `STEP_OVER`, `STEP_RETURN`, `STOP` (own sessions only) |
| Step filters | `configure_step_filters` | Kept for the launch; used from its next start or restart |
| Program output | `get_process_output` | `stdout`, `stderr`; `console` holds debugger and tracepoint messages |
| Show the place | `show_debug_location` | Opens the source at the current line |
| A call that timed out | `get_bridge_operation` | The result of a command that answered `BRIDGE_TIMEOUT` |
| Report | `get_investigation_report` | Only if the finish reply has no `reportFile` |
