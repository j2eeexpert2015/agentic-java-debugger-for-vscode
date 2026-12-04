// Unit tests (no VS Code): the investigation rules ported from Eclipse's DebugInvestigationPolicy. IN-U1 to IN-U6.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { encode } from '../../src/bridge/protocol';
import { cleanupNote, InvestigationRegistry, unknownMessage } from '../../src/control/investigations';

function registry(clock = { now: 0 }) {
  let n = 0;
  return new InvestigationRegistry<object>(() => 600_000, () => clock.now,
    () => `0000000${++n}-1111-2222-3333-444455556666`);
}

test('IN-U1 begin: NORMAL by default, CONTROLLED on request, anything else refused', () => {
  const r = registry();
  assert.equal(r.begin(null).mode, 'NORMAL');
  assert.equal(r.begin('CONTROLLED').mode, 'CONTROLLED');
  assert.throws(() => r.begin('FAST'));
  assert.throws(() => r.begin('NORMAL', 1_000), /Lease/);
});

test('IN-U2 an investigation owns only the launch it created; a reused one is borrowed', () => {
  const r = registry();
  const own = {};
  const users = {};
  const a = r.begin('NORMAL');
  a.recordLaunch('App', own, true);
  assert.equal(a.ownedLaunch(), own);
  assert.equal(r.ownerOf(own), a);
  const b = r.begin('NORMAL');
  b.recordLaunch('UserApp', users, false);
  assert.equal(b.ownedLaunch(), null);
  assert.equal(r.ownerOf(users), null, 'never owned, never stopped');
  assert.throws(() => a.verifyNewLaunch('Other'), /another debug session/);
});

test('IN-U3 an ended own launch releases the investigation for a new attempt and stays owned for cleanup', () => {
  const r = registry();
  const first = {};
  const inv = r.begin('NORMAL');
  inv.recordLaunch('App', first, true);
  assert.equal(inv.releaseEndedLaunch(true), true);
  assert.deepEqual(inv.runs(), [first]);
  inv.verifyNewLaunch('App');
});

test('IN-U4 idle lease: abandoned only after the lease and with no command running', () => {
  const clock = { now: 0 };
  const r = registry(clock);
  const inv = r.begin('NORMAL', 10_000);
  inv.enter();
  clock.now = 20_000;
  assert.equal(inv.abandoned(), false, 'a running command counts as activity');
  inv.exit();
  clock.now = 25_000;
  assert.equal(inv.abandoned(), false);
  clock.now = 31_000;
  assert.deepEqual(r.abandoned(), [inv]);
});

test('IN-U5 namedBy finds investigations by encoded ID or launch name; expired ones answer with their reason', () => {
  const r = registry();
  const inv = r.begin('NORMAL');
  inv.recordLaunch('My App', {}, true);
  assert.deepEqual(r.namedBy(['FINISH_INVESTIGATION', encode(inv.id)]), [inv]);
  assert.deepEqual(r.namedBy(['GET_THREADS', encode('My App')]), [inv]);
  r.expire(inv.id, 'Investigation x expired after 600 s');
  assert.throws(() => r.require(inv.id), /expired after 600 s/);
  assert.throws(() => r.require('nope'), /Unknown investigationId: nope/);
});

test('IN-U6 messages match the Eclipse plugin', () => {
  assert.match(unknownMessage('g5ff'), /not a valid investigation ID/);
  assert.doesNotMatch(unknownMessage('00000001-1111-2222-3333-444455556666'), /not a valid/);
  assert.match(cleanupNote(0, true, true)!, /^Verified: no own breakpoints left, own JVM ended/);
  assert.equal(cleanupNote(1, true, true), null);
});
