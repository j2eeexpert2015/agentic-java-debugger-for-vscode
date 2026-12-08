// Agentic Debugger for Java (VS Code). Starts the bridge the MCP server talks to, keeps track of Java debug sessions
// and breakpoints, shows Agent Activity, and offers Set Up / Check Setup for Claude Code and GitHub Copilot.
// Activation never blocks VS Code: the bridge starts in the background, and a problem is said once (status bar, log),
// never thrown.
//
// Layers (plan section 1.1, so another debugger tool layer can be used later):
//   agents/   setup per agent: Claude Code, GitHub Copilot, other debugger servers found
//   control/  mode A (our tools): bridge commands, breakpoints, exception breakpoints, JUnit, cleanup
//   observe/  every Java debug session, whoever started it; the program start as VS Code reports it
//   live/     Agent Activity

import * as vscode from 'vscode';
import { serverCommand } from './agents/copilot';
import { Dispatcher } from './bridge/dispatcher';
import { BridgeServer } from './bridge/server';
import { BreakpointService } from './control/breakpoints';
import { ExceptionBreakpoints } from './control/exceptions';
import { JUnitRuns } from './control/junit';
import { Operations } from './control/operations';
import { ActivityPanel } from './live/activityPanel';
import { EventLog } from './observe/events';
import { LaunchSteps } from './observe/launchSteps';
import { SessionRegistry } from './observe/sessions';
import { extensionStamp } from './setup/buildInfo';
import { endpointsFolder, removeEndpoint, removeStale, writeEndpoint } from './setup/endpoints';
import { launcherName, SERVER_NAME, setupFolder } from './setup/launcher';
import { SetupManager } from './setup/setup';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

let bridge: BridgeServer | undefined;
let endpoint: { folder: string; pid: number } | undefined;

const COPILOT_KEY = 'agenticDebugger.copilotSetUp';
const PROVIDER_ID = 'agenticDebugger.vscodeDebugger';
const WINDOWS = process.platform === 'win32';

export function activate(context: vscode.ExtensionContext): void {
  const log = vscode.window.createOutputChannel('Agentic Debugger', { log: true });
  context.subscriptions.push(log);
  const config = () => vscode.workspace.getConfiguration('agenticDebugger');
  // AGENTDEBUG_VSCODE_PORT: only for the tests inside VS Code, so they never take the port of the user's own window.
  const testPort = Number(process.env.AGENTDEBUG_VSCODE_PORT);
  const port = Number.isInteger(testPort) && testPort > 0 ? testPort : config().get<number>('bridgePort', 8766);
  const version = String(context.extension.packageJSON?.version ?? '');
  const build = extensionStamp(context.extensionPath);

  // observe/: every Java session, whoever started it.
  const events = new EventLog(2_000, (line) => log.warn(line));
  const sessions = new SessionRegistry((line) => log.warn(line), events);
  let panel: ActivityPanel | undefined;
  const steps = new LaunchSteps(events, () => panel?.launch(steps.current()));

  // control/: our tools (mode A).
  const breakpoints = new BreakpointService(context.workspaceState, (line) => log.info(line));
  const exceptions = new ExceptionBreakpoints((line) => log.info(line));
  const junit = new JUnitRuns(sessions, steps, (line) => log.info(line), context.extensionPath,
    join(context.globalStorageUri.fsPath, 'junit-runs'));
  const operations = new Operations({ sessions, breakpoints, exceptions, junit, steps },
    { leaseMillis: () => Math.max(1, config().get<number>('investigationLeaseMinutes', 10)) * 60_000 },
    (line) => log.info(line), version);
  panel = new ActivityPanel(context.extensionUri, {
    terminate: () => operations.stopAll(),
    openOnStart: () => config().get<boolean>('liveView.openOnStart', true),
    build,
  }, (line) => log.info(line));
  const view = panel;
  const dispatcher = new Dispatcher((command) => operations.execute(command), (line) => log.debug(line));
  let problem: string | undefined;
  bridge = new BridgeServer({
    port,
    tokenDirectory: setupFolder(),
    dispatch: (command) => dispatcher.dispatch(command),
    activityModel: (encoded) => view.accept(encoded),
    log: (line) => log.info(line),
    // A second VS Code window gets a free port; its endpoint file tells the MCP server (several windows).
    fallbackToFreePort: testPort > 0 ? false : true,
  });
  const server = bridge;

  const status = vscode.window.createStatusBarItem('agenticDebugger.status', vscode.StatusBarAlignment.Left, 0);
  status.name = 'Agentic Debugger';
  status.command = 'agenticDebugger.checkSetUp';
  const showStatus = () => {
    if (server.running) {
      const own = server.boundPort === port ? '' : ` (port ${server.boundPort})`;
      status.text = `$(debug-alt) Agentic Debugger${own}`;
      status.tooltip = `Agentic Debugger ${version} (build ${build}): ready for agents (bridge on 127.0.0.1:${server.boundPort}`
        + `${own ? `; port ${port} belongs to another VS Code window` : ''}). Click to check the setup.`;
      status.backgroundColor = undefined;
    } else {
      status.text = '$(debug-alt) Agentic Debugger: not connected';
      status.tooltip = `Agentic Debugger: ${problem ?? 'bridge not running'}. Click to check the setup.`;
      status.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
    }
    status.show();
  };

  // GitHub Copilot: the MCP server offered to Copilot after Set Up GitHub Copilot (documented provider API; not in
  // every VS Code fork, so it is checked first).
  const providerChanged = new vscode.EventEmitter<void>();
  const copilot = {
    enabled: () => context.globalState.get<boolean>(COPILOT_KEY, false),
    set: async (on: boolean) => {
      await context.globalState.update(COPILOT_KEY, on);
      providerChanged.fire();
    },
  };
  const lm = (vscode as unknown as { lm?: { registerMcpServerDefinitionProvider?: unknown } }).lm;
  if (typeof lm?.registerMcpServerDefinitionProvider === 'function') {
    context.subscriptions.push(providerChanged, vscode.lm.registerMcpServerDefinitionProvider(PROVIDER_ID, {
      onDidChangeMcpServerDefinitions: providerChanged.event,
      provideMcpServerDefinitions: () => {
        const launcher = join(setupFolder(), launcherName(WINDOWS));
        if (!copilot.enabled() || config().get<string>('agentTools', 'ours') !== 'ours' || !existsSync(launcher)) return [];
        const { command, args } = serverCommand(launcher, WINDOWS);
        return [new vscode.McpStdioServerDefinition(SERVER_NAME, command, args, {}, `${version} ${build}`)];
      },
    }));
  } else {
    log.info('This editor has no MCP server provider API: GitHub Copilot setup is not available here');
  }

  const setup = new SetupManager({
    extensionPath: context.extensionPath,
    port: () => port,
    boundPort: () => server.boundPort,
    bridgeState: () => ({ running: server.running, problem }),
    log,
    build,
    copilot,
    agentTools: () => config().get<string>('agentTools', 'ours'),
  });

  // This window's endpoint file: port, token file and open folders, for the MCP server (several windows).
  const publish = () => {
    if (!server.running) return;
    try {
      const folder = endpointsFolder(setupFolder());
      writeEndpoint(folder, { pid: process.pid, port: server.boundPort, tokenFile: server.tokenFile,
        folders: (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath) });
      endpoint = { folder, pid: process.pid };
    } catch (failure) {
      log.warn(`Endpoint file not written: ${String(failure)}`);
    }
  };

  context.subscriptions.push(
    sessions, operations, view, status, junit, steps,
    { dispose: () => dispatcher.dispose() },
    vscode.commands.registerCommand('agenticDebugger.setUp', () => setup.setUp()),
    vscode.commands.registerCommand('agenticDebugger.removeSetUp', () => setup.removeSetUp()),
    vscode.commands.registerCommand('agenticDebugger.checkSetUp', () => setup.showCheck()),
    vscode.commands.registerCommand('agenticDebugger.setUpCopilot', () => setup.setUpCopilot()),
    vscode.commands.registerCommand('agenticDebugger.removeCopilotSetup', () => setup.removeCopilotSetup()),
    vscode.commands.registerCommand('agenticDebugger.showActivity', () => view.show()),
    vscode.commands.registerCommand('agenticDebugger.openReport', async () => {
      const said = await view.openReport();
      if (said !== 'Opening the report') void vscode.window.showInformationMessage(`Agentic Debugger: ${said}`);
    }),
    vscode.commands.registerCommand('agenticDebugger.terminate', () => view.terminate()),
    vscode.commands.registerCommand('agenticDebugger.showLog', () => log.show()),
    vscode.workspace.onDidChangeWorkspaceFolders(() => publish()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('agenticDebugger.agentTools')) providerChanged.fire();
      if (e.affectsConfiguration('agenticDebugger.bridgePort')) {
        void vscode.window.showInformationMessage(
          'Agentic Debugger: the new port is used after a window reload. Run Set Up again so the agents use it too.',
          'Reload Window').then((a) => {
          if (a === 'Reload Window') void vscode.commands.executeCommand('workbench.action.reloadWindow');
        });
      }
    }),
  );

  // In the background: the bridge and the endpoint file, then the launcher refresh, then leftovers of an earlier
  // session (path 4).
  server.start().then(
    () => {
      problem = undefined;
      removeStale(endpointsFolder(setupFolder()));
      publish();
      showStatus();
      log.info(`Agentic Debugger ${version} (build ${build}): bridge on 127.0.0.1:${server.boundPort}`
        + (server.onFallbackPort ? ` (port ${port} belongs to another VS Code window)` : ''));
    },
    (failure: NodeJS.ErrnoException) => {
      problem = failure?.code === 'EADDRINUSE'
        ? `port ${port} is in use (another program). Agents debug in the window that has the port`
        : `bridge could not start: ${failure?.message ?? String(failure)}`;
      log.warn(problem);
      showStatus();
    },
  );
  void setup.refresh();
  const leftovers = setTimeout(() => {
    breakpoints.removeLeftovers().catch((failure) => log.warn(`Leftover cleanup failed: ${String(failure)}`));
  }, 5_000);
  context.subscriptions.push({ dispose: () => clearTimeout(leftovers) });
  showStatus();
}

export async function deactivate(): Promise<void> {
  if (endpoint) removeEndpoint(endpoint.folder, endpoint.pid);
  endpoint = undefined;
  await bridge?.close();
  bridge = undefined;
}
