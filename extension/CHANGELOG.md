# Changelog

## 1.1.4 (preview, fix round 1d: JUnit runners)

- New setting `agenticDebugger.junitRunner` and `start_junit_test` argument `runner`:
  - **ide** (default): the test runs like the IDE's Debug Test, in the project's own test JVM with its test class path
    (Red Hat Java's public `getClasspaths`), started by VS Code's Java debugger as the agent's own launch, with a small
    launcher of ours (`server/agentic-junit-launcher.jar`). The build's tag filters (Surefire `excludedGroups`, Gradle
    `excludeTags`) do not apply. JUnit 5 (Platform 1.x): classes, methods, parameterized and repeated tests, `@Nested`.
    The matching `junit-platform-launcher` comes from the project, the local Maven repository, the Gradle cache, or the
    launchers bundled for Platform 1.10 to 1.14; nothing is downloaded. Results come from a JSON-lines file, with exact
    expected and actual values. Your `java.test.config` is used (read only).
  - **build**: Maven Surefire or Gradle, as before.
  - Never switched automatically; a failed ide start names the reason (`JUNIT4_ONLY`, `JUNIT6_NOT_SUPPORTED`,
    `JUNIT_LAUNCHER_NOT_FOUND`, `JAVA_NOT_READY`, `CLASSPATH_FAILED`).
- Build runner: a build that runs no test ends the start at once with `NO_TESTS` and the tag or group filters found in
  the build files, instead of waiting for the debugger.
- Check Setup shows the JUnit runner, Red Hat Java's version and the bundled launchers.
- Skill v0.2.2 explains the two runners.

## 1.1.3 (preview, fix round 1c, second part)

- A slow start no longer leaves an unowned program behind: the start waits up to 280 s (the agent gets
  `BRIDGE_TIMEOUT` at 120 s and reads the result with `get_bridge_operation`), and a session that still arrives after
  a failed start is stopped again. Before, Resume was refused on it ("Session is not associated with this
  investigation") and it kept running after cleanup.
- An investigation that launched nothing writes its report into the breakpoint's project, not the home folder.
- `wait_for_stop` reads the local variables a second time when the first read times out.
- The report says "the debugger cannot verify it" instead of "Eclipse cannot verify it".
- The skill passes `vscode-debugger 0.2.1` as its version.

## 1.1.2 (preview, fix round 1c)

- `wait_for_stop` ends as soon as the program prints that it is ready (Spring Boot's "Started ..." line) during the
  wait, with reason `READY` and a hint to send the request now, instead of waiting out its time. Skill v0.2.1 says so.
- Check Setup sees Claude Code's per-folder **Disable** (`/mcp`) and says how to enable the server again; before, it
  said "Connected".
- The program start rows: "Web server listening on port N" and "Process N running" get a tick, not a dot.
- `try-out.cmd` prints the build stamp's commit after the Maven build.

## 1.1.1 (preview 1b)

- Exception breakpoints (in the agent's own programs; VS Code's exception settings are never changed).
- JUnit: list tests, run or debug a test class or method through the module's Maven or Gradle build (its own
  terminal), read the results (passed, failed, expected and actual, failure location); `wait_for_stop` returns the
  result when a debug run ends.
- Saved launch.json configurations: list and start them (read only); restart the agent's own launch; step filters
  for the agent's launches.
- GitHub Copilot: **Set Up GitHub Copilot** offers the MCP server to Copilot, installs the skill and an optional
  "Agentic Debugger" agent; **Remove GitHub Copilot Setup**.
- Several VS Code windows: each window has its own bridge port and endpoint file; the agent's folder decides the
  window.
- Agent Activity: VS Code's names and look (no more "Eclipse plugin"), the Terminate button, the program start as VS
  Code reports it (no frozen "Starting for 38 s"); the latest live view of the Eclipse plugin (tabs, Follow, end
  notice, build line).
- Faster starts: the launch names the module's Java project, so the Java debugger does not search every project.
- Check Setup: builds, other debugger servers and the DebugMCP extension, the tool layer setting, Copilot.
- Reports without a project folder go to `~/.vscode-agentdebug/reports`.

## 1.1.0 (preview 1a)

First preview of the Agentic Debugger for Java in VS Code.

- Bridge for the shared MCP server (same protocol, lanes and deadlines as Eclipse).
- Investigations with ownership and the four cleanup paths; Terminate in Agent Activity.
- Start a main class, line and conditional breakpoints, tracepoints, wait for stop, threads, frames, variables,
  nested values, evaluate, step/resume/pause/stop, program output, show location.
- Agent Activity live view and the HTML report, shared with Eclipse.
- Set Up / Remove Setup / Check Setup for Claude Code; walkthrough.
