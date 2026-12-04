// Java line breakpoints, with ownership: the agent's breakpoints are remembered per investigation; every other
// breakpoint is the user's and is never changed or removed. VS Code keeps breakpoints across restarts, so the agent's
// are also written to the workspace state: after a crash or a closed window they are found and removed at the next
// start (cleanup path 4, ADR-008).

import { platform } from 'node:os';
import * as vscode from 'vscode';
import { BridgeError } from '../bridge/protocol';
import { findTypeFile, projectOf, typeOfFile } from '../java/javaWorkspace';

const STATE_KEY = 'agenticDebugger.agentBreakpoints';

export interface AgentMark {
  file: string;
  line: number;
  investigationId: string | null;
  condition?: string;
  logMessage?: string;
  createdAt: number;
}

export interface BreakpointInfo {
  typeName: string;
  lineNumber: number;
  projectName: string;
  enabled: boolean;
  owner: 'agent' | 'user';
  condition: string | null;
  tracepoint: boolean;
  createdAt?: string;
  file: string;
}

export interface SetResult {
  typeName: string;
  lineNumber: number;
  projectName: string;
  created: boolean;
  owner: 'agent' | 'user';
  file: string;
}

function samePath(a: string, b: string): boolean {
  return platform() === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function locationOf(bp: vscode.Breakpoint): { file: string; line: number } | undefined {
  if (!(bp instanceof vscode.SourceBreakpoint)) return undefined;
  const file = bp.location.uri.fsPath;
  if (!file.toLowerCase().endsWith('.java')) return undefined;
  return { file, line: bp.location.range.start.line + 1 };
}

export class BreakpointService {
  /** The agent's breakpoints in this window, by VS Code breakpoint ID. */
  private readonly agent = new Map<string, AgentMark>();

  constructor(
    private readonly state: vscode.Memento,
    private readonly log: (line: string) => void,
  ) {}

  private javaBreakpoints(): Array<{ bp: vscode.SourceBreakpoint; file: string; line: number }> {
    const result: Array<{ bp: vscode.SourceBreakpoint; file: string; line: number }> = [];
    for (const bp of vscode.debug.breakpoints) {
      const where = locationOf(bp);
      if (where) result.push({ bp: bp as vscode.SourceBreakpoint, ...where });
    }
    return result;
  }

  private at(file: string, line: number): vscode.SourceBreakpoint | undefined {
    return this.javaBreakpoints().find((b) => b.line === line && samePath(b.file, file))?.bp;
  }

  isAgent(bp: vscode.Breakpoint): boolean {
    return this.agent.has(bp.id);
  }

  /**
   * A new breakpoint at the class's line, owned by the investigation; an existing breakpoint at that line (the
   * user's or the agent's) is never changed: created=false and its owner.
   */
  async set(typeName: string, line: number, investigationId: string | null,
    options: { condition?: string; logMessage?: string } = {}): Promise<SetResult> {
    if (!Number.isInteger(line) || line < 1) throw new BridgeError('Line number must be a positive integer');
    const uri = await findTypeFile(typeName);
    const file = uri.fsPath;
    const project = projectOf(file).name;
    const existing = this.at(file, line);
    if (existing) {
      return { typeName, lineNumber: line, projectName: project, created: false,
        owner: this.isAgent(existing) ? 'agent' : 'user', file };
    }
    const bp = new vscode.SourceBreakpoint(new vscode.Location(uri, new vscode.Position(line - 1, 0)), true,
      options.condition, undefined, options.logMessage);
    const mark: AgentMark = { file, line, investigationId, condition: options.condition,
      logMessage: options.logMessage, createdAt: Date.now() };
    this.agent.set(bp.id, mark);
    await this.persist();
    vscode.debug.addBreakpoints([bp]);
    return { typeName, lineNumber: line, projectName: project, created: true, owner: 'agent', file };
  }

  list(): BreakpointInfo[] {
    return this.javaBreakpoints().map(({ bp, file, line }) => {
      const mark = this.agent.get(bp.id);
      return {
        typeName: typeOfFile(file),
        lineNumber: line,
        projectName: projectOf(file).name,
        enabled: bp.enabled,
        owner: mark ? 'agent' : 'user',
        condition: bp.condition ?? null,
        tracepoint: bp.logMessage !== undefined && bp.logMessage !== '',
        createdAt: mark ? new Date(mark.createdAt).toISOString() : undefined,
        file,
      };
    });
  }

  /** The breakpoint at a file and line, for describing a stop. */
  describe(file: string, line: number): { typeName: string; lineNumber: number } | undefined {
    const bp = this.at(file, line);
    return bp ? { typeName: typeOfFile(file), lineNumber: line } : undefined;
  }

  /** Removes an agent breakpoint at the class's line, whichever investigation made it. The user's stay. */
  async removeAgent(typeName: string, line: number): Promise<boolean> {
    return this.remove(typeName, line, () => true);
  }

  /** Removes the breakpoint only if this investigation made it. */
  async removeInvestigation(typeName: string, line: number, investigationId: string): Promise<boolean> {
    return this.remove(typeName, line, (mark) => mark.investigationId === investigationId);
  }

  private async remove(typeName: string, line: number, owned: (mark: AgentMark) => boolean): Promise<boolean> {
    let file = '';
    try {
      file = (await findTypeFile(typeName)).fsPath;
    } catch {
      // The file is gone: look among our own breakpoints by type name.
      const match = [...this.agent.values()].find((m) => m.line === line && typeOfFile(m.file) === typeName);
      if (!match) return false;
      file = match.file;
    }
    const bp = this.at(file, line);
    if (!bp) {
      // Removed by the user meanwhile; forget it.
      for (const [id, mark] of this.agent) if (mark.line === line && samePath(mark.file, file) && owned(mark)) this.agent.delete(id);
      await this.persist();
      return false;
    }
    const mark = this.agent.get(bp.id);
    if (!mark || !owned(mark)) return false;
    vscode.debug.removeBreakpoints([bp]);
    this.agent.delete(bp.id);
    await this.persist();
    return true;
  }

  /** How many of this investigation's breakpoints are still there. */
  countInvestigation(investigationId: string): number {
    const present = new Set(this.javaBreakpoints().map((b) => b.bp.id));
    let count = 0;
    for (const [id, mark] of this.agent) if (mark.investigationId === investigationId && present.has(id)) count++;
    return count;
  }

  /**
   * Cleanup path 4: breakpoints the agent left when VS Code closed or crashed during an investigation. At start no
   * investigation is open, so every remembered agent breakpoint still there is a leftover. A breakpoint is removed
   * only if it still matches what the agent created (same place, condition and log message).
   */
  async removeLeftovers(): Promise<number> {
    const remembered = this.state.get<AgentMark[]>(STATE_KEY, []);
    if (remembered.length === 0) return 0;
    const own = new Set(this.agent.keys());
    const leftovers: vscode.SourceBreakpoint[] = [];
    for (const mark of remembered) {
      const bp = this.at(mark.file, mark.line);
      if (!bp || own.has(bp.id)) continue;
      if ((bp.condition ?? undefined) !== (mark.condition ?? undefined)) continue;
      if ((bp.logMessage ?? undefined) !== (mark.logMessage ?? undefined)) continue;
      leftovers.push(bp);
    }
    if (leftovers.length > 0) vscode.debug.removeBreakpoints(leftovers);
    await this.persist();
    if (leftovers.length > 0) this.log(`Removed ${leftovers.length} agent breakpoint(s) left from an earlier session`);
    return leftovers.length;
  }

  private async persist(): Promise<void> {
    try {
      await this.state.update(STATE_KEY, [...this.agent.values()]);
    } catch (failure) {
      this.log(`Could not remember agent breakpoints: ${String(failure)}`);
    }
  }
}
