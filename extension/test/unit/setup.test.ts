// Unit tests (no VS Code): launcher text, Claude Code entry checks, skill copy, output window, Claude's per-folder Disable. SU-U1 to SU-U7.
import { strict as assert } from 'node:assert';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { addArguments, disabledFolders, isCurrent, parseEntry } from '../../src/agents/claude';
import { launcherCurrent, launcherText, writeLauncher } from '../../src/setup/launcher';
import { installSkill, removeSkill, skillCurrent } from '../../src/agents/skill';
import { OutputWindow } from '../../src/observe/outputWindow';

test('SU-U1 Windows launcher: settings for the MCP server, % doubled, CRLF, java -jar with arguments', () => {
  const text = launcherText('C:\\Java 21\\bin\\java.exe', 'C:\\Users\\a%b\\.vscode-agentdebug\\agentic-debugger-mcp.jar', 8766,
    'C:\\Users\\a%b\\.vscode-agentdebug', true);
  assert.ok(text.startsWith('@echo off\r\n'));
  assert.ok(text.includes('set "AGENTDEBUG_PORT=8766"\r\n'));
  assert.ok(text.includes('set "AGENTDEBUG_TOKEN_DIR=C:\\Users\\a%%b\\.vscode-agentdebug"'));
  assert.ok(text.includes('set "AGENTDEBUG_LIVE_FORMAT=model"'));
  assert.ok(text.includes('set "AGENTDEBUG_SERVER_NAME=vscode-debugger"'));
  assert.ok(text.includes('set "AGENTDEBUG_ENDPOINTS_DIR=C:\\Users\\a%%b\\.vscode-agentdebug'), text);
  assert.ok(text.includes('"C:\\Java 21\\bin\\java.exe" -jar "C:\\Users\\a%%b\\.vscode-agentdebug\\agentic-debugger-mcp.jar" %*\r\n'));
});

test('SU-U2 shell launcher: exported settings, exec java, quotes kept', () => {
  const text = launcherText("/opt/it's/java", '/home/a/.vscode-agentdebug/agentic-debugger-mcp.jar', 8766, '/home/a/.vscode-agentdebug', false);
  assert.ok(text.startsWith('#!/bin/sh\n'));
  assert.ok(text.includes("export AGENTDEBUG_IDE='VS Code'"));
  assert.ok(text.includes("exec '/opt/it'\\''s/java' -jar '/home/a/.vscode-agentdebug/agentic-debugger-mcp.jar' \"$@\""));
});

test('SU-U3 writeLauncher writes only what differs and reports it', () => {
  const folder = mkdtempSync(join(tmpdir(), 'agentdebug-'));
  const jar = join(folder, 'bundled.jar');
  writeFileSync(jar, 'jar-v1');
  const target = join(folder, 'setup');
  const first = writeLauncher(target, jar, '/usr/bin/java', 8766, false);
  assert.equal(first.written.length, 2);
  assert.equal(writeLauncher(target, jar, '/usr/bin/java', 8766, false).written.length, 0, 'unchanged: nothing written');
  assert.ok(launcherCurrent(target, '/usr/bin/java', 8766, false));
  assert.ok(!launcherCurrent(target, '/usr/bin/java', 8767, false), 'another port: out of date');
  writeFileSync(jar, 'jar-v2');
  assert.deepEqual(writeLauncher(target, jar, '/usr/bin/java', 8766, false).written, [join(target, 'agentic-debugger-mcp.jar')]);
  assert.equal(readFileSync(join(target, 'agentic-debugger-mcp.jar'), 'utf8'), 'jar-v2');
  rmSync(folder, { recursive: true, force: true });
});

test('SU-U4 Claude Code entry: parsed from "claude mcp get", current only for our launcher', () => {
  const entry = parseEntry('vscode-debugger:\n  Scope: User config (available in all your projects)\n  Status: \u2713 Connected\n'
    + '  Type: stdio\n  Command: cmd\n  Args: /c C:\\Users\\A B\\.vscode-agentdebug\\start-mcp-server.cmd\n');
  assert.equal(entry.type, 'stdio');
  assert.ok(isCurrent(entry, 'C:\\Users\\A B\\.vscode-agentdebug\\start-mcp-server.cmd', true));
  assert.ok(isCurrent(entry, 'c:/users/a b/.vscode-agentdebug/start-mcp-server.cmd', true), 'case and slashes do not matter on Windows');
  assert.ok(!isCurrent(entry, 'C:\\other\\start-mcp-server.cmd', true));
  assert.deepEqual(addArguments('L.cmd', true).slice(-4), ['--', 'cmd', '/c', 'L.cmd']);
  assert.deepEqual(addArguments('/h/L.sh', false).slice(-2), ['--', '/h/L.sh']);
});

test('SU-U5 skill: copied where it differs, never over a folder that is not ours, removed only if ours', () => {
  const folder = mkdtempSync(join(tmpdir(), 'agentdebug-'));
  const bundled = join(folder, 'bundled');
  mkdirSync(join(bundled, 'references'), { recursive: true });
  writeFileSync(join(bundled, 'SKILL.md'), 'skill v1');
  writeFileSync(join(bundled, 'references', 'a.md'), 'a');
  const target = join(folder, 'installed');
  assert.equal(installSkill(bundled, target).length, 2);
  assert.ok(skillCurrent(bundled, target));
  assert.equal(installSkill(bundled, target).length, 0);
  const foreign = join(folder, 'foreign');
  mkdirSync(foreign);
  writeFileSync(join(foreign, 'SKILL.md'), 'mine');
  assert.throws(() => installSkill(bundled, foreign), /not made by this extension/);
  assert.equal(removeSkill(foreign), false);
  assert.equal(removeSkill(target), true);
  assert.ok(!existsSync(target));
  rmSync(folder, { recursive: true, force: true });
});

test('SU-U6 output window: full text up to 8000 characters, then head, marker and tail with the true count', () => {
  const w = new OutputWindow();
  w.append('x'.repeat(3000));
  w.append('y'.repeat(3000));
  assert.equal(w.text(), 'x'.repeat(3000) + 'y'.repeat(3000));
  w.append('z'.repeat(10_000));
  assert.equal(w.length, 16_000);
  const text = w.text();
  assert.ok(text.startsWith('x'.repeat(3000) + 'y'.repeat(1000) + '\n[... 8000 characters omitted ...]\n'));
  assert.ok(text.endsWith('z'.repeat(4000)));
});

test('SU-U7 Claude /mcp Disable: found per folder in ~/.claude.json (any separators, Windows case) and at top level', () => {
  const json = JSON.stringify({
    mcpServers: { 'vscode-debugger': {} },
    projects: {
      'C:/All_GitHub_Desktop/agentic-debugging-demo-applications': { disabledMcpServers: ['vscode-debugger'] },
      'C:/Other': { disabledMcpServers: ['eclipse-debugger'] },
      'C:/NotOpen': { disabledMcpServers: ['vscode-debugger'] },
    },
  });
  const folders = ['c:\\All_GitHub_Desktop\\agentic-debugging-demo-applications\\', 'C:\\Other'];
  assert.deepEqual(disabledFolders(json, folders, true), [folders[0]]);
  assert.deepEqual(disabledFolders(json, folders, false), [], 'other systems compare exactly');
  assert.deepEqual(disabledFolders(JSON.stringify({ disabledMcpServers: ['vscode-debugger'] }), folders, true), ['(all folders)']);
  assert.deepEqual(disabledFolders('not json', folders, true), []);
  assert.deepEqual(disabledFolders(JSON.stringify({ projects: { x: null } }), folders, true), []);
});
