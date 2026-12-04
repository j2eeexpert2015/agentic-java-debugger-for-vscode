# Bridge protocol (MCP server ↔ IDE)

[Local commands](local-commands.md) · [Development notes](development.md) · Eclipse decisions ADR-006, ADR-008, ADR-009: [decisions.md](https://github.com/j2eeexpert2015/agentic-debugger-for-eclipse/blob/main/docs/decisions.md)

The MCP server (`mcp-server`, started by the agent over stdio) reaches the IDE through this bridge. The protocol
comes from the Eclipse plugin (`EclipseBridgeServer`, in the agentic-debugger-for-eclipse repository); this
repository implements it for VS Code (`extension/src/bridge`, TypeScript). Its `mcp-server` is a copy of the Eclipse
one with additions (`GET_CAPABILITIES`, `ACTIVITY_MODEL`, the settings below), so both IDEs' replies must have the
same fields: the MCP server's investigation tracking and report read them. Written 30 Nov 2026 from the code
(delivery 1a).

## Connection

- TCP on `127.0.0.1` only. Port: `AGENTDEBUG_PORT` (Eclipse default 8765, VS Code default 8766).
- One request line per connection, then one reply line, then the connection closes. The client has 5 s to send its
  line.
- Token: a random 32-byte value (base64url) the IDE writes when it starts listening, readable by the user only.
  File: `bridge.token` for port 8765, else `bridge-<port>.token`, in `~/.eclipse-agentdebug` (Eclipse) or
  `AGENTDEBUG_TOKEN_DIR` (VS Code: `~/.vscode-agentdebug`). The IDE claims the port first and writes the token
  second, so a second window that cannot get the port never overwrites the first window's token.

## Request

```
PING                                     -> PONG   (no token; eclipse_ping)
AUTH <token> <COMMAND> <arg> <arg> ...   -> one JSON line
```

- `COMMAND`: `[A-Z0-9_]{1,48}`. Only the name is ever logged, never arguments or tokens.
- Text arguments are base64url without padding (Java `Base64.getUrlEncoder().withoutPadding()`); numbers (lines,
  indexes, milliseconds) are plain. An optional argument may be empty (two spaces in a row).

## Reply

- Success: `{"status":"success", ...}`; failure: `{"status":"error","message":"..."}`, sometimes with `"code"`.
- `"status"` comes first and the JSON has no spaces: the MCP server checks `"status":"success"` and
  `"status":"error"` as text (InvestigationTracker, DebugMcpServer.bridgeResult).
- Unknown command: `{"status":"error","message":"Unknown command"}`. The MCP server treats this as "not supported"
  (Agent Activity, GET_CAPABILITIES).

## Lanes and deadlines (ADR-006)

| Class | Commands | Deadline |
|---|---|---|
| Read, in parallel (up to 8) | LIST_*, GET_DEBUG_STATE, GET_THREADS, GET_STACK, GET_VARIABLES, EXPAND_VARIABLE, GET_PROCESS_OUTPUT, GET_CAPABILITIES, GET_OPERATION, GET_BRIDGE_DIAGNOSTICS | 15 s |
| Read that waits | WAIT_FOR_STOP, GET_JUNIT_RESULTS | 70 s |
| Change, one at a time in arrival order | everything else, including unknown commands | 25 s |
| Long change | START_JUNIT_TEST, START_JAVA_APPLICATION, START_DEBUG, RESTART_DEBUG, FINISH_INVESTIGATION, EVALUATE_EXPRESSION, SET_TRACEPOINT | 120 s |

- Past the deadline: `{"status":"error","code":"BRIDGE_TIMEOUT","operationId":N,"stillRunning":true,...}`; the command
  keeps running; `GET_OPERATION N` gives its state and, when done, its result (embedded as JSON).
- No free lane within 5 s: `{"status":"error","code":"BRIDGE_BUSY","runningCommand":...}`.
- The MCP server's socket timeouts are longer than these deadlines (`DebugMcpServer.readTimeoutMillis`).
- Live view events (`ACTIVITY_EVENT`, `ACTIVITY_MODEL`) bypass the lanes: they never wait behind a debugger command.

## Commands

| Command | Arguments | Eclipse plugin | VS Code 1b |
|---|---|---|---|
| GET_CAPABILITIES | – | Unknown command (= Eclipse profile) | `ide`, `ideVersion`, `extensionVersion`, `liveFormat`, `commands` |
| BEGIN_INVESTIGATION | mode, [leaseSeconds] | yes | yes |
| FINISH_INVESTIGATION | investigationId | yes | yes |
| SET_BREAKPOINT | type, line, [investigationId] | yes | yes |
| SET_CONDITIONAL_BREAKPOINT | type, line, condition, [investigationId] | yes | yes |
| SET_TRACEPOINT | type, line, expression, [investigationId] | yes | yes (a VS Code logpoint) |
| REMOVE_BREAKPOINT, LIST_BREAKPOINTS | type, line / – | yes | yes |
| SET_EXCEPTION_BREAKPOINT | type, caught, uncaught, [investigationId] | yes | yes (only in the agent's own sessions; reply adds `appliesTo`) |
| LIST_EXCEPTION_BREAKPOINTS, REMOVE_EXCEPTION_BREAKPOINT | – / type | yes | yes (the user's switches listed as one `owner: user` entry) |
| LIST_JAVA_APPLICATIONS, START_JAVA_APPLICATION | – / project, mainType, [investigationId] | yes | yes |
| LIST_RUN_CONFIGURATIONS | – | yes | yes (launch.json, read only; adds `request`, `folder`) |
| START_DEBUG | name, [investigationId] | yes | yes (a copy of the saved configuration, with the agent's marker) |
| RESTART_DEBUG | launch, investigationId | yes | yes (own launch only; not a JUnit run) |
| LIST_JUNIT_TESTS | – | yes | yes (source scan) |
| START_JUNIT_TEST | project, type, [method], [investigationId], [RUN] | yes | yes (Maven Surefire / Gradle; adds `buildTool`) |
| GET_JUNIT_RESULTS | launch, waitMillis | yes | yes (JUnit XML reports; `result` may also be `NO_TESTS` or `BUILD_FAILED`) |
| LIST_DEBUG_SESSIONS, GET_DEBUG_STATE, GET_THREADS, GET_STACK, GET_VARIABLES, EXPAND_VARIABLE | launch, … | yes | yes |
| EVALUATE_EXPRESSION | launch, thread, frame, expression | yes | yes |
| CONTROL_DEBUG | launch, thread, action, [investigationId] | yes | yes |
| WAIT_FOR_STOP | launch, timeoutMillis | yes | yes (`testResult` when a JUnit debug run ended) |
| GET_PROCESS_OUTPUT, SHOW_DEBUG_LOCATION | launch | yes | yes |
| SET_STEP_FILTERS | launch, enabled, patterns | yes | yes, from the launch's next start (reply adds `appliesFrom`) |
| ACTIVITY_EVENT | base64url(event JSON) | yes (Agent Activity builds its model) | Unknown command |
| ACTIVITY_MODEL | base64url(model JSON) | Unknown command | yes (webview draws it; reply has `ideLook` and `ideBuild`) |

This repository's MCP server offers only the tools whose command the IDE lists in `GET_CAPABILITIES` (`IdeProfile`);
an IDE that does not answer it gets every tool.

## MCP server settings set by an IDE's launcher

| Variable | Eclipse | VS Code |
|---|---|---|
| `AGENTDEBUG_PORT` | only when not 8765 | 8766 (setting `agenticDebugger.bridgePort`) |
| `AGENTDEBUG_TOKEN_DIR` | unset (`~/.eclipse-agentdebug`) | `~/.vscode-agentdebug` |
| `AGENTDEBUG_IDE` | unset (Eclipse) | `VS Code` (used when the IDE cannot be asked) |
| `AGENTDEBUG_SERVER_NAME` | unset (`eclipse-debugger`) | `vscode-debugger` |
| `AGENTDEBUG_LIVE_FORMAT` | unset (events) | `model` |
| `AGENTDEBUG_PRODUCT` | unset ("Agentic Debugger for Eclipse") | "Agentic Debugger for Java" (report heading, builds line) |
| `AGENTDEBUG_ENDPOINTS_DIR` | unset (one workbench, fixed port) | `~/.vscode-agentdebug/endpoints` |

## Several VS Code windows (1b)

The first window takes the configured port; a window that finds it taken listens on a free port. Every window writes
`<AGENTDEBUG_ENDPOINTS_DIR>/<pid>.json`: `{"pid", "port", "tokenFile", "folders", "written"}`. For each request, the
MCP server (`Endpoints.java`, files read at most every 2 s) picks the window whose open folder holds its own working
folder, the folder the agent started it in (the deepest folder wins), else the only window, else the fixed port and
token file. A file whose process has ended is ignored and removed at the next start of a window.

## Changing the protocol

Add, never change: a new command or a new reply field. A command an IDE does not know answers "Unknown command";
the MCP server must keep working with that answer. Update this page with every change. The Eclipse repository is
never changed from here: when a change should also reach Eclipse, it is noted in STATUS.md for the Eclipse work.
