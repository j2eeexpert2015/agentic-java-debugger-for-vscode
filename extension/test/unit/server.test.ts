// Unit tests (no VS Code): the bridge server over a real loopback socket. SV-U1 to SV-U4.
import { strict as assert } from 'node:assert';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BridgeServer, tokenFileName } from '../../src/bridge/server';

function send(port: number, line: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => socket.write(line + '\n'));
    let data = '';
    socket.setEncoding('utf8');
    socket.on('data', (d) => { data += d; });
    socket.on('end', () => resolve(data.replace(/\n$/, '')));
    socket.on('error', reject);
  });
}

async function started(dispatch = async (c: string) => `{"status":"success","command":"${c}"}`) {
  const folder = mkdtempSync(join(tmpdir(), 'agentdebug-'));
  const server = new BridgeServer({ port: 0, tokenDirectory: folder, dispatch, activityModel: () => '{"status":"success"}', log: () => undefined });
  await server.start();
  const token = readFileSync(server.tokenFile, 'utf8');
  return { server, folder, token, port: server.boundPort };
}

test('SV-U1 PING answers PONG without a token', async () => {
  const { server, folder, port } = await started();
  assert.equal(await send(port, 'PING'), 'PONG');
  await server.close();
  rmSync(folder, { recursive: true, force: true });
});

test('SV-U2 commands need the token from the token file', async () => {
  const { server, folder, token, port } = await started();
  assert.equal(JSON.parse(await send(port, 'GET_THREADS x')).message, 'Authentication required');
  assert.equal(JSON.parse(await send(port, 'AUTH wrong GET_THREADS x')).message, 'Invalid authentication token');
  assert.equal(await send(port, `AUTH ${token} GET_THREADS x`), '{"status":"success","command":"GET_THREADS x"}');
  await server.close();
  rmSync(folder, { recursive: true, force: true });
});

test('SV-U3 the live-view model goes to its own handler, outside the lanes', async () => {
  let dispatched = 0;
  const { server, folder, token, port } = await started(async () => { dispatched++; return '{"status":"success"}'; });
  assert.equal(await send(port, `AUTH ${token} ACTIVITY_MODEL eyJpZCI6IngifQ`), '{"status":"success"}');
  assert.equal(dispatched, 0);
  await server.close();
  rmSync(folder, { recursive: true, force: true });
});

test('SV-U4 close removes this window\'s token file; the file name follows the MCP server\'s rule', async () => {
  const { server, folder } = await started();
  const file = server.tokenFile;
  assert.ok(existsSync(file));
  await server.close();
  assert.ok(!existsSync(file));
  assert.equal(tokenFileName(8765), 'bridge.token');
  assert.equal(tokenFileName(8766), 'bridge-8766.token');
  rmSync(folder, { recursive: true, force: true });
});

test('SV-U5 a second window whose port is taken listens on a free port, only when allowed (several windows)', async () => {
  const first = await started();
  const folder = mkdtempSync(join(tmpdir(), 'agentdebug-'));
  const strict = new BridgeServer({ port: first.port, tokenDirectory: folder, dispatch: async () => '{}', log: () => undefined });
  await assert.rejects(strict.start(), (e: NodeJS.ErrnoException) => e.code === 'EADDRINUSE');
  const second = new BridgeServer({ port: first.port, tokenDirectory: folder, dispatch: async () => '{}',
    log: () => undefined, fallbackToFreePort: true });
  await second.start();
  assert.notEqual(second.boundPort, first.port);
  assert.ok(second.onFallbackPort);
  assert.ok(second.tokenFile.endsWith(tokenFileName(second.boundPort)));
  assert.equal(await send(second.boundPort, 'PING'), 'PONG');
  await second.close();
  await first.server.close();
  rmSync(folder, { recursive: true, force: true });
  rmSync(first.folder, { recursive: true, force: true });
});
