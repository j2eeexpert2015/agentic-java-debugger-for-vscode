# Status and tracking

[README](README.md) · [Handoff](docs/handoff.md) · [Local commands](docs/local-commands.md) · [Development notes](docs/development.md)

The single list of open and finished work for the VS Code extension. Status words, not icons.

## Open

| ID | Priority | Item | Status | Done when | Notes |
|---|---|---|---|---|---|
| VS-1A | P1 | **Delivery 1a:** repository, bridge (same protocol, lanes, deadlines as Eclipse), Java debug operations on `vscode.debug` + DAP, ownership and the four cleanup paths, Agent Activity webview, Set Up / Remove Setup / Check Setup for Claude Code, walkthrough, CI | Delivered `vscode-1a-2.zip` (30 Nov), on `main`. **Try-out 30 Nov:** builds and tests pass, Set Up works, 26 tools, scenario 4 reached "app started, 2 breakpoints"; breakpoint hit and report not yet seen | Ayan: 2a, 2b, 1a and the manual try-out in [development.md](docs/development.md) with Claude Code, 2c | Copied from the Eclipse repo (main, ee5a8f4): `report`, `mcp-server`, skill references. Additions in the copy: `IdeProfile` + `GET_CAPABILITIES`, `AGENTDEBUG_TOKEN_DIR`, `AGENTDEBUG_LIVE_FORMAT=model`, `AGENTDEBUG_PRODUCT`, `ActivityApp.liveModel` |
| VS-1A3 | P1 | **Fix round 1a-3** from the first try-out: (1) slow launch: `projectName`, start rows above Agent Activity; (2) VS Code names instead of Eclipse/JDT; (3) button "Terminate"; (4) `try-out.cmd` finds VS Code; (5) tests write to `target/test-home`; plus the re-sync with Eclipse main, VS Code look, build stamps, layers for the switchable tool layer | Delivered in `vscode-1b-1.zip` (4 Dec). **Not compiled or run by the author** | Scenario 4 starts quickly, labels say VS Code, scenarios 1-4 run to a report | Details in [handoff.md](docs/handoff.md) section 3; [report/ORIGIN.md](report/ORIGIN.md), [mcp-server/ORIGIN.md](mcp-server/ORIGIN.md) |
| VS-1B | P1 | **Delivery 1b:** exception breakpoints, JUnit (Maven/Gradle; debug and run; results), launch.json configurations, restart, step filters, several VS Code windows (endpoint files), GitHub Copilot (MCP provider, skill, agent file), Check Setup lists other debugger servers | Delivered in `vscode-1b-1.zip` (4 Dec). **Not compiled or run by the author** | Scenarios 1-4, a JUnit scenario, an exception scenario and one Copilot run work | The "only in the Agentic Debugger agent" option is a manual step in VS Code (untick the server in Agent mode); see [development.md](docs/development.md) "Not checked" |
| VS-REL | P2 | **First release:** test groups complete, GitHub pre-release with the `.vsix`, then VS Code Marketplace and Open VSX as pre-release | Not started | Plan deliveries 3 and 4 | Version scheme to be confirmed by Ayan |
| VS-HOOKS | P2 | **Conversation in the report:** Claude Code hooks (prompt, the agent's questions, your replies, `curl` commands, failed turns, session end) written by Set Up with a preview, as in the IntelliJ recorder | Not started | The SKU-208 "send the request / Sent." exchange shows in one Timeline | Needs the page's message rows from the IntelliJ copy |
| VS-MODEB | P3 | **Other tool layers** (plan section 1.1): `agentTools = debugmcp / copilotJava`, the jar's recorder mode, hook-based boundaries | Not started; foundations in `vscode-1b-1` (observer, event log, setting) | A DebugMCP run and a Copilot Java-tools run give the same live view and report | First a hands-on comparison on scenario 4 (project doc `claude/vscode-debugger-options-study.md`) |
| VS-SYNC | P3 | **Keep the copied Java in step with Eclipse when wanted:** three-way merge of `report` / `mcp-server` with the Eclipse repo, local changes listed in each ORIGIN.md | Synced 4 Dec to Eclipse main `0b75092` | A note per sync in the ORIGIN.md files | The Eclipse repo is never changed from here |

## Done

| Item | Date | Evidence |
|---|---|---|
| — | | |
