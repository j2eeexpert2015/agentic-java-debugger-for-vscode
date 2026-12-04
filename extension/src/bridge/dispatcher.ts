// Runs bridge commands with two lanes and per-command deadlines: the TypeScript form of the Eclipse plugin's
// BridgeDispatcher (ADR-006).
//  - READ lane: read-only commands run in parallel (up to 8), so a slow launch never blocks a status check.
//  - MUTATE lane: state-changing commands run one at a time, in arrival order.
//  - Every command has a deadline measured from arrival. When it passes, the caller gets BRIDGE_TIMEOUT with an
//    operation ID; the command keeps running and its result is available through GET_OPERATION.
//  - A command that cannot get its lane within the busy wait gets BRIDGE_BUSY, naming the running command.
//  - A watchdog frees the lane of a command running longer than 5 minutes (ABANDONED).
// Pure: no VS Code imports, unit-tested without VS Code.

import { deadlineMillis, lane as laneOf, type Lane } from './catalog';
import { commandName, error } from './protocol';

export interface DispatcherConfig {
  busyWaitMillis: number;
  readConcurrency: number;
  abandonMillis: number;
  deadlines: (name: string) => number;
}

export const DEFAULT_CONFIG: DispatcherConfig = {
  busyWaitMillis: 5_000,
  readConcurrency: 8,
  abandonMillis: 300_000,
  deadlines: deadlineMillis,
};

/** Writes one line to the log; never arguments or tokens. */
export type Log = (line: string) => void;

/** A counting lane with a fair (FIFO) queue and a bounded wait. */
class LaneGate {
  private active = 0;
  private readonly queue: Array<{ grant: () => void }> = [];

  constructor(private readonly capacity: number) {}

  acquire(waitMillis: number): Promise<boolean> {
    if (this.active < this.capacity && this.queue.length === 0) {
      this.active++;
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      const entry = {
        grant: () => {
          clearTimeout(timer);
          this.active++;
          resolve(true);
        },
      };
      const timer = setTimeout(() => {
        const index = this.queue.indexOf(entry);
        if (index >= 0) this.queue.splice(index, 1);
        resolve(false);
      }, waitMillis);
      this.queue.push(entry);
    });
  }

  release(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.queue.shift();
    if (next) next.grant();
  }

  get free(): number {
    return this.capacity - this.active;
  }
}

interface Operation {
  id: number;
  name: string;
  lane: Lane;
  created: number;
  started?: number;
  ended?: number;
  state: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'ABANDONED' | 'COMPLETED_AFTER_ABANDON';
  result?: string;
  released: boolean;
}

const RECENT_LIMIT = 200;

export class Dispatcher {
  private readonly read: LaneGate;
  private readonly mutate = new LaneGate(1);
  private nextId = 1;
  private readonly inFlight = new Map<number, Operation>();
  private readonly recent = new Map<number, Operation>();
  private readonly counters = new Map<string, number>();
  private readonly watchdog: NodeJS.Timeout;

  constructor(
    private readonly execute: (command: string) => Promise<string>,
    private readonly log: Log,
    private readonly config: DispatcherConfig = DEFAULT_CONFIG,
    private readonly now: () => number = Date.now,
  ) {
    this.read = new LaneGate(config.readConcurrency);
    this.watchdog = setInterval(() => this.inspect(), 1_000);
    this.watchdog.unref?.();
  }

  /** Executes one command line (without the AUTH prefix); always resolves to one JSON line, never rejects. */
  async dispatch(command: string): Promise<string> {
    const name = commandName(command);
    if (name === 'GET_OPERATION') return this.getOperation(command);
    if (name === 'GET_BRIDGE_DIAGNOSTICS') return this.diagnostics();

    const lane = laneOf(name);
    const gate = lane === 'READ' ? this.read : this.mutate;
    const op: Operation = { id: this.nextId++, name, lane, created: this.now(), state: 'QUEUED', released: false };
    if (!(await gate.acquire(this.config.busyWaitMillis))) {
      this.count('busy');
      this.log(`op=${op.id} cmd=${name} lane=${lane} BUSY`);
      return this.busy(op);
    }
    this.inFlight.set(op.id, op);
    const running = this.run(op, gate, command);

    const deadline = this.config.deadlines(name);
    const remaining = Math.max(1, deadline - (this.now() - op.created));
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), remaining);
    });
    const first = await Promise.race([running, late]);
    clearTimeout(timer);
    if (first !== null) return first;
    this.count('timeout');
    this.log(`TIMEOUT op=${op.id} cmd=${name} deadlineMs=${deadline} (still running; result via GET_OPERATION ${op.id})`);
    return error(
      `VS Code did not finish ${name} within ${deadline} ms. It is still running; check its result with `
        + 'get_bridge_operation before retrying.',
      'BRIDGE_TIMEOUT',
      { operationId: op.id, command: name, deadlineMs: deadline, stillRunning: true },
    );
  }

  private async run(op: Operation, gate: LaneGate, command: string): Promise<string> {
    op.started = this.now();
    op.state = 'RUNNING';
    let response: string;
    let outcome: string;
    try {
      response = await this.execute(command);
      if (!response) response = error('Command returned no response', 'BRIDGE_FAILURE');
      outcome = response.includes('"status":"error"') ? 'ERROR' : 'OK';
    } catch (failure) {
      response = error(`${(failure as Error)?.name ?? 'Error'}: ${(failure as Error)?.message ?? String(failure)}`,
        'COMMAND_FAILED');
      outcome = 'EXCEPTION';
    } finally {
      op.ended = this.now();
      if (!op.released) {
        op.released = true;
        gate.release();
      }
    }
    op.result = response;
    // The watchdog may have changed the state while the command ran.
    const abandoned = (op.state as Operation['state']) === 'ABANDONED';
    op.state = abandoned ? 'COMPLETED_AFTER_ABANDON' : 'COMPLETED';
    this.inFlight.delete(op.id);
    this.recent.set(op.id, op);
    while (this.recent.size > RECENT_LIMIT) this.recent.delete(this.recent.keys().next().value as number);
    this.count('completed');
    this.log(`op=${op.id} cmd=${op.name} lane=${op.lane} queueMs=${op.started - op.created} runMs=${op.ended - op.started} ${outcome}`);
    return response;
  }

  /** Frees the lane of a command that runs longer than the abandon time (for example behind a modal dialog). */
  private inspect(): void {
    try {
      for (const op of this.inFlight.values()) {
        if (op.state !== 'RUNNING' || op.released) continue;
        const age = this.now() - op.created;
        if (age >= this.config.abandonMillis) {
          op.state = 'ABANDONED';
          op.released = true;
          this.count('abandoned');
          this.log(`ABANDONED op=${op.id} cmd=${op.name} ageMs=${age} - lane released; the command is still running`);
          (op.lane === 'READ' ? this.read : this.mutate).release();
        }
      }
    } catch {
      // The watchdog must never stop.
    }
  }

  private busy(rejected: Operation): string {
    let holder: Operation | undefined;
    for (const op of this.inFlight.values()) {
      if (op.lane === rejected.lane && (!holder || op.id < holder.id)) holder = op;
    }
    const detail = holder
      ? `${holder.name} (operation ${holder.id}, running ${this.now() - holder.created} ms)`
      : 'another command';
    return error(`VS Code is still processing ${detail}. Retry shortly or check get_bridge_diagnostics.`, 'BRIDGE_BUSY', {
      command: rejected.name,
      runningOperationId: holder?.id,
      runningCommand: holder?.name,
    });
  }

  private getOperation(command: string): string {
    const id = Number(command.split(' ')[1] ?? '');
    if (!Number.isInteger(id)) return error('Usage: GET_OPERATION <operationId>', 'BAD_REQUEST');
    const op = this.inFlight.get(id) ?? this.recent.get(id);
    if (!op) return error(`Unknown or expired operation ${id}`, 'UNKNOWN_OPERATION');
    // The result is already a JSON line: embed it as an object, as Eclipse does.
    const result = op.result === undefined ? 'null' : op.result;
    return `{"status":"success","operation":{"operationId":${op.id},"command":${JSON.stringify(op.name)},`
      + `"lane":${JSON.stringify(op.lane)},"state":${JSON.stringify(op.state)},`
      + `"elapsedMs":${(op.ended ?? this.now()) - op.created},"result":${result}}}`;
  }

  /** Read-only snapshot for troubleshooting: commands in flight, their age, lane state and counters. */
  diagnostics(): string {
    const ops = [...this.inFlight.values()].map((op) => ({
      operationId: op.id, command: op.name, lane: op.lane, state: op.state, ageMs: this.now() - op.created,
    }));
    return JSON.stringify({
      status: 'success',
      bridge: {
        mode: 'concurrent',
        ide: 'VS Code',
        inFlight: ops,
        mutateLaneFree: this.mutate.free > 0,
        readPermitsAvailable: this.read.free,
        counters: Object.fromEntries([...this.counters.entries()].sort()),
      },
    });
  }

  private count(key: string): void {
    this.counters.set(key, (this.counters.get(key) ?? 0) + 1);
  }

  dispose(): void {
    clearInterval(this.watchdog);
  }
}
