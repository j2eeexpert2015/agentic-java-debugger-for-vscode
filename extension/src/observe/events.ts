// What the observer saw in VS Code's Java debugging, whoever caused it (the agent through our tools, DebugMCP, Copilot's
// Java tools, or the user pressing F5). One small, tool-neutral event shape: today the launch steps of Agent Activity
// read it; the recorder for other tool layers (plan section 1.1, mode B) will turn the same events into report events.
// Only reads; never throws to the caller. Pure: no VS Code imports, unit-tested without VS Code.

export type ObservedEvent =
  | { kind: 'sessionStarted'; at: number; session: string; name: string; ours: boolean; request: string }
  | { kind: 'process'; at: number; session: string; pid: number }
  | { kind: 'stopped'; at: number; session: string; reason: string; threadId: number }
  | { kind: 'continued'; at: number; session: string }
  | { kind: 'output'; at: number; session: string; category: string; text: string }
  | { kind: 'sessionEnded'; at: number; session: string }
  | { kind: 'breakpointsChanged'; at: number; added: number; removed: number; changed: number };

/** Keeps the latest events (bounded) and tells listeners about each one. */
export class EventLog {
  private readonly events: ObservedEvent[] = [];
  private readonly listeners = new Set<(event: ObservedEvent) => void>();

  constructor(private readonly limit = 2_000, private readonly log: (line: string) => void = () => undefined) {}

  add(event: ObservedEvent): void {
    this.events.push(event);
    if (this.events.length > this.limit) this.events.splice(0, this.events.length - this.limit);
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (failure) {
        this.log(`Observer listener failed (ignored): ${String(failure)}`);
      }
    }
  }

  /** Registers a listener; the returned function removes it. */
  listen(listener: (event: ObservedEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The events since a time (inclusive), oldest first. */
  since(at: number): ObservedEvent[] {
    return this.events.filter((e) => e.at >= at);
  }

  get size(): number {
    return this.events.length;
  }
}
