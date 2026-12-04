# Delivery vscode-1b-1 (4 Dec 2026): change list

1a-3 (fixes from the first try-out) and 1b, in one delivery (Ayan: "do from 1a to 1b/2"). **Not compiled or run by
the author.** Each entry: the file, what changed (before → after), why.

## Before unpacking: files that moved

The extension's source was split into layers (plan section 1.1). The old files must be deleted, otherwise the old and
new copies are compiled together. The command in the reply deletes them first.

| Old path (delete) | New path |
|---|---|
| `extension/src/debug/breakpoints.ts`, `investigations.ts`, `operations.ts` | `extension/src/control/` |
| `extension/src/debug/sessions.ts`, `outputWindow.ts` | `extension/src/observe/` |
| `extension/src/debug/javaNames.ts`, `javaWorkspace.ts` | `extension/src/java/` |
| `extension/src/setup/claude.ts`, `skill.ts` | `extension/src/agents/` |

## Java: `report/` (synced with Eclipse main 0b75092)

| File | Change | Why |
|---|---|---|
| `ORIGIN.md` (new) | Source commit, sync, and every local change in a table | Later syncs know what to keep (IntelliJ recorder's practice) |
| `pom.xml` | Eclipse's version (build stamp step, `-Drun` profiles) + Surefire `user.home` = `target/test-home` | Build stamp; tests no longer write into `~/.eclipse-agentdebug` |
| `BuildStamp.java`, `IdeLook.java`, `activity/AgentName.java` (new, from Eclipse) | As in Eclipse; `BuildStamp.line(product, part, ide, server)` added, the old `line(plugin, server)` calls it | Build line, IDE look, "the agent (Claude)" |
| `HtmlReportWriter.java`, `ReportEvent.java`, `activity/ActivityStore.java`, `activity/ActivityPage.java` | Taken from Eclipse main | Re-sync |
| `activity/ActivityApp.java` | Eclipse's version (builds line, `update(…, builds)`), plus ours: `liveModel` (kept), now with the builds line; `host(ide, product)`; `ide` field in the model when the IDE is not Eclipse; `buildsLine()` | VS Code names in the page; "Agentic Debugger for Java · extension build …" |
| `activity-app.js` | Eclipse's version (tabs, Follow, end notice, bridge hops) plus: `isVS()`, `ideName()`, `stopLabel()`; `hostText()`/`hostLinks()` name "VS Code extension", "Bridge · Java debugger (DAP)", "Java debugger", "DAP event"; "Stopped in VS Code", "VS Code ended the investigation", "VS Code cannot verify them"; button "■ Stop investigation & clean up" → "■ Terminate" when the IDE is VS Code | Try-out: labels said "Eclipse plugin / JDT debugger"; Terminate as decided |
| `activity-app.css` | Eclipse's version | Re-sync |
| Tests: `BuildStampTest`, `IdeLookTest`, `AgentNameTest`, `ActivityRunsTest` and 5 recorded runs (new, from Eclipse); `HtmlReportWriterTest`, `ActivityAppTest`, `ActivityPageTest`, `ActivityStoreTest` (Eclipse's) | Taken | Re-sync |
| `ActivityAppLiveModelTest.java` | ALM-U1: compares with `update(…, buildsLine())`; ALM-U4 (new): host IDE gives `ide` and the product's builds line, Eclipse unchanged | New behaviour |

## Java: `mcp-server/`

| File | Change | Why |
|---|---|---|
| `ORIGIN.md` (new) | As for report | Same |
| `pom.xml` | Surefire `user.home` = `target/test-home` | Same |
| `BridgeTrace.java` (new), `ReportingTools.java`, `InvestigationTracker.java`, `ActivityForwarderTest`, `SessionReportTest` | From Eclipse main | Re-sync (bridge hops in the call log) |
| `DebugMcpServer.java` | Three-way merge; plus `ActivityApp.host(IDE.ide(), product)` after the IDE profile; `ENDPOINTS`; `sendToEclipse` takes port and token file from `Endpoints.target(...)` (before: always `ECLIPSE_PORT`, `TOKEN_FILE`) | VS Code names; several windows |
| `Endpoints.java` (new), `EndpointsTest.java` (new, EP-U1..U7) | Endpoint files → the window whose folder holds the server's working folder | Several VS Code windows |
| `SessionReport.java` | Merge; `homeReports(env)`: without a project folder, reports go to `<AGENTDEBUG_TOKEN_DIR>/reports` (before: always `~/.eclipse-agentdebug/reports`); constructor with that folder | VS Code reports in VS Code's folder |
| `ActivityForwarder.java` | Merge (class comment of both sides) | Merge conflict |

## Extension: source

| File | Change | Why |
|---|---|---|
| `src/extension.ts` | Rewritten wiring: event log, observer, launch steps, exception breakpoints, JUnit runs, operations from parts; bridge with `fallbackToFreePort`; endpoint file written/removed; status bar shows another port; MCP server definition provider for Copilot (only after Set Up GitHub Copilot and `agentTools = ours`); new commands | 1a-3 and 1b |
| `src/observe/sessions.ts` (moved) | Writes to the event log; `stopGate` (exception stops), `kill` (JUnit build tool), `configured`, the user's exception filters seen by the tracker, `output()` | Exception breakpoints, JUnit, observer |
| `src/observe/events.ts` (new) | Tool-neutral event shape and a bounded log | Plan 1.1 foundation |
| `src/observe/launchSteps.ts` (new) | Rows: start requested, Java debugger resolving, session started, process, web port, "Application ready: started … in N s", paused, failed | No frozen "Starting for 38 s" |
| `src/control/operations.ts` (moved) | Constructor takes parts; `projectName` in the inline launch; `launchOwn()` with launch steps and step filters; new commands SET/LIST/REMOVE_EXCEPTION_BREAKPOINT(S), LIST_JUNIT_TESTS, START_JUNIT_TEST, GET_JUNIT_RESULTS, LIST_RUN_CONFIGURATIONS, START_DEBUG, RESTART_DEBUG, SET_STEP_FILTERS; cleanup removes exception breakpoints and ends test runs; `terminate` also ends a build tool; `STOP` now uses the verified end; `wait_for_stop` adds `testResult` | Slow start; 1b |
| `src/control/exceptions.ts` (new) | Agent exception breakpoints in its own sessions only, on top of the user's switches; other exception stops resumed | 1b without changing user settings |
| `src/control/junit.ts` (new) | Maven Surefire / Gradle in a terminal of its own; debug runs attach; results from JUnit XML | 1b |
| `src/control/launchConfigs.ts` (new) | launch.json configurations, read only | `start_debug_session` |
| `src/control/investigations.ts` (moved) | `replaceOwnedLaunch()` | Restart |
| `src/control/breakpoints.ts` (moved) | Import path only | Move |
| `src/java/buildFiles.ts`, `junitReports.ts` (new) | Maven artifactId, Gradle name, wrapper, test arguments, the "Listening for transport" line; JUnit XML parser and Eclipse-shaped results | `projectName`; JUnit |
| `src/java/javaNames.ts` (moved) | `testMethods()` | `list_junit_tests` |
| `src/java/javaWorkspace.ts` (moved) | `JavaProject.javaProjectName`, `tool`; `listTestMethods()` | Same |
| `src/agents/claude.ts`, `skill.ts` (moved) | Import path only | Move |
| `src/agents/copilot.ts` (new) | Copilot skill folder, agent file (with marker, never over a file that is not ours), server command | Copilot |
| `src/agents/otherServers.ts` (new) | Parses `claude mcp list`; debugger servers other than ours | One tool layer at a time |
| `src/bridge/server.ts` | `fallbackToFreePort`; token file follows the bound port; `onFallbackPort` | Several windows |
| `src/live/activityPanel.ts` | `activity-vscode.css` loaded; reply to ACTIVITY_MODEL with `ideLook`/`ideBuild` (before: `{"status":"success"}`); `launch()` posts the start rows | Look, builds line, start rows |
| `src/setup/setup.ts` | Check Setup: tool layer setting, another window's port, builds (extension vs. staged jar), other debugger servers, DebugMCP extension, Copilot; Set Up / Remove GitHub Copilot | 1b |
| `src/setup/launcher.ts` | `AGENTDEBUG_ENDPOINTS_DIR` in the launcher | Several windows |
| `src/setup/endpoints.ts`, `buildInfo.ts` (new) | Endpoint file write/remove/stale cleanup; build stamp | Same; builds |

## Extension: other files

| File | Change | Why |
|---|---|---|
| `package.json` | Version 1.1.0 → 1.1.1; description names Copilot; commands Set Up / Remove GitHub Copilot Setup; setting `agenticDebugger.agentTools` (ours / debugmcp / copilotJava, only ours works); `mcpServerDefinitionProviders`; walkthrough step "Connect GitHub Copilot" | 1b, plan 1.1 |
| `media/host.js` | Follows VS Code's theme (`adLook`), only on a theme change; draws the start rows (`launch` message) with its own clock | Look; start rows |
| `media/activity-vscode.css` (new) | VS Code theme variables for backgrounds and fonts; start rows | Look |
| `media/walkthrough/copilot.md` (new) | Walkthrough page | Copilot |
| `scripts/copy-assets.mjs` | Also copies `build-stamp.properties` | Builds |
| `scripts/try-out.cmd` | Finds VS Code: `vscodeFolder`, `%LOCALAPPDATA%\Programs\Microsoft VS Code`, `%ProgramFiles%\Microsoft VS Code`, the PATH; before: `code` on the PATH only | Try-out: "'code' is not recognized" |
| `try-out.properties.example` | `vscodeFolder` (optional) | Same |
| `.gitignore` | `media/build-stamp.properties` | Generated |
| `skill/SKILL.md` | v0.1.0 → v0.2.0: JUnit, exception breakpoints, launch.json, start once and wait after `BRIDGE_TIMEOUT`, limits | New tools; IntelliJ's slow-start rule |
| `skill/vscode-tools.md` | Preview 1b tool table | Same |
| `README.md`, `CHANGELOG.md` | Copilot, new capabilities, 1.1.1 | Same |
| `test/unit/javaBuild.test.ts` (new, JB-U1..U9), `observeAndAgents.test.ts` (new, OA-U1..U10), `server.test.ts` (SV-U5), `setup.test.ts` (endpoints line), others (import paths) | Unit tests for the new code | Tests with the code |
| `test/suite/extension.test.ts` | New commands; capabilities include the 1b commands (before: `START_JUNIT_TEST` must be absent); EX-I4 exception breakpoints | Same |

## Docs

`README.md`, `STATUS.md` (VS-1A3, VS-1B delivered; VS-HOOKS, VS-MODEB new; VS-SYNC done), `docs/handoff.md`,
`docs/development.md` (layers, try-out steps 8-11, not checked), `docs/bridge-protocol.md` (1b commands, endpoint
files), this file.

## Not checked (trial needed)

See `docs/development.md`, "Not checked by the author".
