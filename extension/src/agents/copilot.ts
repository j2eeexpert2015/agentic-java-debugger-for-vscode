// GitHub Copilot in VS Code (delivery 1b), only through documented mechanisms and only on the user's click:
//  - the MCP server: offered to Copilot by this extension's MCP server definition provider (VS Code API
//    lm.registerMcpServerDefinitionProvider); nothing is written to the user's mcp.json. VS Code asks the user to trust
//    the server the first time Copilot starts it.
//  - the skill: ~/.copilot/skills/vscode-debugger (a personal skill folder Copilot reads), with this extension's
//    marker file, so Remove deletes only our own folder;
//  - the custom agent "Agentic Debugger": .github/agents/agentic-debugger.agent.md in a workspace folder (the
//    documented workspace location); only written when the user asks, never over a file that is not ours.
// Pure Node apart from the provider in extension.ts: unit-tested without VS Code.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { SERVER_NAME } from '../setup/launcher';
import { SKILL_NAME } from './skill';

export const AGENT_FILE = join('.github', 'agents', 'agentic-debugger.agent.md');
/** The first line after the frontmatter of the agent file we write: recognises our own file. */
export const AGENT_MARKER = '<!-- Written by Agentic Debugger for Java (VS Code). Remove: Agentic Debugger: Remove GitHub Copilot Setup. -->';

export function copilotSkillFolder(home: string = homedir()): string {
  return join(home, '.copilot', 'skills', SKILL_NAME);
}

/** The custom agent's text: Copilot with the vscode-debugger tools and the skill's investigation contract. */
export function agentText(): string {
  return ['---',
    'name: Agentic Debugger',
    'description: Investigates Java and Spring Boot problems at runtime in VS Code\'s Java debugger with the '
      + `${SERVER_NAME} tools (breakpoints, real values, cleanup, live view and report).`,
    `tools: ['${SERVER_NAME}/*', 'read', 'search']`,
    '---',
    AGENT_MARKER,
    '',
    '# Agentic Debugger',
    '',
    `You investigate Java problems with the \`${SERVER_NAME}\` tools in VS Code's real Java debugger. Follow the`,
    `\`${SKILL_NAME}\` skill: begin an investigation, set a few precise breakpoints, start the program yourself`,
    '(`start_java_application`, `start_debug_session` or `start_junit_test`), observe the values with `wait_for_stop`,',
    'and always end with `finish_debug_investigation`, passing your complete analysis as `summary`.',
    '',
    '- Observe values in the debugger; never present source reasoning as runtime evidence.',
    '- Start a program once; after a timeout, check `list_debug_sessions` instead of starting it again.',
    '- Never change, remove or stop what the user made; the tools refuse it anyway.',
    '- Do not edit code unless the user asks. Give the report file path from the finish reply.',
    '- An HTTP request to the running program needs the user\'s go-ahead; ask for it and wait.',
    ''].join('\n');
}

export function agentFile(workspaceFolder: string): string {
  return join(workspaceFolder, AGENT_FILE);
}

/** True when the file is there and was written by us. */
export function isOurAgent(file: string): boolean {
  try {
    return readFileSync(file, 'utf8').includes(AGENT_MARKER);
  } catch {
    return false;
  }
}

/** Writes the agent file; refuses a file of the same name that is not ours. Returns whether it changed. */
export function writeAgent(file: string): boolean {
  if (existsSync(file) && !isOurAgent(file)) {
    throw new Error(`${file} exists and was not written by this extension; it was left unchanged`);
  }
  const text = agentText();
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return false;
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  writeFileSync(temp, text, 'utf8');
  renameSync(temp, file);
  return true;
}

/** Removes the agent file only if it is ours. */
export function removeAgent(file: string): boolean {
  if (!isOurAgent(file)) return false;
  rmSync(file, { force: true });
  return true;
}

/** The MCP server definition Copilot starts: the same launcher Claude Code uses. */
export function serverCommand(launcher: string, windows: boolean): { command: string; args: string[] } {
  return windows ? { command: 'cmd.exe', args: ['/d', '/c', launcher] } : { command: launcher, args: [] };
}
