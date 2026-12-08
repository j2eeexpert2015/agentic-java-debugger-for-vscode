package org.learningfromexperience.agentdebug.junit;

import static org.junit.platform.engine.discovery.DiscoverySelectors.selectClass;
import static org.junit.platform.engine.discovery.DiscoverySelectors.selectMethod;

import java.io.IOException;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.platform.engine.DiscoverySelector;
import org.junit.platform.launcher.Launcher;
import org.junit.platform.launcher.LauncherDiscoveryRequest;
import org.junit.platform.launcher.core.LauncherDiscoveryRequestBuilder;
import org.junit.platform.launcher.core.LauncherFactory;

/**
 * Runs one JUnit test class or test method in the project's own test JVM, the way an IDE runs it: the build's tag
 * filters (Surefire excludedGroups, Gradle excludeTags) do not apply. Started by VS Code's Java debugger as the main
 * class of an agent's debug launch, so the agent's breakpoints stop the test.
 *
 * <pre>
 * java ... org.learningfromexperience.agentdebug.junit.AgenticJUnitLauncher
 *      --results &lt;file&gt; --class &lt;fully.qualified.TestClass&gt; [--method &lt;methodName&gt;]
 * </pre>
 *
 * Writes one JSON object per line to the results file (see {@link Results}); the last line of a complete run is
 * {@code {"event":"runFinished",...}}. Exit code 0 when the run itself worked (tests may still have failed), 2 when
 * it could not run, 64 for wrong arguments.
 */
public final class AgenticJUnitLauncher {

    /** Version of the results format; the extension refuses lines of a newer major format. */
    public static final int FORMAT = 1;

    private AgenticJUnitLauncher() {
    }

    public static void main(String[] args) {
        int code;
        try {
            code = run(args);
        } catch (Throwable unexpected) {
            unexpected.printStackTrace();
            code = 2;
        }
        // Ends threads the tests left running (a Spring context, executors), as IDE test runners do.
        System.out.flush();
        System.err.flush();
        System.exit(code);
    }

    static int run(String[] args) throws IOException {
        Map<String, String> options = options(args);
        String resultsFile = options.get("--results");
        String className = options.get("--class");
        String methodName = options.getOrDefault("--method", "");
        if (resultsFile == null || className == null || className.isEmpty()) {
            System.err.println("Usage: AgenticJUnitLauncher --results <file> --class <TestClass> [--method <name>]");
            return 64;
        }
        try (Results out = Results.open(resultsFile)) {
            Map<String, Object> start = new LinkedHashMap<>();
            start.put("format", FORMAT);
            start.put("className", className);
            start.put("methodName", methodName);
            start.put("platform", platformVersion());
            start.put("java", System.getProperty("java.version"));
            out.event("runStarted", start);
            try {
                List<DiscoverySelector> selectors = selectors(className, methodName);
                LauncherDiscoveryRequest request = LauncherDiscoveryRequestBuilder.request().selectors(selectors).build();
                Launcher launcher = LauncherFactory.create();
                ResultListener listener = new ResultListener(out);
                launcher.execute(request, listener);
                out.event("runFinished", listener.summary());
                return 0;
            } catch (Throwable failure) {
                Map<String, Object> error = new LinkedHashMap<>();
                error.put("message", String.valueOf(failure.getMessage()));
                error.put("exceptionClass", failure.getClass().getName());
                error.put("trace", ResultListener.trace(failure));
                out.event("runError", error);
                return 2;
            }
        }
    }

    /** The selectors for a class, or for every method of that name (overloads, inherited ones) in it. */
    static List<DiscoverySelector> selectors(String className, String methodName) throws ClassNotFoundException {
        ClassLoader loader = Thread.currentThread().getContextClassLoader();
        Class<?> type;
        try {
            type = Class.forName(className, false, loader == null ? AgenticJUnitLauncher.class.getClassLoader() : loader);
        } catch (ClassNotFoundException missing) {
            throw new ClassNotFoundException("Test class " + className + " is not on the test class path. Is it "
                    + "compiled? (VS Code's Problems view shows compile errors.)", missing);
        }
        List<DiscoverySelector> selectors = new ArrayList<>();
        if (methodName == null || methodName.isEmpty()) {
            selectors.add(selectClass(type));
            return selectors;
        }
        // Parameterized and repeated test methods have parameters, so the method is found by name, not by a
        // no-argument signature. A subclass method hides the parent's method with the same parameters.
        List<String> seen = new ArrayList<>();
        for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
            for (Method m : c.getDeclaredMethods()) {
                if (!m.getName().equals(methodName) || m.isSynthetic() || m.isBridge()) continue;
                String signature = java.util.Arrays.toString(m.getParameterTypes());
                if (seen.contains(signature)) continue;
                seen.add(signature);
                selectors.add(selectMethod(type, m));
            }
        }
        if (selectors.isEmpty()) {
            throw new IllegalArgumentException("No method named " + methodName + " in " + className
                    + " or its superclasses");
        }
        return selectors;
    }

    static String platformVersion() {
        Package p = Launcher.class.getPackage();
        String version = p == null ? null : p.getImplementationVersion();
        return version == null ? "unknown" : version;
    }

    private static Map<String, String> options(String[] args) {
        Map<String, String> options = new LinkedHashMap<>();
        for (int i = 0; i + 1 < args.length; i += 2) options.put(args[i], args[i + 1]);
        return options;
    }
}
