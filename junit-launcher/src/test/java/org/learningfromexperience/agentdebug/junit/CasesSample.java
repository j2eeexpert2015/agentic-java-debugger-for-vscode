package org.learningfromexperience.agentdebug.junit;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * Test cases the launcher runs in AgenticJUnitLauncherTest. Not run by Surefire itself (the name does not end in
 * "Test"); tagged like the demo's excluded tests, which the launcher must run anyway.
 */
@Tag("demo-failing")
class CasesSample {

    @Test
    void passes() {
        assertEquals(2, 1 + 1);
    }

    @Test
    void failsWithValues() {
        assertEquals(100, 120, "points");
    }

    @Test
    void throwsError() {
        throw new IllegalStateException("boom");
    }

    @Disabled("not today")
    @Test
    void disabled() {
    }

    @ParameterizedTest
    @ValueSource(ints = {1, 2, 3})
    void evenOnly(int value) {
        assertEquals(0, value % 2);
    }
}
