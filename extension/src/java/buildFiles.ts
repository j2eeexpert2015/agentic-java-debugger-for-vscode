// What a Maven or Gradle module's files say, without running the build tool: the project name VS Code's Java support
// gives the module (the launch configuration's projectName), the build tool and its wrapper. Pure Node: no VS Code
// imports, unit-tested without VS Code.

import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, normalize } from 'node:path';

export type BuildTool = 'maven' | 'gradle';

/** The module's own artifactId in a pom.xml (not the parent's), or undefined. */
export function mavenArtifactId(pom: string): string | undefined {
  const text = pom.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<parent>[\s\S]*?<\/parent>/g, '')
    .replace(/<dependencies>[\s\S]*?<\/dependencies>/g, '')
    .replace(/<dependencyManagement>[\s\S]*?<\/dependencyManagement>/g, '')
    .replace(/<build>[\s\S]*?<\/build>/g, '')
    .replace(/<profiles>[\s\S]*?<\/profiles>/g, '');
  const match = /<artifactId>\s*([^<\s]+)\s*<\/artifactId>/.exec(text);
  return match ? match[1] : undefined;
}

export interface ModuleInfo {
  tool: BuildTool | undefined;
  /** The project name the Java language server uses for the module (Maven: artifactId; Gradle: folder name). */
  projectName: string | undefined;
}

/** The build tool and Java project name of a module folder (the folder with pom.xml or build.gradle[.kts]). */
export function moduleInfo(folder: string): ModuleInfo {
  const pom = join(folder, 'pom.xml');
  if (existsSync(pom)) {
    try {
      return { tool: 'maven', projectName: mavenArtifactId(readFileSync(pom, 'utf8')) };
    } catch {
      return { tool: 'maven', projectName: undefined };
    }
  }
  if (existsSync(join(folder, 'build.gradle')) || existsSync(join(folder, 'build.gradle.kts'))) {
    return { tool: 'gradle', projectName: basename(folder) };
  }
  return { tool: undefined, projectName: undefined };
}

/**
 * The build tool's command for a module: its wrapper (mvnw / gradlew) in the module or a parent folder up to the
 * stop folder, else the plain command on the PATH. Windows uses the .cmd / .bat wrapper.
 */
export function buildCommand(tool: BuildTool, module: string, stopAt: string | undefined, windows: boolean): string {
  const wrapper = tool === 'maven' ? (windows ? 'mvnw.cmd' : 'mvnw') : (windows ? 'gradlew.bat' : 'gradlew');
  let folder = module;
  for (;;) {
    const candidate = join(folder, wrapper);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(folder);
    if (parent === folder || (stopAt !== undefined && folder === stopAt)) break;
    folder = parent;
  }
  return tool === 'maven' ? (windows ? 'mvn.cmd' : 'mvn') : (windows ? 'gradle.bat' : 'gradle');
}

/** The test selector the build tool understands: "Class#method" (Maven) or "Class.method" (Gradle). */
export function testFilter(tool: BuildTool, typeName: string, methodName: string): string {
  if (tool === 'maven') return methodName ? `${typeName}#${methodName}` : typeName;
  return methodName ? `${typeName}.${methodName}` : typeName;
}

/**
 * The build tool's arguments for one test class or method. debugPort: the test JVM waits for the debugger on this
 * port (127.0.0.1 only); undefined: run without the debugger. Only documented options of Surefire and Gradle.
 */
export function testArguments(tool: BuildTool, typeName: string, methodName: string, debugPort?: number): string[] {
  const filter = testFilter(tool, typeName, methodName);
  if (tool === 'maven') {
    const args = ['-B', `-Dtest=${filter}`, '-Dsurefire.failIfNoSpecifiedTests=false', '-DfailIfNoTests=false',
      '-Dmaven.test.failure.ignore=true'];
    if (debugPort !== undefined) {
      args.push(`-Dmaven.surefire.debug=-agentlib:jdwp=transport=dt_socket,server=y,suspend=y,address=127.0.0.1:${debugPort}`);
    }
    args.push('test');
    return args;
  }
  // Gradle's documented switch: the test JVM waits for a debugger. Gradle chooses the port itself (5005 by default) and
  // prints it, so the debugger attaches to the port printed (listeningPort), not to debugPort.
  const args = ['test', '--tests', filter, '--console=plain'];
  if (debugPort !== undefined) args.push('--debug-jvm');
  return args;
}

/** The folders where the build tool writes JUnit XML reports. */
export function reportFolders(tool: BuildTool, module: string): string[] {
  return tool === 'maven'
    ? [join(module, 'target', 'surefire-reports')]
    : [join(module, 'build', 'test-results', 'test')];
}

/** The line a JVM prints when it waits for a debugger: "Listening for transport dt_socket at address: 5005". */
export function listeningPort(line: string): number | undefined {
  const match = /Listening for transport dt_socket at address:\s*(?:[\w.\-]+:)?(\d+)/.exec(line);
  return match ? Number(match[1]) : undefined;
}

/**
 * Why a build may have run no test (build mode, fix round 1d): tag and group filters written in the module's build
 * files and its parents' (Surefire/Failsafe excludedGroups and groups, Gradle excludeTags and includeTags). Each hint
 * names the file. Pure: the caller reads the files.
 */
export function testFilterHints(files: { path: string; text: string }[]): string[] {
  const hints: string[] = [];
  const add = (path: string, what: string) => {
    const hint = `${what} in ${path}`;
    if (!hints.includes(hint)) hints.push(hint);
  };
  for (const { path, text } of files) {
    const plain = text.replace(/<!--[\s\S]*?-->/g, '');
    for (const m of plain.matchAll(/<excludedGroups>\s*([^<]+?)\s*<\/excludedGroups>/g)) add(path, `excludedGroups ${m[1]}`);
    for (const m of plain.matchAll(/<groups>\s*([^<]+?)\s*<\/groups>/g)) add(path, `groups ${m[1]} (only these run)`);
    for (const m of plain.matchAll(/excludeTags\s*\(?\s*([^)\n]+)\)?/g)) add(path, `excludeTags ${m[1].trim()}`);
    for (const m of plain.matchAll(/includeTags\s*\(?\s*([^)\n]+)\)?/g)) add(path, `includeTags ${m[1].trim()} (only these run)`);
  }
  return hints;
}

/** The build files that configure a module's tests: its own and its parent folders' up to the workspace folder. */
export function buildFilesUpwards(module: string, stopAt: string | undefined): string[] {
  const names = ['pom.xml', 'build.gradle', 'build.gradle.kts'];
  const out: string[] = [];
  let folder = module;
  for (let i = 0; i < 8; i++) {
    for (const name of names) out.push(join(folder, name));
    if (stopAt && normalize(folder) === normalize(stopAt)) break;
    const parent = dirname(folder);
    if (parent === folder) break;
    folder = parent;
  }
  return out;
}
