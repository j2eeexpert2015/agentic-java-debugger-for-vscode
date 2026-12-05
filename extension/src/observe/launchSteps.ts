// The steps of the agent's current program start, as VS Code reports them, so Agent Activity never shows a frozen
// "Starting for 38 s" (IntelliJ recorder's rule: show only what the IDE reports, with the page's own clock; never a
// made-up percentage). Rows: start requested, Java debugger resolving the launch, debug session started, process,
// application ready (Spring Boot's "Started ... in N seconds"), or what failed. A JUnit run adds the build tool's rows.
// Pure: no VS Code imports, unit-tested without VS Code.

import type { EventLog, ObservedEvent } from './events';

export type RowState = 'running' | 'done' | 'failed' | 'info';

export interface LaunchRow {
  label: string;
  state: RowState;
  /** Epoch milliseconds the row began. */
  at: number;
  /** Epoch milliseconds the row ended (running rows have none). */
  until?: number;
  note?: string;
}

export interface LaunchView {
  name: string;
  rows: LaunchRow[];
  /** True once the program is ready, the start failed, or the session ended. */
  finished: boolean;
}

/** Spring Boot's line when the application is ready: "Started OrdersApplication in 4.217 seconds (process running for 5.1)". */
export const SPRING_STARTED = /Started (\S+) in ([\d.]+) seconds/;
/** The embedded web server's port, as Spring Boot prints it. */
const WEB_PORT = /(?:Tomcat|Jetty|Undertow|Netty) started on port[s]?\s*\(?(\d+)/i;

/** How long a finished start stays in view. */
export const KEEP_FINISHED_MILLIS = 60_000;

export class LaunchSteps {
  private view: LaunchView | undefined;
  private session: string | undefined;
  private finishedAt: number | undefined;
  private readonly unlisten: () => void;

  constructor(events: EventLog, private readonly changed: () => void, private readonly clock: () => number = Date.now) {
    this.unlisten = events.listen((e) => this.seen(e));
  }

  /** The rows to show now; undefined when nothing is starting and nothing finished recently. */
  current(): LaunchView | undefined {
    if (!this.view) return undefined;
    if (this.finishedAt !== undefined && this.clock() - this.finishedAt > KEEP_FINISHED_MILLIS) return undefined;
    return this.view;
  }

  /** The agent asked to start a program (our tools); the Java debugger now resolves the launch. */
  begin(name: string, what: string, resolving = 'VS Code\'s Java debugger is resolving the main class and the launch '
    + 'configuration (it reports no further progress)'): void {
    const now = this.clock();
    this.session = undefined;
    this.finishedAt = undefined;
    this.view = { name, finished: false, rows: [
      { label: `Start requested: ${what}`, state: 'done', at: now, until: now },
      { label: resolving, state: 'running', at: now },
    ] };
    this.changed();
  }

  /** A step of a build tool (a JUnit run under Maven or Gradle): closes the running row and opens this one. */
  step(label: string, state: RowState = 'running', note?: string): void {
    if (!this.view) return;
    this.closeRunning('done');
    this.view.rows.push({ label, state, at: this.clock(), until: state === 'running' ? undefined : this.clock(), note });
    this.changed();
  }

  /** The debug session of the start is there. */
  started(sessionId: string, description = 'Debug session started'): void {
    if (!this.view) return;
    this.session = sessionId;
    this.closeRunning('done');
    const now = this.clock();
    this.view.rows.push({ label: description, state: 'done', at: now, until: now });
    this.view.rows.push({ label: 'Program starting', state: 'running', at: now });
    this.changed();
  }

  /** The start failed or timed out: what VS Code said. */
  failed(message: string): void {
    if (!this.view) return;
    this.closeRunning('failed', message);
    this.finish();
  }

  /** The start call returned (the program runs): Spring Boot may still print its "Started" line later. */
  returned(): void {
    if (!this.view || this.view.finished) return;
    const last = this.view.rows[this.view.rows.length - 1];
    if (last && last.state === 'running' && last.label === 'Program starting') {
      last.label = 'Program running (until it pauses at a breakpoint, prints that it is ready, or ends)';
    }
    this.changed();
  }

  private seen(event: ObservedEvent): void {
    if (!this.view || this.view.finished || event.kind === 'breakpointsChanged') return;
    if (this.session === undefined || event.session !== this.session) return;
    const now = this.clock();
    switch (event.kind) {
      case 'process':
        this.view.rows.splice(this.view.rows.length - 1, 0,
          { label: `Process ${event.pid} running in the debugger`, state: 'done', at: now, until: now });
        this.changed();
        break;
      case 'output': {
        const port = WEB_PORT.exec(event.text);
        if (port) {
          this.view.rows.splice(this.view.rows.length - 1, 0,
            { label: `Web server listening on port ${port[1]}`, state: 'done', at: now, until: now });
          this.changed();
        }
        const started = SPRING_STARTED.exec(event.text);
        if (started) {
          this.closeRunning('done');
          this.view.rows.push({ label: `Application ready: started ${started[1]} in ${started[2]} s (Spring Boot)`,
            state: 'done', at: now, until: now });
          this.finish();
        }
        break;
      }
      case 'stopped':
        this.closeRunning('done');
        this.view.rows.push({ label: `Paused (${event.reason})`, state: 'info', at: now, until: now });
        this.finish();
        break;
      case 'sessionEnded':
        this.closeRunning('failed', 'the program ended');
        this.finish();
        break;
      default:
        break;
    }
  }

  private closeRunning(state: RowState, note?: string): void {
    if (!this.view) return;
    const now = this.clock();
    for (const row of this.view.rows) {
      if (row.state !== 'running') continue;
      row.state = state;
      row.until = now;
      if (note) row.note = note;
    }
  }

  private finish(): void {
    if (!this.view) return;
    this.view.finished = true;
    this.finishedAt = this.clock();
    this.changed();
  }

  dispose(): void {
    this.unlisten();
  }
}
