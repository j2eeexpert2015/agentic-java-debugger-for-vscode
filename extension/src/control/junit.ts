// JUnit tests for the agent (start_junit_test, get_junit_results), mode A only. Two runners (fix round 1d):
//
// "ide" (default; setting agenticDebugger.junitRunner or the tool's runner argument) runs the test the way an IDE's
// "Debug Test" does: in the project's own test JVM with the project's test class path (Red Hat Java's public
// getClasspaths API, scope "test"), started by VS Code's Java debugger as the agent's own launch (marker), with our
// small launcher (server/agentic-junit-launcher.jar) as main class. The build's tag filters do not apply. The launcher
// writes the results as JSON lines into a file of ours (java/junitLauncher.ts reads them). Only JUnit 5 (Platform 1.x)
// for now; the matching junit-platform-launcher is chosen as java/junitLauncher.ts describes.
//
// "build" runs the test through the module's build tool, with the build's own configuration (its tag filters too):
// Maven Surefire (`mvn test -Dtest=Class#method`) or Gradle (`gradle test --tests Class.method`).
//  - debug mode: the test JVM waits for a debugger (Surefire's documented maven.surefire.debug, Gradle's --debug-jvm);
//    when it prints "Listening for transport dt_socket at address: N", VS Code's Java debugger attaches to it. The
//    attach session carries the agent's marker, so it belongs to the investigation like a launched program.
//  - run mode: no debugger; the results are there as soon as the build ends.
//  - a build that ends without starting a test (0 tests, e.g. excluded by a tag filter) ends the start at once with
//    NO_TESTS and the filters found in the build files.
// The build runs in a terminal of its own ("Agentic JUnit - ..."), so the user sees what runs. Results come from the
// JUnit XML reports the build tool writes (java/junitReports.ts). Ending the run ends the build tool and its test JVM.
// There is no automatic switch from one runner to the other: they mean different things (an excluded test runs with
// "ide" only), so the agent asks for the other one itself.

import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { BridgeError } from '../bridge/protocol';
import { buildCommand, buildFilesUpwards, listeningPort, reportFolders, testArguments, testFilterHints,
  type BuildTool } from '../java/buildFiles';
import { chooseLauncher, isProblem, type LauncherChoice, mavenRepository, parseIdeResults,
  testSettings } from '../java/junitLauncher';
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

export type JUnitRunner = 'ide' | 'build';

export interface JUnitRun {
  launchName: string;
  projectName: string;
  projectFolder: string;
  typeName: string;
  methodName: string;
  mode: 'debug' | 'run';
  runner: JUnitRunner;
  /** Build runner only. */
  tool?: BuildTool;
  startedAt: number;
  investigationId: string | null;
  /** Build runner only: the build tool's process. */
  process?: ChildProcess;
  /** ide runner only: our launcher's results file, and the launcher used. */
  resultsFile?: string;
  launcher?: LauncherChoice;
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
export function killTree(child: ChildProcess | undefined): Promise<void> {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.pid === undefined) {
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
    /** The extension's folder (server/agentic-junit-launcher.jar, server/junit). */
    private readonly extensionPath: string,
    /** A folder of ours for the ide runner's results files. */
    private readonly storageFolder: string,
  ) {}

  get(launchName: string): JUnitRun | undefined {
    return this.runs.get(launchName);
  }

  /** The runner a start uses: the tool's argument, else the setting (default ide). */
  static runner(requested: string | null | undefined): JUnitRunner {
    const value = (requested ?? '').trim().toLowerCase();
    if (value === 'ide' || value === 'build') return value;
    if (value) throw new BridgeError('runner must be ide or build');
    const setting = vscode.workspace.getConfiguration('agenticDebugger').get<string>('junitRunner', 'ide');
    return setting === 'build' ? 'build' : 'ide';
  }

  /**
   * ide runner, first half: checks the test, reads the project's test class path, chooses the JUnit launcher and
   * returns the debug configuration for the agent's own launch (operations.launchOwn adds the marker and starts it).
   */
  async prepareIde(projectName: string, typeName: string, methodName: string, mode: 'debug' | 'run',
    investigationId: string | null): Promise<{ run: JUnitRun; folder: vscode.WorkspaceFolder | undefined;
      configuration: vscode.DebugConfiguration; what: string }> {
    const uri = await findTypeFile(typeName);
    const project = projectOf(uri.fsPath);
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    this.checkProject(projectName, typeName, project, folder);
    const simple = splitType(typeName).simple;
    const launchName = `Agentic JUnit - ${project.name} - ${simple}${methodName ? `.${methodName}` : ''}`;
    const running = this.runs.get(launchName);
    if (running && !this.isEnded(running)) {
      throw new BridgeError(`This test is already running (${launchName}); wait for it, or finish the investigation first`);
    }

    const classpath = await testClasspath(uri);
    const choice = chooseLauncher(classpath.classpaths, {
      mavenRepository: mavenRepository(homedir(), readIfThere(join(homedir(), '.m2', 'settings.xml'))),
      gradleCache: join(process.env.GRADLE_USER_HOME || join(homedir(), '.gradle'), 'caches', 'modules-2', 'files-2.1'),
      bundledFolder: join(this.extensionPath, 'server', 'junit'),
    }, { exists: existsSync, list: (f) => { try { return readdirSync(f); } catch { return []; } } });
    if (isProblem(choice)) throw new BridgeError(choice.message, choice.code);
    const ours = join(this.extensionPath, 'server', 'agentic-junit-launcher.jar');
    if (!existsSync(ours)) throw new BridgeError(`The extension's JUnit launcher is missing (${ours}); reinstall the extension`);

    mkdirSync(this.storageFolder, { recursive: true });
    this.removeOldResults();
    const resultsFile = join(this.storageFolder, `${randomUUID()}.jsonl`);
    const config = vscode.workspace.getConfiguration('java.test', uri);
    const user = testSettings(config.get('config'), config.get<string>('defaultConfig') || undefined);
    const classPaths = [...classpath.classpaths, ...(choice.jar ? [choice.jar] : []), ours];
    const configuration: vscode.DebugConfiguration = {
      type: DEBUG_TYPE, name: launchName, request: 'launch',
      mainClass: 'org.learningfromexperience.agentdebug.junit.AgenticJUnitLauncher',
      ...(project.javaProjectName ? { projectName: project.javaProjectName } : {}),
      classPaths,
      ...(classpath.modulepaths.length > 0 ? { modulePaths: classpath.modulepaths } : {}),
      args: ['--results', resultsFile, '--class', typeName, ...(methodName ? ['--method', methodName] : [])],
      cwd: user?.workingDirectory ?? project.folder,
      ...(user?.vmArgs !== undefined ? { vmArgs: user.vmArgs } : {}),
      ...(user?.env ? { env: user.env } : {}),
      ...(user?.envFile ? { envFile: user.envFile } : {}),
      // The Debug Console keeps the test's output with the session (the agent reads it with get_output).
      console: 'internalConsole',
      ...(mode === 'run' ? { noDebug: true } : {}),
    };
    const run: JUnitRun = { launchName, projectName: project.name, projectFolder: project.folder, typeName, methodName,
      mode, runner: 'ide', startedAt: Date.now(), investigationId, resultsFile, launcher: choice, ended: false,
      exitCode: null, output: '' };
    this.runs.set(launchName, run);
    const from = choice.source === 'project' ? 'from the project' : choice.source === 'maven' ? 'from the local Maven '
      + 'repository' : choice.source === 'gradle' ? 'from the Gradle cache' : 'bundled with the extension';
    this.log(`${launchName}: JUnit Platform ${choice.platform}, launcher ${choice.version} ${from}`
      + `${user?.name ? `, test settings "${user.name}"` : ''}`);
    const what = `${simple}${methodName ? `.${methodName}` : ''} as a JUnit test (${mode}; JUnit Platform `
      + `${choice.platform}, launcher ${from})`;
    return { run, folder, configuration, what };
  }

  /** ide runner, second half: the launched session belongs to the run. */
  attachIde(run: JUnitRun, session: JavaSession): void {
    run.session = session;
  }

  /** Drops a run whose start failed. */
  forget(launchName: string): void {
    this.runs.delete(launchName);
  }

  private isEnded(run: JUnitRun): boolean {
    if (run.runner === 'ide') {
      if (!run.ended && run.session?.terminated) run.ended = true;
      return run.ended;
    }
    return run.ended;
  }

  private checkProject(projectName: string, typeName: string, project: ReturnType<typeof projectOf>,
    folder: vscode.WorkspaceFolder | undefined): void {
    if (projectName !== project.name && projectName !== folder?.name && projectName !== project.javaProjectName) {
      throw new BridgeError(`Test class ${typeName} is in project ${project.name}, not ${projectName}; use the project `
        + 'that list_junit_tests names');
    }
  }

  /** Results files of runs older than a day (they are only read while a run is known). */
  private removeOldResults(): void {
    try {
      for (const name of readdirSync(this.storageFolder)) {
        const file = join(this.storageFolder, name);
        if (name.endsWith('.jsonl') && Date.now() - statSync(file).mtimeMs > 86_400_000) rmSync(file, { force: true });
      }
    } catch {
      // Nothing to clean.
    }
  }

  /** Starts a test class or method; resolves once a debug run's JVM is attached, or at once for a run. */
  async start(projectName: string, typeName: string, methodName: string, mode: 'debug' | 'run',
    investigationId: string | null): Promise<JUnitRun> {
    const uri = await findTypeFile(typeName);
    const project = projectOf(uri.fsPath);
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    this.checkProject(projectName, typeName, project, folder);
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
      mode, runner: 'build', tool: project.tool, startedAt: Date.now(), investigationId, process: child, ended: false, exitCode: null,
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
    // Maven exits 0 here (-DfailIfNoTests=false); Gradle fails with "No tests found for given includes".
    const noTests = run.exitCode === 0 || /No tests found for given includes/.test(run.output);
    if (port === undefined && noTests && this.read(run).length === 0) {
      // The build worked but started no test JVM: nothing was selected, typically a tag filter of the build.
      const hints = testFilterHints(buildFilesUpwards(project.folder, folder?.uri.fsPath)
        .filter((f) => existsSync(f)).map((f) => ({ path: f, text: readIfThere(f) ?? '' })));
      const why = hints.length > 0
        ? `the build ran no test. Its configuration filters tests: ${hints.join('; ')}`
        : 'the build ran no test (check the class and method names)';
      this.steps.failed(why);
      throw new BridgeError(`JUnit debug run not started: ${why}. The build runner follows the build's configuration; `
        + 'runner "ide" runs the test the way the IDE does, without the build\'s filters.', 'NO_TESTS');
    }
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
    while (!this.isEnded(run) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
    if (run.runner === 'ide') return this.ideResults(run);
    const tests = this.read(run);
    const summary = summarize(tests);
    const listed = failuresFirst(tests).slice(0, MAX_LISTED_TESTS).map(testJson);
    const reply: Record<string, unknown> = {
      launchName, runner: 'build', finished: run.ended,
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
    while (!this.isEnded(run) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
    if (run.runner === 'ide') {
      const full = this.ideResults(run);
      const first = (full.tests as Record<string, unknown>[]).find((t) => t.result === 'FAILED' || t.result === 'ERROR');
      return { result: full.result, total: full.total, passed: full.passed,
        failed: Number(full.failed) + Number(full.errors), ...(first ? { firstFailure: first } : {}),
        ...(full.note ? { note: full.note } : {}) };
    }
    const tests = this.read(run);
    const summary = summarize(tests);
    const first = tests.find((t) => t.result === 'FAILED' || t.result === 'ERROR');
    return { result: run.ended ? summary.result : 'UNKNOWN', total: summary.total, passed: summary.passed,
      failed: summary.failed + summary.errors, ...(first ? { firstFailure: testJson(first) } : {}) };
  }

  /** The ide runner's reply: from our launcher's results file. */
  private ideResults(run: JUnitRun): Record<string, unknown> {
    const ended = this.isEnded(run);
    const file = run.resultsFile ? readIfThere(run.resultsFile) ?? '' : '';
    const parsed = parseIdeResults(file);
    const summary = summarize(parsed.tests);
    let result: string;
    let note: string | undefined;
    if (parsed.error) {
      result = 'RUN_FAILED';
      note = `The test could not run: ${parsed.error.message}`;
    } else if (!ended) {
      result = 'RUNNING';
      note = 'The test run is still in progress (in debug mode it may be paused at a breakpoint); the results so far '
        + 'are listed. Call again with waitSeconds, or resume the program.';
    } else if (!parsed.finished) {
      result = parsed.tests.length > 0 ? 'INCOMPLETE' : 'NO_RESULTS';
      note = parsed.started
        ? 'The test JVM ended before the run was complete (it was stopped, or it exited); the results so far are listed.'
        : 'The test JVM ended without starting the run. The Debug Console output of the run says why '
          + `(get_output). Last output:\n${(run.session ? `${run.session.stdout.text()}${run.session.stderr.text()}` : '').slice(-1500)}`;
    } else {
      result = summary.result;
      if (summary.result === 'NO_TESTS') note = 'The run found no test in this class or method (check that it has @Test methods).';
    }
    const reply: Record<string, unknown> = {
      launchName: run.launchName, runner: 'ide', finished: ended, result,
      total: summary.total, passed: summary.passed, failed: summary.failed, errors: summary.errors,
      skipped: summary.skipped, tests: failuresFirst(parsed.tests).slice(0, MAX_LISTED_TESTS).map(testJson),
    };
    if (parsed.tests.length > MAX_LISTED_TESTS) reply.testsListed = MAX_LISTED_TESTS;
    if (parsed.platform) reply.junitPlatform = parsed.platform;
    if (note) reply.note = note;
    return reply;
  }

  /** Ends every run of an investigation that is still going (cleanup). */
  async stopInvestigation(investigationId: string): Promise<number> {
    let stopped = 0;
    for (const run of this.runs.values()) {
      if (run.investigationId !== investigationId || this.isEnded(run)) continue;
      if (run.runner === 'ide') {
        if (run.session) await vscode.debug.stopDebugging(run.session.session).then(undefined, () => undefined);
      } else {
        await killTree(run.process);
      }
      stopped++;
    }
    return stopped;
  }

  private read(run: JUnitRun): TestCase[] {
    const tests: TestCase[] = [];
    if (!run.tool) return tests;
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
    run.process?.once('exit', () => setTimeout(() => write.dispose(), 60_000));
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
    for (const run of this.runs.values()) {
      if (run.runner === 'build' && !run.ended) void killTree(run.process);
    }
  }
}

function readIfThere(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

/** The test class path of the file's project, through Red Hat Java's public API (scope "test"). */
async function testClasspath(uri: vscode.Uri): Promise<{ classpaths: string[]; modulepaths: string[] }> {
  const java = vscode.extensions.getExtension('redhat.java');
  if (!java) throw new BridgeError('The ide JUnit runner needs "Language Support for Java by Red Hat"; install it, or '
    + 'use runner "build"', 'JAVA_SUPPORT_MISSING');
  const api = (java.isActive ? java.exports : await java.activate()) as {
    serverReady?: () => Promise<boolean>;
    getClasspaths?: (uri: string, options: { scope: string }) => Promise<{ classpaths?: string[]; modulepaths?: string[] }>;
  } | undefined;
  if (!api?.getClasspaths) {
    throw new BridgeError('This version of Red Hat Java has no getClasspaths API; update it, or use runner "build"',
      'JAVA_SUPPORT_MISSING');
  }
  if (api.serverReady) {
    const ready = await Promise.race([api.serverReady(), new Promise<false>((r) => setTimeout(() => r(false), 120_000))]);
    if (!ready) throw new BridgeError('The Java language server is not ready yet (the status bar shows its state); try '
      + 'again when it shows "Java: Ready"', 'JAVA_NOT_READY');
  }
  try {
    const result = await api.getClasspaths(uri.toString(), { scope: 'test' });
    const classpaths = result?.classpaths ?? [];
    if (classpaths.length === 0) throw new Error('empty test class path');
    return { classpaths, modulepaths: result?.modulepaths ?? [] };
  } catch (failure) {
    throw new BridgeError(`Red Hat Java could not give the test class path of ${uri.fsPath}: `
      + `${(failure as Error)?.message ?? String(failure)}. Is the project imported (Java Projects view)?`, 'CLASSPATH_FAILED');
  }
}
