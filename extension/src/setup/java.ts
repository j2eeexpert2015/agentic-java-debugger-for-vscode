// Finds a Java 21+ that can run the MCP server: the extension's own setting first, then the Java extension's
// java.jdt.ls.java.home, then JAVA_HOME, then java on the PATH. The first one that is 21 or later wins.

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as vscode from 'vscode';

export const MINIMUM_JAVA = 21;

export interface JavaFound {
  /** The java executable. */
  path: string;
  /** Major version, e.g. 21. */
  version: number;
  /** Where it was found, for the setup check. */
  source: string;
}

export interface JavaSearch {
  found?: JavaFound;
  /** Every candidate looked at, with what was wrong with it. */
  tried: string[];
}

const EXE = process.platform === 'win32' ? 'java.exe' : 'java';

/** The major version from "java -version" output: '"21.0.5"', '"1.8.0_402"', '"25"'. */
export function majorVersion(output: string): number | undefined {
  const match = /version\s+"(\d+)(?:\.(\d+))?/.exec(output);
  if (!match) return undefined;
  const first = Number(match[1]);
  return first === 1 && match[2] ? Number(match[2]) : first;
}

function version(java: string): Promise<number | undefined> {
  return new Promise((resolve) => {
    execFile(java, ['-version'], { timeout: 15_000, windowsHide: true }, (_e, stdout, stderr) => {
      resolve(majorVersion(`${stderr ?? ''}\n${stdout ?? ''}`));
    });
  });
}

function fromHome(home: string | undefined): string | undefined {
  if (!home || home.trim() === '') return undefined;
  const candidate = join(home.trim(), 'bin', EXE);
  return existsSync(candidate) ? candidate : undefined;
}

export async function findJava(): Promise<JavaSearch> {
  const candidates: Array<{ path: string | undefined; source: string; home?: string }> = [];
  const own = vscode.workspace.getConfiguration('agenticDebugger').get<string>('javaHome', '');
  candidates.push({ path: fromHome(own), source: 'setting agenticDebugger.javaHome', home: own });
  const jdtls = vscode.workspace.getConfiguration('java.jdt.ls.java').get<string>('home', '');
  candidates.push({ path: fromHome(jdtls), source: 'setting java.jdt.ls.java.home', home: jdtls });
  candidates.push({ path: fromHome(process.env.JAVA_HOME), source: 'JAVA_HOME', home: process.env.JAVA_HOME });
  candidates.push({ path: 'java', source: 'java on the PATH', home: 'PATH' });
  const tried: string[] = [];
  for (const candidate of candidates) {
    if (!candidate.home) continue;
    if (!candidate.path) {
      tried.push(`${candidate.source}: no ${EXE} in ${candidate.home}`);
      continue;
    }
    const found = await version(candidate.path);
    if (found === undefined) {
      tried.push(`${candidate.source}: could not run ${candidate.path}`);
      continue;
    }
    if (found < MINIMUM_JAVA) {
      tried.push(`${candidate.source}: Java ${found} (${MINIMUM_JAVA} or later needed)`);
      continue;
    }
    const path = candidate.path === 'java' ? (await onPath()) ?? 'java' : candidate.path;
    return { found: { path, version: found, source: candidate.source }, tried };
  }
  return { tried };
}

/** The full path of java on the PATH, so the launcher does not depend on the PATH of the agent's process. */
function onPath(): Promise<string | undefined> {
  const finder = process.platform === 'win32' ? 'where' : 'which';
  return new Promise((resolve) => {
    execFile(finder, ['java'], { timeout: 10_000, windowsHide: true }, (e, stdout) => {
      const first = e ? undefined : String(stdout).split(/\r?\n/).map((l) => l.trim()).find((l) => l !== '');
      resolve(first);
    });
  });
}
