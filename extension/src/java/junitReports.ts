// JUnit results from the XML reports Maven Surefire and Gradle write (TEST-<class>.xml, the de-facto JUnit XML format
// both document), turned into the reply shape of the Eclipse plugin's GET_JUNIT_RESULTS: per test PASSED, FAILED,
// ERROR or SKIPPED, time, message, expected and actual, the failure location (first frame outside the test framework
// and the JDK) and a short trace. Pure: no VS Code imports, unit-tested without VS Code.

export type TestResult = 'PASSED' | 'FAILED' | 'ERROR' | 'SKIPPED';

export interface TestCase {
  className: string;
  methodName: string;
  result: TestResult;
  seconds?: number;
  message?: string;
  trace?: string;
  /** Exact values, when the runner knows them (the ide runner reads them from the assertion's exception). */
  expected?: string;
  actual?: string;
  /** JUnit's display name (ide runner), e.g. "[2] 5, 10" for a parameterized invocation. */
  displayName?: string;
}

function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(tag);
  if (!match) return undefined;
  return unescape(match[2] ?? match[3] ?? '');
}

function unescape(text: string): string {
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, '\'')
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

function body(element: string): string {
  const text = element.replace(/^<[^>]*>/, '').replace(/<\/[^>]+>\s*$/, '');
  const cdata = /<!\[CDATA\[([\s\S]*?)\]\]>/.exec(text);
  return cdata ? cdata[1] : unescape(text);
}

/** The test cases of one JUnit XML report. Unreadable text gives no cases. */
export function parseReport(xml: string): TestCase[] {
  const cases: TestCase[] = [];
  const testcase = /<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g;
  for (const match of xml.matchAll(testcase)) {
    const tag = `<testcase ${match[1]}>`;
    const inner = match[3] ?? '';
    const methodName = (attribute(tag, 'name') ?? '').replace(/\(\)$/, '');
    const className = attribute(tag, 'classname') ?? '';
    const time = Number(attribute(tag, 'time'));
    const failure = /<failure\b[^>]*?(\/>|>[\s\S]*?<\/failure>)/.exec(inner);
    const error = /<error\b[^>]*?(\/>|>[\s\S]*?<\/error>)/.exec(inner);
    const skipped = /<skipped\b/.test(inner);
    const problem = failure ?? error;
    const result: TestResult = failure ? 'FAILED' : error ? 'ERROR' : skipped ? 'SKIPPED' : 'PASSED';
    const item: TestCase = { className, methodName, result };
    if (Number.isFinite(time)) item.seconds = time;
    if (problem) {
      const open = /^<[^>]*>/.exec(problem[0])?.[0] ?? problem[0];
      const trace = problem[0].endsWith('/>') ? '' : body(problem[0]).trim();
      item.message = attribute(open, 'message') ?? trace.split('\n')[0] ?? '';
      if (trace) item.trace = trace;
    }
    cases.push(item);
  }
  return cases;
}

/** "expected: <10> but was: <12>" (JUnit 5, AssertJ, Hamcrest-like) to [expected, actual]. */
export function expectedActual(message: string | undefined): [string | undefined, string | undefined] {
  if (!message) return [undefined, undefined];
  const jupiter = /expected:\s*<([\s\S]*?)>\s*but was:\s*<([\s\S]*?)>/.exec(message);
  if (jupiter) return [jupiter[1], jupiter[2]];
  const assertj = /[Ee]xpected(?: value)?:\s*([^\n]+?)\s*\n\s*(?:but was|[Aa]ctual(?: value)?):\s*([^\n]+)/.exec(message);
  if (assertj) return [assertj[1].trim(), assertj[2].trim()];
  return [undefined, undefined];
}

const FRAMEWORK = /^(java\.|javax\.|jdk\.|sun\.|com\.sun\.|org\.junit\.|junit\.|org\.opentest4j\.|org\.assertj\.|org\.hamcrest\.|org\.apache\.maven\.|org\.gradle\.|worker\.org\.gradle\.|org\.springframework\.test\.|org\.mockito\.)/;

/** The first frame of the trace outside the test framework and the JDK: "OrderServiceTest.discount:19". */
export function failureLocation(trace: string | undefined): { label: string; className: string; line: number } | undefined {
  if (!trace) return undefined;
  for (const match of trace.matchAll(/^\s*at\s+([\w$.]+)\.([\w$<>]+)\(([^:)]+)(?::(\d+))?\)/gm)) {
    const className = match[1];
    if (FRAMEWORK.test(className)) continue;
    const line = Number(match[4] ?? -1);
    const simple = className.substring(className.lastIndexOf('.') + 1);
    return { label: `${simple}.${match[2]}${line > 0 ? `:${line}` : ''}`, className, line };
  }
  return undefined;
}

/** The first lines of a trace (its message and the first frames). */
export function shortTrace(trace: string | undefined, frames: number): string | undefined {
  if (!trace) return undefined;
  const lines = trace.split(/\r?\n/);
  const out: string[] = [];
  let seen = 0;
  for (const line of lines) {
    if (/^\s*at\s/.test(line)) {
      if (seen >= frames) break;
      seen++;
    }
    out.push(line);
  }
  return out.join('\n');
}

/** One test in the reply: the Eclipse plugin's testJson fields. */
export function testJson(t: TestCase): Record<string, unknown> {
  const out: Record<string, unknown> = { className: t.className, methodName: t.methodName, result: t.result };
  if (t.displayName && t.displayName !== t.methodName && t.displayName !== `${t.methodName}()`) out.displayName = t.displayName;
  if (t.seconds !== undefined && t.seconds >= 0) out.seconds = t.seconds.toFixed(3);
  if (t.result === 'SKIPPED' && t.message) out.message = t.message;
  if (t.result === 'FAILED' || t.result === 'ERROR') {
    out.message = t.message ?? '';
    const [parsedExpected, parsedActual] = expectedActual(t.message ?? t.trace);
    const expected = t.expected ?? parsedExpected;
    const actual = t.actual ?? parsedActual;
    if (expected !== undefined) out.expected = expected;
    if (actual !== undefined) out.actual = actual;
    const where = failureLocation(t.trace);
    if (where) {
      out.location = where.label;
      out.locationClass = where.className;
      out.locationLine = where.line;
    }
    const short = shortTrace(t.trace, 8);
    if (short) out.trace = short;
  }
  return out;
}

export interface Summary {
  result: 'PASSED' | 'FAILED' | 'NO_TESTS';
  total: number;
  passed: number;
  failed: number;
  errors: number;
  skipped: number;
}

export function summarize(tests: TestCase[]): Summary {
  const count = (r: TestResult) => tests.filter((t) => t.result === r).length;
  const failed = count('FAILED');
  const errors = count('ERROR');
  return {
    result: tests.length === 0 ? 'NO_TESTS' : failed + errors > 0 ? 'FAILED' : 'PASSED',
    total: tests.length,
    passed: count('PASSED'),
    failed,
    errors,
    skipped: count('SKIPPED'),
  };
}

/** Failed and erroring tests first, then the rest, each group in report order. */
export function failuresFirst(tests: TestCase[]): TestCase[] {
  const bad = tests.filter((t) => t.result === 'FAILED' || t.result === 'ERROR');
  return [...bad, ...tests.filter((t) => !bad.includes(t))];
}
