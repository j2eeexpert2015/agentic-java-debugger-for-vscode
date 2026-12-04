// The vscode-debugger skill for Claude Code: copied from the extension to ~/.claude/skills/vscode-debugger, where
// Claude Code reads user skills. Only files that differ are written; a marker file says the folder is ours, so
// Remove Setup never deletes a folder the user made. Pure Node: no VS Code imports.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative } from 'node:path';

export const SKILL_NAME = 'vscode-debugger';
const MARKER = '.agentic-debugger-for-java';

export function skillFolder(home: string = homedir()): string {
  return join(home, '.claude', 'skills', SKILL_NAME);
}

function files(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push(relative(root, path));
    }
  };
  if (existsSync(root)) walk(root);
  return out.sort();
}

/** True when the installed skill has exactly the bundled files. */
export function skillCurrent(bundled: string, target: string): boolean {
  if (!existsSync(join(target, MARKER))) return false;
  for (const file of files(bundled)) {
    const installed = join(target, file);
    if (!existsSync(installed) || !readFileSync(installed).equals(readFileSync(join(bundled, file)))) return false;
  }
  return true;
}

/** Copies the bundled skill where it differs. Refuses to overwrite a folder of the same name that is not ours. */
export function installSkill(bundled: string, target: string): string[] {
  if (existsSync(target) && !existsSync(join(target, MARKER)) && files(target).length > 0) {
    throw new Error(`${target} exists and was not made by this extension; it was left unchanged`);
  }
  const written: string[] = [];
  for (const file of files(bundled)) {
    const from = join(bundled, file);
    const to = join(target, file);
    if (existsSync(to) && readFileSync(to).equals(readFileSync(from))) continue;
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to);
    written.push(to);
  }
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, MARKER), 'Installed by the Agentic Debugger for Java (VS Code). Remove Setup deletes this folder.\n');
  return written;
}

/** Deletes the skill folder if this extension made it. */
export function removeSkill(target: string): boolean {
  if (!existsSync(join(target, MARKER))) return false;
  rmSync(target, { recursive: true, force: true });
  return true;
}
