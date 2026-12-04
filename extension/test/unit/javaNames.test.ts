// Unit tests (no VS Code): Java names from source text and debugger frame labels. JN-U1 to JN-U5.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  declaresMain, launchNameFor, packageOf, parseFrameName, sourcePathOf, splitType, stopReason,
} from '../../src/java/javaNames';

test('JN-U1 package of a source file, comments skipped, default package empty', () => {
  assert.equal(packageOf('/* package wrong; */\n// package wrong2;\npackage com.acme.orders;\nclass A {}'), 'com.acme.orders');
  assert.equal(packageOf('class A {}'), '');
});

test('JN-U2 the source path of a class, inner classes in the outer file', () => {
  assert.equal(sourcePathOf('com.acme.Order'), 'com/acme/Order.java');
  assert.equal(sourcePathOf('com.acme.Order$Line'), 'com/acme/Order.java');
  assert.equal(sourcePathOf('Main'), 'Main.java');
  assert.deepEqual(splitType('com.acme.Order$Line'), { packageName: 'com.acme', topLevel: 'Order', simple: 'Order$Line' });
});

test('JN-U3 frame labels of the Java debugger', () => {
  assert.deepEqual(parseFrameName('OrderService.quote(Order, int)'), { simpleClass: 'OrderService', method: 'quote' });
  assert.deepEqual(parseFrameName('Order$Line.total()'), { simpleClass: 'Order$Line', method: 'total' });
  assert.deepEqual(parseFrameName('lambda$0(String)'), { simpleClass: null, method: 'lambda$0' });
});

test('JN-U4 main methods', () => {
  assert.ok(declaresMain('public static void main(String[] args) {}'));
  assert.ok(declaresMain('static void main(final String... a) {}'));
  assert.ok(declaresMain('void main() { }'), 'Java 21+ instance main');
  assert.ok(!declaresMain('public static void mainLoop(String[] args) {}'));
});

test('JN-U5 stop reasons and launch names', () => {
  assert.equal(stopReason('breakpoint'), 'BREAKPOINT');
  assert.equal(stopReason('exception'), 'EXCEPTION');
  assert.equal(stopReason('step'), 'STEP_END');
  assert.equal(stopReason('pause'), 'PAUSED');
  assert.equal(stopReason('goto'), 'GOTO');
  assert.equal(launchNameFor('orders', 'com.acme.OrdersApplication'), 'Agentic Debugger - orders - OrdersApplication');
});
