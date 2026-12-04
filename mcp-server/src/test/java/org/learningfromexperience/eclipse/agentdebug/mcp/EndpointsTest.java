package org.learningfromexperience.eclipse.agentdebug.mcp;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.atomic.AtomicLong;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** EP-U: picking the VS Code window from the endpoint files (several windows). */
class EndpointsTest {

    @TempDir
    Path temp;

    private Path write(String name, long pid, int port, String... folders) throws IOException {
        StringBuilder f = new StringBuilder();
        for (String folder : folders) {
            if (f.length() > 0) f.append(',');
            f.append('"').append(folder.replace("\\", "\\\\")).append('"');
        }
        Path file = temp.resolve(name);
        Files.writeString(file, "{\"pid\":" + pid + ",\"port\":" + port + ",\"tokenFile\":\""
                + temp.resolve("bridge-" + port + ".token").toString().replace("\\", "\\\\") + "\",\"folders\":[" + f + "]}",
                StandardCharsets.UTF_8);
        return file;
    }

    private Endpoints endpoints(Path working, long... alivePids) {
        return new Endpoints(temp, working, pid -> {
            for (long a : alivePids) if (a == pid) return true;
            return false;
        }, new AtomicLong(0)::incrementAndGet);
    }

    @Test
    void epU1_noDirectoryMeansTheFixedPort() {
        Endpoints e = new Endpoints(null, temp, pid -> true, () -> 0);
        Endpoints.Target t = e.target(8766, temp.resolve("bridge-8766.token"));
        assertEquals(8766, t.port());
        assertEquals("fixed", t.why());
    }

    @Test
    void epU2_theWindowHoldingTheWorkingFolderWins() throws IOException {
        Path a = temp.resolve("projA");
        Path b = temp.resolve("projB");
        write("1.json", 1, 8766, a.toString());
        write("2.json", 2, 50123, b.toString());
        Endpoints.Target t = endpoints(b.resolve("module"), 1, 2).target(8766, temp.resolve("x"));
        assertEquals(50123, t.port());
    }

    @Test
    void epU3_theDeepestFolderWins() throws IOException {
        Path root = temp.resolve("repo");
        write("1.json", 1, 8766, root.toString());
        write("2.json", 2, 50124, root.resolve("module").toString());
        assertEquals(50124, endpoints(root.resolve("module").resolve("src"), 1, 2).target(8766, temp).port());
        assertEquals(8766, endpoints(root.resolve("other"), 1, 2).target(1, temp).port());
    }

    @Test
    void epU4_aWindowThatEndedIsIgnored() throws IOException {
        Path a = temp.resolve("projA");
        write("1.json", 1, 50125, a.toString());
        write("2.json", 2, 50126, temp.resolve("projB").toString());
        Endpoints.Target t = endpoints(a, 2).target(8766, temp);
        assertEquals(50126, t.port());   // the only live window
        assertEquals("only window", t.why());
    }

    @Test
    void epU5_noMatchAndSeveralWindowsMeansTheFixedPort() throws IOException {
        write("1.json", 1, 50127, temp.resolve("a").toString());
        write("2.json", 2, 50128, temp.resolve("b").toString());
        assertEquals(8766, endpoints(temp.resolve("c"), 1, 2).target(8766, temp).port());
    }

    @Test
    void epU6_parseRefusesWhatIsNotAnEndpoint() {
        assertNull(Endpoints.parse("not json"));
        assertNull(Endpoints.parse("{\"pid\":1,\"port\":70000,\"tokenFile\":\"t\"}"));
        assertNull(Endpoints.parse("{\"pid\":1,\"port\":8766}"));
        assertNotNull(Endpoints.parse("{\"pid\":1,\"port\":8766,\"tokenFile\":\"t\",\"folders\":[]}"));
    }

    @Test
    void epU7_pathsAreComparedWithoutTrailingSlashes() {
        assertEquals(Endpoints.normal("C:/a/b"), Endpoints.normal("C:\\a\\b\\"));
    }
}
