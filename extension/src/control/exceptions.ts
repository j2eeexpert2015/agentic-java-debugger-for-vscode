// The agent's Java exception breakpoints (set_exception_breakpoint), mode A only.
//
// VS Code keeps exception breakpoints as two switches for all sessions ("Caught Exceptions", "Uncaught Exceptions" in
// the Breakpoints view); a breakpoint for one exception type exists only in the user's settings
// (java.debug.settings.exceptionBreakpoint.exceptionTypes), which this extension never changes. So the agent's
// exception breakpoints live only in the agent's own debug sessions:
//  - the session's exception switches are the user's choice plus what the agent's breakpoints need (setExceptionBreakpoints
//    sent to that session only; VS Code's own request at the start and after a change in the Breakpoints view comes
//    first, the agent's is added on top);
//  - an exception stop that only the agent's switch caused is kept when the exception's class is one the agent named,
//    and otherwise resumed at once (the agent never sees it);
//  - nothing is stored: when the agent's session ends, nothing is left behind, and the user's settings never change.
// Known limit: the class is compared exactly (a subclass of the named exception does not stop). Recorded in docs.

import { BridgeError } from '../bridge/protocol';
import { isValidTypeName } from '../java/javaNames';
import type { JavaSession, Stop, StopVerdict } from '../observe/sessions';

export interface AgentException {
  typeName: string;
  caught: boolean;
  uncaught: boolean;
  investigationId: string | null;
  createdAt: number;
}

export interface ExceptionInfo {
  exceptionName: string;
  caught: boolean;
  uncaught: boolean;
  owner: 'agent' | 'user';
}

/** DAP filter IDs of Microsoft's Java debugger. */
export const CAUGHT = 'caught';
export const UNCAUGHT = 'uncaught';

/** The filters a session needs: the user's, plus caught/uncaught for the agent's breakpoints. Pure. */
export function filtersFor(user: string[], agent: AgentException[]): string[] {
  const result = new Set(user);
  if (agent.some((a) => a.caught)) result.add(CAUGHT);
  if (agent.some((a) => a.uncaught)) result.add(UNCAUGHT);
  return [...result];
}

/**
 * Whether an exception stop belongs to the agent or the user. breakMode (DAP exceptionInfo): "always" = caught
 * switch, "unhandled"/"userUnhandled" = uncaught switch. Pure.
 */
export function verdict(exceptionId: string | undefined, breakMode: string | undefined, user: string[],
  agent: AgentException[]): StopVerdict {
  const uncaught = breakMode === 'unhandled' || breakMode === 'userUnhandled';
  if (user.includes(uncaught ? UNCAUGHT : CAUGHT)) return 'keep';
  if (exceptionId === undefined) return 'keep';
  const match = agent.find((a) => a.typeName === exceptionId);
  if (!match) return 'skip';
  return (uncaught ? match.uncaught : match.caught) ? 'keep' : 'skip';
}

export class ExceptionBreakpoints {
  private readonly agent = new Map<string, AgentException>();
  private readonly attached = new Set<JavaSession>();

  constructor(private readonly log: (line: string) => void) {}

  /** A new agent exception breakpoint; an existing one for the type is never changed (created=false). */
  async set(typeName: string, caught: boolean, uncaught: boolean, investigationId: string | null): Promise<boolean> {
    if (!isValidTypeName(typeName) || !typeName.includes('.')) {
      throw new BridgeError(`Use a fully qualified exception class name, e.g. java.lang.IllegalArgumentException: ${typeName}`);
    }
    if (!caught && !uncaught) throw new BridgeError('caught or uncaught (or both) must be true');
    if (this.agent.has(typeName)) return false;
    this.agent.set(typeName, { typeName, caught, uncaught, investigationId, createdAt: Date.now() });
    await this.applyAll();
    return true;
  }

  list(): ExceptionInfo[] {
    const result: ExceptionInfo[] = [...this.agent.values()].map((a) => ({
      exceptionName: a.typeName, caught: a.caught, uncaught: a.uncaught, owner: 'agent' as const,
    }));
    const user = new Set<string>();
    for (const session of this.attached) for (const f of session.userExceptionFilters) user.add(f);
    if (user.size > 0) {
      result.push({ exceptionName: '(every exception: the switches in VS Code\'s Breakpoints view)',
        caught: user.has(CAUGHT), uncaught: user.has(UNCAUGHT), owner: 'user' });
    }
    return result;
  }

  /** Removes the agent's breakpoint for the type, whichever investigation made it. */
  async remove(typeName: string): Promise<boolean> {
    const removed = this.agent.delete(typeName);
    if (removed) await this.applyAll();
    return removed;
  }

  /** Cleanup: the investigation's exception breakpoints; returns how many were removed. */
  async removeInvestigation(investigationId: string): Promise<number> {
    let removed = 0;
    for (const [type, a] of this.agent) {
      if (a.investigationId === investigationId) {
        this.agent.delete(type);
        removed++;
      }
    }
    if (removed > 0) await this.applyAll();
    return removed;
  }

  /** The agent's own session: its exception switches and stops follow the agent's exception breakpoints. */
  attach(session: JavaSession): void {
    if (this.attached.has(session) || session.terminated) return;
    this.attached.add(session);
    session.stopGate = (stop) => this.gate(session, stop);
    session.onExceptionSettings = () => void this.apply(session);
    if (session.configured) void this.apply(session);
  }

  private async applyAll(): Promise<void> {
    for (const session of [...this.attached]) {
      if (session.terminated) {
        this.attached.delete(session);
        continue;
      }
      await this.apply(session);
    }
  }

  private async apply(session: JavaSession): Promise<void> {
    if (session.terminated || !session.configured) return;
    const filters = filtersFor(session.userExceptionFilters, [...this.agent.values()]);
    try {
      session.markOwnExceptionRequest();
      await session.session.customRequest('setExceptionBreakpoints', { filters });
    } catch (failure) {
      this.log(`Exception breakpoints not applied to ${session.name}: ${String(failure)}`);
    }
  }

  private async gate(session: JavaSession, stop: Stop): Promise<StopVerdict> {
    let exceptionId: string | undefined;
    let breakMode: string | undefined;
    try {
      const info = await session.session.customRequest('exceptionInfo', { threadId: stop.threadId }) as {
        exceptionId?: string; breakMode?: string;
      };
      exceptionId = info?.exceptionId;
      breakMode = info?.breakMode;
    } catch {
      return 'keep';
    }
    const result = verdict(exceptionId, breakMode, session.userExceptionFilters, [...this.agent.values()]);
    if (result === 'skip') {
      try {
        await session.session.customRequest('continue', { threadId: stop.threadId });
      } catch (failure) {
        this.log(`Could not resume past ${exceptionId ?? 'an exception'}: ${String(failure)}`);
        return 'keep';
      }
    }
    return result;
  }
}
