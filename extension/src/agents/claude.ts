// Claude Code registration through its own command line ("claude mcp get/add/remove"), never by editing Claude's
// files (same rule as the Eclipse plugin's ClaudeIntegration). The entry is user-scoped and stdio:
//   Windows:      claude mcp add --transport stdio --scope user vscode-debugger -- cmd /c <launcher.cmd>
//   Linux/macOS:  claude mcp add --transport stdio --scope user vscode-debugger -- <launcher.sh>
// Parsing is pure and unit-tested; running claude needs the CLI on the PATH.

import { execFile } from 'node:child_process';
import { SERVER_NAME } from '../setup/launcher';

export interface ClaudeEntry {
  scope: string;
  type: string;
  command: string;
  args: string;
  status: string;
}

/** Fields of "claude mcp get" output (Scope, Type, Command, Args, Status lines). */
export function parseEntry(text: string): ClaudeEntry {
  const entry: ClaudeEntry = { scope: '', type: '', command: '', args: '', status: '' };
  const field = /^\s*(Scope|Type|Command|Args|Status):\s*(.*?)\s*$/gm;
  for (const match of text.matchAll(field)) {
    const value = match[2];
    switch (match[1]) {
      case 'Scope': entry.scope = value; break;
      case 'Type': entry.type = value; break;
      case 'Command': entry.command = value; break;
      case 'Args': entry.args = value; break;
      case 'Status': entry.status = value; break;
      default: break;
    }
  }
  return entry;
}

function samePath(a: string, b: string, windows: boolean): boolean {
  const strip = (s: string) => s.trim().replace(/^"(.*)"$/, '$1');
  return windows ? strip(a).replace(/\//g, '\\').toLowerCase() === strip(b).replace(/\//g, '\\').toLowerCase()
    : strip(a) === strip(b);
}

/** True when the entry is ours and starts exactly this launcher. */
export function isCurrent(entry: ClaudeEntry, launcher: string, windows: boolean): boolean {
  if (!entry.scope.toLowerCase().startsWith('user') || entry.type.toLowerCase() !== 'stdio') return false;
  if (windows) {
    if (!/^cmd(\.exe)?$/i.test(entry.command.trim())) return false;
    const args = entry.args.trim();
    return /^\/c\s/i.test(args) && samePath(args.substring(3), launcher, true);
  }
  return samePath(entry.command, launcher, false) && entry.args.trim() === '';
}

/** True when Claude Code's own health check says it could not start or reach the server. */
export function failedToConnect(entry: ClaudeEntry): boolean {
  const s = entry.status.toLowerCase();
  return s.includes('failed') || s.includes('✗');
}

/** The same folder, whatever the separators, a trailing separator or (on Windows) the letter case. */
function sameFolder(a: string, b: string, windows: boolean): boolean {
  const norm = (s: string) => {
    const t = s.trim().replace(/\\/g, '/').replace(/\/+$/, '');
    return windows ? t.toLowerCase() : t;
  };
  return norm(a) === norm(b);
}

/**
 * Where Claude Code has this server switched off. Claude's /mcp "Disable" is stored per folder in ~/.claude.json
 * (projects[folder].disabledMcpServers), and "claude mcp get" still says "Connected" for it, so Check Setup reads
 * that file (read only, never written). Returns "(all folders)" for a top-level list, then each workspace folder
 * that has it off. Unreadable or unexpected content gives [] (Check Setup then says nothing about it).
 */
export function disabledFolders(claudeJson: string, folders: string[], windows: boolean, name = SERVER_NAME): string[] {
  let data: unknown;
  try { data = JSON.parse(claudeJson); } catch { return []; }
  if (!data || typeof data !== 'object') return [];
  const listed = (value: unknown) => Array.isArray(value) && value.includes(name);
  const root = data as { disabledMcpServers?: unknown; projects?: unknown };
  const result: string[] = [];
  if (listed(root.disabledMcpServers)) result.push('(all folders)');
  if (root.projects && typeof root.projects === 'object') {
    for (const [key, value] of Object.entries(root.projects as Record<string, unknown>)) {
      const project = value as { disabledMcpServers?: unknown } | null;
      if (!project || !listed(project.disabledMcpServers)) continue;
      const folder = folders.find((f) => sameFolder(f, key, windows));
      if (folder && !result.includes(folder)) result.push(folder);
    }
  }
  return result;
}

/** The arguments of "claude mcp add" for this launcher. */
export function addArguments(launcher: string, windows: boolean): string[] {
  const base = ['mcp', 'add', '--transport', 'stdio', '--scope', 'user', SERVER_NAME, '--'];
  return windows ? [...base, 'cmd', '/c', launcher] : [...base, launcher];
}

export interface RunResult {
  code: number;
  text: string;
  /** The claude command could not be found or started. */
  missing: boolean;
}

function quote(arg: string): string {
  return /[\s"&|<>^]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg;
}

/**
 * Runs the claude command line. On Windows claude may be claude.exe or an npm claude.cmd, which Node can only start
 * through the shell, so the shell is used there with every argument quoted.
 */
export function runClaude(args: string[], timeoutMillis = 60_000): Promise<RunResult> {
  return new Promise((resolve) => {
    const windows = process.platform === 'win32';
    const options = { timeout: timeoutMillis, windowsHide: true, shell: windows };
    const finalArgs = windows ? args.map(quote) : args;
    execFile('claude', finalArgs, options, (e, stdout, stderr) => {
      const text = `${stdout ?? ''}${stderr ?? ''}`.trim();
      const err = e as unknown as { code?: number | string | null } | null;
      const missing = !!err && (err.code === 'ENOENT'
        || /not recognized as an internal or external command|command not found/i.test(text));
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, text, missing });
    });
  });
}

export async function getEntry(): Promise<{ entry?: ClaudeEntry; result: RunResult }> {
  const result = await runClaude(['mcp', 'get', SERVER_NAME]);
  if (result.missing || result.code !== 0) return { result };
  return { entry: parseEntry(result.text), result };
}

export async function register(launcher: string, windows: boolean): Promise<RunResult> {
  const existing = await getEntry();
  if (existing.result.missing) return existing.result;
  if (existing.entry && isCurrent(existing.entry, launcher, windows)) return { code: 0, text: 'already registered', missing: false };
  if (existing.entry) await runClaude(['mcp', 'remove', SERVER_NAME, '-s', 'user']);
  return runClaude(addArguments(launcher, windows));
}

export function unregister(): Promise<RunResult> {
  return runClaude(['mcp', 'remove', SERVER_NAME, '-s', 'user']);
}
