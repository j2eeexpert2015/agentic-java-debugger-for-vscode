// Unit tests (no VS Code): launch steps, exception breakpoint decisions, endpoint files, other debugger servers,
// the Copilot agent file, the build stamp, restart ownership. OA-U1 to OA-U10.
import { strict as assert } from 'node:assert';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { agentText, AGENT_MARKER, isOurAgent, removeAgent, serverCommand, writeAgent } from '../../src/agents/copilot';
import { listedServers, otherDebuggers } from '../../src/agents/otherServers';
import { filtersFor, verdict, type AgentException } from '../../src/control/exceptions';
import { InvestigationRegistry } from '../../src/control/investigations';
import { EventLog } from '../../src/observe/events';
import { KEEP_FINISHED_MILLIS, LaunchSteps } from '../../src/observe/launchSteps';
import { parseStamp } from '../../src/setup/buildInfo';
import { removeStale, writeEndpoint } from '../../src/setup/endpoints';

test('OA-U1 launch steps: requested, resolving, started, Spring Boot ready; the page\'s own clock', () => {
  let now = 1_000;
  const events = new EventLog();
  let changes = 0;
  const steps = new LaunchSteps(events, () => changes++, () => now);
  steps.begin('Agentic Debugger - demo - App', 'App');
  assert.equal(steps.current()?.rows[1].state, 'running');
  now = 39_000;
  steps.started('s1');
  steps.returned();
  const rows = steps.current()!.rows;
  assert.equal(rows[1].state, 'done');
  assert.equal(rows[1].until! - rows[1].at, 38_000);
  events.add({ kind: 'process', at: now, session: 's1', pid: 4242 });
  events.add({ kind: 'output', at: now, session: 's1', category: 'stdout', text: 'Tomcat started on port 8085 (http)' });
  events.add({ kind: 'output', at: now, session: 'other', category: 'stdout', text: 'Started Other in 1.0 seconds' });
  assert.equal(steps.current()!.finished, false, 'another session\'s output changes nothing');
  events.add({ kind: 'output', at: now, session: 's1', category: 'stdout', text: 'Started DebuggingDemoApplication in 4.2 seconds' });
  const done = steps.current()!;
  assert.ok(done.finished);
  assert.ok(done.rows.some((r) => r.label.includes('Process 4242')));
  assert.ok(done.rows.some((r) => r.label.includes('port 8085')));
  assert.ok(done.rows[done.rows.length - 1].label.includes('started DebuggingDemoApplication in 4.2 s'));
  assert.ok(changes > 0);
  now += KEEP_FINISHED_MILLIS + 1;
  assert.equal(steps.current(), undefined, 'gone a minute after the start finished');
  steps.dispose();
});

test('OA-U2 launch steps: a failed start says what VS Code said', () => {
  const steps = new LaunchSteps(new EventLog(), () => undefined, () => 5);
  steps.begin('x', 'App');
  steps.failed('VS Code did not start it');
  const view = steps.current()!;
  assert.ok(view.finished);
  assert.equal(view.rows[1].state, 'failed');
  assert.equal(view.rows[1].note, 'VS Code did not start it');
});

const agent = (typeName: string, caught: boolean, uncaught: boolean): AgentException =>
  ({ typeName, caught, uncaught, investigationId: 'i', createdAt: 0 });

test('OA-U3 exception filters: the user\'s choice plus what the agent needs', () => {
  assert.deepEqual(filtersFor([], []), []);
  assert.deepEqual(filtersFor(['uncaught'], [agent('java.lang.IllegalStateException', true, false)]).sort(), ['caught', 'uncaught']);
});

test('OA-U4 exception stops: the user\'s switch keeps every stop; the agent\'s only its classes', () => {
  const list = [agent('java.lang.IllegalArgumentException', false, true)];
  assert.equal(verdict('java.lang.IllegalArgumentException', 'unhandled', [], list), 'keep');
  assert.equal(verdict('java.lang.NullPointerException', 'unhandled', [], list), 'skip');
  assert.equal(verdict('java.lang.IllegalArgumentException', 'always', [], list), 'skip', 'caught, but only uncaught asked');
  assert.equal(verdict('java.lang.NullPointerException', 'always', ['caught'], list), 'keep', 'the user\'s own switch');
  assert.equal(verdict(undefined, 'always', [], list), 'keep', 'unknown exception: never hidden');
});

test('OA-U5 endpoint files: written in one step, stale ones removed', () => {
  const folder = mkdtempSync(join(tmpdir(), 'agentdebug-'));
  const file = writeEndpoint(folder, { pid: 111, port: 50123, tokenFile: 'C:/t/bridge-50123.token', folders: ['C:/work/a'] });
  const written = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(written.port, 50123);
  assert.deepEqual(written.folders, ['C:/work/a']);
  writeFileSync(join(folder, '222.json'), '{"pid":222}');
  writeFileSync(join(folder, 'broken.json'), 'not json');
  assert.equal(removeStale(folder, (pid) => pid === 111), 2);
  assert.deepEqual(readdirSync(folder), ['111.json']);
  rmSync(folder, { recursive: true, force: true });
});

test('OA-U6 other debugger servers from "claude mcp list"', () => {
  const text = 'Checking MCP server health...\n\nvscode-debugger: cmd /c C:\\x\\start.cmd - ✓ Connected\n'
    + 'eclipse-debugger: cmd /c C:\\y\\start.cmd - ✗ Failed to connect\ndebugmcp: http://localhost:3001/mcp (HTTP) - ✓ Connected\n'
    + 'github: npx github - ✓ Connected\n';
  const names = listedServers(text);
  assert.deepEqual(names, ['vscode-debugger', 'eclipse-debugger', 'debugmcp', 'github']);
  assert.deepEqual(otherDebuggers(names, 'vscode-debugger'), ['eclipse-debugger', 'debugmcp']);
});

test('OA-U7 Copilot agent file: written with our marker, never over a file that is not ours, removed only if ours', () => {
  const folder = mkdtempSync(join(tmpdir(), 'agentdebug-'));
  const file = join(folder, '.github', 'agents', 'agentic-debugger.agent.md');
  assert.ok(agentText().includes("tools: ['vscode-debugger/*'"));
  assert.ok(writeAgent(file));
  assert.ok(isOurAgent(file));
  assert.equal(writeAgent(file), false, 'unchanged: nothing written');
  assert.ok(removeAgent(file));
  assert.ok(!existsSync(file));
  writeFileSync(file, '---\nname: Mine\n---\n');
  assert.throws(() => writeAgent(file));
  assert.equal(removeAgent(file), false);
  assert.ok(readFileSync(file, 'utf8').startsWith('---\nname: Mine'));
  assert.ok(!agentText().includes('undefined'));
  assert.ok(AGENT_MARKER.startsWith('<!--'));
  rmSync(folder, { recursive: true, force: true });
});

test('OA-U8 Copilot starts the same launcher as Claude Code', () => {
  assert.deepEqual(serverCommand('C:\\u\\.vscode-agentdebug\\start-mcp-server.cmd', true),
    { command: 'cmd.exe', args: ['/d', '/c', 'C:\\u\\.vscode-agentdebug\\start-mcp-server.cmd'] });
  assert.deepEqual(serverCommand('/home/u/.vscode-agentdebug/start-mcp-server.sh', false),
    { command: '/home/u/.vscode-agentdebug/start-mcp-server.sh', args: [] });
});

test('OA-U9 build stamp as the report module writes it', () => {
  assert.equal(parseStamp('commit=3f2c1a9\nchanges=false\n'), '3f2c1a9');
  assert.equal(parseStamp('#x\ncommit=3f2c1a9\nchanges=true\n'), '3f2c1a9 + changes');
  assert.equal(parseStamp('commit=unknown\n'), 'unknown');
});

test('OA-U10 restart replaces only the investigation\'s own launch; the old one is still checked at cleanup', () => {
  const registry = new InvestigationRegistry<string>(() => 60_000);
  const inv = registry.begin('NORMAL');
  inv.recordLaunch('App', 'old', true);
  inv.replaceOwnedLaunch('App', 'old', 'new');
  assert.equal(inv.ownedLaunch(), 'new');
  assert.deepEqual(inv.runs(), ['old']);
  const borrowed = registry.begin('NORMAL');
  borrowed.recordLaunch('User', 'theirs', false);
  assert.throws(() => borrowed.replaceOwnedLaunch('User', 'theirs', 'x'));
});
