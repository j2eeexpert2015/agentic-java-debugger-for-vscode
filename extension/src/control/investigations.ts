// Mode and ownership of agent investigations: the TypeScript form of the Eclipse plugin's DebugInvestigationPolicy
// (ADR-005, ADR-008). An investigation owns the breakpoints it created and the program it launched; the user's
// breakpoints and sessions it only borrowed are never owned and never cleaned up.
//
// The four cleanup paths:
//  1. The agent finishes: finish_debug_investigation (operations.ts finishInvestigation).
//  2. The agent exits and its MCP connection closes: the MCP server finishes what it left open.
//  3. The agent hangs or is killed hard: this registry's idle lease (abandoned()), checked by operations.ts.
//  4. VS Code closes while an investigation is open: at the next start, agent breakpoints whose investigation no
//     longer exists are removed (breakpoints.ts removeLeftovers).
// NORMAL investigations get the full cleanup in paths 1-3; CONTROLLED ones keep their paused session and breakpoints.
// Pure: no VS Code imports. The "launch" is whatever the caller uses to identify a debug session.

import { randomUUID } from 'node:crypto';
import { BridgeError, encode } from '../bridge/protocol';

export type Mode = 'NORMAL' | 'CONTROLLED';

export interface OwnedBreakpoint {
  typeName: string;
  lineNumber: number;
}

export const MIN_LEASE_MILLIS = 5_000;
export const MAX_LEASE_MILLIS = 24 * 60 * 60 * 1000;

export class Investigation<L = unknown> {
  private readonly ownedBreakpoints = new Map<string, OwnedBreakpoint>();
  private associatedLaunch: L | null = null;
  private ownsLaunch = false;
  private name: string | null = null;
  private done = false;
  private lastActivity: number;
  private inFlight = 0;
  /** Launches this investigation owned before and that have ended (still checked at cleanup). */
  private readonly endedRuns: L[] = [];

  constructor(
    readonly id: string,
    readonly mode: Mode,
    readonly leaseMillis: number,
    private readonly clock: () => number,
  ) {
    this.lastActivity = clock();
  }

  enter(): void {
    this.inFlight++;
    this.lastActivity = this.clock();
  }

  exit(): void {
    this.inFlight = Math.max(0, this.inFlight - 1);
    this.lastActivity = this.clock();
  }

  touch(): void {
    this.lastActivity = this.clock();
  }

  idleMillis(): number {
    return this.clock() - this.lastActivity;
  }

  /** Idle longer than the lease, with no command of it still running. */
  abandoned(): boolean {
    return !this.done && this.inFlight === 0 && this.idleMillis() > this.leaseMillis;
  }

  get launchName(): string | null {
    return this.name;
  }

  ownedLaunch(): L | null {
    return this.ownsLaunch ? this.associatedLaunch : null;
  }

  associated(): L | null {
    return this.associatedLaunch;
  }

  runs(): L[] {
    return [...this.endedRuns];
  }

  verifySession(launch: L): void {
    this.ensureActive();
    if (this.associatedLaunch === null || launch !== this.associatedLaunch) {
      throw new BridgeError('Session is not associated with this investigation');
    }
  }

  verifyLaunchTarget(name: string): void {
    this.ensureActive();
    if (this.name !== null && this.name !== name) {
      throw new BridgeError('Investigation already targets another debug session');
    }
  }

  verifyNewLaunch(name: string): void {
    this.verifyLaunchTarget(name);
    if (this.associatedLaunch !== null) throw new BridgeError('Investigation is already bound to a debug session');
  }

  recordLaunch(name: string, launch: L, createdByAgent: boolean): void {
    this.verifyLaunchTarget(name);
    if (this.associatedLaunch !== null && this.associatedLaunch !== launch) {
      throw new BridgeError('Investigation already targets another debug session');
    }
    this.name = name;
    this.associatedLaunch = launch;
    this.ownsLaunch = this.ownsLaunch || createdByAgent;
  }

  /**
   * The investigation's own launch has ended: it no longer binds the investigation, so the next launch in the same
   * investigation is allowed (Eclipse OPEN-25). The ended launch stays owned and is still checked at cleanup.
   */
  releaseEndedLaunch(ended: boolean): boolean {
    this.ensureActive();
    if (!ended || !this.ownsLaunch || this.associatedLaunch === null) return false;
    this.endedRuns.push(this.associatedLaunch);
    this.associatedLaunch = null;
    this.name = null;
    this.ownsLaunch = false;
    return true;
  }

  /** restart_debug_session: the investigation's own launch was replaced by a new start of the same program. */
  replaceOwnedLaunch(name: string, old: L, replacement: L): void {
    this.ensureActive();
    if (!this.ownsLaunch || this.associatedLaunch !== old) {
      throw new BridgeError('Restart requires the investigation-owned launch');
    }
    this.endedRuns.push(old);
    this.name = name;
    this.associatedLaunch = replacement;
  }

  recordBreakpoint(typeName: string, lineNumber: number): void {
    this.ensureActive();
    this.ownedBreakpoints.set(`${typeName}:${lineNumber}`, { typeName, lineNumber });
  }

  forgetBreakpoint(typeName: string, lineNumber: number): void {
    this.ownedBreakpoints.delete(`${typeName}:${lineNumber}`);
  }

  breakpoints(): OwnedBreakpoint[] {
    return [...this.ownedBreakpoints.values()];
  }

  complete(): boolean {
    return this.done;
  }

  ensureActive(): void {
    if (this.done) throw new BridgeError(`Investigation already completed: ${this.id}`);
  }

  markComplete(): void {
    this.ensureActive();
    this.done = true;
  }
}

/** "Unknown investigationId" explained, so the agent can recover (Eclipse OPEN-23). */
export function unknownMessage(id: string): string {
  const wellFormed = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id);
  return `Unknown investigationId: ${id}. Refused; nothing was changed.`
    + (wellFormed ? '' : ' This is not a valid investigation ID (check for a copying mistake).')
    + ' Use exactly the investigationId that begin_debug_investigation returned.';
}

/** The sentence a NORMAL finish adds when its cleanup is verified (Eclipse OPEN-39); null when something was left. */
export function cleanupNote(ownBreakpointsLeft: number, ended: boolean, ownLaunch: boolean): string | null {
  if (ownBreakpointsLeft !== 0 || !ended) return null;
  return 'Verified: no own breakpoints left' + (ownLaunch ? ', own JVM ended' : '')
    + ', user sessions and breakpoints untouched. No list_breakpoints or list_debug_sessions call '
    + 'is needed to confirm it.';
}

export class InvestigationRegistry<L = unknown> {
  private readonly investigations = new Map<string, Investigation<L>>();
  /** Recently expired investigations and why, so a late call gets a clear answer (bounded). */
  private readonly expired = new Map<string, string>();

  constructor(
    private readonly defaultLeaseMillis: () => number,
    private readonly clock: () => number = Date.now,
    private readonly newId: () => string = randomUUID,
  ) {}

  begin(mode: string | null, leaseMillis?: number): Investigation<L> {
    const selected: Mode = !mode || mode.trim() === '' ? 'NORMAL' : (mode as Mode);
    if (selected !== 'NORMAL' && selected !== 'CONTROLLED') throw new BridgeError('mode must be NORMAL or CONTROLLED');
    const lease = leaseMillis ?? this.defaultLeaseMillis();
    if (lease < MIN_LEASE_MILLIS || lease > MAX_LEASE_MILLIS) {
      throw new BridgeError(`Lease must be ${MIN_LEASE_MILLIS / 1000}-${MAX_LEASE_MILLIS / 1000} seconds`);
    }
    const investigation = new Investigation<L>(this.newId(), selected, lease, this.clock);
    this.investigations.set(investigation.id, investigation);
    return investigation;
  }

  require(id: string): Investigation<L> {
    const result = this.investigations.get(id);
    if (!result) {
      const reason = this.expired.get(id);
      if (reason) throw new BridgeError(reason);
      throw new BridgeError(unknownMessage(id));
    }
    result.ensureActive();
    result.touch();
    return result;
  }

  /** Open investigations named by a command: their ID or launch name appears among its raw (encoded) arguments. */
  namedBy(rawParts: string[]): Investigation<L>[] {
    const result: Investigation<L>[] = [];
    if (rawParts.length < 2 || this.investigations.size === 0) return result;
    for (const investigation of this.investigations.values()) {
      const id = encode(investigation.id);
      const launch = investigation.launchName === null ? null : encode(investigation.launchName);
      for (let i = 1; i < rawParts.length; i++) {
        const part = rawParts[i].replace(/=/g, '');
        if (part === id || part === launch) {
          result.push(investigation);
          break;
        }
      }
    }
    return result;
  }

  /** The open investigation that started this launch, or null (Eclipse OPEN-40). */
  ownerOf(launch: L | null | undefined): Investigation<L> | null {
    if (launch === null || launch === undefined) return null;
    for (const investigation of this.investigations.values()) {
      if (!investigation.complete() && investigation.ownedLaunch() === launch) return investigation;
    }
    return null;
  }

  /** Any open investigation bound to this launch (owned or borrowed). */
  boundTo(launch: L): Investigation<L>[] {
    return [...this.investigations.values()].filter((i) => !i.complete() && i.associated() === launch);
  }

  active(): Investigation<L>[] {
    return [...this.investigations.values()].filter((i) => !i.complete());
  }

  abandoned(): Investigation<L>[] {
    return [...this.investigations.values()].filter((i) => i.abandoned());
  }

  isActive(id: string): boolean {
    const result = this.investigations.get(id);
    return result !== undefined && !result.complete();
  }

  /** Completes an investigation early (lease, Terminate); later calls with its ID get reason. */
  expire(id: string, reason: string): void {
    const result = this.investigations.get(id);
    this.investigations.delete(id);
    if (result && !result.complete()) result.markComplete();
    this.expired.set(id, reason);
    while (this.expired.size > 200) this.expired.delete(this.expired.keys().next().value as string);
  }

  finish(id: string): void {
    const result = this.require(id);
    result.markComplete();
    this.investigations.delete(id);
  }
}
