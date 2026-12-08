package org.learningfromexperience.agentdebug.junit;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.lang.reflect.Method;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.platform.engine.TestExecutionResult;
import org.junit.platform.engine.TestSource;
import org.junit.platform.engine.support.descriptor.ClassSource;
import org.junit.platform.engine.support.descriptor.MethodSource;
import org.junit.platform.launcher.TestExecutionListener;
import org.junit.platform.launcher.TestIdentifier;
import org.junit.platform.launcher.TestPlan;

/**
 * Turns JUnit Platform events into "testFinished" lines: per test PASSED, FAILED (an assertion failed), ERROR (any
 * other exception), SKIPPED (disabled or aborted, with the reason), with duration, message, exception class, the
 * expected and actual values when the exception carries them (opentest4j's AssertionFailedError, read by reflection),
 * and the stack trace. A failed container (a class whose setup failed) is reported too, as ERROR.
 */
final class ResultListener implements TestExecutionListener {

    private static final Pattern INVOCATION = Pattern.compile(":#(\\d+)\\]$");

    private final Results out;
    private final Map<String, Long> started = new ConcurrentHashMap<>();
    private final AtomicInteger planned = new AtomicInteger();
    private final AtomicInteger finished = new AtomicInteger();
    private final AtomicInteger failed = new AtomicInteger();

    ResultListener(Results out) {
        this.out = out;
    }

    @Override
    public void testPlanExecutionStarted(TestPlan plan) {
        planned.set((int) plan.countTestIdentifiers(TestIdentifier::isTest));
        Map<String, Object> fields = new LinkedHashMap<>();
        fields.put("planned", planned.get());
        out.event("planStarted", fields);
    }

    @Override
    public void executionStarted(TestIdentifier id) {
        started.put(id.getUniqueId(), System.nanoTime());
        if (id.isTest()) {
            Map<String, Object> fields = identity(id);
            out.event("testStarted", fields);
        }
    }

    @Override
    public void executionSkipped(TestIdentifier id, String reason) {
        if (!id.isTest() && !id.isContainer()) return;
        Map<String, Object> fields = identity(id);
        fields.put("status", "SKIPPED");
        fields.put("message", reason == null ? "" : reason);
        finished.incrementAndGet();
        out.event("testFinished", fields);
    }

    @Override
    public void executionFinished(TestIdentifier id, TestExecutionResult result) {
        Long begin = started.remove(id.getUniqueId());
        boolean ok = result.getStatus() == TestExecutionResult.Status.SUCCESSFUL;
        // Containers are reported only when they failed (e.g. @BeforeAll or the Spring context of the class).
        if (!id.isTest() && ok) return;
        if (!id.isTest() && !hasJavaSource(id)) return;
        Map<String, Object> fields = identity(id);
        if (!id.isTest()) fields.put("container", true);
        if (begin != null) fields.put("seconds", (System.nanoTime() - begin) / 1_000_000_000.0);
        Optional<Throwable> thrown = result.getThrowable();
        switch (result.getStatus()) {
            case SUCCESSFUL:
                fields.put("status", "PASSED");
                break;
            case ABORTED:
                fields.put("status", "SKIPPED");
                fields.put("message", "Aborted: " + thrown.map(Throwable::getMessage).orElse(""));
                break;
            default:
                Throwable t = thrown.orElse(null);
                fields.put("status", t instanceof AssertionError ? "FAILED" : "ERROR");
                failed.incrementAndGet();
                if (t != null) {
                    fields.put("message", t.getMessage() == null ? t.getClass().getName() : t.getMessage());
                    fields.put("exceptionClass", t.getClass().getName());
                    String expected = value(t, "getExpected", "isExpectedDefined");
                    String actual = value(t, "getActual", "isActualDefined");
                    if (expected != null) fields.put("expected", expected);
                    if (actual != null) fields.put("actual", actual);
                    fields.put("trace", trace(t));
                }
        }
        if (id.isTest()) finished.incrementAndGet();
        out.event("testFinished", fields);
    }

    Map<String, Object> summary() {
        Map<String, Object> fields = new LinkedHashMap<>();
        fields.put("planned", planned.get());
        fields.put("finished", finished.get());
        fields.put("failed", failed.get());
        return fields;
    }

    private static boolean hasJavaSource(TestIdentifier id) {
        Optional<TestSource> source = id.getSource();
        return source.isPresent() && (source.get() instanceof ClassSource || source.get() instanceof MethodSource);
    }

    /** className, methodName (with "[n]" for the n-th invocation of a parameterized or repeated test), names, ID. */
    static Map<String, Object> identity(TestIdentifier id) {
        Map<String, Object> fields = new LinkedHashMap<>();
        String className = "";
        String methodName = "";
        Optional<TestSource> source = id.getSource();
        if (source.isPresent() && source.get() instanceof MethodSource) {
            MethodSource method = (MethodSource) source.get();
            className = method.getClassName();
            methodName = method.getMethodName();
            Matcher invocation = INVOCATION.matcher(id.getUniqueId());
            if (invocation.find()) methodName = methodName + "[" + invocation.group(1) + "]";
        } else if (source.isPresent() && source.get() instanceof ClassSource) {
            className = ((ClassSource) source.get()).getClassName();
            methodName = "";
        }
        fields.put("className", className);
        fields.put("methodName", methodName);
        fields.put("displayName", id.getDisplayName());
        fields.put("uniqueId", id.getUniqueId());
        return fields;
    }

    /** expected/actual of opentest4j's AssertionFailedError (and look-alikes), without a compile-time dependency. */
    static String value(Throwable t, String getter, String definedCheck) {
        try {
            try {
                Method defined = t.getClass().getMethod(definedCheck);
                if (Boolean.FALSE.equals(defined.invoke(t))) return null;
            } catch (NoSuchMethodException noCheck) {
                // No such check: the getter decides.
            }
            Method get = t.getClass().getMethod(getter);
            Object wrapper = get.invoke(t);
            if (wrapper == null) return null;
            try {
                Object text = wrapper.getClass().getMethod("getStringRepresentation").invoke(wrapper);
                return text == null ? null : text.toString();
            } catch (NoSuchMethodException plainValue) {
                return String.valueOf(wrapper);
            }
        } catch (ReflectiveOperationException | RuntimeException none) {
            return null;
        }
    }

    static String trace(Throwable t) {
        StringWriter text = new StringWriter();
        t.printStackTrace(new PrintWriter(text));
        return text.toString();
    }
}
