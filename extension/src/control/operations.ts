// The bridge commands, carried out with VS Code's debug API and standard Debug Adapter Protocol requests to
// Microsoft's Java debugger. The replies have the same fields as the Eclipse plugin's (EclipseAgentOperations),
// because the MCP server's report reads them. Ownership rules as in Eclipse: the agent changes only what its
// investigation created, never the user's breakpoints or sessions.

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import * as vscode from 'vscode';
import {
  BridgeError, clip, error, integer, ok, optional, parts, required,
} from '../bridge/protocol';
import {
  declaresMain, isValidTypeName, launchNameFor, parseFrameName, qualified, splitType, stopReason,
} from '../java/javaNames';
import { findTypeFile, listMainTypes, listTestMethods, packageOfFile, projectOf } from '../java/javaWorkspace';
import type { LaunchSteps } from '../observe/launchSteps';
import { DEBUG_TYPE, JavaSession, MARKER, SessionRegistry, type Stop } from '../observe/sessions';
import { BreakpointService } from './breakpoints';
import { ExceptionBreakpoints } from './exceptions';
import { cleanupNote, Investigation, InvestigationRegistry } from './investigations';
import { JUnitRuns } from './junit';
import { savedConfiguration, savedConfigurations } from './launchConfigs';

type Inv = Investigation<JavaSession>;

interface DapThread { id: number; name: string }
interface DapSource { path?: string; name?: string }
interface DapFrame { id: number; name: string; line: number; source?: DapSource }
interface DapVariable { name: string; value: string; type?: string; variablesReference: number }

export interface FrameInfo {
  index: number;
  className: string | null;
  methodName: string;
  lineNumber: number;
  file?: string;
}

/** Eclipse's placeholder for "no method returned yet"; tells the agent nothing. */
const NO_RETURN_VALUE = 'no method return value';
const STACK_LIMIT = 60;
/**
 * How long a start may take before it fails. Longer than the bridge's 120 s: the agent then gets BRIDGE_TIMEOUT and
 * reads the result with get_bridge_operation. After a restart of Windows the Java debugger took almost 3 minutes to
 * resolve the main class (try-out 5 Dec); with 115 s the start failed while the program came up anyway. Below the
 * dispatcher's 300 s abandon time, so the operation still ends with its own result.
 */
const START_TIMEOUT_MS = 280_000;
const END_WAIT_MS = 5_000;

export interface OperationsSettings {
  leaseMillis(): number;
}

/** The parts the operations work with (mode A: our tools drive VS Code's Java debugger). */
export interface OperationsParts {
  sessions: SessionRegistry;
  breakpoints: BreakpointService;
  exceptions: ExceptionBreakpoints;
  junit: JUnitRuns;
  steps: LaunchSteps;
}

/** Step filters asked for per launch; VS Code's Java debugger takes them at the start of a launch. */
interface StepFilters {
  enabled: boolean;
  patterns: string[];
}

export class Operations implements vscode.Disposable {
  readonly investigations: InvestigationRegistry<JavaSession>;
  private readonly leaseChecker: NodeJS.Timeout;
  private readonly handlers: Record<string, (p: string[]) => Promise<string>>;
  /** Serialises finish, expiry and Terminate, so one cleanup never interleaves with another. */
  private lifecycle: Promise<unknown> = Promise.resolve();

  private readonly sessions: SessionRegistry;
  private readonly breakpoints: BreakpointService;
  private readonly exceptions: ExceptionBreakpoints;
  private readonly junit: JUnitRuns;
  private readonly steps: LaunchSteps;
  private readonly stepFilters = new Map<string, StepFilters>();

  constructor(
    parts: OperationsParts,
    settings: OperationsSettings,
    private readonly log: (line: string) => void,
    private readonly extensionVersion: string,
  ) {
    this.sessions = parts.sessions;
    this.breakpoints = parts.breakpoints;
    this.exceptions = parts.exceptions;
    this.junit = parts.junit;
    this.steps = parts.steps;
    this.investigations = new InvestigationRegistry<JavaSession>(() => settings.leaseMillis());
    this.leaseChecker = setInterval(() => void this.expireAbandoned(), 15_000);
    this.handlers = {
      GET_CAPABILITIES: async () => this.capabilities(),
      BEGIN_INVESTIGATION: (p) => this.begin(p),
      FINISH_INVESTIGATION: (p) => this.serialised(() => this.finish(p)),
      LIST_BREAKPOINTS: async () => this.listBreakpoints(),
      SET_BREAKPOINT: (p) => this.setBreakpoint(p),
      SET_CONDITIONAL_BREAKPOINT: (p) => this.setConditional(p, false),
      SET_TRACEPOINT: (p) => this.setConditional(p, true),
      REMOVE_BREAKPOINT: (p) => this.removeBreakpoint(p),
      SET_EXCEPTION_BREAKPOINT: (p) => this.setExceptionBreakpoint(p),
      LIST_EXCEPTION_BREAKPOINTS: async () => ok({ breakpoints: this.exceptions.list() }),
      REMOVE_EXCEPTION_BREAKPOINT: async (p) => ok({ removed: await this.exceptions.remove(required(p, 1)) }),
      LIST_JUNIT_TESTS: () => this.listJUnitTests(),
      START_JUNIT_TEST: (p) => this.startJUnitTest(p),
      GET_JUNIT_RESULTS: (p) => this.junitResults(p),
      LIST_RUN_CONFIGURATIONS: async () => this.listRunConfigurations(),
      START_DEBUG: (p) => this.startDebug(p),
      RESTART_DEBUG: (p) => this.restartDebug(p),
      SET_STEP_FILTERS: async (p) => this.setStepFilters(p),
      LIST_DEBUG_SESSIONS: async () => this.listSessions(),
      LIST_JAVA_APPLICATIONS: () => this.listApplications(),
      START_JAVA_APPLICATION: (p) => this.startJavaApplication(p),
      GET_DEBUG_STATE: async (p) => this.debugState(p),
      GET_THREADS: (p) => this.getThreads(p),
      GET_STACK: (p) => this.getStack(p),
      GET_VARIABLES: (p) => this.getVariables(p),
      EXPAND_VARIABLE: (p) => this.expandVariable(p),
      EVALUATE_EXPRESSION: (p) => this.evaluate(p),
      CONTROL_DEBUG: (p) => this.control(p),
      WAIT_FOR_STOP: (p) => this.waitForStop(p),
      GET_PROCESS_OUTPUT: async (p) => this.processOutput(p),
      SHOW_DEBUG_LOCATION: (p) => this.showLocation(p),
    };
  }

  /** The commands this window supports (GET_CAPABILITIES); the dispatcher answers the last two itself. */
  supported(): string[] {
    return [...Object.keys(this.handlers), 'GET_OPERATION', 'GET_BRIDGE_DIAGNOSTICS'].sort();
  }

  /** One command (without AUTH); always one JSON line. Errors become {"status":"error"} replies, as in Eclipse. */
  async execute(command: string): Promise<string> {
    const p = parts(command);
    const handler = this.handlers[p[0]];
    if (!handler) return error('Unknown command');
    // A command naming an investigation (its ID or its launch) keeps it alive while it runs (lease, path 3).
    const named = this.investigations.namedBy(p);
    named.forEach((i) => i.enter());
    try {
      return await handler(p);
    } catch (failure) {
      if (failure instanceof BridgeError) return error(failure.message, failure.code);
      const e = failure as Error;
      return error(`${e?.name ?? 'Error'}: ${e?.message ?? String(failure)}`);
    } finally {
      named.forEach((i) => i.exit());
    }
  }

  private serialised<T>(action: () => Promise<T>): Promise<T> {
    const next = this.lifecycle.then(action, action);
    this.lifecycle = next.catch(() => undefined);
    return next;
  }

  // ---- capabilities and investigations ------------------------------------------------------------------------

  private capabilities(): string {
    return ok({
      ide: 'VS Code',
      ideVersion: vscode.version,
      extensionVersion: this.extensionVersion,
      liveFormat: 'model',
      commands: this.supported(),
    });
  }

  private async begin(p: string[]): Promise<string> {
    const mode = p.length > 1 && p[1] !== '' ? required(p, 1) : 'NORMAL';
    const lease = p.length > 2 && p[2].trim() !== '' ? integer(p, 2) * 1000 : undefined;
    const investigation = this.investigations.begin(mode, lease);
    return ok({ investigationId: investigation.id, mode: investigation.mode, leaseSeconds: investigation.leaseMillis / 1000 });
  }

  /** Cleanup path 1: finish_debug_investigation, only what belongs to this investigation. */
  private async finish(p: string[]): Promise<string> {
    const id = required(p, 1);
    const investigation = this.investigations.require(id);
    const action = investigation.mode === 'NORMAL' ? 'CLEANUP' : 'KEEP_SUSPENDED';
    const bound = investigation.associated();
    if (investigation.mode === 'CONTROLLED' && bound && !bound.terminated && !bound.isSuspended()) {
      throw new BridgeError('CONTROLLED investigation is not suspended; pause the owned session before finishing');
    }
    let fields: Record<string, unknown> = {};
    let ended = true;
    if (investigation.mode === 'NORMAL') {
      const result = await this.cleanUp(investigation);
      fields = result.fields;
      ended = result.ended;
    }
    this.investigations.finish(id);
    return ok({
      investigationId: id,
      mode: investigation.mode,
      action,
      launchName: investigation.launchName,
      ownedSession: investigation.ownedLaunch() !== null,
      ...fields,
      completed: ended,
      warning: ended ? undefined : 'The owned JVM is still running after the debugger was told to stop and the '
        + 'process was killed. Check the VS Code window for an open dialog.',
    });
  }

  /**
   * NORMAL cleanup shared by paths 1 (finish), 3 (lease) and Terminate: own breakpoints first, so nothing can
   * suspend the JVM while it ends, then the own JVM, verified ended. The user's breakpoints and sessions stay.
   */
  private async cleanUp(investigation: Inv): Promise<{ fields: Record<string, unknown>; ended: boolean }> {
    let removed = 0;
    for (const bp of investigation.breakpoints()) {
      try {
        if (await this.breakpoints.removeInvestigation(bp.typeName, bp.lineNumber, investigation.id)) removed++;
      } catch (failure) {
        this.log(`Cleanup: could not remove ${bp.typeName}:${bp.lineNumber}: ${String(failure)}`);
      }
    }
    const left = this.breakpoints.countInvestigation(investigation.id);
    const exceptionsRemoved = await this.exceptions.removeInvestigation(investigation.id);
    const testRunsEnded = await this.junit.stopInvestigation(investigation.id);
    for (const run of investigation.runs()) if (!run.terminated) await this.terminate(run, []);
    const owned = investigation.ownedLaunch();
    const counts = { breakpointsRemoved: removed, ownBreakpointsLeft: left,
      exceptionBreakpointsRemoved: exceptionsRemoved || undefined, testRunsEnded: testRunsEnded || undefined };
    if (owned) {
      const steps: string[] = [];
      const ended = await this.terminate(owned, steps);
      return {
        fields: { ...counts, processesEnded: ended, terminationSteps: steps,
          cleanup: cleanupNote(left, ended, true) ?? undefined },
        ended,
      };
    }
    return { fields: { ...counts, cleanup: cleanupNote(left, true, false) ?? undefined }, ended: true };
  }

  /** Ends a session and checks it really ended: stop the debugger, then kill the JVM by its process ID if known. */
  private async terminate(session: JavaSession, steps: string[]): Promise<boolean> {
    if (session.terminated) {
      steps.push('already-ended');
      return true;
    }
    try {
      await vscode.debug.stopDebugging(session.session);
      steps.push('launch-terminate');
    } catch (failure) {
      steps.push(`launch-terminate-failed: ${String(failure)}`);
    }
    if (session.kill) {
      // A test run under Maven or Gradle: the debugger only attached, so the build tool and its JVM are ended.
      try {
        await session.kill();
        steps.push('build-tool-ended');
      } catch (failure) {
        steps.push(`build-tool-end-failed: ${String(failure)}`);
      }
    }
    if (await this.ended(session, END_WAIT_MS)) return true;
    if (session.pid !== undefined) {
      try {
        process.kill(session.pid, 'SIGKILL');
        steps.push(`os-kill pid ${session.pid}`);
      } catch (failure) {
        steps.push(`os-kill-failed pid ${session.pid}: ${String(failure)}`);
      }
      if (await this.ended(session, END_WAIT_MS)) return true;
    }
    steps.push('still-running');
    return false;
  }

  private async ended(session: JavaSession, millis: number): Promise<boolean> {
    const deadline = Date.now() + millis;
    while (Date.now() < deadline) {
      if (session.terminated) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return session.terminated;
  }

  /** Cleanup path 3: investigations whose agent stopped calling for longer than the lease. */
  private async expireAbandoned(): Promise<void> {
    for (const investigation of this.investigations.abandoned()) {
      await this.serialised(async () => {
        if (!investigation.abandoned()) return;
        const idle = Math.round(investigation.idleMillis() / 1000);
        let reason: string;
        if (investigation.mode === 'NORMAL') {
          const result = await this.cleanUp(investigation);
          reason = `Investigation ${investigation.id} expired after ${idle} s without calls (agent gone?); its own `
            + `breakpoints were removed and its JVM ${result.ended ? 'ended' : 'could NOT be ended'} automatically`;
        } else {
          reason = `Investigation ${investigation.id} expired after ${idle} s without calls; CONTROLLED, so its `
            + 'session and breakpoints were kept for inspection';
        }
        this.investigations.expire(investigation.id, reason);
        this.log(reason);
      }).catch((failure) => this.log(`Could not expire investigation ${investigation.id}: ${String(failure)}`));
    }
  }

  /**
   * "Terminate" in Agent Activity: every open investigation is cleaned up at once, whatever its mode; a session the
   * agent only borrowed is never ended. A later call of the agent gets "stopped by the user". One line per investigation.
   */
  stopAll(): Promise<string[]> {
    return this.serialised(async () => {
      const said: string[] = [];
      for (const investigation of this.investigations.active()) {
        try {
          const result = await this.cleanUp(investigation);
          const line = 'Stopped by the user in VS Code (Agent Activity > Terminate): the agent\'s own breakpoints were '
            + 'removed' + (investigation.ownedLaunch() === null ? ''
            : ` and its JVM ${result.ended ? 'was ended' : 'could NOT be ended'}`)
            + '. Do not continue this investigation; ask the user what to do next.';
          this.investigations.expire(investigation.id, `Investigation ${investigation.id}: ${line}`);
          said.push(line);
        } catch (failure) {
          said.push(`Could not clean up investigation ${investigation.id}: ${String(failure)}`);
        }
      }
      if (said.length === 0) said.push('No open investigation; nothing to clean up.');
      return said;
    });
  }

  private optionalInvestigation(p: string[], index: number): Inv | null {
    const id = optional(p, index);
    return id === null ? null : this.investigations.require(id);
  }

  // ---- breakpoints -------------------------------------------------------------------------------------------

  private listBreakpoints(): string {
    return ok({
      breakpoints: this.breakpoints.list().map((b) => ({
        typeName: b.typeName, lineNumber: b.lineNumber, projectName: b.projectName, enabled: b.enabled,
        owner: b.owner, condition: b.condition, tracepoint: b.tracepoint, createdAt: b.createdAt,
      })),
    });
  }

  private async setBreakpoint(p: string[]): Promise<string> {
    const typeName = required(p, 1);
    const line = integer(p, 2);
    const investigation = this.optionalInvestigation(p, 3);
    this.validType(typeName);
    const bp = await this.breakpoints.set(typeName, line, investigation?.id ?? null);
    if (investigation && bp.created) investigation.recordBreakpoint(bp.typeName, bp.lineNumber);
    // projectLocation: where the report goes when the investigation never launches anything (a failed start).
    return ok({ typeName: bp.typeName, lineNumber: bp.lineNumber, projectName: bp.projectName, created: bp.created,
      owner: bp.owner, projectLocation: projectOf(bp.file).folder });
  }

  private async setConditional(p: string[], tracepoint: boolean): Promise<string> {
    const typeName = required(p, 1);
    const line = integer(p, 2);
    const expression = required(p, 3);
    const investigation = this.optionalInvestigation(p, 4);
    this.validType(typeName);
    if (tracepoint && expression.length > 200) throw new BridgeError('Trace expression must be at most 200 characters');
    const options = tracepoint
      ? { logMessage: `[tracepoint ${splitType(typeName).simple}:${line}] ${expression} = {${expression}}` }
      : { condition: expression };
    const bp = await this.breakpoints.set(typeName, line, investigation?.id ?? null, options);
    if (!bp.created) {
      throw new BridgeError(`Breakpoint already exists at this location (${bp.owner}); existing breakpoints are never modified`);
    }
    if (investigation) investigation.recordBreakpoint(bp.typeName, bp.lineNumber);
    return ok({ typeName, lineNumber: line, expression, tracepoint, created: true, owner: 'agent' });
  }

  private async removeBreakpoint(p: string[]): Promise<string> {
    const typeName = required(p, 1);
    const line = integer(p, 2);
    return ok({ removed: await this.breakpoints.removeAgent(typeName, line) });
  }

  private validType(typeName: string): void {
    if (!isValidTypeName(typeName)) throw new BridgeError(`Invalid Java type name: ${typeName}`);
  }

  // ---- sessions and launching ------------------------------------------------------------------------------------

  private listSessions(): string {
    return ok({
      sessions: this.sessions.all().map((s) => ({
        launchName: s.name, targetName: s.name, terminated: s.terminated, disconnected: false, suspended: s.isSuspended(),
      })),
    });
  }

  private async listApplications(): Promise<string> {
    const mains = await listMainTypes();
    return ok({ applications: mains.map((m) => ({ project: m.project, mainType: m.mainType })) });
  }

  /**
   * Starts a main class in VS Code's Java debugger with an inline launch configuration (launch.json is never
   * written), or reuses the running session of the same program. Returns launchName for the other tools and
   * projectLocation, where the debugging session report is written. The configuration names the module's Java project
   * (projectName), so the Java debugger does not search every project of the workspace for the main class.
   */
  private async startJavaApplication(p: string[]): Promise<string> {
    const projectName = required(p, 1);
    const mainType = required(p, 2);
    const investigation = this.optionalInvestigation(p, 3);
    this.validType(mainType);
    const uri = await findTypeFile(mainType);
    let source: string;
    try {
      source = readFileSync(uri.fsPath, 'utf8');
    } catch {
      throw new BridgeError(`Main type not readable: ${mainType}`);
    }
    if (!declaresMain(source)) throw new BridgeError(`Type has no Java main method: ${mainType}`);
    const project = projectOf(uri.fsPath);
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    if (projectName !== project.name && projectName !== folder?.name && projectName !== project.javaProjectName) {
      throw new BridgeError(`Main type ${mainType} is in project ${project.name}, not ${projectName}; `
        + 'use the project that list_java_applications names');
    }
    const name = launchNameFor(project.name, mainType);

    // An own launch of this investigation that has ended no longer binds it (a new attempt is allowed).
    const bound = investigation?.associated();
    if (investigation && bound && bound.terminated) investigation.releaseEndedLaunch(true);

    const existing = this.sessions.byName(name, false);
    if (existing) {
      investigation?.verifyLaunchTarget(name);
      investigation?.recordLaunch(name, existing, false);
      return ok({ launchName: name, createdConfiguration: false, reusedSession: true, projectLocation: project.folder });
    }
    investigation?.verifyNewLaunch(name);
    const configuration: vscode.DebugConfiguration = {
      type: DEBUG_TYPE,
      name,
      request: 'launch',
      mainClass: mainType,
      ...(project.javaProjectName ? { projectName: project.javaProjectName } : {}),
      cwd: project.folder,
      // The program's output comes back through the debugger, so get_process_output can read it.
      console: 'internalConsole',
    };
    const session = await this.launchOwn(folder, configuration, splitType(mainType).simple);
    investigation?.recordLaunch(name, session, true);
    if (investigation) this.exceptions.attach(session);
    return ok({ launchName: name, createdConfiguration: false, reusedSession: false, projectLocation: project.folder });
  }

  /**
   * Starts a launch configuration (with the agent's marker and the step filters asked for this launch) and waits for
   * its session. The launch steps show what VS Code reports meanwhile. Refuses with VS Code's reason.
   */
  private async launchOwn(folder: vscode.WorkspaceFolder | undefined, base: vscode.DebugConfiguration,
    what: string): Promise<JavaSession> {
    const marker = randomUUID();
    const configuration: vscode.DebugConfiguration = { ...base, [MARKER]: marker };
    const filters = this.stepFilters.get(String(base.name));
    if (filters?.enabled && filters.patterns.length > 0) {
      configuration.stepFilters = { ...(base.stepFilters ?? {}), skipClasses: filters.patterns };
    }
    // A session that still arrives after the start failed belongs to no investigation: it is stopped again, so the
    // agent's failed start leaves nothing running (try-out 5 Dec: it kept running, and Resume was refused).
    const started = this.sessions.expect(marker, START_TIMEOUT_MS, (late) => {
      this.log(`${what}: its debug session arrived after the start had failed; stopping it again`);
      void vscode.debug.stopDebugging(late.session).then(undefined, () => undefined);
    });
    this.steps.begin(String(base.name), what);
    let accepted: boolean;
    try {
      accepted = await vscode.debug.startDebugging(folder, configuration);
    } catch (failure) {
      this.sessions.cancelExpectation(marker);
      this.steps.failed(String(failure));
      throw new BridgeError(`VS Code could not start ${what}: ${String(failure)}`);
    }
    if (!accepted) {
      this.sessions.cancelExpectation(marker);
      this.steps.failed('VS Code did not start it');
      throw new BridgeError(`VS Code did not start ${what}. The Java project may not be loaded yet or may have `
        + 'compile errors: check the Problems view and the Java status in the status bar, then try again.');
    }
    const session = await started;
    if (!session) {
      this.steps.failed(`no debug session within ${START_TIMEOUT_MS / 1000} s`);
      throw new BridgeError(`The debug session of ${what} did not start within ${START_TIMEOUT_MS / 1000} s. If VS Code `
        + 'still starts it, the Agentic Debugger stops it again. Check the Java status in the status bar (the Java '
        + 'project may still be loading), then call start_java_application again.');
    }
    this.steps.started(session.id);
    this.steps.returned();
    return session;
  }

  /** The Java configurations saved in launch.json (read only). */
  private listRunConfigurations(): string {
    return ok({
      configurations: savedConfigurations().map((c) => ({
        name: c.name, type: c.type, request: c.request, folder: c.folder?.name ?? null,
      })),
    });
  }

  /** start_debug_session: a saved launch.json configuration, started (or its running session reused). */
  private async startDebug(p: string[]): Promise<string> {
    const name = required(p, 1);
    const investigation = this.optionalInvestigation(p, 2);
    const saved = savedConfiguration(name);
    if (saved.request !== 'launch') {
      throw new BridgeError(`${name} is an "${saved.request}" configuration; only "launch" configurations can be started`);
    }
    const location = saved.folder?.uri.fsPath ?? null;
    investigation?.verifyLaunchTarget(name);
    const existing = this.sessions.byName(name, false);
    if (existing) {
      investigation?.recordLaunch(name, existing, false);
      return ok({ reused: true, launchName: name, projectLocation: location });
    }
    investigation?.verifyNewLaunch(name);
    const session = await this.launchOwn(saved.folder, saved.configuration, name);
    investigation?.recordLaunch(name, session, true);
    if (investigation) this.exceptions.attach(session);
    return ok({ reused: false, launchName: name, projectLocation: location });
  }

  /** restart_debug_session: only the investigation's own launch; the same configuration started again. */
  private async restartDebug(p: string[]): Promise<string> {
    const name = required(p, 1);
    const investigation = this.investigations.require(required(p, 2));
    const old = this.launch(name);
    if (investigation.ownedLaunch() !== old) throw new BridgeError('Restart requires the investigation-owned launch');
    if (old.kill || this.junit.get(name)) {
      throw new BridgeError('A JUnit run cannot be restarted; start the test again with start_junit_test');
    }
    const base = { ...old.session.configuration } as vscode.DebugConfiguration;
    delete (base as Record<string, unknown>)[MARKER];
    const folder = old.session.workspaceFolder;
    await this.terminate(old, []);
    const replacement = await this.launchOwn(folder, base, name);
    investigation.replaceOwnedLaunch(name, old, replacement);
    this.exceptions.attach(replacement);
    return ok({ launchName: name, restarted: true, projectLocation: typeof base.cwd === 'string' ? base.cwd : null });
  }

  /**
   * configure_step_filters. VS Code's Java debugger takes step filters with the launch (the configuration's
   * stepFilters.skipClasses), not while it runs: they are kept for this launch name and apply from its next start or
   * restart (restart_debug_session). The user's settings are never changed.
   */
  private setStepFilters(p: string[]): string {
    const name = required(p, 1);
    const enabled = required(p, 2).toLowerCase() === 'true';
    const raw = optional(p, 3) ?? '';
    const patterns = raw.trim() === '' ? [] : raw.split(',').map((x) => x.trim()).filter((x) => x !== '');
    if (patterns.length > 30) throw new BridgeError('Too many step filters');
    for (const pattern of patterns) {
      if (!/^[A-Za-z0-9_.$*]+$/.test(pattern)) throw new BridgeError(`Invalid Java step-filter pattern: ${pattern}`);
    }
    this.stepFilters.set(name, { enabled, patterns });
    const running = this.sessions.byName(name, false) !== undefined;
    return ok({ enabled, filters: patterns.join(','), appliesFrom: running
      ? 'the next start of this launch (call restart_debug_session to use them now)' : 'the next start of this launch' });
  }

  // ---- exception breakpoints and JUnit ----------------------------------------------------------------------------

  private async setExceptionBreakpoint(p: string[]): Promise<string> {
    const typeName = required(p, 1);
    const caught = required(p, 2).toLowerCase() === 'true';
    const uncaught = required(p, 3).toLowerCase() === 'true';
    const investigation = this.optionalInvestigation(p, 4);
    const created = await this.exceptions.set(typeName, caught, uncaught, investigation?.id ?? null);
    if (!created) throw new BridgeError(`An exception breakpoint already exists for ${typeName}; existing ones are never modified`);
    const bound = investigation?.associated();
    if (investigation && bound && investigation.ownedLaunch() === bound) this.exceptions.attach(bound);
    return ok({ exceptionName: typeName, caught, uncaught, created: true,
      appliesTo: 'the programs this investigation starts (VS Code\'s own exception settings are not changed)' });
  }

  private async listJUnitTests(): Promise<string> {
    const tests = await listTestMethods();
    return ok({ tests: tests.map((t) => ({ projectName: t.project, typeName: t.typeName, methodName: t.methodName })) });
  }

  private async startJUnitTest(p: string[]): Promise<string> {
    const projectName = required(p, 1);
    const typeName = required(p, 2);
    const methodName = optional(p, 3) ?? '';
    const investigation = this.optionalInvestigation(p, 4);
    const rawMode = (optional(p, 5) ?? 'DEBUG').toUpperCase();
    if (rawMode !== 'DEBUG' && rawMode !== 'RUN') throw new BridgeError('mode must be debug or run');
    const mode = rawMode === 'RUN' ? 'run' : 'debug';
    this.validType(typeName);
    if (methodName && !/^[A-Za-z_$][\w$]*$/.test(methodName)) throw new BridgeError(`Invalid test method name: ${methodName}`);
    if (investigation) {
      if (mode === 'run') investigation.ensureActive();
      else {
        const bound = investigation.associated();
        investigation.releaseEndedLaunch(!!bound && bound.terminated);
        if (investigation.associated() !== null) throw new BridgeError('Investigation is already bound to a debug session');
      }
    }
    const requestedRunner = optional(p, 6);
    const runner = JUnitRuns.runner(requestedRunner);
    if (runner === 'ide') {
      // The test is the agent's own launch, like start_java_application (marker, late sessions stopped).
      const prepared = await this.junit.prepareIde(projectName, typeName, methodName, mode, investigation?.id ?? null);
      let session: JavaSession;
      try {
        session = await this.launchOwn(prepared.folder, prepared.configuration, prepared.what);
      } catch (failure) {
        this.junit.forget(prepared.run.launchName);
        throw failure;
      }
      this.junit.attachIde(prepared.run, session);
      if (investigation && mode === 'debug') {
        investigation.recordLaunch(prepared.run.launchName, session, true);
        this.exceptions.attach(session);
      }
      const launcher = prepared.run.launcher;
      return ok({ launchName: prepared.run.launchName, projectName: prepared.run.projectName,
        projectLocation: prepared.run.projectFolder, typeName, methodName, mode, resultsAvailable: true,
        runner: 'ide', requestedRunner: requestedRunner?.trim() ? requestedRunner.trim().toLowerCase() : 'setting',
        junitPlatform: launcher?.platform, junitLauncher: launcher ? `${launcher.version} (${launcher.source})` : undefined });
    }
    const run = await this.junit.start(projectName, typeName, methodName, mode, investigation?.id ?? null);
    if (investigation && mode === 'debug' && run.session) {
      investigation.recordLaunch(run.launchName, run.session, true);
      this.exceptions.attach(run.session);
    }
    return ok({ launchName: run.launchName, projectName: run.projectName, projectLocation: run.projectFolder,
      typeName, methodName, mode, resultsAvailable: true, runner: 'build',
      requestedRunner: requestedRunner?.trim() ? requestedRunner.trim().toLowerCase() : 'setting', buildTool: run.tool });
  }

  private async junitResults(p: string[]): Promise<string> {
    const name = required(p, 1);
    const wait = p.length > 2 && p[2].trim() !== '' ? integer(p, 2) : 0;
    if (wait < 0 || wait > 60_000) throw new BridgeError('waitMillis must be 0-60000');
    return ok(await this.junit.results(name, wait));
  }

  private launch(name: string): JavaSession {
    const session = this.sessions.byName(name, false);
    if (!session) {
      const ended = this.sessions.byName(name, true);
      if (ended) throw new BridgeError('This program has ended; nothing is left to inspect or control - start it again to debug further');
      throw new BridgeError(`Debug launch not found: ${name}`);
    }
    return session;
  }

  private debugState(p: string[]): string {
    const name = required(p, 1);
    const session = this.sessions.byName(name, true);
    if (!session) throw new BridgeError(`Debug launch not found: ${name}`);
    return ok({ launchName: name, targetName: session.name, terminated: session.terminated, disconnected: false,
      suspended: session.isSuspended() });
  }

  // ---- threads, frames, variables ------------------------------------------------------------------------------

  private async threads(session: JavaSession): Promise<DapThread[]> {
    const body = await session.session.customRequest('threads') as { threads?: DapThread[] };
    return body?.threads ?? [];
  }

  private async thread(session: JavaSession, index: number): Promise<DapThread> {
    if (session.terminated) {
      throw new BridgeError('This program has ended; nothing is left to inspect or control - start it again to debug further');
    }
    const all = await this.threads(session);
    if (index < 0 || index >= all.length) {
      if (all.length === 0) {
        throw new BridgeError('This program has ended; nothing is left to inspect or control - start it again to debug further');
      }
      throw new BridgeError('Thread index out of range; call get_threads again');
    }
    return all[index];
  }

  private async frames(session: JavaSession, threadId: number, levels: number): Promise<{ frames: DapFrame[]; total: number }> {
    const body = await session.session.customRequest('stackTrace', { threadId, startFrame: 0, levels }) as {
      stackFrames?: DapFrame[]; totalFrames?: number;
    };
    const frames = body?.stackFrames ?? [];
    return { frames, total: typeof body?.totalFrames === 'number' ? body.totalFrames : frames.length };
  }

  /** Class (fully qualified when its source is known), method and line of a frame. */
  frameInfo(frame: DapFrame, index: number): FrameInfo {
    const { simpleClass, method } = parseFrameName(frame.name ?? '');
    const path = frame.source?.path;
    let className: string | null = simpleClass;
    if (path && /\.java$/i.test(path)) {
      const simple = simpleClass ?? basename(path, '.java');
      className = simple.includes('.') ? simple : qualified(packageOfFile(path), simple);
    }
    return { index, className, methodName: method, lineNumber: frame.line ?? -1, file: path };
  }

  private async requireSuspended(session: JavaSession, threadIndex: number): Promise<DapThread> {
    const thread = await this.thread(session, threadIndex);
    if (!session.isSuspended(thread.id)) throw new BridgeError('Thread is not suspended');
    return thread;
  }

  private async frame(session: JavaSession, threadIndex: number, frameIndex: number): Promise<DapFrame> {
    const thread = await this.requireSuspended(session, threadIndex);
    const { frames } = await this.frames(session, thread.id, frameIndex + 1);
    if (frameIndex < 0 || frameIndex >= frames.length) throw new BridgeError('Frame index out of range; call get_stack again');
    return frames[frameIndex];
  }

  /** The variables of a frame's first scope (the locals), as the Java debugger shows them. */
  private async locals(session: JavaSession, frameId: number): Promise<DapVariable[]> {
    const scopes = await session.session.customRequest('scopes', { frameId }) as {
      scopes?: Array<{ name: string; presentationHint?: string; variablesReference: number }>;
    };
    const list = scopes?.scopes ?? [];
    const local = list.find((s) => s.presentationHint === 'locals') ?? list.find((s) => /local/i.test(s.name)) ?? list[0];
    if (!local) return [];
    return this.children(session, local.variablesReference);
  }

  private async children(session: JavaSession, reference: number): Promise<DapVariable[]> {
    if (!reference) return [];
    const body = await session.session.customRequest('variables', { variablesReference: reference }) as {
      variables?: DapVariable[];
    };
    return (body?.variables ?? []).filter((v) => v.name !== NO_RETURN_VALUE);
  }

  private async getThreads(p: string[]): Promise<string> {
    const session = this.launch(required(p, 1));
    const all = await this.threads(session);
    return ok({ threads: all.map((t, index) => ({ index, name: t.name, suspended: session.isSuspended(t.id), terminated: false })) });
  }

  private async getStack(p: string[]): Promise<string> {
    const session = this.launch(required(p, 1));
    const thread = await this.requireSuspended(session, integer(p, 2));
    const { frames } = await this.frames(session, thread.id, STACK_LIMIT);
    return ok({ frames: frames.slice(0, STACK_LIMIT).map((f, i) => {
      const { file: _file, ...info } = this.frameInfo(f, i);
      return info;
    }) });
  }

  private async getVariables(p: string[]): Promise<string> {
    const session = this.launch(required(p, 1));
    const frame = await this.frame(session, integer(p, 2), integer(p, 3));
    const variables = (await this.locals(session, frame.id)).slice(0, 100);
    return ok({ variables: variables.map((v) => ({ name: v.name, type: v.type ?? null, value: clip(v.value, 500) })) });
  }

  /** A variable's children by path ("order.customer.address", "items[0]"), paged. Reads only; runs no code. */
  private async expandVariable(p: string[]): Promise<string> {
    const session = this.launch(required(p, 1));
    const frame = await this.frame(session, integer(p, 2), integer(p, 3));
    const path = required(p, 4);
    const offset = integer(p, 5);
    const limit = integer(p, 6);
    if (limit < 1 || limit > 50 || offset < 0 || offset > 10_000) throw new BridgeError('Invalid offset or limit');
    const roots = await this.locals(session, frame.id);
    let current = roots.find((v) => v.name === path);
    if (!current) {
      if (!/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*|\[[0-9]{1,5}\]){0,8}$/.test(path)) throw new BridgeError('Invalid variable path');
      const elements = path.replace(/\[/g, '.[').split('.');
      current = this.byName(roots, elements[0]);
      for (let i = 1; i < elements.length; i++) {
        if (!current.variablesReference) throw new BridgeError(`Variable has no children: ${elements[i]}`);
        current = this.byName(await this.children(session, current.variablesReference), elements[i]);
      }
    }
    const children = await this.children(session, current.variablesReference);
    return ok({
      path,
      total: children.length,
      offset,
      children: children.slice(offset, offset + limit).map((c) => ({
        name: c.name, type: c.type ?? null, value: clip(c.value, 200), hasChildren: c.variablesReference > 0,
      })),
    });
  }

  private byName(candidates: DapVariable[], name: string): DapVariable {
    const bare = name.startsWith('[') ? name.substring(1, name.length - 1) : null;
    const found = candidates.find((c) => c.name === name || (bare !== null && c.name === bare));
    if (!found) throw new BridgeError(`Variable or field not found: ${name}`);
    return found;
  }

  /** Evaluates a Java expression in a suspended frame; it runs code in the program (the agent states it knows). */
  private async evaluate(p: string[]): Promise<string> {
    const session = this.launch(required(p, 1));
    const frame = await this.frame(session, integer(p, 2), integer(p, 3));
    const expression = required(p, 4);
    if (expression.trim() === '' || expression.length > 300) throw new BridgeError('Expression must be 1-300 characters');
    try {
      const body = await session.session.customRequest('evaluate', { expression, frameId: frame.id, context: 'repl' }) as {
        result?: string;
      };
      return ok({ expression, value: clip(body?.result ?? null, 1000) });
    } catch (failure) {
      throw new BridgeError((failure as Error)?.message ?? String(failure));
    }
  }

  // ---- control and stops ---------------------------------------------------------------------------------------

  private async control(p: string[]): Promise<string> {
    const session = this.launch(required(p, 1));
    const threadIndex = integer(p, 2);
    const action = required(p, 3);
    const investigationId = optional(p, 4);
    if (investigationId !== null) {
      const investigation = this.investigations.require(investigationId);
      investigation.verifySession(session);
      if (action === 'STOP' && investigation.ownedLaunch() !== session) {
        throw new BridgeError('Cannot terminate a reused/user-owned session');
      }
    } else if (this.investigations.ownerOf(session) === null) {
      throw new BridgeError('Refused: this debug session was not started by an open agent investigation (it may be '
        + 'the user\'s own program). Use begin_debug_investigation, start or reuse the session in it, and pass its '
        + 'investigationId; a reused session can be stepped and resumed, never stopped');
    }
    if (action === 'STOP') {
      // The same verified end as a cleanup (a JUnit run also ends its build tool and test JVM).
      const ended = await this.terminate(session, []);
      return ok({ action, accepted: true, ended });
    }
    const thread = await this.thread(session, threadIndex);
    const which = `thread ${threadIndex} (${thread.name})`;
    if (action === 'PAUSE') {
      if (session.isSuspended(thread.id)) return ok({ action: 'PAUSE', accepted: true, alreadySuspended: true });
      await session.session.customRequest('pause', { threadId: thread.id });
      return ok({ action, accepted: true });
    }
    const requests: Record<string, string> = { RESUME: 'continue', STEP_INTO: 'stepIn', STEP_OVER: 'next', STEP_RETURN: 'stepOut' };
    const request = requests[action];
    if (!request) throw new BridgeError('Unknown control action');
    if (!session.isSuspended(thread.id)) {
      throw new BridgeError(`${action} needs a suspended thread, but ${which} is running; nothing was changed. `
        + 'Call wait_for_stop (or PAUSE) first');
    }
    try {
      await session.session.customRequest(request, { threadId: thread.id });
    } catch (failure) {
      throw new BridgeError(`${action} was not possible on ${which}: ${(failure as Error)?.message ?? String(failure)}; `
        + 'nothing was changed. Call wait_for_stop first');
    }
    return ok({ action, accepted: true });
  }

  /**
   * The next debugger stop of a launch, everything about it in one reply: reason, thread, location, top frames and
   * the top frame's locals. Each stop is reported once. stopped=false with TIMEOUT or TERMINATED otherwise.
   */
  private async waitForStop(p: string[]): Promise<string> {
    const name = required(p, 1);
    const timeout = integer(p, 2);
    if (timeout < 0 || timeout > 60_000) throw new BridgeError('timeout must be 0-60000 ms');
    const session = this.sessions.byName(name, true);
    if (!session) throw new BridgeError(`Debug launch not found: ${name}`);
    const calledAt = Date.now();
    let outcome = await session.waitForStop(timeout);
    // A test run goes on to its breakpoints by itself: a Spring Boot test's "Started" line is no reason to stop waiting.
    if (!outcome.stop && outcome.ready && this.junit.get(name)) {
      outcome = await session.waitForStop(Math.max(0, timeout - (Date.now() - calledAt)));
    }
    if (!outcome.stop && outcome.ready) {
      return ok({ stopped: false, reason: 'READY', launchName: name, ready: outcome.ready,
        hint: 'The program printed that it is ready and has not paused yet. Send the request (or whatever runs the '
          + 'code you are investigating) now, then call wait_for_stop again.' });
    }
    if (!outcome.stop) {
      // A JUnit debug run that ended: its result comes with the reply, as in Eclipse (no extra call).
      const testResult = outcome.terminated && this.junit.get(name) ? await this.junit.resultOnEnd(name) : undefined;
      return ok({ stopped: false, reason: outcome.terminated ? 'TERMINATED' : 'TIMEOUT', launchName: name, testResult });
    }
    return this.describeStop(session, name, outcome.stop);
  }

  private async describeStop(session: JavaSession, name: string, stop: Stop): Promise<string> {
    const threads = await this.threads(session);
    const index = threads.findIndex((t) => t.id === stop.threadId);
    const thread = threads[index];
    let stack: { frames: DapFrame[]; total: number };
    try {
      stack = await this.frames(session, stop.threadId, 20);
    } catch (failure) {
      if (!session.isSuspended(stop.threadId)) {
        throw new BridgeError('The thread resumed before its stop could be read; call wait_for_stop again');
      }
      throw new BridgeError(`Stack of the stopped thread could not be read: ${(failure as Error)?.message ?? String(failure)}`);
    }
    const infos = stack.frames.slice(0, 5).map((f, i) => this.frameInfo(f, i));
    let locals: Array<{ name: string; type: string | null; value: string | null }> = [];
    let localsNote: string | undefined;
    if (stack.frames.length > 0) {
      // One retry: right after a stop the Java debugger can time out on its first JDWP reply ("Timeout occurred
      // while waiting for packet N", try-out 5 Dec); the agent's own get_frame_variables then worked.
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          locals = (await this.locals(session, stack.frames[0].id)).slice(0, 50)
            .map((v) => ({ name: v.name, type: v.type ?? null, value: clip(v.value, 300) }));
          localsNote = undefined;
          break;
        } catch (failure) {
          localsNote = `Local variables not available: ${(failure as Error)?.message ?? String(failure)}`;
        }
      }
    }
    const reason = stopReason(stop.reason);
    let breakpoint: { typeName: string; lineNumber: number } | undefined;
    if (reason === 'BREAKPOINT' && infos[0]?.file) breakpoint = this.breakpoints.describe(infos[0].file, infos[0].lineNumber);
    let exceptionType: string | undefined;
    if (reason === 'EXCEPTION') {
      try {
        const info = await session.session.customRequest('exceptionInfo', { threadId: stop.threadId }) as { exceptionId?: string };
        exceptionType = info?.exceptionId;
      } catch {
        // Not every debugger answers exceptionInfo; the stop is still reported.
      }
    }
    const plain = infos.map(({ file: _file, ...rest }) => rest);
    return ok({
      stopped: true,
      reason,
      launchName: name,
      threadIndex: index,
      threadName: thread?.name ?? null,
      breakpoint,
      exceptionType,
      location: plain[0] ?? null,
      frames: plain,
      totalFrames: stack.total,
      locals,
      localsNote,
    });
  }

  private processOutput(p: string[]): string {
    const name = required(p, 1);
    const session = this.sessions.byName(name, true);
    if (!session) throw new BridgeError(`Debug launch not found: ${name}`);
    return ok({
      processes: [{
        label: session.name,
        // Already windowed like Eclipse's TextWindow: full up to 8000 characters, else head, marker and tail.
        stdout: session.stdout.text(),
        stderr: session.stderr.text(),
        console: session.console.text(),
        stdoutChars: session.stdout.length,
        stderrChars: session.stderr.length,
        consoleChars: session.console.length,
      }],
    });
  }

  /** Opens the source of the first suspended thread's top frame at its line. Does not step or resume. */
  private async showLocation(p: string[]): Promise<string> {
    const name = required(p, 1);
    const session = this.launch(name);
    for (const thread of await this.threads(session)) {
      if (!session.isSuspended(thread.id)) continue;
      const { frames } = await this.frames(session, thread.id, 1);
      const path = frames[0]?.source?.path;
      if (!path) continue;
      const line = Math.max(0, (frames[0].line ?? 1) - 1);
      await vscode.window.showTextDocument(vscode.Uri.file(path), {
        selection: new vscode.Range(line, 0, line, 0), preview: true, preserveFocus: true,
      });
      return ok({ scheduled: true, launchName: name });
    }
    return ok({ scheduled: false, launchName: name });
  }

  dispose(): void {
    clearInterval(this.leaseChecker);
  }
}
