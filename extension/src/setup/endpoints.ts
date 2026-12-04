// This window's endpoint file (several VS Code windows, delivery 1b): ~/.vscode-agentdebug/endpoints/<pid>.json with
// the bridge port, the token file and the open folders. The MCP server reads these files and talks to the window whose
// open folder holds the agent's working folder (mcp-server Endpoints.java). Files of windows that are gone are removed
// at the next start. Pure Node: no VS Code imports, unit-tested without VS Code.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Endpoint {
  pid: number;
  port: number;
  tokenFile: string;
  folders: string[];
  written: string;
}

export function endpointsFolder(setupFolder: string): string {
  return join(setupFolder, 'endpoints');
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (failure) {
    return (failure as NodeJS.ErrnoException)?.code === 'EPERM';
  }
}

/** Removes endpoint files whose window has ended; returns how many. Never throws. */
export function removeStale(folder: string, isAlive: (pid: number) => boolean = alive): number {
  let removed = 0;
  try {
    if (!existsSync(folder)) return 0;
    for (const name of readdirSync(folder)) {
      if (!name.endsWith('.json')) continue;
      const file = join(folder, name);
      try {
        const pid = Number((JSON.parse(readFileSync(file, 'utf8')) as Partial<Endpoint>).pid);
        if (!Number.isInteger(pid) || !isAlive(pid)) {
          rmSync(file, { force: true });
          removed++;
        }
      } catch {
        rmSync(file, { force: true });
        removed++;
      }
    }
  } catch {
    // Not readable: nothing to do.
  }
  return removed;
}

/** Writes (or rewrites) this window's endpoint file in one step; returns its path. */
export function writeEndpoint(folder: string, endpoint: Omit<Endpoint, 'written'>): string {
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `${endpoint.pid}.json`);
  const temp = `${file}.tmp`;
  writeFileSync(temp, JSON.stringify({ ...endpoint, written: new Date().toISOString() }, null, 2), 'utf8');
  renameSync(temp, file);
  return file;
}

export function removeEndpoint(folder: string, pid: number): void {
  try {
    rmSync(join(folder, `${pid}.json`), { force: true });
  } catch {
    // Already gone.
  }
}
