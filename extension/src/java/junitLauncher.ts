// The "ide" JUnit runner's pure parts (fix round 1d): which JUnit Platform the project uses, where the matching
// junit-platform-launcher comes from, the user's VS Code test settings, and the results file of our launcher.
// No VS Code imports: unit-tested without VS Code (test/unit/junitLauncher.test.ts).
//
// The test runs in the project's own test JVM with the project's own engines. Only two jars are added: our launcher
// (server/agentic-junit-launcher.jar) and, when the project does not have it, the junit-platform-launcher of the same
// version, taken in this order: the project's test class path, the local Maven repository, the Gradle cache (both
// usually hold it, because Surefire and Gradle downloaded exactly that version), the jars bundled with the extension
// (same minor version). Nothing is downloaded. No second engine is ever added.

import { join } from 'node:path';
import type { TestCase, TestResult } from './junitReports';

export type LauncherSource = 'project' | 'maven' | 'gradle' | 'bundled';

export interface LauncherChoice {
  /** The jar to add; undefined when the project's class path already has a launcher. */
  jar?: string;
  source: LauncherSource;
  /** The project's JUnit Platform version (from junit-platform-engine). */
  platform: string;
  /** The launcher's version. */
  version: string;
}

export interface LauncherProblem {
  code: 'JUNIT_NOT_FOUND' | 'JUNIT4_ONLY' | 'JUNIT6_NOT_SUPPORTED' | 'JUNIT_LAUNCHER_NOT_FOUND';
  message: string;
}

export interface LauncherPlaces {
  /** The local Maven repository (~/.m2/repository or settings.xml localRepository). */
  mavenRepository?: string;
  /** Gradle's dependency cache: <GRADLE_USER_HOME>/caches/modules-2/files-2.1. */
  gradleCache?: string;
  /** The extension's server/junit folder. */
  bundledFolder: string;
}

export interface FileAccess {
  exists(path: string): boolean;
  /** Names in a folder; [] when it does not exist. */
  list(folder: string): string[];
}

const VERSION = String.raw`(\d+)\.(\d+)\.(\d+)((?:[-.][\w]+)*)`;
const ENGINE = new RegExp(String.raw`[\\/]junit-platform-engine-${VERSION}\.jar$`, 'i');
const LAUNCHER = new RegExp(String.raw`[\\/]junit-platform-launcher-${VERSION}\.jar$`, 'i');
const JUNIT4 = /[\\/]junit-4\.\d+(\.\d+)?\.jar$/i;
const BUNDLED = new RegExp(String.raw`^junit-platform-launcher-${VERSION}\.jar$`, 'i');

function version(match: RegExpExecArray): string {
  return `${match[1]}.${match[2]}.${match[3]}${match[4] ?? ''}`;
}

function minor(v: string): string {
  return v.split('.').slice(0, 2).join('.');
}

/** The JUnit Platform the class path uses, and a launcher already on it. */
export function junitOnClasspath(classpath: string[]): { platform?: string; launcher?: { path: string; version: string };
  junit4: boolean } {
  let platform: string | undefined;
  let launcher: { path: string; version: string } | undefined;
  let junit4 = false;
  for (const entry of classpath) {
    const engine = ENGINE.exec(entry);
    if (engine && !platform) platform = version(engine);
    const found = LAUNCHER.exec(entry);
    if (found && !launcher) launcher = { path: entry, version: version(found) };
    if (JUNIT4.test(entry)) junit4 = true;
  }
  return { platform, launcher, junit4 };
}

/** The launcher to use for this class path, or why there is none. Never a download. */
export function chooseLauncher(classpath: string[], places: LauncherPlaces, files: FileAccess): LauncherChoice | LauncherProblem {
  const found = junitOnClasspath(classpath);
  if (!found.platform) {
    return found.junit4
      ? { code: 'JUNIT4_ONLY', message: 'This project uses JUnit 4 only (no JUnit Platform engine on its test class path). '
          + 'The ide runner supports JUnit 5 for now: use runner "build" (Maven/Gradle) for this test.' }
      : { code: 'JUNIT_NOT_FOUND', message: 'No JUnit Platform engine (junit-platform-engine) on the project\'s test class '
          + 'path. Check the test dependencies, or use runner "build".' };
  }
  const platform = found.platform;
  if (Number(platform.split('.')[0]) >= 6) {
    return { code: 'JUNIT6_NOT_SUPPORTED', message: `This project uses JUnit ${platform}. The ide runner supports JUnit 5 `
      + '(JUnit Platform 1.x) for now: use runner "build" (Maven/Gradle) for this test.' };
  }
  if (found.launcher) return { source: 'project', platform, version: found.launcher.version };

  const artifact = `junit-platform-launcher-${platform}.jar`;
  if (places.mavenRepository) {
    const jar = join(places.mavenRepository, 'org', 'junit', 'platform', 'junit-platform-launcher', platform, artifact);
    if (files.exists(jar)) return { jar, source: 'maven', platform, version: platform };
  }
  if (places.gradleCache) {
    const folder = join(places.gradleCache, 'org.junit.platform', 'junit-platform-launcher', platform);
    for (const hash of files.list(folder)) {
      const jar = join(folder, hash, artifact);
      if (files.exists(jar)) return { jar, source: 'gradle', platform, version: platform };
    }
  }
  const bundled = files.list(places.bundledFolder)
    .map((name) => ({ name, match: BUNDLED.exec(name) }))
    .filter((b): b is { name: string; match: RegExpExecArray } => !!b.match && minor(version(b.match)) === minor(platform));
  if (bundled.length > 0) {
    const pick = bundled[bundled.length - 1];
    return { jar: join(places.bundledFolder, pick.name), source: 'bundled', platform, version: version(pick.match) };
  }
  return { code: 'JUNIT_LAUNCHER_NOT_FOUND', message: `No junit-platform-launcher ${platform} found (the project's JUnit `
    + `Platform version): not on the test class path, not in the local Maven repository or Gradle cache, and not bundled `
    + `(the extension bundles 1.10 to 1.14). Run the project's tests once with Maven or Gradle (that downloads it), or `
    + 'use runner "build".' };
}

export function isProblem(choice: LauncherChoice | LauncherProblem): choice is LauncherProblem {
  return (choice as LauncherProblem).code !== undefined;
}

/** The local Maven repository: <localRepository> in ~/.m2/settings.xml, else ~/.m2/repository. */
export function mavenRepository(home: string, settingsXml: string | undefined): string {
  const configured = settingsXml ? /<localRepository>\s*([^<]+?)\s*<\/localRepository>/.exec(settingsXml)?.[1] : undefined;
  if (configured) return configured.replace(/\$\{user\.home\}/g, home);
  return join(home, '.m2', 'repository');
}

/** Settings of the user's java.test.config that the run uses (read only; the Test Runner's documented setting). */
export interface TestSettings {
  name?: string;
  vmArgs?: string[] | string;
  env?: Record<string, string>;
  envFile?: string;
  workingDirectory?: string;
}

/** The configuration named by java.test.defaultConfig, else the only one; none when it is unclear. */
export function testSettings(config: unknown, defaultName: string | undefined): TestSettings | undefined {
  const list = Array.isArray(config) ? config : config && typeof config === 'object' ? [config] : [];
  const items = list.filter((c): c is Record<string, unknown> => !!c && typeof c === 'object');
  const chosen = defaultName ? items.find((c) => c.name === defaultName) : items.length === 1 ? items[0] : undefined;
  if (!chosen) return undefined;
  const out: TestSettings = {};
  if (typeof chosen.name === 'string') out.name = chosen.name;
  if (typeof chosen.vmArgs === 'string' || Array.isArray(chosen.vmArgs)) out.vmArgs = chosen.vmArgs as string[] | string;
  if (chosen.env && typeof chosen.env === 'object') out.env = chosen.env as Record<string, string>;
  if (typeof chosen.envFile === 'string') out.envFile = chosen.envFile;
  if (typeof chosen.workingDirectory === 'string') out.workingDirectory = chosen.workingDirectory;
  return out;
}

/** What our launcher's results file says so far. */
export interface IdeResults {
  started: boolean;
  /** The last line was runFinished: every result is in. */
  finished: boolean;
  error?: { message: string; exceptionClass?: string; trace?: string };
  planned?: number;
  platform?: string;
  javaVersion?: string;
  tests: TestCase[];
}

const STATUSES: TestResult[] = ['PASSED', 'FAILED', 'ERROR', 'SKIPPED'];

/** Reads the results file's lines; only the last run counts (a restart appends a new one). Broken lines are skipped. */
export function parseIdeResults(text: string): IdeResults {
  const result: IdeResults = { started: false, finished: false, tests: [] };
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    let line: Record<string, unknown>;
    try {
      line = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      continue;
    }
    const str = (key: string) => (typeof line[key] === 'string' ? line[key] as string : undefined);
    switch (line.event) {
      case 'runStarted':
        result.started = true;
        result.finished = false;
        result.error = undefined;
        result.tests = [];
        result.platform = str('platform');
        result.javaVersion = str('java');
        break;
      case 'planStarted':
        if (typeof line.planned === 'number') result.planned = line.planned;
        break;
      case 'testFinished': {
        const status = str('status') as TestResult | undefined;
        if (!status || !STATUSES.includes(status)) break;
        const test: TestCase = { className: str('className') ?? '', methodName: str('methodName') ?? '', result: status };
        if (typeof line.seconds === 'number') test.seconds = line.seconds;
        if (str('message') !== undefined) test.message = str('message');
        if (str('trace')) test.trace = str('trace');
        if (str('expected') !== undefined) test.expected = str('expected');
        if (str('actual') !== undefined) test.actual = str('actual');
        if (str('displayName')) test.displayName = str('displayName');
        if (line.container === true && !test.methodName) test.methodName = `(class setup: ${str('displayName') ?? ''})`;
        result.tests.push(test);
        break;
      }
      case 'runFinished':
        result.finished = true;
        break;
      case 'runError':
        result.error = { message: str('message') ?? 'unknown error', exceptionClass: str('exceptionClass'), trace: str('trace') };
        break;
      default:
        break;
    }
  }
  return result;
}
