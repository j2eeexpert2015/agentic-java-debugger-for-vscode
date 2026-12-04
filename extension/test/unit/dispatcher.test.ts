// Unit tests (no VS Code): lanes, deadlines, BUSY/TIMEOUT and GET_OPERATION, as ADR-006. DI-U1 to DI-U6.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Dispatcher, type DispatcherConfig } from '../../src/bridge/dispatcher';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function config(overrides: Partial<DispatcherConfig> = {}): DispatcherConfig {
  return { busyWaitMillis: 100, readConcurrency: 8, abandonMillis: 60_000, deadlines: () => 2_000, ...overrides };
}

test('DI-U1 a command runs and its reply comes back unchanged', async () => {
  const d = new Dispatcher(async (c) => `{"status":"success","echo":"${c}"}`, () => undefined, config());
  assert.equal(await d.dispatch('GET_THREADS x'), '{"status":"success","echo":"GET_THREADS x"}');
  d.dispose();
});

test('DI-U2 state changes run one at a time; a second waiting too long gets BRIDGE_BUSY naming the first', async () => {
  const d = new Dispatcher(async (c) => {
    if (c.startsWith('START')) await sleep(300);
    return '{"status":"success"}';
  }, () => undefined, config({ busyWaitMillis: 50 }));
  const first = d.dispatch('START_JAVA_APPLICATION a b');
  await sleep(10);
  const second = JSON.parse(await d.dispatch('SET_BREAKPOINT a 1'));
  assert.equal(second.code, 'BRIDGE_BUSY');
  assert.equal(second.runningCommand, 'START_JAVA_APPLICATION');
  assert.equal(await first, '{"status":"success"}');
  d.dispose();
});

test('DI-U3 reads run in parallel and never wait behind a state change', async () => {
  const d = new Dispatcher(async (c) => {
    if (c.startsWith('START')) await sleep(300);
    return '{"status":"success"}';
  }, () => undefined, config({ busyWaitMillis: 50 }));
  const launch = d.dispatch('START_JAVA_APPLICATION a b');
  const started = Date.now();
  assert.equal(await d.dispatch('GET_THREADS x'), '{"status":"success"}');
  assert.ok(Date.now() - started < 200, 'the read did not wait for the launch');
  await launch;
  d.dispose();
});

test('DI-U4 past the deadline: BRIDGE_TIMEOUT with an operation ID; GET_OPERATION later gives the result', async () => {
  const d = new Dispatcher(async () => {
    await sleep(200);
    return '{"status":"success","late":true}';
  }, () => undefined, config({ deadlines: () => 50 }));
  const timeout = JSON.parse(await d.dispatch('FINISH_INVESTIGATION x'));
  assert.equal(timeout.code, 'BRIDGE_TIMEOUT');
  assert.equal(timeout.stillRunning, true);
  await sleep(250);
  const op = JSON.parse(await d.dispatch(`GET_OPERATION ${timeout.operationId}`));
  assert.equal(op.operation.state, 'COMPLETED');
  assert.deepEqual(op.operation.result, { status: 'success', late: true });
  d.dispose();
});

test('DI-U5 a command that throws gives a COMMAND_FAILED reply, never a rejection', async () => {
  const d = new Dispatcher(async () => {
    throw new TypeError('boom');
  }, () => undefined, config());
  const reply = JSON.parse(await d.dispatch('SET_BREAKPOINT a 1'));
  assert.equal(reply.code, 'COMMAND_FAILED');
  assert.match(reply.message, /TypeError: boom/);
  d.dispose();
});

test('DI-U6 diagnostics and unknown operations', async () => {
  const lines: string[] = [];
  const d = new Dispatcher(async () => '{"status":"success"}', (l) => lines.push(l), config());
  await d.dispatch('GET_THREADS x');
  const diagnostics = JSON.parse(await d.dispatch('GET_BRIDGE_DIAGNOSTICS'));
  assert.equal(diagnostics.bridge.mutateLaneFree, true);
  assert.equal(diagnostics.bridge.counters.completed, 1);
  assert.equal(JSON.parse(await d.dispatch('GET_OPERATION 999')).code, 'UNKNOWN_OPERATION');
  assert.ok(lines.every((l) => !l.includes(' x')), 'the log has command names, never arguments');
  d.dispose();
});
