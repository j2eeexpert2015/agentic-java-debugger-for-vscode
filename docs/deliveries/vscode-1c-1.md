# Delivery vscode-1c-1 (5 Dec 2026): fix round 1c

Extension version 1.1.1 → **1.1.2**. Skill v0.2.0 → **v0.2.1**. **Not compiled or run by the author.** Trial needed.

From Ayan's 5 Dec try-out of scenario 4 (SKU-208) with `vscode-debugger`: the run reached the root cause in 1:25 and
cleaned up; four things to fix.

## What was found

| # | Seen in the try-out | Cause |
|---|---|---|
| 1 | The first `wait_for_stop` (0:20) waited 25 s with "no breakpoint reached"; Spring Boot was not ready yet, so Claude could not send the request | The wait only ends on a stop, the end of the program or its timeout |
| 2 | Check Setup said "Connected" while Claude Code had `vscode-debugger` disabled (Claude then used `eclipse-debugger`) | `/mcp` Disable is stored per folder in `~/.claude.json` (`projects[folder].disabledMcpServers`); `claude mcp get` still reports Connected |
| 3 | Start row "Web server listening on port 8085" kept a dot | The row was an `info` row (dot), not `done` (tick) |
| 4 | Footer "extension build unknown · MCP server build unknown" | Not known yet: the stamp code reads loose refs and `packed-refs`; most likely the build ran before the folder's first commit. `try-out.cmd` now prints the stamp so the next build tells |

## Changes, file by file

| File | Where | Before → after | Why |
|---|---|---|---|
| `extension/src/observe/sessions.ts` | imports | adds `import { SPRING_STARTED } from './launchSteps'` | Same "ready" line as the start rows |
| same | `WaitOutcome` | `{ stop?, terminated }` → adds `ready?: string` | Item 1 |
| same | `JavaSession` fields | new `readyAt`, `readyLine`, `readyReported` | Item 1 |
| same | `output()` | after the event: the first Spring Boot "Started X in N seconds" line sets `readyAt`/`readyLine` and wakes waiters | Item 1 |
| same | `waitForStop()` | a pending stop and the end still come first; new: if the ready line came **during this wait** and was not reported yet, return `{ terminated: false, ready }` once. A ready line printed before the call does not end a wait (the agent may already have sent its request) | Item 1 |
| `extension/src/control/operations.ts` | `waitForStop()` | new reply `{ stopped: false, reason: "READY", launchName, ready, hint: "...send the request now, then call wait_for_stop again." }` before the TIMEOUT/TERMINATED reply; for a JUnit run (`junit.get(name)`) a ready line is ignored and the wait goes on for the rest of its time (a test reaches its breakpoints by itself) | Item 1 |
| `extension/src/observe/launchSteps.ts` | `SPRING_STARTED` | `const` → `export const` | Used by sessions.ts |
| same | `seen()`: process and web port rows | `state: 'info'` → `state: 'done'` | Item 3 (tick) |
| `extension/src/agents/claude.ts` | new `sameFolder()`, `disabledFolders(claudeJson, folders, windows)` | Parses `~/.claude.json` text; returns `(all folders)` for a top-level `disabledMcpServers` with our name, then each workspace folder whose project entry lists it (separators, trailing slash and, on Windows, case ignored); bad JSON gives `[]` | Item 2 |
| `extension/src/setup/setup.ts` | imports | adds `homedir`, `disabledFolders` | Item 2 |
| same | new `claudeDisabled(folders)` | reads `~/.claude.json` (read only; missing file gives `[]`) | Item 2 |
| same | Check Setup, Claude entry line | the OK line `Claude Code entry "vscode-debugger" (✓ Connected)` → when disabled: `PROBLEM Claude Code has "vscode-debugger" disabled for <folder>: in claude type /mcp, pick vscode-debugger, choose Enable, then start claude again` | Item 2 |
| `extension/skill/SKILL.md` | title; step 6 | v0.2.0 → v0.2.1; adds: `READY` means the program printed it is ready and nothing paused yet: send the request now, then `wait_for_stop` again; do not send the request before the program is ready | Item 1 |
| `extension/scripts/try-out.cmd` | after the Maven build | new: prints `try-out: build stamp commit <value>` from `report\target\classes\...\build-stamp.properties` | Item 4 |
| `extension/test/unit/setup.test.ts` | new **SU-U7** | Disabled per folder (Windows case and separators), top level, bad JSON, null entry | Item 2 |
| `mcp-server/.../SessionReport.java` | `stopTitle()` | new: reason `READY` → "Waiting for a breakpoint: program ready, none reached yet" (starts with "Waiting for a breakpoint", so the page shows it as a waiting period) | Item 1 in the report |
| `mcp-server/.../DebugMcpServer.java` | `wait_for_stop` description | adds "or READY (VS Code) when the program printed during the wait that it is ready: then send the request that runs the code and call wait_for_stop again" | The agent knows the new reason |
| `mcp-server/.../SessionReportTest.java` | new **SR-U21** | READY reply gives the waiting title | Item 1 |
| `mcp-server/ORIGIN.md` | Changes table | new 5 Dec row | Local change listed |
| `extension/package.json`, `package-lock.json` | version | 1.1.1 (lock 1.1.0) → 1.1.2 | New delivery |
| `extension/CHANGELOG.md` | top | new 1.1.2 section | |
| `STATUS.md` | VS-1A3 status; new **VS-1C** | try-out results; this delivery | |
| `docs/handoff.md` | heading, section 3 | 5 Dec try-out and this delivery | |
| `docs/local-commands.md` | 3b | "skill v0.1.0" → "skill v0.2.1" | |

## Not checked

- Nothing compiled or run by the author. Unit tests SU-U7 and SR-U21 are new.
- `READY` is only for programs that print Spring Boot's "Started ..." line; other programs keep the old behaviour.
- The exact `~/.claude.json` key Claude Code uses for the folder (forward or back slashes) is matched either way;
  a folder opened as a subfolder of where claude was started is not matched.
- Why the build stamp said "unknown" (item 4).

## Trial

1. Run the delivery command; read the `build stamp commit` line it prints.
2. In VS Code: **Agentic Debugger: Set Up** (new jar and skill), then **Check Setup**.
3. Scenario 4 prompt as before. Expected: the first `wait_for_stop` ends when Spring Boot prints "Started ..."
   (Timeline: "Waiting for a breakpoint: program ready, none reached yet"), Claude sends curl right away, the footer
   shows a commit.
4. Optional: in claude, `/mcp` → vscode-debugger → Disable; Check Setup should name it; Enable again.
