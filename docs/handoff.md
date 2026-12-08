# Handoff for a new chat (5 Dec 2026)

Read this file first, then [local-commands.md](local-commands.md) (every command Ayan runs, one line each), then
[development.md](development.md) (how the extension works, its layers, what is not checked), [STATUS.md](../STATUS.md)
(the single list of items) and the two `ORIGIN.md` files (what was copied from Eclipse and changed here). The
repository is the truth; earlier chats are not.

## 1. What this is

**Agentic Debugger for Java** for VS Code: lets Claude Code (later GitHub Copilot and other agents) debug Java in VS
Code's debugger, with a live view (Agent Activity) and an HTML report. Same idea and same MCP tools as Ayan's Eclipse
plugin, in **a repository of its own**: `j2eeexpert2015/agentic-java-debugger-for-vscode`, checkout
`C:\All_GitHub_Desktop\agentic-java-debugger-for-vscode` (renamed from `agentic-debugger-for-vscode` on 5 Dec 2026; GitHub
redirects the old address). The extension's name ("Agentic Debugger for Java") and ID are unchanged.

## 2. Rules (from Ayan)

- **The Eclipse repository is never changed from here.** It may be read and copied from (the `report` and
  `mcp-server` modules and the skill references were copied on 30 Nov 2026).
- Deliveries: one zip of complete files in the repository's structure, a new name each time, the full change list
  (file, where, before/after, why), what was not checked, "Trial needed". Ayan runs builds and tests; normal
  deliveries build without tests.
- Commands: one line each, with one line of note before it, from [local-commands.md](local-commands.md).
- No git commands for Ayan (he uses GitHub Desktop); the assistant never pushes.
- Branches: `main` plus one `work/<what>` branch per change; Ayan opens the pull request after CI is green.
- Releases are previews until 1.0.0 is called stable. The Marketplace allows only `x.y.z`: odd minor = pre-release
  (1.1.x), even minor = stable (proposal, to be confirmed by Ayan).

## 3. Where the work stands

- **Delivery 1a** (`vscode-1a-2.zip`, 30 Nov) is on `main`. First try-out (30 Nov): build and tests passed, Set Up and
  Check Setup worked, `/mcp` showed 26 tools, scenario 4 reached "app started, 2 breakpoints". Found: slow start at
  "Resolving main class / launch configuration" (about 40 s), "Eclipse plugin" labels, the button text, `try-out.cmd`
  not finding VS Code, sample reports in `~/.eclipse-agentdebug`.
- **4 Dec:** both other repos read (project doc `claude/vscode-lessons-from-eclipse-and-intellij.md`); options study
  (`claude/vscode-debugger-options-study.md`); **decision: switchable tool layer** (plan section 1.1: our tools now;
  DebugMCP or Copilot's Java tools later, with us recording).
- **Delivery `vscode-1b-1.zip`** (4 Dec, 1a-3 and 1b together, Ayan: "do from 1a to 1b/2"). **Not compiled or run by
  the author.** Contents:
  1. Java copies synced to Eclipse main `0b75092` (new live view: tabs, Follow, end notice, builds line; bridge hops),
     `report/ORIGIN.md` and `mcp-server/ORIGIN.md` list every local change.
  2. VS Code names in Agent Activity and the report (model field `ide`), the **Terminate** button, VS Code's look
     (`media/activity-vscode.css`), the program start rows above the page (`observe/launchSteps.ts`).
  3. `projectName` (Maven artifactId / Gradle folder) in the launch, against the slow start.
  4. Build stamps (extension and MCP server) in Check Setup and under the page.
  5. `try-out.cmd` finds VS Code (`vscodeFolder`, the usual install folders, the PATH).
  6. Tests write into `target/test-home`, never the real home folder; VS Code reports without a project folder go to
     `~/.vscode-agentdebug/reports`.
  7. Layers (`agents/`, `control/`, `observe/`, `java/`), observer for every Java session, event log, setting
     `agenticDebugger.agentTools` (only `ours` works).
  8. 1b: exception breakpoints, JUnit (Maven/Gradle, debug and run, results), launch.json configurations, restart,
     step filters, several windows (endpoint files), GitHub Copilot (MCP provider, skill, agent file), Check Setup
     lists other debugger servers and DebugMCP. Skill v0.2.0 (v0.2.1 in 1c).
- **5 Dec try-out** (`vscode-1b-2-full`, renamed folder): build and all tests pass. In Claude Code `vscode-debugger`
  was first **disabled** (Claude then used `eclipse-debugger`); after Enable, `/mcp` showed 36 tools. Scenario 4 ran to
  the root cause in 1:25 with our tools. Found: a 25 s wait before the app was ready, Check Setup saying "Connected"
  for a disabled server, a dot instead of a tick on the port row, footer "build unknown".
- **Delivery `vscode-1c-1.zip`** (5 Dec, fix round 1c, extension 1.1.2): `READY` from `wait_for_stop`, Check Setup
  reads Claude's per-folder Disable from `~/.claude.json` (read only), ticks on the start rows, skill v0.2.1,
  `try-out.cmd` prints the build stamp. **Not compiled or run by the author.** After installing, run Set Up again (new
  jar and skill). Change list: [deliveries/vscode-1c-1.md](deliveries/vscode-1c-1.md).
- **1c try-out (5 Dec):** run at 02:03 fine (READY worked, 1 min 42 s). Run at 10:55 right after a Windows restart:
  the Java debugger needed ~3 min to resolve the main class; our start gave up at 115 s, the session came up anyway
  but belonged to no investigation, so Resume was refused, the program stayed running after cleanup and the report
  went to `~/.vscode-agentdebug/reports`.
- **Delivery `vscode-1c-2.zip`** (5 Dec, extension 1.1.3): start waits 280 s, a late session is stopped again, the
  report folder comes from the breakpoint's project when nothing was launched, locals read twice, "the debugger
  cannot verify it", skill passes 0.2.1. **Not compiled or run by the author.** Change list:
  [deliveries/vscode-1c-2.md](deliveries/vscode-1c-2.md).
- **1c-2 tried (5 Dec):** build and all tests pass (53 unit tests); scenario 4 clean (v7 report, 2 min 11 s, READY,
  report in the project, skill 0.2.1). Scenario 5 (JUnit) with the Maven runner ran 0 tests: the demo's parent pom has
  `<excludedGroups>demo-failing</excludedGroups>` and the test is tagged so ("run from the IDE only").
- **JUnit runner decision (5 Dec):** question to ChatGPT and its research, reviewed in the project doc
  `claude/vscode-junit-runner-review.md`: our own small launcher through public APIs first (R1); the Test Runner's
  internal commands (R2) only if the proof of concept fails; no automatic switch between runners. Ayan: JUnit 5 is
  the important part.
- **Delivery `vscode-1d-1.zip`** (5 Dec, extension 1.1.4): `agenticDebugger.junitRunner` ide/build, `runner`
  argument, new module `junit-launcher`, bundled launchers 1.10–1.14, build runner `NO_TESTS`, Check Setup line, skill
  v0.2.2. **Not compiled or run by the author** (Maven Central was not reachable from the author's sandbox, so the
  bundled launcher versions are unchecked). Change list: [deliveries/vscode-1d-1.md](deliveries/vscode-1d-1.md).
- **Before 1c:** Ayan's build and try-out of `vscode-1b-1` (commands in [local-commands.md](local-commands.md): 1a, 2a, 2b,
  then scenarios 1-4 with Claude, a JUnit scenario, an exception scenario, Copilot); then the fix round.
- **Later:** conversation hooks (prompt, the agent's questions, your replies, `curl` in the report); the agent's state
  in the status bar; delivery 3 (tests, GitHub release); mode B (plan section 1.1).
- Notes: run VS Code without Administrator. npm 11 may warn about install scripts of esbuild / @vscode/vsce-sign /
  keytar; packaging still worked in 1a.
- Plan and architecture: project docs `claude/vscode-extension-development-plan.md` and
  `claude/multi-ide-multi-agent-architecture.md`.

## 4. Working on another machine

What is in git: all source, docs and the skill. What is **not** in git and must be made again on each machine:
`node_modules`, build output, `extension/server/` and `extension/media/activity/` (copied in by the build),
`extension/try-out.properties`, and everything Set Up creates (`%USERPROFILE%\.vscode-agentdebug`, the
`vscode-debugger` entry in Claude Code, `%USERPROFILE%\.claude\skills\vscode-debugger`).

Steps on a new machine: install the tools listed under "Needs once" in [local-commands.md](local-commands.md);
clone the repository with GitHub Desktop; run 1c, then 1d; in VS Code run **Agentic Debugger: Set Up** and
**Check Setup**; then try a scenario. Also clone `agentic-debugging-demo-applications` for the scenarios.

## 5. Try-out prompts and the request for scenario 4

Scenarios come from `agentic-debugging-demo-applications/SCENARIOS.md`; start Claude Code in the folder VS Code has
open. For scenario 4, when Claude asks for the request, send it from a separate `cmd` (it stays open while the
request is paused at a breakpoint), then type `Sent.` in Claude:
```
curl -X POST http://localhost:8085/api/fulfillment/validate -H "Content-Type: application/json" -d "{\"sku\":\"SKU-208\",\"quantity\":1}"
```
Or add `send the request yourself with curl` to the prompt.
