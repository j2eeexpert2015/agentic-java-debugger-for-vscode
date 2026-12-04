// The stable launcher the agents' configuration names (Eclipse OPEN-71 idea): a small script in
// ~/.vscode-agentdebug that starts the MCP server with the right Java and settings. When the extension is updated
// (its folder changes) or Java moves, only this script changes, so the agents' entries keep working.
// The MCP server jar is copied next to it: a running server keeps the copy open, so an extension update can still
// replace its own folder. Pure Node: no VS Code imports, unit-tested without VS Code.

import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const SERVER_NAME = 'vscode-debugger';
export const PRODUCT = 'Agentic Debugger for Java';
export const JAR_NAME = 'agentic-debugger-mcp.jar';

export function setupFolder(home: string = homedir()): string {
  return join(home, '.vscode-agentdebug');
}

export function launcherName(windows: boolean): string {
  return windows ? 'start-mcp-server.cmd' : 'start-mcp-server.sh';
}

/** The settings the MCP server reads (see DebugMcpServer, IdeProfile, SessionReport). */
export function serverEnvironment(port: number, tokenDirectory: string): Array<[string, string]> {
  return [
    ['AGENTDEBUG_PORT', String(port)],
    ['AGENTDEBUG_TOKEN_DIR', tokenDirectory],
    ['AGENTDEBUG_IDE', 'VS Code'],
    ['AGENTDEBUG_SERVER_NAME', SERVER_NAME],
    ['AGENTDEBUG_LIVE_FORMAT', 'model'],
    ['AGENTDEBUG_PRODUCT', PRODUCT],
    // Several VS Code windows (1b): each writes an endpoint file here; the server talks to the one with the agent's folder.
    ['AGENTDEBUG_ENDPOINTS_DIR', join(tokenDirectory, 'endpoints')],
  ];
}

/**
 * The launcher's text. Windows: CRLF, % doubled so a path keeps it, values in set "NAME=value". Elsewhere: exported
 * variables and exec (the shell is replaced by Java). Nothing else is printed: stdout carries the MCP protocol.
 */
export function launcherText(java: string, jar: string, port: number, tokenDirectory: string, windows: boolean): string {
  const env = serverEnvironment(port, tokenDirectory);
  if (windows) {
    const batch = (s: string) => s.replace(/%/g, '%%');
    return ['@echo off',
      'rem Starts the vscode-debugger MCP server (Agentic Debugger for Java) for Claude Code and other agents.',
      'rem Written by the VS Code extension: when Java or the extension changes, only this file changes. Do not edit.',
      ...env.map(([k, v]) => `set "${k}=${batch(v)}"`),
      `"${batch(java)}" -jar "${batch(jar)}" %*`,
      ''].join('\r\n');
  }
  const shell = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
  return ['#!/bin/sh',
    '# Starts the vscode-debugger MCP server (Agentic Debugger for Java) for Claude Code and other agents.',
    '# Written by the VS Code extension: when Java or the extension changes, only this file changes. Do not edit.',
    ...env.map(([k, v]) => `export ${k}=${shell(v)}`),
    `exec ${shell(java)} -jar ${shell(jar)} "$@"`,
    ''].join('\n');
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

export interface LauncherResult {
  launcher: string;
  jar: string;
  /** Files that were written now (empty when everything was current). */
  written: string[];
  /** The jar could not be replaced because a running server uses it; the old one stays until the agent restarts. */
  jarInUse: boolean;
}

/** Puts the jar and the launcher in place where they differ; an unchanged file is not touched. */
export function writeLauncher(folder: string, bundledJar: string, java: string, port: number, windows: boolean): LauncherResult {
  mkdirSync(folder, { recursive: true });
  const written: string[] = [];
  const jar = join(folder, JAR_NAME);
  let jarInUse = false;
  if (!existsSync(jar) || sha256(jar) !== sha256(bundledJar)) {
    const temp = `${jar}.tmp`;
    copyFileSync(bundledJar, temp);
    try {
      renameSync(temp, jar);
      written.push(jar);
    } catch {
      rmSync(temp, { force: true });
      jarInUse = existsSync(jar);
      if (!jarInUse) throw new Error(`Could not write ${jar}`);
    }
  }
  const launcher = join(folder, launcherName(windows));
  const text = launcherText(java, jar, port, folder, windows);
  if (!existsSync(launcher) || readFileSync(launcher, 'utf8') !== text) {
    const temp = `${launcher}.tmp`;
    writeFileSync(temp, text, 'utf8');
    renameSync(temp, launcher);
    if (!windows) chmodSync(launcher, 0o755);
    written.push(launcher);
  }
  return { launcher, jar, written, jarInUse };
}

/** True when the launcher in the folder is exactly what writeLauncher would write now. */
export function launcherCurrent(folder: string, java: string, port: number, windows: boolean): boolean {
  const launcher = join(folder, launcherName(windows));
  if (!existsSync(launcher)) return false;
  return readFileSync(launcher, 'utf8') === launcherText(java, join(folder, JAR_NAME), port, folder, windows);
}

/** Removes the launcher and the jar copy (Remove Setup). The bridge's token file is left to the bridge. */
export function removeLauncher(folder: string): string[] {
  const removed: string[] = [];
  for (const name of [launcherName(true), launcherName(false), JAR_NAME]) {
    const path = join(folder, name);
    if (existsSync(path)) {
      try {
        rmSync(path, { force: true });
        removed.push(path);
      } catch {
        // In use (a running server): left in place, said by the caller's check.
      }
    }
  }
  return removed;
}
