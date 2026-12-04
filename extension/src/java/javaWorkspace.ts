// Finds Java sources in the open folders: the file of a class, the class of a file, the project (Maven/Gradle module)
// a file belongs to, and the main classes. Uses only VS Code's workspace API and the files themselves, so it works
// whatever Java extensions are installed.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import * as vscode from 'vscode';
import { BridgeError } from '../bridge/protocol';
import { type BuildTool, moduleInfo } from './buildFiles';
import { declaresMain, packageOf, qualified, sourcePathOf, splitType, testMethods } from './javaNames';

/** Build output and tool folders are never searched. */
export const EXCLUDE = '**/{node_modules,target,build,bin,out,.git,.gradle,.idea,.vscode}/**';
const BUILD_FILES = ['pom.xml', 'build.gradle', 'build.gradle.kts'];
const MAX_MAIN_SCAN = 5_000;

export interface JavaProject {
  /** The module folder's name (shown to the agent as projectName). */
  name: string;
  /** The module folder: the debugging session report goes into its debug-reports folder. */
  folder: string;
  /** The name VS Code's Java support gives the module (launch configuration projectName); undefined if unknown. */
  javaProjectName?: string;
  /** Maven or Gradle, when the module has a build file. */
  tool?: BuildTool;
}

const packages = new Map<string, { mtime: number; packageName: string }>();

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

/** The package of a source file, cached until the file changes. */
export function packageOfFile(path: string): string {
  try {
    const mtime = statSync(path).mtimeMs;
    const cached = packages.get(path);
    if (cached && cached.mtime === mtime) return cached.packageName;
    const packageName = packageOf(read(path));
    packages.set(path, { mtime, packageName });
    return packageName;
  } catch {
    return '';
  }
}

/** The fully qualified name of the top-level class a .java file declares (by its name and package). */
export function typeOfFile(path: string): string {
  const stem = basename(path, '.java');
  return qualified(packageOfFile(path), stem);
}

/** The Maven/Gradle module a file belongs to (the nearest folder with a build file), else its workspace folder. */
export function projectOf(path: string): JavaProject {
  const workspace = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(path));
  const root = workspace?.uri.fsPath;
  let folder = dirname(path);
  for (;;) {
    if (BUILD_FILES.some((f) => existsSync(join(folder, f)))) {
      const info = moduleInfo(folder);
      return { name: basename(folder), folder, javaProjectName: info.projectName, tool: info.tool };
    }
    const parent = dirname(folder);
    if (parent === folder || (root !== undefined && folder === root)) break;
    folder = parent;
  }
  const fallback = root ?? dirname(path);
  return { name: workspace?.name ?? basename(fallback), folder: fallback };
}

/** The source file declaring a class; refuses when no file or several files (in different modules) declare it. */
export async function findTypeFile(typeName: string): Promise<vscode.Uri> {
  const { packageName } = splitType(typeName);
  const relative = sourcePathOf(typeName);
  const found = await vscode.workspace.findFiles(`**/${relative}`, EXCLUDE, 20);
  const matching = found.filter((uri) => packageOfFile(uri.fsPath) === packageName);
  if (matching.length === 0) {
    throw new BridgeError(`Java source not found in the open folders for ${typeName} (looked for ${relative})`);
  }
  if (matching.length > 1) {
    const sources = matching.filter((uri) => /[\\/]src[\\/]/.test(uri.fsPath));
    if (sources.length === 1) return sources[0];
    const projects = matching.map((uri) => projectOf(uri.fsPath).name).join(', ');
    throw new BridgeError(`Several source files declare ${typeName} (projects: ${projects}); nothing was changed`);
  }
  return matching[0];
}

export interface MainType {
  project: string;
  mainType: string;
  file: string;
}

/** The classes with a main method in the open folders (source files only, build output skipped). */
export async function listMainTypes(): Promise<MainType[]> {
  const files = await vscode.workspace.findFiles('**/*.java', EXCLUDE, MAX_MAIN_SCAN);
  const result: MainType[] = [];
  for (const uri of files) {
    let text: string;
    try {
      text = read(uri.fsPath);
    } catch {
      continue;
    }
    if (!declaresMain(text)) continue;
    result.push({ project: projectOf(uri.fsPath).name, mainType: typeOfFile(uri.fsPath), file: uri.fsPath });
  }
  result.sort((a, b) => (a.project + a.mainType).localeCompare(b.project + b.mainType));
  return result;
}

export interface TestMethod {
  project: string;
  typeName: string;
  methodName: string;
  file: string;
}

/** The JUnit test methods in the open folders' sources (build output skipped). */
export async function listTestMethods(): Promise<TestMethod[]> {
  const files = await vscode.workspace.findFiles('**/*.java', EXCLUDE, MAX_MAIN_SCAN);
  const result: TestMethod[] = [];
  for (const uri of files) {
    let text: string;
    try {
      text = read(uri.fsPath);
    } catch {
      continue;
    }
    if (!/@(?:[\w.]+\.)?(?:Test|ParameterizedTest|RepeatedTest)\b/.test(text)) continue;
    const project = projectOf(uri.fsPath).name;
    const typeName = typeOfFile(uri.fsPath);
    for (const methodName of testMethods(text)) result.push({ project, typeName, methodName, file: uri.fsPath });
  }
  result.sort((a, b) => (a.project + a.typeName + a.methodName).localeCompare(b.project + b.typeName + b.methodName));
  return result;
}
