# Delivery vscode-1d-1 (5 Dec 2026): fix round 1d, JUnit runners

Extension version 1.1.3 → **1.1.4**. Skill v0.2.1 → **v0.2.2**. The zip holds the full repository. **Not compiled or run
by the author**: Maven Central could not be reached from the author's sandbox, so the bundled launcher versions are
unchecked too. Trial needed.

## Why

Scenario 5 with the Maven runner ran 0 tests. The demo's parent `pom.xml` has
`<excludedGroups>demo-failing</excludedGroups>` (comment: "run from the IDE only"), and `LoyaltyPointsServiceTest` is
tagged `demo-failing`. Decision after the ChatGPT research and our review (project doc
`claude/vscode-junit-runner-review.md`):
- **Default: run like the IDE.** Our own small launcher, started through public APIs (route R1).
- **The build runner stays as an option.**
- **Neither runner is switched automatically.**
- **JUnit 5 comes first** (Ayan).

## Changes, file by file

| File | Change | Why |
|---|---|---|
| `pom.xml` | New module `junit-launcher`; comment "two" → "three Java modules" | |
| `junit-launcher/pom.xml` (new) | Java release 8; `junit-platform-launcher` 1.8.2 `provided` (oldest API we support); tests with Jupiter 5.8.2; `maven-dependency-plugin` copies `junit-platform-launcher` **1.10.5, 1.11.4, 1.12.2, 1.13.4, 1.14.1** to `target/junit-launchers` | The launcher runs in the user's test JVM; the bundled jars are the last choice |
| `junit-launcher/.../AgenticJUnitLauncher.java` (new) | `--results <file> --class <C> [--method <m>]`; method found by name (overloads, inherited, parameterized); `LauncherFactory` + `LauncherDiscoveryRequestBuilder`; `System.exit` at the end; exit 0 / 2 / 64 | IDE-style run; no tag filters |
| `junit-launcher/.../ResultListener.java` (new) | `testFinished` per test: PASSED / FAILED (AssertionError) / ERROR / SKIPPED (disabled, aborted); seconds; message; exceptionClass; **expected/actual** from opentest4j by reflection; trace; `name[n]` for the n-th invocation; failed containers (class setup) as ERROR | Structured results |
| `junit-launcher/.../Results.java` (new) | JSON lines, flushed per line, thread-safe; `runStarted`, `planStarted`, `testStarted`, `testFinished`, `runFinished`, `runError` | Readable while paused and after a crash |
| `junit-launcher/.../AgenticJUnitLauncherTest.java`, `CasesSample.java` (new) | JL-U1 to JL-U4: all outcomes, a tagged class runs, parameterized method, missing class/method, JSON escaping | |
| `extension/src/java/junitLauncher.ts` (new) | `junitOnClasspath`, `chooseLauncher` (project → `~/.m2` incl. `settings.xml` localRepository → Gradle cache → bundled same minor → `JUNIT_LAUNCHER_NOT_FOUND`; `JUNIT4_ONLY`, `JUNIT6_NOT_SUPPORTED`, `JUNIT_NOT_FOUND`), `mavenRepository`, `testSettings` (`java.test.config`, read only), `parseIdeResults` (only the last run counts; end marker) | Pure, unit-tested |
| `extension/src/java/junitReports.ts` | `TestCase` gets `expected`, `actual`, `displayName`; `testJson` prefers the exact values, prints `displayName` when it says more, and the message of a skipped test | |
| `extension/src/java/buildFiles.ts` | New `testFilterHints` (Surefire `excludedGroups`/`groups`, Gradle `excludeTags`/`includeTags`, comments ignored) and `buildFilesUpwards` | Build runner `NO_TESTS` reason |
| `extension/src/control/junit.ts` | Header explains both runners; `JUnitRun` gets `runner`, `resultsFile`, `launcher` (`process`/`tool` only for build); new `JUnitRuns.runner()`, `prepareIde()`, `attachIde()`, `forget()`, `isEnded()`, `ideResults()` (RUNNING, RUN_FAILED, INCOMPLETE, NO_RESULTS, NO_TESTS, PASSED, FAILED); `testClasspath()` through Red Hat Java's exported `getClasspaths(uri, {scope:'test'})` after `serverReady()` (120 s); build runner: a build that ends with no test → `NO_TESTS` at once, naming the filters; `stopInvestigation` stops ide sessions; replies name `runner` | |
| `extension/src/control/operations.ts` | `startJUnitTest`: 6th argument `runner`; ide → `prepareIde` + `launchOwn` (marker, late-session stop, step filters) + `attachIde`; reply `runner`, `requestedRunner`, `junitPlatform`, `junitLauncher`; restart refuses any JUnit run | Ownership as for `start_java_application` |
| `extension/src/extension.ts` | `JUnitRuns` gets the extension folder and `globalStorage/junit-runs` | Results files outside the user's project |
| `extension/src/setup/setup.ts` | Check Setup: the JUnit runner; for ide, Red Hat Java's version and the bundled launchers | |
| `extension/package.json` | Setting `agenticDebugger.junitRunner` (`ide` default, `build`); version 1.1.4 | |
| `extension/scripts/copy-assets.mjs` | Copies `agentic-junit-launcher.jar` and `server/junit/*.jar` (old ones removed) | |
| `extension/skill/SKILL.md`, `vscode-tools.md` | Both runners; no automatic switch; v0.2.2 | |
| `extension/test/unit/junitLauncher.test.ts` (new) | JL-U1 to JL-U7 | |
| `mcp-server/.../DebugMcpServer.java` | `start_junit_test`: `runner` argument (ide/build), tool text | |
| `mcp-server/.../SessionReport.java` | `junitDetails`: "Runner: ide (…), JUnit Platform x, launcher y" or "Runner: build (maven, …)" | Report |
| `mcp-server/.../SessionReportTest.java` | SR-U23 | |
| `mcp-server/ORIGIN.md` | New row | |
| `.github/workflows/ci.yml` | Builds the new module; the package check needs both new jars | |
| `extension/CHANGELOG.md`, `STATUS.md` (VS-1D), `docs/handoff.md`, `docs/development.md`, `docs/local-commands.md` | | |

## Not checked

- Nothing was compiled or run. The bundled launcher versions (1.10.5, 1.11.4, 1.12.2, 1.13.4, 1.14.1) are from memory.
  If Maven can't find one, the build stops with its name: tell me and I'll correct it.
- `javac --release 8` on your JDK (allowed with a warning up to at least JDK 25, as far as I know).
- That the debugger accepts our main class with our class path. The Test Runner does the same with its own jar.

## Trial (proof-of-concept checks from the review)

| # | What | Pass when |
|---|---|---|
| P1 | Scenario 5 with the default (ide) | Pauses in `LoyaltyPointsService`, variables readable, result with expected/actual |
| P2 | Same prompt, asking for `runner=build` | Ends at once with `NO_TESTS`, naming `excludedGroups demo-failing in …pom.xml` |
| P3 | (part of P1) | No "mainClass does not exist" |
| P4 | Report / Check Setup | Names the launcher's source (Maven repository expected) and version |
| P5 | After the run | No JVM left; Claude's breakpoints gone |
| P6 | A plain JUnit 5 test, or a parameterized one | Same kind of result |

## vscode-1d-2 (5 Dec, same day)

First build of 1d-1 on Ayan's machine: the Java modules built (with `junit-launcher` and the bundled launchers), then
the TypeScript check failed: `operations.ts:613` passed `optional()`'s `string | null` to `JUnitRuns.runner(string |
undefined)`. Fix in `extension/src/control/junit.ts`: `static runner(requested: string | undefined)` →
`static runner(requested: string | null | undefined)`. Nothing else changed.
