# Delivery vscode-1c-2 (5 Dec 2026): fix round 1c, second part

Extension version 1.1.2 → **1.1.3**. Contains everything of `vscode-1c-1` (full repository). **Not compiled or run by
the author.** Trial needed.

## What was found (two runs of scenario 4 with 1c-1)

- **02:03 run** (report `DebuggingDemoApplication-v6.html`): READY ended the first wait; 1 min 42 s, 10 calls, root
  cause `SkuNormalizer.java:14`. Small problems: the report said "Eclipse cannot verify it"; the skill reported
  0.2.0; the first pause had "Local variables not available: Timeout occurred while waiting for packet 152".
- **10:55 run** right after a Windows restart (report `~/.vscode-agentdebug/reports/Investigation-v1.html`, 7 min 01 s):
  1. VS Code's Java debugger took about 3 minutes to resolve the main class; our start gave up after 115 s
     ("did not start within 115 s").
  2. The session came up anyway but belonged to no investigation: `control_debug_session RESUME` was refused
     ("Session is not associated with this investigation"); Claude tried `start_debug_session` with the generated
     name (not in launch.json, refused) and finished from an evaluated expression.
  3. Cleanup removed the breakpoints but did not stop that program (it was not the investigation's).
  4. The report went to the home folder, named `Investigation-v1`, with "Source not read: this investigation
     launched no project".

## Changes, file by file

| File | Where | Before → after | Why |
|---|---|---|---|
| `extension/src/control/operations.ts` | `START_TIMEOUT_MS` | 115 000 → **280 000** ms, with a comment (below the dispatcher's 300 s abandon time) | Item 1: the agent gets `BRIDGE_TIMEOUT` at 120 s and reads the result with `get_bridge_operation`; the start itself keeps waiting |
| same | `launchOwn()` | `sessions.expect(marker, timeout)` → `expect(marker, timeout, late)`; `late` logs and calls `vscode.debug.stopDebugging` | Items 2 and 3: a session that arrives after the start failed is stopped, so nothing unowned stays running |
| same | `launchOwn()` failure text | "did not start within 115 s" → "did not start within 280 s. If VS Code still starts it, the Agentic Debugger stops it again. Check the Java status in the status bar (the Java project may still be loading), then call start_java_application again." | Tells the agent what to do |
| same | `setBreakpoint()` reply | adds `projectLocation: projectOf(bp.file).folder` | Item 4 |
| same | `waitForStop()` locals | one try → up to two tries; the note only when both fail | "Timeout occurred while waiting for packet 152" |
| `extension/src/observe/sessions.ts` | `expect()` | new optional `late` callback: after the timeout the marker stays registered and a late session goes to `late` | Items 2 and 3 |
| `mcp-server/.../SessionReport.java` | fields | new `fromBreakpoint` set and `BREAKPOINT_TOOLS` | Item 4 |
| same | `remember()` | a breakpoint reply's `projectLocation` becomes the investigation's folder when none is known; a launch's folder replaces it | Item 4: the report goes to `<project>/debug-reports` and the source can be read |
| same | `details()` | the "Project folder:" line is not printed for breakpoint calls | Keeps the breakpoint rows as before |
| same | `forget()` | also clears `fromBreakpoint` | |
| `mcp-server/.../SessionReportTest.java` | new **SR-U22** | breakpoint folder used after a failed start; a launch's folder wins | |
| `report/.../activity/ActivityPage.java` | header chip note and Markdown | "Reported by the agent itself; Eclipse cannot verify it" → "…; the debugger cannot verify it" | Report said "Eclipse" in VS Code |
| `report/.../activity/ActivityPageTest.java` | line 346 | same text | |
| `extension/skill/SKILL.md` | step 3 | "Pass `skill`: `vscode-debugger 0.2.0`" → "`vscode-debugger 0.2.1`" | The version Claude reports comes from this line, not the title |
| `report/ORIGIN.md`, `mcp-server/ORIGIN.md` | Changes tables | new 5 Dec rows | Local changes listed |
| `extension/package.json`, `package-lock.json` | version | 1.1.2 → 1.1.3 | |
| `extension/CHANGELOG.md`, `STATUS.md`, `docs/handoff.md` | | 1.1.3 section; VS-1C status; 1c try-out and this delivery | |

## Not checked

- Nothing compiled or run by the author.
- Whether a 280 s start is enough on the slowest first start after a restart (it took about 3 minutes on 5 Dec).
- The report file is still named `Investigation-vN` when nothing was launched.

## Trial

1. Run the delivery command, then **Agentic Debugger: Set Up** (new jar and skill) and **Check Setup**.
2. Scenario 4 as before. Expected (normal machine): READY, about 1-2 minutes, report in
   `spring-boot-debugging-demo\debug-reports`, "the debugger cannot verify it", skill 0.2.1.
3. If you want to test the slow case: restart Windows, open VS Code and start claude straight away. Expected: the
   start may return `BRIDGE_TIMEOUT`, Claude polls `get_bridge_operation`, the start then completes and Resume works.
