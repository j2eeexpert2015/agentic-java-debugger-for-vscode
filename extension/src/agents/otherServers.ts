// Other debugger tools the agent might use instead of ours (plan section 1.1: one debugger tool layer at a time).
// Check Setup lists them so the user knows the agent could pick either: Claude Code entries whose name says "debug"
// (from "claude mcp list"), and the DebugMCP extension. Nothing is changed: only the user decides. Pure parsing,
// unit-tested without VS Code.

/** Names of the servers in "claude mcp list" output ("name: command - ✓ Connected"). */
export function listedServers(text: string): string[] {
  const names: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = /^([A-Za-z0-9_.\-]+):\s+\S/.exec(line.trim());
    if (match && !/^(Checking|Warning|Error|Note)$/i.test(match[1])) names.push(match[1]);
  }
  return names;
}

/** Debugger servers other than ours: names that say "debug" (eclipse-debugger, debugmcp, ...). */
export function otherDebuggers(names: string[], ours: string): string[] {
  return names.filter((n) => n !== ours && /debug/i.test(n));
}

/** The DebugMCP extension's ID on the Marketplace and Open VSX. */
export const DEBUGMCP_EXTENSION = 'ozzafar.debugmcpextension';
