// Set Up, Remove Setup and Check Setup. Nothing outside VS Code is written without the user's explicit Set Up:
// the command lists what it will write and asks first. Check Setup says "set up properly" only when every item is
// fine (Eclipse OPEN-69 rule) and names what to do otherwise.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { disabledFolders, getEntry, isCurrent, failedToConnect, register, runClaude, unregister } from '../agents/claude';
import { agentFile, copilotSkillFolder, isOurAgent, removeAgent, writeAgent } from '../agents/copilot';
import { DEBUGMCP_EXTENSION, listedServers, otherDebuggers } from '../agents/otherServers';
import { installSkill, removeSkill, skillCurrent, skillFolder } from '../agents/skill';
import { findJava } from './java';
import {
  JAR_NAME, launcherCurrent, launcherName, removeLauncher, setupFolder, SERVER_NAME, writeLauncher,
} from './launcher';

export interface SetupContext {
  extensionPath: string;
  port(): number;
  /** The port this window's bridge listens on (another one when a second window has the configured port). */
  boundPort(): number;
  bridgeState(): { running: boolean; problem?: string };
  log: vscode.LogOutputChannel;
  /** This extension's build stamp (git commit). */
  build: string;
  /** GitHub Copilot set up (the MCP server offered to Copilot); kept by VS Code across restarts. */
  copilot: { enabled(): boolean; set(on: boolean): Promise<void> };
  /** The tool layer the agent uses (agenticDebugger.agentTools). */
  agentTools(): string;
}

const WINDOWS = process.platform === 'win32';

/** Folders where Claude Code has our server disabled (~/.claude.json, read only); [] when the file is missing. */
function claudeDisabled(folders: string[]): string[] {
  try {
    return disabledFolders(readFileSync(join(homedir(), '.claude.json'), 'utf8'), folders, WINDOWS);
  } catch {
    return [];
  }
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

export class SetupManager {
  constructor(private readonly ctx: SetupContext) {}

  private get bundledJar(): string {
    return join(this.ctx.extensionPath, 'server', 'agentic-debugger-mcp.jar');
  }

  private get bundledSkill(): string {
    return join(this.ctx.extensionPath, 'skill');
  }

  /**
   * At every start, after a Set Up was done: rewrites the launcher if Java, the port or the extension changed, so
   * the agents' entries keep working. Writes nothing when Set Up was never run.
   */
  async refresh(): Promise<void> {
    const folder = setupFolder();
    if (!existsSync(join(folder, launcherName(WINDOWS)))) return;
    const java = await findJava();
    if (!java.found) {
      this.ctx.log.warn('Java 21 or later not found; the launcher was not refreshed. Run Agentic Debugger: Check Setup.');
      return;
    }
    try {
      const result = writeLauncher(folder, this.bundledJar, java.found.path, this.ctx.port(), WINDOWS);
      for (const file of result.written) this.ctx.log.info(`Refreshed ${file}`);
      if (result.jarInUse) this.ctx.log.warn('The MCP server jar is in use by a running agent; the new one is used after the agent restarts.');
    } catch (failure) {
      this.ctx.log.error(`Could not refresh the launcher: ${String(failure)}`);
    }
  }

  async setUp(): Promise<void> {
    const java = await findJava();
    if (!java.found) {
      const action = await vscode.window.showErrorMessage(
        'Agentic Debugger: Java 21 or later is needed to run the MCP server and was not found. Install a JDK 21+, or set '
          + '"agenticDebugger.javaHome".', 'Open Settings', 'Show Log');
      for (const line of java.tried) this.ctx.log.info(`Java: ${line}`);
      if (action === 'Open Settings') void vscode.commands.executeCommand('workbench.action.openSettings', 'agenticDebugger.javaHome');
      if (action === 'Show Log') this.ctx.log.show();
      return;
    }
    const folder = setupFolder();
    const skill = skillFolder();
    const detail = [
      `1. The MCP server and its launcher in ${folder}`,
      `2. Claude Code entry "${SERVER_NAME}" (user level), with "claude mcp add"`,
      `3. The ${SERVER_NAME} skill in ${skill}`,
      '',
      `Java: ${java.found.path} (Java ${java.found.version}). Nothing else is changed; Remove Setup takes it all back.`,
    ].join('\n');
    const choice = await vscode.window.showInformationMessage('Agentic Debugger: Set Up writes these files', { modal: true, detail }, 'Set Up');
    if (choice !== 'Set Up') return;

    const lines: string[] = [];
    let problems = 0;
    let launcher = '';
    try {
      const result = writeLauncher(folder, this.bundledJar, java.found.path, this.ctx.port(), WINDOWS);
      launcher = result.launcher;
      lines.push(`Launcher: ${launcher}`);
      if (result.jarInUse) lines.push('The MCP server jar is in use by a running agent: restart it (exit claude) to use the new version.');
    } catch (failure) {
      void vscode.window.showErrorMessage(`Agentic Debugger: could not write the launcher: ${String(failure)}`);
      return;
    }
    const added = await register(launcher, WINDOWS);
    if (added.missing) {
      problems++;
      lines.push('Claude Code command line not found on the PATH. Install Claude Code, then run Set Up again.');
    } else if (added.code !== 0) {
      problems++;
      lines.push(`Claude Code registration failed: ${added.text}`);
    } else {
      lines.push(`Claude Code: "${SERVER_NAME}" registered (${added.text === 'already registered' ? 'already current' : 'added'})`);
    }
    try {
      installSkill(this.bundledSkill, skill);
      lines.push(`Skill: ${skill}`);
    } catch (failure) {
      problems++;
      lines.push(`Skill not installed: ${String(failure)}`);
    }
    for (const line of lines) this.ctx.log.info(`Set Up: ${line}`);
    const summary = problems === 0
      ? 'Agentic Debugger is set up. In your Java project, open a terminal, run "claude" (restart it if it was running) and describe a bug.'
      : `Agentic Debugger: Set Up finished with ${problems} problem(s): ${lines.filter((l) => /not|fail/i.test(l)).join(' ')}`;
    const show = await (problems === 0 ? vscode.window.showInformationMessage(summary, 'Show Log')
      : vscode.window.showWarningMessage(summary, 'Show Log'));
    if (show === 'Show Log') this.ctx.log.show();
  }

  async removeSetUp(): Promise<void> {
    const choice = await vscode.window.showWarningMessage('Agentic Debugger: remove the setup?', {
      modal: true,
      detail: `Removes the Claude Code entry "${SERVER_NAME}", the skill in ${skillFolder()} and the launcher in ${setupFolder()}.`,
    }, 'Remove');
    if (choice !== 'Remove') return;
    const lines: string[] = [];
    const removed = await unregister();
    lines.push(removed.missing ? 'Claude Code command line not found; its entry was not removed'
      : removed.code === 0 ? `Claude Code entry "${SERVER_NAME}" removed` : `Claude Code entry: ${removed.text}`);
    lines.push(removeSkill(skillFolder()) ? 'Skill removed' : 'No skill of this extension to remove');
    const files = removeLauncher(setupFolder());
    lines.push(files.length > 0 ? `Removed ${files.join(', ')}` : 'No launcher to remove');
    for (const line of lines) this.ctx.log.info(`Remove Setup: ${line}`);
    void vscode.window.showInformationMessage(`Agentic Debugger: ${lines.join('. ')}.`);
  }

  /**
   * GitHub Copilot: offers the MCP server to Copilot (this extension's server definition provider), installs the skill
   * for Copilot and, if the user ticks it, the "Agentic Debugger" agent in a workspace folder. Shows everything first.
   */
  async setUpCopilot(): Promise<void> {
    if (!existsSync(join(setupFolder(), launcherName(WINDOWS)))) {
      const go = await vscode.window.showWarningMessage('Agentic Debugger: run Set Up first (it puts the MCP server in place).',
        'Set Up');
      if (go === 'Set Up') await this.setUp();
      if (!existsSync(join(setupFolder(), launcherName(WINDOWS)))) return;
    }
    const folders = vscode.workspace.workspaceFolders ?? [];
    const agentChoice = 'Also add the "Agentic Debugger" agent to this workspace';
    const pick = await vscode.window.showQuickPick([
      { label: 'Set up GitHub Copilot', description: 'MCP server and skill', picked: true, alwaysShow: true },
      ...(folders.length > 0 ? [{ label: agentChoice, description: `${agentFile(folders[0].uri.fsPath)}`, picked: false }] : []),
    ], { canPickMany: true, title: 'Agentic Debugger: Set Up GitHub Copilot',
      placeHolder: 'The server is offered to Copilot by this extension (no settings file is changed); the skill goes to '
        + `${copilotSkillFolder()}` });
    if (!pick || pick.length === 0) return;
    const lines: string[] = [];
    let problems = 0;
    try {
      installSkill(this.bundledSkill, copilotSkillFolder());
      lines.push(`Skill: ${copilotSkillFolder()}`);
    } catch (failure) {
      problems++;
      lines.push(`Skill not installed: ${String(failure)}`);
    }
    if (pick.some((p) => p.label === agentChoice) && folders.length > 0) {
      try {
        const file = agentFile(folders[0].uri.fsPath);
        lines.push(writeAgent(file) ? `Agent: ${file}` : `Agent already current: ${file}`);
      } catch (failure) {
        problems++;
        lines.push(`Agent not written: ${String(failure)}`);
      }
    }
    await this.ctx.copilot.set(true);
    lines.push(`MCP server "${SERVER_NAME}" offered to Copilot`);
    for (const line of lines) this.ctx.log.info(`Set Up GitHub Copilot: ${line}`);
    const message = problems === 0
      ? 'Agentic Debugger: GitHub Copilot is set up. In Copilot Chat choose the "Agentic Debugger" agent (or Agent mode), '
        + 'describe a bug, and allow the vscode-debugger server when VS Code asks. To keep our tools out of Copilot\'s own '
        + 'Agent mode, untick vscode-debugger in its tool picker.'
      : `Agentic Debugger: Set Up GitHub Copilot finished with ${problems} problem(s); see the log.`;
    const show = await (problems === 0 ? vscode.window.showInformationMessage(message, 'Show Log')
      : vscode.window.showWarningMessage(message, 'Show Log'));
    if (show === 'Show Log') this.ctx.log.show();
  }

  async removeCopilotSetup(): Promise<void> {
    const choice = await vscode.window.showWarningMessage('Agentic Debugger: remove the GitHub Copilot setup?', {
      modal: true,
      detail: `Stops offering "${SERVER_NAME}" to Copilot and removes the skill in ${copilotSkillFolder()} and the `
        + '"Agentic Debugger" agent files this extension wrote. Files you made are left alone.',
    }, 'Remove');
    if (choice !== 'Remove') return;
    await this.ctx.copilot.set(false);
    const lines = [`"${SERVER_NAME}" no longer offered to Copilot`];
    lines.push(removeSkill(copilotSkillFolder()) ? 'Copilot skill removed' : 'No Copilot skill of this extension to remove');
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      const file = agentFile(folder.uri.fsPath);
      if (removeAgent(file)) lines.push(`Removed ${file}`);
    }
    for (const line of lines) this.ctx.log.info(`Remove GitHub Copilot Setup: ${line}`);
    void vscode.window.showInformationMessage(`Agentic Debugger: ${lines.join('. ')}.`);
  }

  /** Every item that must be right for an agent to debug in this window. */
  async check(): Promise<{ ok: boolean; lines: string[] }> {
    const lines: string[] = [];
    let ok = true;
    const bad = (line: string) => {
      ok = false;
      lines.push(`NOT OK  ${line}`);
    };
    const good = (line: string) => lines.push(`OK      ${line}`);

    const java = await findJava();
    if (java.found) good(`Java ${java.found.version}: ${java.found.path} (${java.found.source})`);
    else bad(`Java 21 or later not found (${java.tried.join('; ') || 'nothing found'})`);

    for (const id of ['redhat.java', 'vscjava.vscode-java-debug']) {
      const extension = vscode.extensions.getExtension(id);
      if (extension) good(`Extension ${id} ${extension.packageJSON?.version ?? ''}`.trim());
      else bad(`Extension ${id} is not installed (install the Extension Pack for Java)`);
    }

    const bridge = this.ctx.bridgeState();
    if (bridge.running) good(`Bridge listening on 127.0.0.1:${this.ctx.port()}`);
    else bad(`Bridge not running: ${bridge.problem ?? 'unknown reason'}`);

    const folder = setupFolder();
    const launcher = join(folder, launcherName(WINDOWS));
    if (!existsSync(launcher)) bad('Not set up yet: run Agentic Debugger: Set Up');
    else if (java.found && !launcherCurrent(folder, java.found.path, this.ctx.port(), WINDOWS)) {
      bad(`Launcher ${launcher} is out of date: run Agentic Debugger: Set Up`);
    } else good(`Launcher ${launcher}`);

    const claude = await getEntry();
    if (claude.result.missing) bad('Claude Code command line not found on the PATH');
    else if (!claude.entry) bad(`Claude Code has no "${SERVER_NAME}" entry: run Agentic Debugger: Set Up`);
    else if (!isCurrent(claude.entry, launcher, WINDOWS)) bad(`Claude Code entry "${SERVER_NAME}" does not start ${launcher}: run Set Up`);
    else if (failedToConnect(claude.entry)) bad(`Claude Code cannot start "${SERVER_NAME}" (${claude.entry.status}); see the log`);
    else {
      // /mcp "Disable" is kept per folder in ~/.claude.json and "claude mcp get" still reports Connected for it
      const off = claudeDisabled((vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath));
      if (off.length > 0) {
        bad(`Claude Code has "${SERVER_NAME}" disabled for ${off.join(', ')}: in claude type /mcp, pick ${SERVER_NAME}, `
          + 'choose Enable, then start claude again');
      } else good(`Claude Code entry "${SERVER_NAME}"${claude.entry.status ? ` (${claude.entry.status})` : ''}`);
    }

    if (skillCurrent(this.bundledSkill, skillFolder())) good(`Skill ${skillFolder()}`);
    else bad(`Skill missing or out of date in ${skillFolder()}: run Set Up`);

    const info = (line: string) => lines.push(`INFO    ${line}`);
    const tools = this.ctx.agentTools();
    if (tools === 'ours') good('Debugger tools for the agent: this extension\'s (agenticDebugger.agentTools = ours)');
    else bad(`agenticDebugger.agentTools = ${tools}: recording another tool layer comes in a later delivery; set it to "ours"`);
    // JUnit runner (fix round 1d): which one start_junit_test uses, and what the ide runner needs.
    const runner = vscode.workspace.getConfiguration('agenticDebugger').get<string>('junitRunner', 'ide');
    if (runner === 'build') {
      good('JUnit runner: build (Maven/Gradle with the build\'s own configuration; agenticDebugger.junitRunner)');
    } else {
      const launcherJar = join(this.ctx.extensionPath, 'server', 'agentic-junit-launcher.jar');
      const bundledFolder = join(this.ctx.extensionPath, 'server', 'junit');
      const bundled = existsSync(bundledFolder)
        ? readdirSync(bundledFolder).map((n) => /^junit-platform-launcher-(.+)\.jar$/.exec(n)?.[1]).filter((v): v is string => !!v)
        : [];
      const redhat = vscode.extensions.getExtension('redhat.java');
      if (!existsSync(launcherJar)) bad(`JUnit runner ide: the extension's launcher is missing (${launcherJar}); reinstall the extension`);
      else if (!redhat) bad('JUnit runner ide needs "Language Support for Java by Red Hat" (test class path); or set agenticDebugger.junitRunner to build');
      else {
        good(`JUnit runner: ide (like the IDE's Debug Test; JUnit 5). Test class path from Red Hat Java `
          + `${redhat.packageJSON?.version ?? ''}; bundled JUnit launchers ${bundled.join(', ') || 'none'}`);
      }
    }
    if (this.ctx.boundPort() !== this.ctx.port() && bridge.running) {
      info(`Port ${this.ctx.port()} belongs to another VS Code window; this window listens on ${this.ctx.boundPort()} and the `
        + 'agent reaches it through its endpoint file (an agent started in this window\'s folder)');
    }

    // Builds: this extension, and the MCP server jar the agents start (an agent still running keeps the old one).
    const staged = join(folder, JAR_NAME);
    const stagedCurrent = existsSync(staged) && existsSync(this.bundledJar) && sha256(staged) === sha256(this.bundledJar);
    if (!existsSync(staged)) info(`Extension build ${this.ctx.build}; no MCP server jar staged yet (Set Up)`);
    else if (stagedCurrent) good(`Extension build ${this.ctx.build}; the agents start the same build's MCP server`);
    else bad(`The MCP server jar in ${folder} is older than this extension's (an agent still runs it): exit claude and run Set Up`);

    // Other debugger tools the agent could use instead of ours (one tool layer at a time, plan section 1.1).
    if (!claude.result.missing) {
      const listed = await runClaude(['mcp', 'list'], 60_000);
      const others = listed.code === 0 ? otherDebuggers(listedServers(listed.text), SERVER_NAME) : [];
      if (others.length > 0) {
        info(`Claude Code also has ${others.join(', ')}: the agent may pick those tools; in VS Code it should use `
          + `${SERVER_NAME} (the skill says so; remove the others with "claude mcp remove" if they confuse it)`);
      }
    }
    if (vscode.extensions.getExtension(DEBUGMCP_EXTENSION)) {
      info('The DebugMCP extension is installed: an agent connected to it could drive the debugger with its tools; '
        + 'investigations, cleanup and reports come only with ours');
    }

    // GitHub Copilot (optional).
    if (this.ctx.copilot.enabled()) {
      good(`GitHub Copilot: "${SERVER_NAME}" offered to Copilot by this extension (VS Code asks once to trust it)`);
      if (skillCurrent(this.bundledSkill, copilotSkillFolder())) good(`Copilot skill ${copilotSkillFolder()}`);
      else bad(`Copilot skill missing or out of date in ${copilotSkillFolder()}: run Set Up GitHub Copilot`);
      const agents = (vscode.workspace.workspaceFolders ?? []).map((f) => agentFile(f.uri.fsPath)).filter((f) => isOurAgent(f));
      if (agents.length > 0) good(`Copilot agent "Agentic Debugger": ${agents.join(', ')}`);
      else info('No "Agentic Debugger" agent in this workspace (optional: Set Up GitHub Copilot adds one)');
    }

    return { ok, lines };
  }

  async showCheck(): Promise<void> {
    const { ok, lines } = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Agentic Debugger: checking the setup' },
      () => this.check());
    this.ctx.log.info('Check Setup:');
    for (const line of lines) this.ctx.log.info(`  ${line}`);
    const first = lines.find((l) => l.startsWith('NOT OK'));
    const message = ok ? 'Agentic Debugger is set up properly.' : `Agentic Debugger: ${first?.substring(8) ?? 'not set up'}`;
    const action = await (ok ? vscode.window.showInformationMessage(message, 'Show Log')
      : vscode.window.showWarningMessage(message, 'Set Up', 'Show Log'));
    if (action === 'Set Up') await this.setUp();
    if (action === 'Show Log') this.ctx.log.show();
  }
}
