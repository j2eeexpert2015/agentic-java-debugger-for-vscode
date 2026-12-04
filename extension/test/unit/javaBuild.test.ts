// Unit tests (no VS Code): build files, JUnit reports, test discovery. JB-U1 to JB-U9.
import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  buildCommand, listeningPort, mavenArtifactId, moduleInfo, testArguments, testFilter,
} from '../../src/java/buildFiles';
import { testMethods } from '../../src/java/javaNames';
import {
  expectedActual, failureLocation, failuresFirst, parseReport, summarize, testJson,
} from '../../src/java/junitReports';

test('JB-U1 the module\'s own artifactId, not the parent\'s or a dependency\'s', () => {
  const pom = `<project><parent><artifactId>spring-boot-starter-parent</artifactId></parent>
    <!-- <artifactId>commented</artifactId> -->
    <groupId>org.example</groupId><artifactId>spring-boot-debugging-demo</artifactId>
    <dependencies><dependency><artifactId>x</artifactId></dependency></dependencies></project>`;
  assert.equal(mavenArtifactId(pom), 'spring-boot-debugging-demo');
  assert.equal(mavenArtifactId('<project/>'), undefined);
});

test('JB-U2 module info: Maven artifactId, Gradle folder name, nothing without a build file', () => {
  const root = mkdtempSync(join(tmpdir(), 'agentdebug-'));
  const maven = join(root, 'orders');
  const gradle = join(root, 'billing');
  mkdirSync(maven);
  mkdirSync(gradle);
  writeFileSync(join(maven, 'pom.xml'), '<project><artifactId>orders-service</artifactId></project>');
  writeFileSync(join(gradle, 'build.gradle.kts'), 'plugins { java }');
  assert.deepEqual(moduleInfo(maven), { tool: 'maven', projectName: 'orders-service' });
  assert.deepEqual(moduleInfo(gradle), { tool: 'gradle', projectName: 'billing' });
  assert.deepEqual(moduleInfo(root), { tool: undefined, projectName: undefined });
  rmSync(root, { recursive: true, force: true });
});

test('JB-U3 the wrapper of the module or a parent folder wins over the plain command', () => {
  const root = mkdtempSync(join(tmpdir(), 'agentdebug-'));
  const module = join(root, 'orders');
  mkdirSync(module);
  assert.equal(buildCommand('maven', module, root, true), 'mvn.cmd');
  writeFileSync(join(root, 'mvnw.cmd'), '@echo off');
  assert.equal(buildCommand('maven', module, root, true), join(root, 'mvnw.cmd'));
  assert.equal(buildCommand('gradle', module, root, false), 'gradle');
  rmSync(root, { recursive: true, force: true });
});

test('JB-U4 test selection and debug arguments for Maven Surefire and Gradle', () => {
  assert.equal(testFilter('maven', 'org.a.OrderTest', 'total'), 'org.a.OrderTest#total');
  assert.equal(testFilter('gradle', 'org.a.OrderTest', ''), 'org.a.OrderTest');
  const maven = testArguments('maven', 'org.a.OrderTest', 'total', 50123);
  assert.ok(maven.includes('-Dtest=org.a.OrderTest#total'));
  assert.ok(maven.some((a) => a.includes('maven.surefire.debug') && a.includes('address=127.0.0.1:50123')));
  assert.equal(maven[maven.length - 1], 'test');
  assert.ok(!testArguments('maven', 'org.a.OrderTest', '').some((a) => a.includes('surefire.debug')));
  assert.ok(testArguments('gradle', 'org.a.OrderTest', 'total', 1).includes('--debug-jvm'));
  assert.equal(listeningPort('Listening for transport dt_socket at address: 50123'), 50123);
  assert.equal(listeningPort('Listening for transport dt_socket at address: localhost:5005'), 5005);
  assert.equal(listeningPort('[INFO] Tests run: 1'), undefined);
});

const REPORT = `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="org.a.OrderTest" tests="3" failures="1" errors="0" skipped="1">
  <testcase name="total" classname="org.a.OrderTest" time="0.012">
    <failure message="expected: &lt;10&gt; but was: &lt;12&gt;" type="org.opentest4j.AssertionFailedError"><![CDATA[org.opentest4j.AssertionFailedError: expected: <10> but was: <12>
	at org.junit.jupiter.api.AssertionUtils.fail(AssertionUtils.java:151)
	at org.a.OrderService.total(OrderService.java:42)
	at org.a.OrderTest.total(OrderTest.java:19)
]]></failure>
  </testcase>
  <testcase name="discount()" classname="org.a.OrderTest" time="0.003"/>
  <testcase name="later" classname="org.a.OrderTest" time="0"><skipped/></testcase>
</testsuite>`;

test('JB-U5 a Surefire report: results, times, message, trace', () => {
  const cases = parseReport(REPORT);
  assert.equal(cases.length, 3);
  assert.deepEqual(cases.map((c) => [c.methodName, c.result]), [['total', 'FAILED'], ['discount', 'PASSED'], ['later', 'SKIPPED']]);
  assert.equal(cases[0].message, 'expected: <10> but was: <12>');
  assert.ok(cases[0].trace?.includes('OrderService.java:42'));
  assert.deepEqual(summarize(cases), { result: 'FAILED', total: 3, passed: 1, failed: 1, errors: 0, skipped: 1 });
});

test('JB-U6 expected and actual, the failure location outside the framework, failures first', () => {
  assert.deepEqual(expectedActual('expected: <10> but was: <12>'), ['10', '12']);
  assert.deepEqual(expectedActual('nothing to see'), [undefined, undefined]);
  const cases = parseReport(REPORT);
  assert.deepEqual(failureLocation(cases[0].trace), { label: 'OrderService.total:42', className: 'org.a.OrderService', line: 42 });
  const json = testJson(cases[0]);
  assert.equal(json.expected, '10');
  assert.equal(json.location, 'OrderService.total:42');
  assert.equal(failuresFirst([cases[1], cases[0]])[0].result, 'FAILED');
});

test('JB-U7 an empty report gives no tests and NO_TESTS', () => {
  assert.deepEqual(parseReport('<testsuite/>'), []);
  assert.equal(summarize([]).result, 'NO_TESTS');
});

test('JB-U8 test methods: @Test, @ParameterizedTest, @RepeatedTest, qualified, with other annotations', () => {
  const source = `class OrderTest {
    @Test void total() {}
    @org.junit.jupiter.api.Test
    @DisplayName("x") public void discount() throws Exception {}
    @ParameterizedTest @ValueSource(ints = {1, 2}) void many(int n) {}
    // @Test void commented() {}
    void helper() {}
  }`;
  assert.deepEqual(testMethods(source), ['total', 'discount', 'many']);
});

test('JB-U9 a Gradle report has the same format', () => {
  const cases = parseReport('<testsuite><testcase name="ok()" classname="b.BillTest" time="1.5"/></testsuite>');
  assert.deepEqual(cases, [{ className: 'b.BillTest', methodName: 'ok', result: 'PASSED', seconds: 1.5 }]);
});
