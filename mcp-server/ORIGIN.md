# Where this module came from

`mcp-server/` is a copy of the `mcp-server` module of the Eclipse Agentic Debugger, with the additions VS Code needs.

| What | Value |
|---|---|
| Source | `j2eeexpert2015/agentic-debugger-for-eclipse`, folder `mcp-server` |
| First copy | 30 Nov 2026, commit `ee5a8f4` |
| Synced | 4 Dec 2026 to main `0b75092`: three-way merge, base `ee5a8f4` (new: `BridgeTrace`; merged: `DebugMcpServer`, `SessionReport`, `ActivityForwarder`; taken: `ReportingTools`, `InvestigationTracker` and the tests) |
| Package names | Unchanged (`org.learningfromexperience.eclipse.agentdebug.mcp`) |

## Rules

As in `report/ORIGIN.md`: the Eclipse repository is never changed from here; every local change is listed below.

## Changes made here

| Date | File | Change | Why |
|---|---|---|---|
| 30 Nov 2026 | `IdeProfile.java` (new), `IdeProfileTest.java` (new) | `GET_CAPABILITIES` at start: only the tools the IDE supports; IDE and server name in tool texts | One server for Eclipse and VS Code |
| 30 Nov 2026 | `DebugMcpServer.java` | `AGENTDEBUG_TOKEN_DIR`; `IDE` profile; server name and instructions from it; `sendToEclipse` with an explicit read timeout | Same |
| 30 Nov 2026 | `ActivityForwarder.java`, `ActivityForwarderModelTest.java` (new) | Model form (`AGENTDEBUG_LIVE_FORMAT=model`): own `ActivityStore`, sends `ACTIVITY_MODEL` | VS Code has no Java to build the model |
| 30 Nov 2026 | `SessionReport.java` | `ENV_LIVE_FORMAT`; `product(env)` from `AGENTDEBUG_PRODUCT` | Same; the report names "Agentic Debugger for Java" |
| 4 Dec 2026 | `DebugMcpServer.java` | `ActivityApp.host(IDE.ide(), product)` after the profile; `Endpoints` picks the port and token file per call | VS Code names in the page; several windows |
| 4 Dec 2026 | `Endpoints.java` (new), `EndpointsTest.java` (new) | Reads `AGENTDEBUG_ENDPOINTS_DIR/*.json`; the window whose folder holds the server's working folder (deepest wins), else the only window, else the fixed port | Several VS Code windows (1b) |
| 4 Dec 2026 | `SessionReport.java` | Reports without a project folder go to `<AGENTDEBUG_TOKEN_DIR>/reports` (VS Code: `~/.vscode-agentdebug/reports`); a constructor with that folder | VS Code reports landed in `~/.eclipse-agentdebug` |
| 4 Dec 2026 | `ActivityForwarder.java` | Class comment only (merge of both sides' notes) | Merge |
| 4 Dec 2026 | `pom.xml` | Surefire `user.home` = `target/test-home` | Tests never write into the real home folder |
| 5 Dec 2026 | `SessionReport.java`, `DebugMcpServer.java`, `SessionReportTest.java` (SR-U21) | `wait_for_stop` reason `READY`: title "Waiting for a breakpoint: program ready, none reached yet"; the tool text names it | VS Code ends the wait when the program prints that it is ready (fix round 1c) |
| 5 Dec 2026 | `SessionReport.java`, `SessionReportTest.java` (SR-U22) | A breakpoint reply's `projectLocation` is the report folder until a launch names one (`fromBreakpoint`); breakpoint calls print no "Project folder" line | A failed start sent the report to the home folder (try-out 5 Dec) |
| 5 Dec 2026 | `DebugMcpServer.java` (`start_junit_test`), `SessionReport.java` (`junitDetails`), `SessionReportTest.java` (SR-U23) | Optional `runner` argument (ide or build), sent as the 6th bridge argument (the ID and mode are then always sent); tool text explains both runners and that neither is switched automatically; the report names the runner, JUnit Platform and launcher | Fix round 1d: the "ide" JUnit runner |
