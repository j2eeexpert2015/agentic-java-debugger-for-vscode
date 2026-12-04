// The user's saved Java launch configurations (launch.json of each open folder), read only: list_run_configurations
// and start_debug_session use them as they are. Nothing is ever written to launch.json; a start passes a copy with the
// agent's marker, so the session can be recognised.

import * as vscode from 'vscode';
import { BridgeError } from '../bridge/protocol';
import { DEBUG_TYPE } from '../observe/sessions';

export interface SavedConfiguration {
  name: string;
  type: string;
  request: string;
  folder: vscode.WorkspaceFolder | undefined;
  configuration: vscode.DebugConfiguration;
}

/** Every Java configuration in the open folders' launch.json files (and the workspace file), in order. */
export function savedConfigurations(): SavedConfiguration[] {
  const result: SavedConfiguration[] = [];
  const seen = new Set<string>();
  const add = (folder: vscode.WorkspaceFolder | undefined, list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      const c = item as vscode.DebugConfiguration;
      if (!c || typeof c.name !== 'string' || c.type !== DEBUG_TYPE) continue;
      // In a single-folder window the folder's launch.json is also the workspace's: the same entry is kept once.
      const key = `${c.name}|${JSON.stringify(c)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ name: c.name, type: c.type, request: String(c.request ?? 'launch'), folder, configuration: { ...c } });
    }
  };
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    add(folder, vscode.workspace.getConfiguration('launch', folder.uri).get('configurations'));
  }
  // Configurations in a .code-workspace file (no folder of their own).
  const inspected = vscode.workspace.getConfiguration('launch').inspect<unknown[]>('configurations');
  add(undefined, inspected?.workspaceValue);
  return result;
}

/** The one saved configuration with this name; refuses an unknown or ambiguous name. */
export function savedConfiguration(name: string): SavedConfiguration {
  const matches = savedConfigurations().filter((c) => c.name === name);
  if (matches.length === 0) {
    throw new BridgeError(`Java launch configuration not found in launch.json: ${name}. Use list_run_configurations`);
  }
  if (matches.length > 1) {
    const where = matches.map((m) => m.folder?.name ?? 'workspace file').join(', ');
    throw new BridgeError(`Several launch configurations are named ${name} (${where}); nothing was started`);
  }
  return matches[0];
}
