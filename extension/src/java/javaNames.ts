// Java names without a Java compiler: the package of a source file, the class and method of a debugger stack frame,
// whether a file declares a main method. The MCP tools speak in fully qualified class names (as Eclipse does);
// VS Code's debugger speaks in files and frame labels. Pure: no VS Code imports.

const PACKAGE = /^\s*package\s+([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*;/m;

/** The package declared in Java source text, or "" for the default package. Comments before it are skipped. */
export function packageOf(source: string): string {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const match = PACKAGE.exec(withoutComments);
  return match ? match[1].replace(/\s+/g, '') : '';
}

/** "com.acme.Order$Line" -> { packageName: "com.acme", topLevel: "Order", simple: "Order$Line" }. */
export function splitType(typeName: string): { packageName: string; topLevel: string; simple: string } {
  const dot = typeName.lastIndexOf('.');
  const simple = dot < 0 ? typeName : typeName.substring(dot + 1);
  const packageName = dot < 0 ? '' : typeName.substring(0, dot);
  const dollar = simple.indexOf('$');
  return { packageName, topLevel: dollar < 0 ? simple : simple.substring(0, dollar), simple };
}

/** The relative path of the file that declares a top-level type: "com/acme/Order.java". */
export function sourcePathOf(typeName: string): string {
  const { packageName, topLevel } = splitType(typeName);
  return (packageName ? packageName.replace(/\./g, '/') + '/' : '') + topLevel + '.java';
}

export function isValidTypeName(typeName: string): boolean {
  return /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(typeName);
}

/** The fully qualified name for a class in a file with this package. */
export function qualified(packageName: string, simple: string): string {
  return packageName ? `${packageName}.${simple}` : simple;
}

/**
 * Class and method of a Java debugger frame label. Microsoft's Java debugger labels frames like
 * "OrderService.quote(Order, int)" or "Order$Line.total()" or "lambda$0(String)"; anything after the parameter list
 * (a line suffix) is ignored.
 */
export function parseFrameName(name: string): { simpleClass: string | null; method: string } {
  const paren = name.indexOf('(');
  const head = (paren < 0 ? name : name.substring(0, paren)).trim();
  const dot = head.lastIndexOf('.');
  if (dot < 0) return { simpleClass: null, method: head };
  return { simpleClass: head.substring(0, dot), method: head.substring(dot + 1) };
}

/** True when the source declares a classic "static void main(String[] ...)" or "static void main(String...)". */
export function declaresMain(source: string): boolean {
  return /\bstatic\s+(?:final\s+)?void\s+main\s*\(\s*(?:final\s+)?String\s*(?:\[\s*\]|\.\.\.)\s*\w*\s*(?:\[\s*\])?\s*\)/.test(
    source,
  ) || /\bvoid\s+main\s*\(\s*\)/.test(source);
}

/** DAP stop reasons to the names the MCP tools use (Eclipse's DebugStopTracker): BREAKPOINT, EXCEPTION, ... */
export function stopReason(reason: string): string {
  switch (reason) {
    case 'breakpoint':
    case 'function breakpoint':
    case 'data breakpoint':
    case 'instruction breakpoint':
      return 'BREAKPOINT';
    case 'exception':
      return 'EXCEPTION';
    case 'step':
      return 'STEP_END';
    case 'pause':
    case 'entry':
      return 'PAUSED';
    default:
      return reason.toUpperCase().replace(/\s+/g, '_');
  }
}

/** Eclipse's simple display of a launch's program: "Agentic Debugger - <project> - <Main>". */
export function launchNameFor(projectName: string, typeName: string): string {
  return `Agentic Debugger - ${projectName} - ${splitType(typeName).simple}`;
}

/**
 * The test methods a JUnit 4 or 5 source declares: methods annotated with @Test, @ParameterizedTest or @RepeatedTest
 * (also fully qualified, e.g. @org.junit.jupiter.api.Test). Comments and strings are not parsed: a candidate list, as
 * in the Eclipse plugin, not proof that a test runner is configured.
 */
export function testMethods(source: string): string[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const found: string[] = [];
  const pattern = /@(?:[\w.]+\.)?(Test|ParameterizedTest|RepeatedTest)\b(?:\s*\([^)]*\))?((?:\s*@[\w.]+(?:\s*\([^)]*\))?)*)\s*(?:(?:public|protected|private|static|final|synchronized)\s+)*(?:<[^>]+>\s*)?[\w$.<>\[\], ]+?\s+([A-Za-z_$][\w$]*)\s*\(/g;
  for (const match of text.matchAll(pattern)) {
    if (!found.includes(match[3])) found.push(match[3]);
  }
  return found;
}
