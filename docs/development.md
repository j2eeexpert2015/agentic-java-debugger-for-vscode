# Development notes: Agentic Debugger for Java (VS Code)

[Local commands](local-commands.md) · [Bridge protocol](bridge-protocol.md) · [Handoff](handoff.md) · [Status](../STATUS.md) · [Extension README](../extension/README.md)

Delivery **1a + 1b** (`vscode-1b-1`, 4 Dec 2026). Plan: project doc `claude/vscode-extension-development-plan.md`
(section 1.1: switchable tool layer).

## Repository

A repository of its own: **agentic-java-debugger-for-vscode**. The Eclipse repository (agentic-debugger-for-eclipse) is
only read and copied from, **never changed** from here (Ayan, 30 Nov 2026).

| Folder | What | Origin |
|---|---|---|
| `report/` | Event model, Agent Activity page (`activity-app.js` / `.css`), HTML report | Copy of the Eclipse repo's `report`, synced to main `0b75092` (4 Dec); local changes in [report/ORIGIN.md](../report/ORIGIN.md) |
| `mcp-server/` | The MCP server the agent starts | Copy of the Eclipse repo's `mcp-server`, same sync; local changes in [mcp-server/ORIGIN.md](../mcp-server/ORIGIN.md) |
| `junit-launcher/` | The small JUnit runner of the "ide" JUnit runner (Java 8, JUnit Platform Launcher API), and the bundled `junit-platform-launcher` jars 1.10–1.14 | Our own (fix round 1d); copied into `extension/server/` by `copy-assets.mjs` |
| `extension/` | The VS Code extension (TypeScript) | New |
| `extension/skill/references/` | Debugging strategies of the skill | Copy of the Eclipse skill's references (same commit) |
| `docs/`, `STATUS.md` | This repository's docs and tracking | New |

The copied Java keeps its package names (`org.learningfromexperience.eclipse.agentdebug.mcp`) to stay easy to
compare with the Eclipse original. Improvements made in the Eclipse repo later are copied over by three-way merge when
wanted (each module's ORIGIN.md says how); nothing is shared at build time.

## How it works

```
Agent (Claude Code, Copilot)  --MCP stdio-->  mcp-server.jar (this repo)  --bridge 127.0.0.1:8766 (or the window's
                                                                              own port, endpoint file)-->  VS Code extension
                                                                                              |-- vscode.debug API + DAP
                                                                                              v
                                                                             Microsoft's Java debugger
```

The extension's layers (plan section 1.1, so that another debugger tool layer can be added later without touching
the rest):

| Layer | Folder | What |
|---|---|---|
| Agents | `src/agents/` | Claude Code registration and skill, GitHub Copilot (skill, agent file), other debugger servers found |
| Control (mode A: our tools) | `src/bridge/`, `src/control/` | Bridge, the commands, breakpoints, exception breakpoints, JUnit, launch.json configurations, ownership and cleanup |
| Observe (any tool layer) | `src/observe/` | Every Java debug session whoever started it (tracker, only reads), the event log, the program start as VS Code reports it |
| Java files | `src/java/` | Class names, modules, Maven/Gradle files, JUnit XML reports |
| Live view | `src/live/`, `media/host.js`, `media/activity-vscode.css` | Agent Activity webview |
| Setup | `src/setup/` | Java search, launcher, endpoint file, build stamp, Set Up / Check Setup |

The agent starts the MCP server through `~/.vscode-agentdebug/start-mcp-server.cmd`. The launcher sets
`AGENTDEBUG_IDE`, `AGENTDEBUG_TOKEN_DIR`, `AGENTDEBUG_LIVE_FORMAT=model` and the other settings in
[bridge-protocol.md](bridge-protocol.md). At start the MCP server asks `GET_CAPABILITIES` and offers only the
tools VS Code supports, with "VS Code" in their texts. Tools, investigation tracking, the report and the live-view
model stay in the Java code; the extension carries out the bridge commands.

| File | What |
|---|---|
| `extension/src/bridge/protocol.ts, catalog.ts, dispatcher.ts, server.ts` | Wire format, lanes and deadlines (ADR-006), socket server with token |
| `extension/src/control/investigations.ts` | Ownership, leases, cleanup paths (port of Eclipse's `DebugInvestigationPolicy`) |
| `extension/src/observe/sessions.ts`, `events.ts` | Java debug sessions and what their debugger reported (debug adapter tracker: stops, output, end); event log |
| `extension/src/observe/launchSteps.ts` | The rows above Agent Activity while a program starts (requested, resolving, session, process, ready) |
| `extension/src/control/breakpoints.ts` | Agent vs. user breakpoints; agent ones remembered in the workspace state for cleanup path 4 |
| `extension/src/control/exceptions.ts` | The agent's exception breakpoints: only in its own sessions, on top of the user's switches; other exception stops resumed |
| `extension/src/control/junit.ts` | JUnit through Maven Surefire / Gradle in a terminal of its own; debug runs attach; results from the XML reports |
| `extension/src/control/launchConfigs.ts` | launch.json configurations, read only |
| `extension/src/control/operations.ts` | The bridge commands (replies with Eclipse's field names) |
| `extension/src/java/*` | Class names ↔ source files, modules, main classes, test methods, Maven/Gradle files, JUnit XML |
| `extension/src/live/activityPanel.ts`, `extension/media/host.js`, `activity-vscode.css` | Agent Activity webview with `activity-app.js` / `.css` from `report`, VS Code's look, the start rows |
| `extension/src/setup/*`, `extension/src/agents/*` | Java search, launcher, endpoint file, build stamp, `claude mcp` registration, skills, Copilot, Set Up / Remove Setup / Check Setup |
| `extension/skill/` | `vscode-debugger` skill |
| `extension/scripts/copy-assets.mjs` | Puts the MCP server jar and the live page from this repo's Maven build into the extension |

## Rules it follows

- Only stable, documented VS Code APIs (`engines.vscode` ^1.101.0); no proposed APIs.
- Debugger access only through `vscode.debug` and standard DAP requests (`threads`, `stackTrace`, `scopes`,
  `variables`, `evaluate`, `continue`, `next`, `stepIn`, `stepOut`, `pause`, `exceptionInfo`); the tracker only
  listens and never throws.
- Never writes VS Code settings or `launch.json` (programs start with an inline launch configuration, or a copy of a
  saved one); never changes or removes the user's breakpoints or VS Code's exception switches. Outside VS Code it
  writes only on **Set Up** / **Set Up GitHub Copilot** (after showing what), and the Remove commands take it back.
  The endpoint file (`~/.vscode-agentdebug/endpoints/<pid>.json`) is written while the window runs and removed when it
  closes.
- Runs only in trusted folders; bridge on 127.0.0.1 with a user-only token file; no telemetry.
- Eclipse can run at the same time: different port (8765 / 8766), token folder (`~/.eclipse-agentdebug` /
  `~/.vscode-agentdebug`) and MCP server name (`eclipse-debugger` / `vscode-debugger`).

## Manual try-out (what you should see)

1. Run local-commands 1a. VS Code opens the demo project.
2. Wait until the Java status (status bar) shows the project is loaded. The status bar shows **Agentic Debugger**
   (not "not connected").
3. Command Palette → **Agentic Debugger: Set Up** → the dialog lists 3 items → **Set Up** → "Agentic Debugger is set
   up". Then **Agentic Debugger: Check Setup** → "set up properly".
4. Terminal in the demo folder → `claude` → `/mcp` shows `vscode-debugger` connected. Paste a demo prompt (from the
   demo-apps repo's `prompts/`, or: *"The total for order 1001 is wrong. Debug it with the VS Code debugger."*).
5. Expect: **Agent Activity** opens beside the editor and fills step by step; VS Code's Run and Debug view shows the
   session "Agentic Debugger - <project> - <Main>"; the program stops at the agent's breakpoint (the editor shows
   the line).
6. At the end: the agent's breakpoints are gone (Breakpoints view), the session has ended, your own breakpoints are
   still there, and `debug-reports\<Main>-….html` exists in the project folder. **Open Report** in Agent Activity
   opens it in the browser.
7. Optional: start another investigation and press **Terminate** in Agent Activity → confirm → the program ends, the
   agent's breakpoints go, Claude's next call says "stopped by the user".

8. 1b: a JUnit test (scenario with a failing test, or *"Debug the failing test OrderServiceTest"*): a terminal
   "Agentic JUnit - …" shows Maven's command and output; with a breakpoint, the test JVM waits, the debugger attaches
   and the stop shows in VS Code; at the end `wait_for_stop` (or `get_junit_results`) gives the result.
9. 1b: an exception (*"… throws IllegalArgumentException, find where it comes from"*): the agent sets an exception
   breakpoint; the program stops where the exception is thrown; VS Code's own "Caught/Uncaught Exceptions" switches
   are unchanged afterwards.
10. 1b: a second VS Code window with another folder: its status bar shows "Agentic Debugger (port …)"; claude started
    in that folder debugs in that window.
11. 1b: Copilot: **Set Up GitHub Copilot** (tick the agent), Copilot Chat → agent "Agentic Debugger" → describe the
    bug → VS Code asks to trust `vscode-debugger` once → Agent Activity fills as with Claude.

## Not in 1b (later)

Conversation hooks (prompt, the agent's questions, your replies, `curl` commands in the report); the agent's state in
the status bar; recording other tool layers (DebugMCP, Copilot's Java tools: plan section 1.1, delivery 6); exception
breakpoints for subclasses; step filters of a running program; remote development.

## Not checked by the author (trial needed)

Written without VS Code, a Java debugger or a Windows machine at hand: nothing was compiled or run before delivery.
Expect a fix round. Most likely places:
- TypeScript type errors in `npm run package` (new files: `control/junit.ts`, `exceptions.ts`, `launchConfigs.ts`,
  `observe/*`, `agents/copilot.ts`, the MCP provider in `extension.ts`);
- whether `projectName` (Maven artifactId) matches what the Java extension calls the project, and how much faster
  the start is;
- whether the debugger takes the agent's `setExceptionBreakpoints` on top of VS Code's (and what `exceptionInfo`'s
  `breakMode` says for caught and uncaught);
- Maven on Windows through `cmd` (quoting of the `-Dmaven.surefire.debug=...` argument), Surefire's "Listening for
  transport" line, and the attach;
- the Copilot provider, the trust prompt and the agent file's `tools` line;
- the Java side after the re-sync (`mvn clean verify`).
