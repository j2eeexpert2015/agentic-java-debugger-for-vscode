// Unit tests (no VS Code): the ide JUnit runner's launcher choice, test settings and results file; the build runner's
// filter hints. JL-U1 to JL-U7.
import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { test } from 'node:test';
import { testFilterHints } from '../../src/java/buildFiles';
import {
  chooseLauncher, isProblem, junitOnClasspath, type LauncherChoice, mavenRepository, parseIdeResults, testSettings,
} from '../../src/java/junitLauncher';
import { testJson } from '../../src/java/junitReports';

const M2 = join('/home', 'ayan', '.m2', 'repository');
const jar = (group: string, artifact: string, version: string) =>
  join(M2, ...group.split('.'), artifact, version, `${artifact}-${version}.jar`);
const CLASSPATH = [
  join('/work', 'demo', 'target', 'test-classes'),
  join('/work', 'demo', 'target', 'classes'),
  jar('org.junit.jupiter', 'junit-jupiter-engine', '5.12.2'),
  jar('org.junit.platform', 'junit-platform-engine', '1.12.2'),
  jar('org.junit.platform', 'junit-platform-commons', '1.12.2'),
];

function files(present: string[], folders: Record<string, string[]> = {}) {
  return { exists: (p: string) => present.includes(p), list: (f: string) => folders[f] ?? [] };
}

const PLACES = {
  mavenRepository: M2,
  gradleCache: join('/home', 'ayan', '.gradle', 'caches', 'modules-2', 'files-2.1'),
  bundledFolder: join('/ext', 'server', 'junit'),
};

test('JL-U1 the platform version comes from junit-platform-engine; a launcher already there is used as it is', () => {
  assert.deepEqual(junitOnClasspath(CLASSPATH), { platform: '1.12.2', launcher: undefined, junit4: false });
  const withLauncher = [...CLASSPATH, jar('org.junit.platform', 'junit-platform-launcher', '1.12.2')];
  const choice = chooseLauncher(withLauncher, PLACES, files([])) as LauncherChoice;
  assert.deepEqual(choice, { source: 'project', platform: '1.12.2', version: '1.12.2' });
});

test('JL-U2 order: local Maven repository, then the Gradle cache (any hash folder), then bundled of the same minor', () => {
  const maven = jar('org.junit.platform', 'junit-platform-launcher', '1.12.2');
  assert.deepEqual(chooseLauncher(CLASSPATH, PLACES, files([maven])), { jar: maven, source: 'maven', platform: '1.12.2', version: '1.12.2' });

  const gradleFolder = join(PLACES.gradleCache, 'org.junit.platform', 'junit-platform-launcher', '1.12.2');
  const gradleJar = join(gradleFolder, 'abc123', 'junit-platform-launcher-1.12.2.jar');
  assert.deepEqual(chooseLauncher(CLASSPATH, PLACES, files([gradleJar], { [gradleFolder]: ['abc123'] })),
    { jar: gradleJar, source: 'gradle', platform: '1.12.2', version: '1.12.2' });

  const bundled = files([], { [PLACES.bundledFolder]: ['junit-platform-launcher-1.11.4.jar', 'junit-platform-launcher-1.12.2.jar'] });
  const older = [...CLASSPATH.slice(0, 3), jar('org.junit.platform', 'junit-platform-engine', '1.12.0')];
  assert.deepEqual(chooseLauncher(older, PLACES, bundled), { jar: join(PLACES.bundledFolder, 'junit-platform-launcher-1.12.2.jar'),
    source: 'bundled', platform: '1.12.0', version: '1.12.2' });
});

test('JL-U3 no launcher anywhere, JUnit 4 only, JUnit 6, no JUnit: a clear code and no download', () => {
  const none = chooseLauncher([...CLASSPATH.slice(0, 2), jar('org.junit.platform', 'junit-platform-engine', '1.9.3')], PLACES, files([]));
  assert.ok(isProblem(none) && none.code === 'JUNIT_LAUNCHER_NOT_FOUND' && none.message.includes('1.9.3'), JSON.stringify(none));
  const junit4 = chooseLauncher([jar('junit', 'junit', '4.13.2')], PLACES, files([]));
  assert.ok(isProblem(junit4) && junit4.code === 'JUNIT4_ONLY');
  const six = chooseLauncher([jar('org.junit.platform', 'junit-platform-engine', '6.0.1')], PLACES, files([]));
  assert.ok(isProblem(six) && six.code === 'JUNIT6_NOT_SUPPORTED');
  const nothing = chooseLauncher([join('/work', 'target', 'classes')], PLACES, files([]));
  assert.ok(isProblem(nothing) && nothing.code === 'JUNIT_NOT_FOUND');
});

test('JL-U4 Maven repository from settings.xml (with ${user.home}), else ~/.m2/repository', () => {
  assert.equal(mavenRepository('/home/a', undefined), join('/home/a', '.m2', 'repository'));
  assert.equal(mavenRepository('/home/a', '<settings><localRepository> ${user.home}/repo </localRepository></settings>'), '/home/a/repo');
  assert.equal(mavenRepository('C:\\Users\\a', '<settings><localRepository>D:\\m2</localRepository></settings>'), 'D:\\m2');
});

test('JL-U5 java.test.config: the default one by name, else the only one; nothing when unclear', () => {
  const two = [{ name: 'a', vmArgs: ['-Xmx1g'] }, { name: 'b', env: { X: '1' }, workingDirectory: '/w' }];
  assert.deepEqual(testSettings(two, 'b'), { name: 'b', env: { X: '1' }, workingDirectory: '/w' });
  assert.equal(testSettings(two, undefined), undefined);
  assert.deepEqual(testSettings({ vmArgs: '-ea' }, undefined), { vmArgs: '-ea' });
  assert.equal(testSettings(undefined, undefined), undefined);
});

test('JL-U6 results file: outcomes, exact expected/actual, invocations, only the last run, end marker, run errors', () => {
  const lines = [
    '{"event":"runStarted","at":1,"format":1,"platform":"1.10.0"}',
    '{"event":"runFinished","at":2}',
    '{"event":"runStarted","at":3,"format":1,"platform":"1.12.2","java":"25"}',
    '{"event":"planStarted","at":4,"planned":3}',
    '{"event":"testFinished","at":5,"className":"a.LoyaltyTest","methodName":"gold","status":"FAILED","seconds":0.25,'
      + '"message":"points ==> expected: <100> but was: <120>","expected":"100","actual":"120","displayName":"gold()",'
      + '"trace":"org.opentest4j.AssertionFailedError: points\\n\\tat a.LoyaltyService.points(LoyaltyService.java:31)\\n"}',
    '{"event":"testFinished","at":6,"className":"a.LoyaltyTest","methodName":"tiers[2]","status":"PASSED","displayName":"[2] 5"}',
    'not json',
    '{"event":"testFinished","at":7,"className":"a.LoyaltyTest","methodName":"","status":"ERROR","container":true,'
      + '"displayName":"LoyaltyTest","message":"Failed to load ApplicationContext"}',
  ];
  const running = parseIdeResults(lines.join('\n'));
  assert.equal(running.finished, false, 'no end marker yet');
  assert.equal(running.platform, '1.12.2');
  assert.equal(running.planned, 3);
  assert.equal(running.tests.length, 3);
  const gold = testJson(running.tests[0]);
  assert.equal(gold.expected, '100');
  assert.equal(gold.actual, '120');
  assert.equal(gold.location, 'LoyaltyService.points:31');
  assert.equal(gold.displayName, undefined, 'display name only when it says more than the method');
  assert.equal(testJson(running.tests[1]).displayName, '[2] 5');
  assert.equal(running.tests[2].methodName, '(class setup: LoyaltyTest)');

  const done = parseIdeResults(`${lines.join('\n')}\n{"event":"runFinished","at":8}\n`);
  assert.equal(done.finished, true);
  const failed = parseIdeResults('{"event":"runStarted","at":1}\n{"event":"runError","at":2,"message":"Test class x is not on the test class path"}');
  assert.equal(failed.finished, false);
  assert.match(failed.error?.message ?? '', /not on the test class path/);
});

test('JL-U7 build runner: tag and group filters named with their file (comments ignored)', () => {
  const hints = testFilterHints([
    { path: 'pom.xml', text: '<!-- <excludedGroups>old</excludedGroups> --><configuration><excludedGroups>demo-failing</excludedGroups></configuration>' },
    { path: 'app/build.gradle', text: 'test {\n  useJUnitPlatform {\n    excludeTags \'slow\'\n  }\n}' },
    { path: 'lib/pom.xml', text: '<groups>fast</groups>' },
  ]);
  assert.deepEqual(hints, ['excludedGroups demo-failing in pom.xml', 'excludeTags \'slow\' in app/build.gradle',
    'groups fast (only these run) in lib/pom.xml']);
});
