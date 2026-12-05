// Every Java debug session in this window and what its debugger reported: stops, continues, output, its end.
// The information comes from a debug adapter tracker, which sees each message between VS Code and Microsoft's Java
// debugger whoever started the session (the agent through our tools, DebugMCP, Copilot's Java tools, the user, another
// extension). This is the tool-neutral observer of plan section 1.1: it never steps, evaluates or changes anything, and
// it never throws (a failure here must never disturb debugging). What it sees also goes to the EventLog.
//
// Two hooks are used only for the agent's own sessions (mode A, control/):
//  - stopGate: decides whether an exception stop is one of the agent's exception breakpoints (else it is skipped);
//  - kill: ends a program that the debugger does not own (a JUnit run under Maven or Gradle).

import * as vscode from 'vscode';
import { EventLog } from './events';
import { SPRING_STARTED } from './launchSteps';
import { OutputWindow } from './outputWindow';

export const DEBUG_TYPE = 'java';
/** Marks the launch configurations the agent started, so their sessions can be recognised. */
export const MARKER = '__agenticDebuggerLaunch';

export interface Stop {
  threadId: number;
  /** DAP reason: breakpoint, exception, step, pause, entry, ... */
  reason: string;
  hitBreakpointIds: number[];
  at: number;
}

export interface WaitOutcome {
  stop?: Stop;
  terminated: boolean;
  /** The program printed that it is ready (Spring Boot's "Started ..." line) during this wait, with no stop. */
  ready?: string;
}

export type StopVerdict = 'keep' | 'skip';

export class JavaSession {
  terminated = false;
  readonly startedAt = Date.now();
  endedAt: number | undefined;
  /** Stops not yet reported by wait_for_stop, oldest first. */
  private readonly pending: Stop[] = [];
  private readonly waiters = new Set<() => void>();
  /** When the program printed that it is ready (Spring Boot's "Started ..." line), and that line. */
  private readyAt: number | undefined;
  private readyLine: string | undefined;
  private readyReported = false;
  private readonly suspendedThreads = new Set<number>();
  private allSuspended = false;
  readonly stdout = new OutputWindow();
  readonly stderr = new OutputWindow();
  readonly console = new OutputWindow();
  /** The debugged JVM's process ID, when the debugger reported it (used only as the last cleanup step). */
  pid: number | undefined;
  /** The debugger finished its configuration (breakpoints and exception settings are in place). */
  configured = false;
  /** The exception filters VS Code last sent (the user's own choice in the Breakpoints view). */
  userExceptionFilters: string[] = [];
  /** Decides about exception stops (the agent's exception breakpoints); unset: every stop is kept. */
  stopGate: ((stop: Stop) => Promise<StopVerdict>) | undefined;
  /** Ends a program the debugger does not own (a test run started by a build tool); unset: nothing extra. */
  kill: (() => Promise<void>) | undefined;
  /** Called when the debugger is configured, and when VS Code sent the user's exception filters again. */
  onExceptionSettings: (() => void) | undefined;
  /** setExceptionBreakpoints requests the agent's own code sent, not yet seen by the tracker. */
  private ownExceptionRequests = 0;

  constructor(readonly session: vscode.DebugSession, private readonly events?: EventLog) {}

  get name(): string {
    return this.session.name;
  }

  get id(): string {
    return this.session.id;
  }

  /** The marker value of a launch started by the agent, else undefined. */
  get marker(): string | undefined {
    const value = (this.session.configuration as Record<string, unknown>)[MARKER];
    return typeof value === 'string' ? value : undefined;
  }

  isSuspended(threadId?: number): boolean {
    if (this.terminated) return false;
    if (threadId === undefined) return this.allSuspended || this.suspendedThreads.size > 0;
    return this.allSuspended || this.suspendedThreads.has(threadId);
  }

  /** The agent's code is about to send setExceptionBreakpoints itself (not the user's choice). */
  markOwnExceptionRequest(): void {
    this.ownExceptionRequests++;
  }

  /** A message the debugger sent to VS Code. */
  fromDebugger(message: DapMessage): void {
    if (message.type === 'response') {
      if (message.command === 'configurationDone' && message.success !== false) {
        this.configured = true;
        this.onExceptionSettings?.();
      }
      return;
    }
    if (message.type !== 'event') return;
    const body = (message.body ?? {}) as Record<string, unknown>;
    switch (message.event) {
      case 'stopped': {
        const threadId = typeof body.threadId === 'number' ? body.threadId : -1;
        if (body.allThreadsStopped === true) this.allSuspended = true;
        if (threadId >= 0) this.suspendedThreads.add(threadId);
        const ids = Array.isArray(body.hitBreakpointIds) ? (body.hitBreakpointIds as number[]) : [];
        const stop: Stop = { threadId, reason: String(body.reason ?? 'unknown'), hitBreakpointIds: ids, at: Date.now() };
        this.events?.add({ kind: 'stopped', at: stop.at, session: this.id, reason: stop.reason, threadId });
        const gate = this.stopGate;
        if (stop.reason === 'exception' && gate) {
          gate(stop).then((verdict) => {
            if (verdict === 'keep') this.push(stop);
          }, () => this.push(stop));
        } else {
          this.push(stop);
        }
        break;
      }
      case 'continued':
        this.resumed(typeof body.threadId === 'number' ? body.threadId : undefined, body.allThreadsContinued !== false);
        this.events?.add({ kind: 'continued', at: Date.now(), session: this.id });
        break;
      case 'output': {
        const text = typeof body.output === 'string' ? body.output : '';
        const category = String(body.category ?? 'console');
        this.output(category, text);
        break;
      }
      case 'process':
        if (typeof body.systemProcessId === 'number') {
          this.pid = body.systemProcessId;
          this.events?.add({ kind: 'process', at: Date.now(), session: this.id, pid: this.pid });
        }
        break;
      case 'terminated':
      case 'exited':
        this.end();
        break;
      default:
        break;
    }
  }

  /** Program output: from the debugger, or from a build tool that runs the program (a JUnit run). */
  output(category: string, text: string): void {
    if (category === 'telemetry') return;
    if (category === 'stdout') this.stdout.append(text);
    else if (category === 'stderr') this.stderr.append(text);
    else this.console.append(text);
    this.events?.add({ kind: 'output', at: Date.now(), session: this.id, category, text });
    if (this.readyAt === undefined) {
      const started = SPRING_STARTED.exec(text);
      if (started) {
        this.readyAt = Date.now();
        this.readyLine = `Started ${started[1]} in ${started[2]} seconds`;
        this.wake();
      }
    }
  }

  private push(stop: Stop): void {
    if (this.terminated) return;
    this.pending.push(stop);
    this.wake();
  }

  /** A request VS Code sends to the debugger (also the agent's own requests). */
  toDebugger(message: DapMessage): void {
    if (message.type !== 'request') return;
    const args = (message.arguments ?? {}) as Record<string, unknown>;
    const threadId = typeof args.threadId === 'number' ? args.threadId : undefined;
    switch (message.command) {
      case 'continue':
      case 'reverseContinue':
        this.resumed(threadId, args.singleThread !== true);
        break;
      case 'next':
      case 'stepIn':
      case 'stepOut':
      case 'stepBack':
      case 'goto':
        this.resumed(threadId, false);
        break;
      case 'setExceptionBreakpoints':
        if (this.ownExceptionRequests > 0) {
          this.ownExceptionRequests--;
        } else {
          this.userExceptionFilters = Array.isArray(args.filters) ? (args.filters as unknown[]).map(String) : [];
          // VS Code sends the user's choice before configurationDone and again whenever the user changes it; after
          // the start, the agent's filters are added back on top.
          if (this.configured) setTimeout(() => this.onExceptionSettings?.(), 50);
        }
        break;
      default:
        break;
    }
  }

  private resumed(threadId: number | undefined, all: boolean): void {
    if (all || threadId === undefined) {
      this.allSuspended = false;
      this.suspendedThreads.clear();
      this.pending.length = 0;
      return;
    }
    this.suspendedThreads.delete(threadId);
    for (let i = this.pending.length - 1; i >= 0; i--) if (this.pending[i].threadId === threadId) this.pending.splice(i, 1);
  }

  end(): void {
    if (this.terminated) return;
    this.terminated = true;
    this.endedAt = Date.now();
    this.allSuspended = false;
    this.suspendedThreads.clear();
    this.events?.add({ kind: 'sessionEnded', at: this.endedAt, session: this.id });
    this.wake();
  }

  /**
   * The next stop not reported yet, waiting up to timeoutMillis for one. Each stop is reported once, including one
   * that happened just before the call. TERMINATED when the session ended without another stop. Ends early, once,
   * when the program prints that it is ready during the wait (ready is set).
   */
  async waitForStop(timeoutMillis: number): Promise<WaitOutcome> {
    const calledAt = Date.now();
    const deadline = calledAt + timeoutMillis;
    for (;;) {
      const stop = this.pending.shift();
      if (stop) return { stop, terminated: false };
      if (this.terminated) return { terminated: true };
      // The program became ready while this wait ran (once per program): nothing can stop it before the agent
      // sends its request, so the wait ends now instead of running out its time (VS Code try-out, 5 Dec: 25 s).
      // A ready line printed before the call does not count: the agent may already have sent its request.
      if (!this.readyReported && this.readyAt !== undefined && this.readyAt >= calledAt) {
        this.readyReported = true;
        return { terminated: false, ready: this.readyLine };
      }
      const left = deadline - Date.now();
      if (left <= 0) return { terminated: false };
      await new Promise<void>((resolve) => {
        const timer = setTimeout(done, left);
        const waiters = this.waiters;
        function done(): void {
          clearTimeout(timer);
          waiters.delete(done);
          resolve();
        }
        waiters.add(done);
      });
    }
  }

  private wake(): void {
    for (const waiter of [...this.waiters]) waiter();
  }
}

export interface DapMessage {
  type?: string;
  event?: string;
  command?: string;
  success?: boolean;
  body?: unknown;
  arguments?: unknown;
}

/** Keeps the sessions of the last hour; ended ones stay for a while so a late wait still gets TERMINATED. */
const KEEP_ENDED_MILLIS = 60 * 60 * 1000;

export class SessionRegistry implements vscode.DebugAdapterTrackerFactory, vscode.Disposable {
  private readonly sessions = new Map<string, JavaSession>();
  private readonly expected = new Map<string, (session: JavaSession) => void>();
  private readonly listeners: Array<(session: JavaSession) => void> = [];
  private readonly disposables: vscode.Disposable[] = [];

  constructor(private readonly log: (line: string) => void, readonly events: EventLog = new EventLog()) {
    this.disposables.push(
      vscode.debug.registerDebugAdapterTrackerFactory(DEBUG_TYPE, this),
      vscode.debug.onDidStartDebugSession((s) => this.safely(() => this.started(s))),
      vscode.debug.onDidTerminateDebugSession((s) => this.safely(() => this.sessions.get(s.id)?.end())),
      vscode.debug.onDidChangeBreakpoints((e) => this.safely(() => this.events.add({
        kind: 'breakpointsChanged', at: Date.now(), added: e.added.length, removed: e.removed.length, changed: e.changed.length,
      }))),
    );
  }

  createDebugAdapterTracker(session: vscode.DebugSession): vscode.DebugAdapterTracker {
    const record = this.ensure(session);
    return {
      onDidSendMessage: (m: DapMessage) => this.safely(() => record.fromDebugger(m)),
      onWillReceiveMessage: (m: DapMessage) => this.safely(() => record.toDebugger(m)),
      onExit: () => this.safely(() => record.end()),
      onError: () => undefined,
    };
  }

  private started(session: vscode.DebugSession): void {
    if (session.type !== DEBUG_TYPE) return;
    const record = this.ensure(session);
    const marker = record.marker;
    this.events.add({ kind: 'sessionStarted', at: Date.now(), session: session.id, name: session.name, ours: !!marker,
      request: String(session.configuration.request ?? '') });
    if (marker) {
      const resolve = this.expected.get(marker);
      this.expected.delete(marker);
      resolve?.(record);
    }
    for (const listener of this.listeners) this.safely(() => listener(record));
  }

  private ensure(session: vscode.DebugSession): JavaSession {
    let record = this.sessions.get(session.id);
    if (!record) {
      record = new JavaSession(session, this.events);
      this.sessions.set(session.id, record);
      this.prune();
    }
    return record;
  }

  private prune(): void {
    const now = Date.now();
    for (const [id, record] of this.sessions) {
      if (record.terminated && now - record.startedAt > KEEP_ENDED_MILLIS) this.sessions.delete(id);
    }
  }

  /** Resolves with the session of a launch that carries this marker, once it has started. */
  /**
   * The session started with this marker, or undefined after timeoutMillis. When late is given, a session that still
   * arrives after the timeout goes to late (VS Code may finish a slow start after the agent's call failed).
   */
  expect(marker: string, timeoutMillis: number, late?: (session: JavaSession) => void): Promise<JavaSession | undefined> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (late) this.expected.set(marker, late);
        else this.expected.delete(marker);
        resolve(undefined);
      }, timeoutMillis);
      this.expected.set(marker, (session) => {
        clearTimeout(timer);
        resolve(session);
      });
    });
  }

  cancelExpectation(marker: string): void {
    this.expected.delete(marker);
  }

  onStarted(listener: (session: JavaSession) => void): void {
    this.listeners.push(listener);
  }

  /** The running session with this name (the newest), else the newest ended one when allowed. */
  byName(name: string, includeEnded: boolean): JavaSession | undefined {
    let active: JavaSession | undefined;
    let ended: JavaSession | undefined;
    for (const record of this.sessions.values()) {
      if (record.name !== name) continue;
      if (!record.terminated) {
        if (!active || record.startedAt >= active.startedAt) active = record;
      } else if (!ended || record.startedAt >= ended.startedAt) {
        ended = record;
      }
    }
    return active ?? (includeEnded ? ended : undefined);
  }

  all(): JavaSession[] {
    return [...this.sessions.values()].sort((a, b) => a.startedAt - b.startedAt);
  }

  private safely(action: () => void): void {
    try {
      action();
    } catch (failure) {
      this.log(`Session tracking error (ignored): ${String(failure)}`);
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
