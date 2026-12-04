// The bridge wire format, shared with the Eclipse plugin (docs/bridge-protocol.md):
//   request:  one line, "PING" or "AUTH <token> <COMMAND> <arg> <arg> ...", arguments base64url (no padding) or numbers
//   reply:    one line of JSON, {"status":"success", ...} or {"status":"error","message":...}
// The MCP server reads these replies (InvestigationTracker, SessionReport), so their field names and the exact
// "status" text must stay as Eclipse writes them. Pure: no VS Code imports, unit-tested without VS Code.

export type Fields = Record<string, unknown>;

/** A command failed in a way the agent should read (the message is shown to it). */
export class BridgeError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

/** {"status":"success", ...fields}: "status" first, no spaces, as the MCP server's checks expect. */
export function ok(fields: Fields = {}): string {
  return JSON.stringify({ status: 'success', ...withoutUndefined(fields) });
}

/** {"status":"error","message":...} (plus "code" when given), as Eclipse's replies. */
export function error(message: string, code?: string, extra: Fields = {}): string {
  const body: Fields = { status: 'error' };
  if (code) body.code = code;
  body.message = message;
  return JSON.stringify({ ...body, ...withoutUndefined(extra) });
}

function withoutUndefined(fields: Fields): Fields {
  const out: Fields = {};
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) out[key] = value;
  return out;
}

/** The command name: the first token, restricted like Eclipse's BridgeCommands.name; arguments never reach a log. */
export function commandName(command: string | undefined | null): string {
  if (!command) return 'INVALID';
  const space = command.indexOf(' ');
  const name = space < 0 ? command : command.substring(0, space);
  return /^[A-Z0-9_]{1,48}$/.test(name) ? name : 'INVALID';
}

/** A command split into its parts; parts[0] is the name. Empty parts are kept (an empty optional argument). */
export function parts(command: string): string[] {
  return command.split(' ');
}

export function decode(part: string): string {
  return Buffer.from(part, 'base64url').toString('utf8');
}

export function encode(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64url');
}

/** The decoded argument at index; throws the same message as Eclipse when it is missing. */
export function required(p: string[], index: number): string {
  if (p.length <= index || p[index] === '') throw new BridgeError(`Missing argument ${index}`);
  return decode(p[index]);
}

/** The decoded argument at index, or null when absent or empty (optional investigation IDs). */
export function optional(p: string[], index: number): string | null {
  return p.length > index && p[index].trim() !== '' ? decode(p[index]) : null;
}

/** A plain number argument (line numbers, indexes, milliseconds). */
export function integer(p: string[], index: number): number {
  if (p.length <= index) throw new BridgeError(`Missing numeric argument ${index}`);
  const value = Number(p[index]);
  if (!Number.isInteger(value)) throw new BridgeError(`Invalid numeric argument ${index}`);
  return value;
}

/** Text no longer than max characters (values and output shown to the agent). */
export function clip(text: string | null | undefined, max: number): string | null {
  if (text === null || text === undefined) return null;
  return text.length <= max ? text : text.substring(0, max);
}

export const HEAD = 4000;
export const TAIL = 4000;

/** Full text if it fits in HEAD + TAIL, otherwise its beginning, a marker and its end (Eclipse's TextWindow). */
export function headAndTail(text: string | null | undefined): string | null {
  if (text === null || text === undefined) return null;
  if (text.length <= HEAD + TAIL) return text;
  return text.substring(0, HEAD) + marker(text.length - HEAD - TAIL) + text.substring(text.length - TAIL);
}

export function marker(omitted: number): string {
  return `\n[... ${omitted} characters omitted ...]\n`;
}
