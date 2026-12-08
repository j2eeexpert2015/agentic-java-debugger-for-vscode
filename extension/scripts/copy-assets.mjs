// Puts the Java parts of this repository into the extension before it is bundled and packaged. Nothing is copied by
// hand, and nothing outside this repository is read:
//  - server/agentic-debugger-mcp.jar   the MCP server, from the Maven build (mcp-server/target)
//  - media/activity/activity-app.*     the live view's page, from the report module's build output
//  - media/build-stamp.properties      the build stamp (git commit) of this build
//  - server/agentic-junit-launcher.jar the JUnit runner of the "ide" JUnit runner (junit-launcher/target)
//  - server/junit/*.jar                the bundled junit-platform-launcher jars (EPL-2.0), the last choice
// Run after "mvn clean package -DskipTests" in the repository root (the try-out command does both).
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const extension = resolve(here, '..');
const repo = resolve(extension, '..');

function fail(message) {
  console.error(`copy-assets: ${message}`);
  process.exit(1);
}

function copy(from, to) {
  if (!existsSync(from)) fail(`missing ${from}. Build the Java modules first: mvn clean package -DskipTests (in ${repo})`);
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
  console.log(`copy-assets: ${from} -> ${to}`);
}

// 1. The MCP server jar (the shaded one; Maven also leaves original-*.jar).
const target = join(repo, 'mcp-server', 'target');
const jars = existsSync(target)
  ? readdirSync(target).filter((n) => n.startsWith('agentic-debugger-mcp-') && n.endsWith('.jar') && !n.startsWith('original-'))
  : [];
if (jars.length !== 1) {
  fail(`expected one mcp-server/target/agentic-debugger-mcp-*.jar, found ${jars.length}. `
    + `Build it first: mvn clean package -DskipTests (in ${repo})`);
}
copy(join(target, jars[0]), join(extension, 'server', 'agentic-debugger-mcp.jar'));

// 2. The live view's page (the same files the HTML report uses).
const activity = join(repo, 'report', 'target', 'classes', 'org', 'learningfromexperience', 'agentdebug', 'report', 'activity');
for (const name of ['activity-app.js', 'activity-app.css']) {
  copy(join(activity, name), join(extension, 'media', 'activity', name));
}

// 3. The build stamp (git commit, "+ changes"), written by the report module's build: the extension names its build in
//    Check Setup and under Agent Activity, as the Eclipse plugin does (OPEN-95).
const stamp = join(repo, 'report', 'target', 'classes', 'org', 'learningfromexperience', 'agentdebug', 'report',
  'build-stamp.properties');
copy(stamp, join(extension, 'media', 'build-stamp.properties'));

// 4. The "ide" JUnit runner (fix round 1d): our launcher, and the bundled junit-platform-launcher jars (only these;
//    stale ones from an older build are removed, so the extension offers exactly what this build bundles).
const launcherTarget = join(repo, 'junit-launcher', 'target');
copy(join(launcherTarget, 'agentic-junit-launcher.jar'), join(extension, 'server', 'agentic-junit-launcher.jar'));
const bundledFrom = join(launcherTarget, 'junit-launchers');
const bundledTo = join(extension, 'server', 'junit');
const bundled = existsSync(bundledFrom) ? readdirSync(bundledFrom).filter((n) => /^junit-platform-launcher-.*\.jar$/.test(n)) : [];
if (bundled.length === 0) fail(`no junit-platform-launcher jars in ${bundledFrom}. Build first: mvn clean package -DskipTests (in ${repo})`);
if (existsSync(bundledTo)) {
  for (const old of readdirSync(bundledTo)) if (!bundled.includes(old)) rmSync(join(bundledTo, old));
}
for (const name of bundled) copy(join(bundledFrom, name), join(bundledTo, name));
