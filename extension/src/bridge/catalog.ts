// Execution lanes and deadlines of the bridge commands: the same classification as the Eclipse plugin's
// BridgeCommands (ADR-006), so both IDEs behave the same towards the MCP server. Read-only commands run in parallel;
// every other command runs one at a time, in arrival order. Unknown commands are state-changing.
// The MCP server's socket timeouts (DebugMcpServer.readTimeoutMillis) are longer than these deadlines.
// Pure: no VS Code imports.

export type Lane = 'READ' | 'MUTATE';

export const READ_ONLY = new Set<string>([
  'LIST_BREAKPOINTS',
  'LIST_DEBUG_SESSIONS',
  'LIST_EXCEPTION_BREAKPOINTS',
  'LIST_JUNIT_TESTS',
  'LIST_RUN_CONFIGURATIONS',
  'LIST_JAVA_APPLICATIONS',
  'GET_DEBUG_STATE',
  'GET_UI_STATUS',
  'GET_THREADS',
  'GET_STACK',
  'GET_VARIABLES',
  'EXPAND_VARIABLE',
  'GET_PROCESS_OUTPUT',
  'WAIT_FOR_STOP',
  'GET_JUNIT_RESULTS',
  'GET_CAPABILITIES',
  'GET_OPERATION',
  'GET_BRIDGE_DIAGNOSTICS',
]);

/** Launch, restart, terminate or evaluate: may legitimately take long. */
export const LONG_RUNNING = new Set<string>([
  'START_JUNIT_TEST',
  'START_JAVA_APPLICATION',
  'START_DEBUG',
  'RESTART_DEBUG',
  'FINISH_INVESTIGATION',
  'EVALUATE_EXPRESSION',
  'SET_TRACEPOINT',
]);

/** Read-only commands that deliberately wait (up to 60 s). */
export const WAITING = new Set<string>(['WAIT_FOR_STOP', 'GET_JUNIT_RESULTS']);

export const READ_DEADLINE_MS = 15_000;
export const WAIT_DEADLINE_MS = 70_000;
export const MUTATE_DEADLINE_MS = 25_000;
export const LONG_DEADLINE_MS = 120_000;

export function lane(name: string): Lane {
  return READ_ONLY.has(name) ? 'READ' : 'MUTATE';
}

export function deadlineMillis(name: string): number {
  if (WAITING.has(name)) return WAIT_DEADLINE_MS;
  if (READ_ONLY.has(name)) return READ_DEADLINE_MS;
  return LONG_RUNNING.has(name) ? LONG_DEADLINE_MS : MUTATE_DEADLINE_MS;
}
