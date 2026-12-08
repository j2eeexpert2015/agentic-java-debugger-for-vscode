---
name: vscode-debugger
description: Investigates Java and Spring Boot problems at runtime with the Agentic Debugger for Java in VS Code (the vscode-debugger MCP server). Use when the user asks to debug, and whenever the user reports a bug or symptom in a Java project open in VS Code even without asking to debug - a wrong, unexpected or null value, total or result; an exception, crash or wrong HTTP status; unexpected output; something that "seems broken" or "does not work" - or asks why something happens or what is going wrong. Observes the real values with breakpoints instead of guessing from the source or adding print statements or logging. Not for code explanations, reviews or generation with no problem to investigate.
argument-hint: "[debugging problem]"
---

# VS Code debugger — skill v0.2.2 (preview)

Use the `vscode-debugger` MCP server to investigate **real JVM execution** in VS Code's Java debugger, not just source-code symptoms. This skill contains guidance; it does not add tools. It applies to Java and Spring Boot programs with a main class, saved launch configurations (launch.json) and JUnit tests of Maven and Gradle modules.

## Activation and boundaries

- Respond to the user's actual request. If the user merely asks to explain or review code, do not launch or alter a debug session.
- Do not invent observations. Distinguish source reasoning, actual debugger evidence, and unverified hypotheses.
- Call `eclipse_ping` first (despite its name, it checks the connection to the IDE that answers: here VS Code). If the `vscode-debugger` tools are absent or the IDE is unreachable, **stop before investigating**: tell the user the VS Code debugger is not connected (in Claude Code, `/mcp` shows the `vscode-debugger` entry; in VS Code, the command **Agentic Debugger: Check Setup** shows what to fix) and ask whether to continue without it. Never present a result obtained without the debugger as a runtime diagnosis.
- Identify the exact target: a main class from `list_java_applications`, a saved configuration from `list_run_configurations`, or a test from `list_junit_tests`. If several plausible targets remain, ask rather than guess.
- Read `references/debugging-strategies.md` for diagnostic strategy; load **only** the relevant `java-debugging.md`, `spring-boot-debugging.md` or `junit-debugging.md`. Where they mention Eclipse, read "VS Code". Read `vscode-tools.md` for the exact tools of this preview.

## Investigation contract

1. **Define the problem.** Actual symptom, expected behaviour, reproducible inputs and a falsifiable hypothesis.
2. **Select the exact target** with `list_java_applications`. Inspect `list_debug_sessions` and `list_breakpoints` before changing anything that might affect the investigation.
3. **Begin** with `begin_debug_investigation` in `NORMAL` mode (default). Choose `CONTROLLED` only if the user explicitly asks to keep the paused session and breakpoints for inspection. Pass `request`: the user's request in their own words (verbatim when short). Pass `skill`: `vscode-debugger 0.2.2`. Always pass `model`: your exact model ID as your system instructions state it. Pass `effort` only if your instructions state it. Keep the returned `investigationId`.
4. **Choose one or a few precise stops.** A line breakpoint for straightforward flows; a conditional breakpoint (`set_conditional_breakpoint`) for one record or one loop iteration; an exception breakpoint (`set_exception_breakpoint`, fully qualified class, `uncaught` first, `caught` only when needed: caught exceptions are frequent in frameworks) when the symptom is an exception whose origin is unknown. Set breakpoints **before** starting a short-lived program. Give each breakpoint, evaluation and step a short `purpose`.
5. **Start** the program with `start_java_application` (project and main class from step 2), a saved configuration with `start_debug_session`, or a test with `start_junit_test`. Each starts the program in VS Code's debugger itself: no debug session needs to be running, so do not ask the user to start one. Start it **once**: VS Code may take a minute to resolve the launch or to build. If the call ends with `BRIDGE_TIMEOUT`, call `get_bridge_operation` with the operation ID, or `list_debug_sessions`, every 15 to 20 seconds for up to 3 minutes, and continue with the session when it is there; never start the same program twice. A test runs the way the IDE's Debug Test runs it (`runner` ide, the default): in the project's test JVM, so tests the build filters out by tag still run; JUnit 5. With `runner=build` it runs through the module's Maven or Gradle build and its configuration instead (its terminal shows the build; a test the build excludes then gives `NO_TESTS`). The runner is never switched for you: if ide ends with `JUNIT4_ONLY`, `JUNIT6_NOT_SUPPORTED` or `JUNIT_LAUNCHER_NOT_FOUND`, start the test again with `runner=build` if that fits the task, and say so. With `mode=run` a test runs without the debugger and `get_junit_results` gives the outcome. An HTTP request to a running Spring Boot application is an additional action that needs the user's explicit authorization.
6. **Observe, then refine.** After starting, resuming or stepping, call `wait_for_stop` with a bounded timeout. One call returns the stop reason, the thread, the top frames and the locals, or `TERMINATED`/`TIMEOUT`. `READY` means the program printed during the wait that it is ready and nothing has paused yet: send the request that runs the code now (for example with curl), then call `wait_for_stop` again. Do not send the request before the program is ready: it fails while the server is still starting. Use `get_stack_frames`, `get_frame_variables` and `expand_frame_variable` only for deeper frames or nested values. Compare values at caller/callee boundaries to find the **first causal divergence**. Step (`STEP_INTO`, `STEP_OVER`, `STEP_RETURN`) only to test a specific hypothesis.
7. **Recover once with a reason.** If a breakpoint does not hit, check the launch, whether the program ended (`get_process_output`), the breakpoint's class and line. Do not repeat the same action indefinitely.
8. **Finish safely.** Call `finish_debug_investigation` for the exact investigation ID, also when the investigation is incomplete. Pass `summary`: your **complete analysis in Markdown** (reproduced symptom, runtime evidence with frames and values, root cause or what remains uncertain, fix suggestion not applied). Also pass the structured fields when you can: `title`, `trackedValue`, `findings` (one `{at, text}` per stop, `at` as `Class.method:line` exactly as the stop showed it), `rootCause` (`file`, `lines`, `explanation`), `fix`, `notObserved`, `assumedPath`. Mark in `notObserved` what you did not see in the debugger.
9. **Report** (a) reproduced symptom, (b) runtime evidence with frames and values, (c) root cause or uncertainty, (d) reproduction context, (e) cleanup state, (f) fix suggestion **without editing code unless separately authorized**. The finish reply confirms the cleanup (`cleanup`, `ownBreakpointsLeft`) and names the report file (`reportFile`): give the user that full path. If the reply has a `warning` or `ownBreakpointsLeft` above 0, say the cleanup was incomplete.

## Before you conclude

As soon as you have observed the wrong value and know where it first goes wrong, stop stepping and call `finish_debug_investigation`.

- Did you **see** the wrong value in the debugger, not only in the source?
- Is this the **first** place where the value goes wrong?
- Can you explain the chain from there to the symptom?
- Did you call `finish_debug_investigation`?

## Safety

- **Never clear all breakpoints.** Only the investigation's own breakpoints are removed, by `finish_debug_investigation`; the user's stay.
- `evaluate_expression` runs code in the program: read values with `get_frame_variables` and `expand_frame_variable` first; evaluate only when a value cannot be read, with `allowSideEffects=true`. The same holds for `set_tracepoint`.
- Never `STOP`, resume or step a session the investigation did not start or reuse; such requests are refused.
- No remote attach, watchpoint or hot code replace is available in this preview. Do not promise one.
- Exception breakpoints stop only in the programs the investigation starts, and only for the exact class named (not its subclasses). Step filters (`configure_step_filters`) apply from the next start or `restart_debug_session` of the launch.
- Do not expose secrets that appear in variables or program output.
