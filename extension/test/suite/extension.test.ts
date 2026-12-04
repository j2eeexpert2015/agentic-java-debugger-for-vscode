// Tests inside a real VS Code (npm run test:vscode): the extension activates, its commands exist, and the bridge
// answers the MCP server's questions on its own port. EX-I1 to EX-I4.
// A full debug run with Claude Code is part of the manual try-out (docs/development.md, "Manual try-out").
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import * as vscode from 'vscode';

const PORT = 18766;
const ID = 'learningfromexperience.agentic-debugger-java';

function send(line: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(PORT, '127.0.0.1', () => socket.write(line + '\n'));
    let data = '';
    socket.setEncoding('utf8');
    socket.on('data', (d) => { data += d; });
    socket.on('end', () => resolve(data.trim()));
    socket.on('error', reject);
  });
}

async function bridgeUp(): Promise<void> {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await send('PING')) === 'PONG') return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('bridge did not start');
}

suite('Agentic Debugger for Java', () => {
  suiteSetup(async () => {
    const extension = vscode.extensions.getExtension(ID);
    assert.ok(extension, 'extension installed');
    await extension.activate();
    await bridgeUp();
  });

  test('EX-I1 the commands are registered', async () => {
    const commands = await vscode.commands.getCommands(true);
    for (const c of ['setUp', 'removeSetUp', 'checkSetUp', 'setUpCopilot', 'removeCopilotSetup', 'showActivity',
      'openReport', 'terminate', 'showLog']) {
      assert.ok(commands.includes(`agenticDebugger.${c}`), c);
    }
  });

  test('EX-I2 GET_CAPABILITIES names VS Code and the supported commands', async () => {
    const token = readFileSync(join(homedir(), '.vscode-agentdebug', `bridge-${PORT}.token`), 'utf8');
    const reply = JSON.parse(await send(`AUTH ${token} GET_CAPABILITIES`));
    assert.equal(reply.status, 'success');
    assert.equal(reply.ide, 'VS Code');
    assert.equal(reply.liveFormat, 'model');
    for (const c of ['BEGIN_INVESTIGATION', 'FINISH_INVESTIGATION', 'SET_BREAKPOINT', 'START_JAVA_APPLICATION', 'WAIT_FOR_STOP',
      'SET_EXCEPTION_BREAKPOINT', 'LIST_JUNIT_TESTS', 'START_JUNIT_TEST', 'GET_JUNIT_RESULTS', 'LIST_RUN_CONFIGURATIONS',
      'START_DEBUG', 'RESTART_DEBUG', 'SET_STEP_FILTERS']) {
      assert.ok(reply.commands.includes(c), c);
    }
  });

  test('EX-I3 an investigation begins and finishes with nothing to clean up', async () => {
    const token = readFileSync(join(homedir(), '.vscode-agentdebug', `bridge-${PORT}.token`), 'utf8');
    const begun = JSON.parse(await send(`AUTH ${token} BEGIN_INVESTIGATION ${Buffer.from('NORMAL').toString('base64url')}`));
    assert.equal(begun.status, 'success');
    const id = Buffer.from(begun.investigationId).toString('base64url');
    const finished = JSON.parse(await send(`AUTH ${token} FINISH_INVESTIGATION ${id}`));
    assert.equal(finished.status, 'success');
    assert.equal(finished.ownBreakpointsLeft, 0);
    assert.equal(finished.completed, true);
    const again = JSON.parse(await send(`AUTH ${token} FINISH_INVESTIGATION ${id}`));
    assert.match(again.message, /Unknown investigationId/);
  });

  test('EX-I4 exception breakpoints: set, listed as the agent\'s, removed; a second one for the same class is refused', async () => {
    const token = readFileSync(join(homedir(), '.vscode-agentdebug', `bridge-${PORT}.token`), 'utf8');
    const enc = (t: string) => Buffer.from(t).toString('base64url');
    const type = 'java.lang.IllegalStateException';
    const set = JSON.parse(await send(`AUTH ${token} SET_EXCEPTION_BREAKPOINT ${enc(type)} ${enc('false')} ${enc('true')}`));
    assert.equal(set.status, 'success');
    const again = JSON.parse(await send(`AUTH ${token} SET_EXCEPTION_BREAKPOINT ${enc(type)} ${enc('false')} ${enc('true')}`));
    assert.equal(again.status, 'error');
    const listed = JSON.parse(await send(`AUTH ${token} LIST_EXCEPTION_BREAKPOINTS`));
    assert.ok(listed.breakpoints.some((b: { exceptionName: string; owner: string }) => b.exceptionName === type && b.owner === 'agent'));
    const removed = JSON.parse(await send(`AUTH ${token} REMOVE_EXCEPTION_BREAKPOINT ${enc(type)}`));
    assert.equal(removed.removed, true);
  });
});
