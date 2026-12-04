# Changelog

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
