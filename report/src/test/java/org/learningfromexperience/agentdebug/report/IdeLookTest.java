package org.learningfromexperience.agentdebug.report;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * JUnit 5 unit tests for {@link IdeLook} (IL-U1 to IL-U2, 1 Dec 2026): the HTML report follows the look the IDE reports.
 *
 * @author Ayan Dutta
 */
class IdeLookTest {

    @AfterEach
    void forget() {
        IdeLook.reset();
    }

    @Test
    @DisplayName("IL-U1 nothing said (older plugin, no live events): light")
    void ilU1() {
        assertFalse(IdeLook.dark());
        IdeLook.seen(null);
        IdeLook.seen("{\"status\":\"success\"}");
        IdeLook.seen("Unknown command");
        assertFalse(IdeLook.dark());
    }

    @Test
    @DisplayName("IL-U2 the latest answer counts; an answer without the field keeps the last look")
    void ilU2() {
        IdeLook.seen("{\"status\":\"success\",\"ideLook\":\"dark\"}");
        assertTrue(IdeLook.dark());
        IdeLook.seen("{\"status\":\"success\"}");
        assertTrue(IdeLook.dark(), "kept");
        IdeLook.seen("{\"status\":\"success\",\"ideLook\":\"light\"}");
        assertFalse(IdeLook.dark());
    }

    @Test
    @DisplayName("IL-U3 the plugin's build stamp (OPEN-95): taken from the answer, kept when an answer has none, odd text ignored")
    void ilU3() {
        assertNull(IdeLook.build());
        IdeLook.seen("{\"status\":\"success\",\"ideLook\":\"dark\",\"ideBuild\":\"3f2c1a9 + changes\"}");
        assertEquals("3f2c1a9 + changes", IdeLook.build());
        IdeLook.seen("{\"status\":\"success\",\"ideLook\":\"dark\"}");
        assertEquals("3f2c1a9 + changes", IdeLook.build(), "kept");
        IdeLook.seen("{\"ideBuild\":\"<script>\"}");
        assertEquals("3f2c1a9 + changes", IdeLook.build(), "not a stamp: ignored");
        IdeLook.seen("{\"ideBuild\":\"unknown\"}");
        assertEquals("unknown", IdeLook.build());
    }
}
