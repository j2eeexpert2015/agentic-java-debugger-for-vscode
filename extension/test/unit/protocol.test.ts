// Unit tests (no VS Code): the wire format the MCP server reads. PR-U1 to PR-U5.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  BridgeError, commandName, decode, encode, error, headAndTail, integer, ok, optional, required,
} from '../../src/bridge/protocol';

test('PR-U1 replies start with "status" and have no spaces, as the MCP server checks them', () => {
  assert.equal(ok({ investigationId: 'abc', mode: 'NORMAL' }), '{"status":"success","investigationId":"abc","mode":"NORMAL"}');
  assert.equal(error('Unknown command'), '{"status":"error","message":"Unknown command"}');
  assert.equal(error('busy', 'BRIDGE_BUSY', { command: 'X' }), '{"status":"error","code":"BRIDGE_BUSY","message":"busy","command":"X"}');
  assert.equal(ok({ a: undefined, b: null }), '{"status":"success","b":null}', 'undefined fields are left out');
});

test('PR-U2 arguments are base64url without padding, both ways (Java Base64.getUrlEncoder().withoutPadding())', () => {
  assert.equal(encode('com.acme.Order'), 'Y29tLmFjbWUuT3JkZXI');
  assert.equal(decode('Y29tLmFjbWUuT3JkZXI'), 'com.acme.Order');
  assert.equal(decode(encode('ü € 日本 "quoted"')), 'ü € 日本 "quoted"');
});

test('PR-U3 command names are restricted, so arguments never reach a log', () => {
  assert.equal(commandName('SET_BREAKPOINT abc 12'), 'SET_BREAKPOINT');
  assert.equal(commandName('set_breakpoint x'), 'INVALID');
  assert.equal(commandName(''), 'INVALID');
});

test('PR-U4 required, optional and integer arguments', () => {
  const p = ['SET_BREAKPOINT', encode('a.B'), '12', ''];
  assert.equal(required(p, 1), 'a.B');
  assert.equal(integer(p, 2), 12);
  assert.equal(optional(p, 3), null, 'empty optional investigation ID');
  assert.equal(optional(p, 4), null, 'missing optional');
  assert.throws(() => required(p, 3), BridgeError);
  assert.throws(() => integer(['X', '1.5'], 1), BridgeError);
});

test('PR-U5 long output: first 4000, marker, last 4000 (Eclipse TextWindow)', () => {
  assert.equal(headAndTail('short'), 'short');
  const long = 'a'.repeat(5000) + 'b'.repeat(5000);
  const shown = headAndTail(long)!;
  assert.ok(shown.startsWith('a'.repeat(4000) + '\n[... 2000 characters omitted ...]\n'));
  assert.ok(shown.endsWith('b'.repeat(4000)));
});
