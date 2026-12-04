// JUnit tests for the agent (start_junit_test, get_junit_results), mode A only.
//
// VS Code's Testing API does not let another extension read test results, so the test runs through the module's own
// build tool, as a developer would run it: Maven Surefire (`mvn test -Dtest=Class#method`) or Gradle
// (`gradle test --tests Class.method`), with the project's own test setup (Spring Boot tests included).
//  - debug mode: the test JVM waits for a debugger (Surefire's documented maven.surefire.debug, Gradle's --debug-jvm);
//    when it prints "Listening for transport dt_socket at address: N", VS Code's Java debugger attaches to it. The
//    attach session carries the agent's marker, so it belongs to the investigation like a launched program.
//  - run mode: no debugger; the results are there as soon as the build ends.
// The build runs in a terminal of its own ("Agentic JUnit - ..."), so the user sees what runs. Results come from the
// JUnit XML reports the build tool writes (java/junitReports.ts). Ending the run ends the build tool and its test JVM.

import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { BridgeError } from '../bridge/protocol';
import { buildCommand, listeningPort, reportFolders, testArguments, type BuildTool } from '../java/buildFiles';
import { splitType } from '../java/javaNames';
import { findTypeFile, projectOf } from '../java/javaWorkspace';
import { failuresFirst, parseReport, summarize, testJson, type TestCase } from '../java/junitReports';
import type { LaunchSteps } from '../observe/launchSteps';
import { DEBUG_TYPE, type JavaSession, MARKER, type SessionRegistry } from '../observe/sessions';

const WINDOWS = process.platform === 'win32';
/** How long a debug run may take until its test JVM waits for the debugger (the build compiles first). */
const ATTACH_TIMEOUT_MS = 95_000;
const MAX_LISTED_TESTS = 50;
const KEEP_OUTPUT_CHARS = 200_000;

export interface JUnitRun {
  launchName: string;
  projectName: string;
  projectFolder: string;
  typeName: string;
  methodName: string;
  mode: 'debug' | 'run';
  tool: BuildTool;
  startedAt: number;
  investigationId: string | null;
  process: ChildProcess;
  ended: boolean;
  exitCode: number | null;
  output: string;
  session?: JavaSession;
  terminal?: vscode.Terminal;
  /** Writes to the run's terminal. */
  show?: (text: string) => void;
}

function quote(arg: string): string {
  return WINDOWS && /[\s,;=&|<>^"]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

/** Ends a process and everything it started (the build tool's forked test JVM). */
export function killTree(child: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.pid === undefined) {
      resolve();
      return;
    }
    if (WINDOWS) {
      execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => resolve());
      return;
    }
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        // Already gone.
      }
    }
    resolve();
  });
}

export class JUnitRuns implements vscode.Disposable {
  private readonly runs = new Map<string, JUnitRun>();

  constructor(
    private readonly sessions: SessionRegistry,
    private readonly steps: LaunchSteps,
    private readonly log: (line: string) => void,
  ) {}

  get(launchName: string): JUnitRun | undefined {
    return this.runs.get(launchName);
  }

  /** Starts a test class or method; resolves once a debug run's JVM is attached, or at once for a run. */
  async start(projectName: string, typeName: string, methodName: string, mode: 'debug' | 'run',
    investigationId: string | null): Promise<JUnitRun> {
    const uri = await findTypeFile(typeName);
    const project = projectOf(uri.fsPath);
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    if (projectName !== project.name && projectName !== folder?.name && projectName !== project.javaProjectName) {
      throw new BridgeError(`Test class ${typeName} is in project ${project.name}, not ${projectName}; use the project `
        + 'that list_junit_tests names');
    }
    if (!project.tool) {
      throw new BridgeError(`JUnit runs need a Maven or Gradle module; ${project.name} has no pom.xml or build.gradle. `
        + 'Use start_java_application for a main class instead');
    }
    const simple = splitType(typeName).simple;
    const launchName = `Agentic JUnit - ${project.name} - ${simple}${methodName ? `.${methodName}` : ''}`;
    const running = this.runs.get(launchName);
    if (running && !running.ended) {
      throw new BridgeError(`This test is already running (${launchName}); wait for it, or finish the investigation first`);
    }
    const command = buildCommand(project.tool, project.folder, folder?.uri.fsPath, WINDOWS);
    const debugPort = mode === 'debug' ? await freePort() : undefined;
    const args = testArguments(project.tool, typeName, methodName, debugPort);
    this.steps.begin(launchName, `${simple}${methodName ? `.${methodName}` : ''} with ${project.tool === 'maven' ? 'Maven' : 'Gradle'}`
      + ` (${mode})`, `${project.tool === 'maven' ? 'Maven' : 'Gradle'} is building the module and starting the tests `
      + '(the build tool reports no further progress here; its terminal shows its output)');

    const child = spawn(WINDOWS ? quote(command) : command, args.map(quote), {
      cwd: project.folder, shell: WINDOWS, windowsHide: true, detached: !WINDOWS, env: process.env,
    });
    const run: JUnitRun = { launchName, projectName: project.name, projectFolder: project.folder, typeName, methodName,
      mode, tool: project.tool, startedAt: Date.now(), investigationId, process: child, ended: false, exitCode: null,
      output: '' };
    this.runs.set(launchName, run);
    run.terminal = this.terminal(run, `${command} ${args.join(' ')}`);

    let attach: ((port: number) => void) | undefined;
    const listening = new Promise<number | undefined>((resolve) => {
      attach = (port) => resolve(port);
      child.once('exit', () => resolve(undefined));
    });
    const onText = (category: 'stdout' | 'stderr') => (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      run.output = (run.output + text).slice(-KEEP_OUTPUT_CHARS);
      this.write(run, text);
      if (run.session) run.session.output(category, text);
      if (attach) {
        for (const line of text.split(/\r?\n/)) {
          const port = listeningPort(line);
          if (port !== undefined) attach(port);
        }
      }
    };
    child.stdout?.on('data', onText('stdout'));
    child.stderr?.on('data', onText('stderr'));
    child.on('error', (failure) => {
      this.write(run, `\r\n[Agentic Debugger] could not start ${command}: ${failure.message}\r\n`);
      this.log(`JUnit run ${launchName}: ${failure.message}`);
    });
    child.on('exit', (code) => {
      run.ended = true;
      run.exitCode = code;
      this.write(run, `\r\n[Agentic Debugger] ${project.tool === 'maven' ? 'Maven' : 'Gradle'} ended (exit code ${code ?? 'none'}).\r\n`);
      if (run.session && !run.session.terminated) run.session.end();
    });

    if (mode === 'run') {
      this.steps.step('Tests running without the debugger; get_junit_results gives the outcome', 'running');
      return run;
    }

    const timer = new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), ATTACH_TIMEOUT_MS));
    const port = await Promise.race([listening, timer]);
    if (port === 'timeout' || port === undefined) {
      const why = port === 'timeout'
        ? `the test JVM did not wait for the debugger within ${ATTACH_TIMEOUT_MS / 1000} s`
        : `the build ended (exit code ${run.exitCode ?? 'none'}) before the test JVM waited for the debugger`;
      this.steps.failed(why);
      if (port === 'timeout') await killTree(child);
      throw new BridgeError(`JUnit debug run not started: ${why}. Last output:\n${run.output.slice(-1500)}`);
    }
    this.steps.step(`Test JVM waiting for the debugger on port ${port}; VS Code's Java debugger attaches`);
    const marker = randomUUID();
    const started = this.sessions.expect(marker, 20_000);
    const configuration: vscode.DebugConfiguration = {
      type: DEBUG_TYPE, name: launchName, request: 'attach', hostName: '127.0.0.1', port,
      ...(project.javaProjectName ? { projectName: project.javaProjectName } : {}),
      [MARKER]: marker,
    };
    const accepted = await vscode.debug.startDebugging(folder, configuration);
    if (!accepted) {
      this.sessions.cancelExpectation(marker);
      await killTree(child);
      this.steps.failed('VS Code did not attach the debugger');
      throw new BridgeError('VS Code did not attach its Java debugger to the test JVM; the run was ended');
    }
    const session = await started;
    if (!session) {
      await killTree(child);
      this.steps.failed('the debug session did not start');
      throw new BridgeError('The debug session for the test JVM did not start within 20 s; the run was ended');
    }
    session.kill = () => killTree(child);
    run.session = session;
    this.steps.started(session.id, 'Debugger attached to the test JVM');
    return run;
  }

  /** The run's results so far; waits up to waitMillis for the build to end. */
  async results(launchName: string, waitMillis: number): Promise<Record<string, unknown>> {
    const run = this.runs.get(launchName);
    if (!run) {
      return { launchName, finished: false, result: 'UNKNOWN', tests: [],
        note: 'No JUnit run with this name was started by the agent in this VS Code window.' };
    }
    const deadline = Date.now() + waitMillis;
    while (!run.ended && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
    const tests = this.read(run);
    const summary = summarize(tests);
    const listed = failuresFirst(tests).slice(0, MAX_LISTED_TESTS).map(testJson);
    const reply: Record<string, unknown> = {
      launchName, finished: run.ended,
      result: run.ended ? (summary.result === 'NO_TESTS' ? (run.exitCode === 0 ? 'NO_TESTS' : 'BUILD_FAILED') : summary.result)
        : 'RUNNING',
      total: summary.total, passed: summary.passed, failed: summary.failed, errors: summary.errors,
      skipped: summary.skipped, tests: listed,
    };
    if (tests.length > MAX_LISTED_TESTS) reply.testsListed = MAX_LISTED_TESTS;
    if (!run.ended) {
      reply.note = 'The test run is still in progress (in debug mode it may be paused at a breakpoint); the results so far '
        + 'are listed. Call again with waitSeconds, or resume the program.';
    } else if (tests.length === 0) {
      reply.note = run.exitCode === 0
        ? 'The build ended but wrote no JUnit report for this test (check the class and method names).'
        : `The build failed before reporting tests (exit code ${run.exitCode ?? 'none'}). Last output:\n${run.output.slice(-1500)}`;
    }
    return reply;
  }

  /** For wait_for_stop when a JUnit debug run ended: the overall result and the first failure, as in Eclipse. */
  async resultOnEnd(launchName: string): Promise<Record<string, unknown> | undefined> {
    const run = this.runs.get(launchName);
    if (!run) return undefined;
    const deadline = Date.now() + 5_000;
    while (!run.ended && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
    const tests = this.read(run);
    const summary = summarize(tests);
    const first = tests.find((t) => t.result === 'FAILED' || t.result === 'ERROR');
    return { result: run.ended ? summary.result : 'UNKNOWN', total: summary.total, passed: summary.passed,
      failed: summary.failed + summary.errors, ...(first ? { firstFailure: testJson(first) } : {}) };
  }

  /** Ends every run of an investigation that is still going (cleanup). */
  async stopInvestigation(investigationId: string): Promise<number> {
    let stopped = 0;
    for (const run of this.runs.values()) {
      if (run.investigationId !== investigationId || run.ended) continue;
      await killTree(run.process);
      stopped++;
    }
    return stopped;
  }

  private read(run: JUnitRun): TestCase[] {
    const tests: TestCase[] = [];
    for (const folder of reportFolders(run.tool, run.projectFolder)) {
      if (!existsSync(folder)) continue;
      for (const name of readdirSync(folder)) {
        if (!/^TEST-.*\.xml$/.test(name)) continue;
        const file = join(folder, name);
        try {
          if (statSync(file).mtimeMs < run.startedAt - 1_000) continue;
          for (const t of parseReport(readFileSync(file, 'utf8'))) {
            const sameClass = t.className === run.typeName || t.className.startsWith(`${run.typeName}$`);
            if (!sameClass) continue;
            if (run.methodName && t.methodName !== run.methodName && !t.methodName.startsWith(`${run.methodName}(`)
              && !t.methodName.startsWith(`${run.methodName}[`)) continue;
            tests.push(t);
          }
        } catch (failure) {
          this.log(`JUnit report ${file} not readable: ${String(failure)}`);
        }
      }
    }
    return tests;
  }

  private terminal(run: JUnitRun, commandLine: string): vscode.Terminal {
    const write = new vscode.EventEmitter<string>();
    // VS Code drops what is written before the terminal opens (it opens when the user looks at it): kept until then.
    let opened = false;
    let early = '';
    const pty: vscode.Pseudoterminal = {
      onDidWrite: write.event,
      open: () => {
        opened = true;
        write.fire(`[Agentic Debugger] ${run.launchName}\r\n> ${commandLine}\r\n\r\n${early}`);
        early = '';
      },
      // Closing the terminal ends the run.
      close: () => void killTree(run.process),
    };
    run.show = (text: string) => {
      const crlf = text.replace(/\r?\n/g, '\r\n');
      if (opened) write.fire(crlf);
      else early = (early + crlf).slice(-KEEP_OUTPUT_CHARS);
    };
    run.process.once('exit', () => setTimeout(() => write.dispose(), 60_000));
    return vscode.window.createTerminal({ name: run.launchName, pty });
  }

  private write(run: JUnitRun, text: string): void {
    try {
      run.show?.(text);
    } catch {
      // The terminal was closed.
    }
  }

  dispose(): void {
    for (const run of this.runs.values()) if (!run.ended) void killTree(run.process);
  }
}
