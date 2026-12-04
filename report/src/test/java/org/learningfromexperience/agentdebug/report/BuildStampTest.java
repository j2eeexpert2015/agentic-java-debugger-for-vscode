package org.learningfromexperience.agentdebug.report;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * Unit tests (JUnit 5) for the build stamp (OPEN-95, {@link BuildStamp}). The git folders are written by the tests
 * themselves (HEAD, refs, packed-refs, an index in git's version 2 format), so no git program is needed.
 *
 * @author Ayan Dutta
 */
class BuildStampTest {

    @TempDir
    Path root;

    private static final String SHA = "3f2c1a9b8e7d6c5b4a3f2c1a9b8e7d6c5b4a3f2c";
    private static final long MTIME = 1_764_000_000L;

    private Path git() throws IOException {
        Path git = root.resolve(".git");
        Files.createDirectories(git.resolve("refs/heads"));
        Files.writeString(git.resolve("HEAD"), "ref: refs/heads/main\n");
        Files.writeString(git.resolve("refs/heads/main"), SHA + "\n");
        return git;
    }

    private Path tracked(String path, String text) throws IOException {
        Path file = root.resolve(path);
        Files.createDirectories(file.getParent());
        Files.writeString(file, text, StandardCharsets.UTF_8);
        Files.setLastModifiedTime(file, FileTime.fromMillis(MTIME * 1000));
        return file;
    }

    /** git's index, version 2, for files as they are now (each entry: stat data, a hash, flags, the path, padding). */
    private static byte[] index(Path root, String... paths) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write("DIRC".getBytes(StandardCharsets.US_ASCII));
        int32(out, 2);
        int32(out, paths.length);
        for (String path : paths) {
            Path file = root.resolve(path);
            long size = Files.size(file);
            long mtime = Files.getLastModifiedTime(file).toInstant().getEpochSecond();
            int32(out, (int) mtime);   // ctime
            int32(out, 0);
            int32(out, (int) mtime);   // mtime
            int32(out, 0);
            int32(out, 0);             // dev, ino
            int32(out, 0);
            int32(out, 0100644);       // mode
            int32(out, 0);             // uid, gid
            int32(out, 0);
            int32(out, (int) size);
            out.write(new byte[20]);   // the object hash (not read)
            byte[] name = path.getBytes(StandardCharsets.UTF_8);
            out.write(name.length >> 8);
            out.write(name.length & 0xFF);
            out.write(name);
            int written = 62 + name.length;
            int padded = (written + 8) & ~7;
            out.write(new byte[padded - written]);
        }
        out.write(new byte[20]);       // the index's own hash
        return out.toByteArray();
    }

    private static void int32(OutputStream out, int value) throws IOException {
        out.write(value >>> 24);
        out.write((value >>> 16) & 0xFF);
        out.write((value >>> 8) & 0xFF);
        out.write(value & 0xFF);
    }

    @Test
    @DisplayName("BS-U1 the commit from HEAD and its branch file, 7 characters; files as git recorded them: no changes")
    void bsU1() throws Exception {
        Path git = git();
        tracked("a/One.java", "class One {}\n");
        tracked("README.md", "readme\n");
        Files.write(git.resolve("index"), index(root, "README.md", "a/One.java"));
        assertEquals("commit=3f2c1a9\nchanges=false", body(BuildStamp.describe(root)));
        assertEquals("3f2c1a9", BuildStamp.parse(BuildStamp.describe(root)));
    }

    @Test
    @DisplayName("BS-U2 a tracked file changed after it was recorded (a delivery unpacked, not committed): + changes")
    void bsU2() throws Exception {
        Path git = git();
        Path one = tracked("a/One.java", "class One {}\n");
        tracked("README.md", "readme\n");
        Files.write(git.resolve("index"), index(root, "README.md", "a/One.java"));
        Files.writeString(one, "class One { int x; }\n");
        assertEquals("3f2c1a9 + changes", BuildStamp.parse(BuildStamp.describe(root)), "other size");
        Files.writeString(one, "class One {}\n");
        Files.setLastModifiedTime(one, FileTime.fromMillis((MTIME + 60) * 1000));
        assertEquals("3f2c1a9 + changes", BuildStamp.parse(BuildStamp.describe(root)), "same size, other time");
        Files.setLastModifiedTime(one, FileTime.fromMillis(MTIME * 1000));
        assertEquals("3f2c1a9", BuildStamp.parse(BuildStamp.describe(root)), "as recorded again");
        Files.delete(one);
        assertEquals("3f2c1a9 + changes", BuildStamp.parse(BuildStamp.describe(root)), "deleted");
    }

    @Test
    @DisplayName("BS-U3 the branch only in packed-refs, a detached HEAD, a worktree's .git file")
    void bsU3() throws Exception {
        Path git = git();
        Files.delete(git.resolve("refs/heads/main"));
        Files.writeString(git.resolve("packed-refs"), "# pack-refs with: peeled fully-peeled sorted\n"
                + "1111111111111111111111111111111111111111 refs/heads/other\n" + SHA + " refs/heads/main\n");
        assertEquals("3f2c1a9", BuildStamp.commit(git));
        Files.writeString(git.resolve("HEAD"), "ABCDEF0123456789ABCDEF0123456789ABCDEF01\n");
        assertEquals("abcdef0", BuildStamp.commit(git), "detached");
        Path elsewhere = root.resolve("worktree");
        Files.createDirectories(elsewhere);
        Files.writeString(elsewhere.resolve(".git"), "gitdir: ../.git\n");
        assertEquals(git.normalize(), BuildStamp.gitDir(elsewhere));
    }

    @Test
    @DisplayName("BS-U4 no git folder, an unreadable index, no stamp in the jar: unknown, never an error")
    void bsU4() throws Exception {
        assertEquals("commit=unknown\nchanges=unknown", body(BuildStamp.describe(root)));
        assertEquals("unknown", BuildStamp.parse(BuildStamp.describe(root)));
        Path git = git();
        assertEquals("commit=3f2c1a9\nchanges=unknown", body(BuildStamp.describe(root)), "no index");
        Files.writeString(git.resolve("index"), "not an index");
        assertEquals("3f2c1a9", BuildStamp.parse(BuildStamp.describe(root)), "unreadable index: no + changes");
        assertEquals("unknown", BuildStamp.of(root.resolve("missing.jar")));
        assertNull(BuildStamp.changed(root, root.resolve("nowhere")));
    }

    @Test
    @DisplayName("BS-U5 the stamp read back from a jar (the MCP server jar), and the line shown under the page")
    void bsU5() throws Exception {
        Path jar = root.resolve("server.jar");
        try (ZipOutputStream zip = new ZipOutputStream(Files.newOutputStream(jar))) {
            zip.putNextEntry(new ZipEntry(BuildStamp.RESOURCE));
            zip.write("commit=1b7e004\nchanges=true\n".getBytes(StandardCharsets.UTF_8));
            zip.closeEntry();
        }
        assertEquals("1b7e004 + changes", BuildStamp.of(jar));
        assertEquals("Agentic Debugger for Eclipse · plugin build 3f2c1a9 · MCP server build unknown",
                BuildStamp.line("3f2c1a9", null));
        assertTrue(BuildStamp.current().matches("unknown|[0-9a-f]{7}( \\+ changes)?"), BuildStamp.current());
    }

    /** The properties without the comment line, line endings as \n. */
    private static String body(String text) {
        return text.replace("\r\n", "\n").lines().filter(l -> !l.startsWith("#")).reduce((a, b) -> a + "\n" + b).orElse("");
    }
}
