package org.learningfromexperience.agentdebug.report;

import java.io.IOException;
import java.io.InputStream;
import java.io.StringReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.Locale;
import java.util.Properties;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * OPEN-95: which code a build was made from, so "is the code that runs the code I just delivered?" is answered by
 * reading one short text (Ayan 1-2 Dec: an old MCP jar and stale build outputs cost more than an hour).
 *
 * <p><b>The stamp.</b> The git commit the files were built from, 7 characters ({@code 3f2c1a9}), followed by
 * {@code + changes} when tracked files differed from that commit at build time (a delivery unpacked but not yet
 * committed). {@code unknown} when the build had no git folder (a source zip).
 *
 * <p><b>How it is made.</b> {@link #main} runs before this module compiles (report/pom.xml, phase generate-resources,
 * as a single source file, so it needs nothing but the JDK; no git program is needed either: GitHub Desktop does not
 * put one on the PATH). It reads the commit from the git folder ({@code HEAD}, {@code refs}, {@code packed-refs}) and
 * compares each tracked file's size and modification time with what git's index recorded, the same first test git
 * itself makes. It writes {@value #RESOURCE} into the classes. The jar of this module is inside both the Eclipse
 * plugin (lib/report.jar) and the MCP server jar, so both carry the stamp of the build that made them.
 *
 * <p>Never fails the build: whatever cannot be read gives {@code unknown}, or no {@code + changes}.
 *
 * @author Ayan Dutta
 */
public final class BuildStamp {

    /** Where the stamp is, inside the jar. */
    public static final String RESOURCE = "org/learningfromexperience/agentdebug/report/build-stamp.properties";
    /** Shown when a build carries no stamp. */
    public static final String UNKNOWN = "unknown";

    private BuildStamp() {
    }

    /** This code's stamp ("3f2c1a9", "3f2c1a9 + changes"), or "unknown". */
    public static String current() {
        try (InputStream in = BuildStamp.class.getClassLoader() == null ? null
                : BuildStamp.class.getClassLoader().getResourceAsStream(RESOURCE)) {
            return in == null ? UNKNOWN : parse(new String(in.readAllBytes(), StandardCharsets.UTF_8));
        } catch (IOException | RuntimeException unreadable) {
            return UNKNOWN;
        }
    }

    /** The stamp inside another jar (the MCP server jar Claude Code starts), or "unknown". Never throws. */
    public static String of(Path jar) {
        try {
            if (jar == null || !Files.isRegularFile(jar)) return UNKNOWN;
            try (ZipFile zip = new ZipFile(jar.toFile())) {
                ZipEntry entry = zip.getEntry(RESOURCE);
                if (entry == null) return UNKNOWN;
                try (InputStream in = zip.getInputStream(entry)) {
                    return parse(new String(in.readAllBytes(), StandardCharsets.UTF_8));
                }
            }
        } catch (IOException | RuntimeException unreadable) {
            return UNKNOWN;
        }
    }

    /** The line at the bottom of the Agent Activity page and the report. */
    public static String line(String plugin, String server) {
        return line("Agentic Debugger for Eclipse", "plugin", plugin, server);
    }

    /**
     * The same for another product and IDE part (VS Code repository addition, 4 Dec 2026, report/ORIGIN.md):
     * "Agentic Debugger for Java · extension build ... · MCP server build ...".
     */
    public static String line(String product, String part, String ide, String server) {
        return product + " \u00b7 " + part + " build " + orUnknown(ide) + " \u00b7 MCP server build " + orUnknown(server);
    }

    static String orUnknown(String stamp) {
        return stamp == null || stamp.isBlank() ? UNKNOWN : stamp;
    }

    /** "commit=3f2c1a9" and "changes=true" to "3f2c1a9 + changes". */
    static String parse(String properties) throws IOException {
        Properties p = new Properties();
        p.load(new StringReader(properties));
        String commit = p.getProperty("commit", "").trim();
        if (!commit.matches("[0-9a-f]{7,40}")) return UNKNOWN;
        return commit + ("true".equals(p.getProperty("changes", "").trim()) ? " + changes" : "");
    }

    /** The file's text for a repository: "commit=...", "changes=true|false|unknown". Never throws. */
    static String describe(Path root) {
        String commit = null;
        Boolean changes = null;
        try {
            Path git = gitDir(root);
            if (git != null) {
                commit = commit(git);
                if (commit != null) changes = changed(root, git);
            }
        } catch (IOException | RuntimeException unreadable) {
            // Whatever was found so far is used.
        }
        return "# Written by BuildStamp at build time (OPEN-95)\ncommit=" + (commit == null ? UNKNOWN : commit)
                + "\nchanges=" + (changes == null ? UNKNOWN : changes) + "\n";
    }

    /** The git folder: {@code .git}, or where a {@code .git} file points (a worktree); null when there is none. */
    static Path gitDir(Path root) throws IOException {
        Path dotGit = root.resolve(".git");
        if (Files.isDirectory(dotGit)) return dotGit;
        if (Files.isRegularFile(dotGit)) {
            String text = Files.readString(dotGit, StandardCharsets.UTF_8).trim();
            if (text.startsWith("gitdir:")) {
                Path dir = root.resolve(text.substring("gitdir:".length()).trim()).normalize();
                return Files.isDirectory(dir) ? dir : null;
            }
        }
        return null;
    }

    /** The commit HEAD names, 7 characters, lower case; null when it cannot be found. */
    static String commit(Path git) throws IOException {
        Path head = git.resolve("HEAD");
        if (!Files.isRegularFile(head)) return null;
        String text = Files.readString(head, StandardCharsets.UTF_8).trim();
        String sha = text;
        if (text.startsWith("ref:")) {
            String ref = text.substring("ref:".length()).trim();
            Path common = commonDir(git);
            sha = null;
            for (Path dir : new Path[] {git, common}) {
                Path loose = dir.resolve(ref);
                if (Files.isRegularFile(loose)) {
                    sha = Files.readString(loose, StandardCharsets.UTF_8).trim();
                    break;
                }
            }
            if (sha == null) sha = packed(common.resolve("packed-refs"), ref);
        }
        if (sha == null) return null;
        sha = sha.toLowerCase(Locale.ROOT);
        return sha.matches("[0-9a-f]{40}([0-9a-f]{24})?") ? sha.substring(0, 7) : null;
    }

    private static Path commonDir(Path git) throws IOException {
        Path file = git.resolve("commondir");
        if (!Files.isRegularFile(file)) return git;
        Path dir = git.resolve(Files.readString(file, StandardCharsets.UTF_8).trim()).normalize();
        return Files.isDirectory(dir) ? dir : git;
    }

    private static String packed(Path file, String ref) throws IOException {
        if (!Files.isRegularFile(file)) return null;
        for (String line : Files.readAllLines(file, StandardCharsets.UTF_8)) {
            line = line.trim();
            if (line.isEmpty() || line.startsWith("#") || line.startsWith("^")) continue;
            int space = line.indexOf(' ');
            if (space > 0 && line.substring(space + 1).trim().equals(ref)) return line.substring(0, space);
        }
        return null;
    }

    /**
     * True when a tracked file differs from what git's index recorded (missing, other size, other modification time),
     * or a merge is unfinished; false when none does; null when the index cannot be read (no index, a format this
     * does not know, a split index).
     */
    static Boolean changed(Path root, Path git) throws IOException {
        Path file = git.resolve("index");
        if (!Files.isRegularFile(file)) return null;
        byte[] b = Files.readAllBytes(file);
        if (b.length < 12 || b[0] != 'D' || b[1] != 'I' || b[2] != 'R' || b[3] != 'C') return null;
        int version = int32(b, 4);
        if (version < 2 || version > 4) return null;
        int count = int32(b, 8);
        int pos = 12;
        String previous = "";
        boolean changed = false;
        for (int i = 0; i < count; i++) {
            if (pos + 62 > b.length) return null;
            long mtime = int32(b, pos + 8) & 0xFFFFFFFFL;
            int mode = int32(b, pos + 24);
            long size = int32(b, pos + 36) & 0xFFFFFFFFL;
            int flags = ((b[pos + 60] & 0xFF) << 8) | (b[pos + 61] & 0xFF);
            int header = 62;
            int extended = 0;
            if ((flags & 0x4000) != 0) {
                if (version < 3 || pos + 64 > b.length) return null;
                extended = ((b[pos + 62] & 0xFF) << 8) | (b[pos + 63] & 0xFF);
                header = 64;
            }
            int at = pos + header;
            String path;
            if (version == 4) {
                long[] cut = varint(b, at);
                at = (int) cut[1];
                int end = nul(b, at);
                if (end < 0 || cut[0] > previous.length()) return null;
                path = previous.substring(0, previous.length() - (int) cut[0])
                        + new String(b, at, end - at, StandardCharsets.UTF_8);
                pos = end + 1;
            } else {
                int end = nul(b, at);
                if (end < 0) return null;
                path = new String(b, at, end - at, StandardCharsets.UTF_8);
                pos += (header + (end - at) + 8) & ~7;
            }
            previous = path;
            if (changed) continue;                                  // read on only to check the format
            int type = mode & 0170000;
            if (type == 0160000 || type == 0120000) continue;      // submodules and links: not compared
            if ((extended & 0x4000) != 0) continue;                // skip-worktree: not in the working folder
            if (((flags >> 12) & 3) != 0 || (extended & 0x2000) != 0) {   // merge in progress, intent to add
                changed = true;
                continue;
            }
            Path tracked = root.resolve(path);
            BasicFileAttributes a;
            try {
                a = Files.readAttributes(tracked, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
            } catch (IOException missing) {
                changed = true;
                continue;
            }
            long seconds = a.lastModifiedTime().toInstant().getEpochSecond() & 0xFFFFFFFFL;
            if ((a.size() & 0xFFFFFFFFL) != size || seconds != mtime) changed = true;
        }
        // Extensions follow the entries; a split index ("link") keeps its entries in another file.
        while (pos + 8 <= b.length - 20) {
            if (b[pos] == 'l' && b[pos + 1] == 'i' && b[pos + 2] == 'n' && b[pos + 3] == 'k') return null;
            int length = int32(b, pos + 4);
            if (length < 0) break;
            pos += 8 + length;
        }
        return changed;
    }

    private static int int32(byte[] b, int at) {
        return ((b[at] & 0xFF) << 24) | ((b[at + 1] & 0xFF) << 16) | ((b[at + 2] & 0xFF) << 8) | (b[at + 3] & 0xFF);
    }

    private static int nul(byte[] b, int from) {
        for (int i = from; i < b.length; i++) if (b[i] == 0) return i;
        return -1;
    }

    /** git's offset number (index version 4): {value, position after it}. */
    private static long[] varint(byte[] b, int at) {
        int c = b[at++] & 0xFF;
        long value = c & 127;
        while ((c & 128) != 0) {
            c = b[at++] & 0xFF;
            value = ((value + 1) << 7) | (c & 127);
        }
        return new long[] {value, at};
    }

    /**
     * Build step: {@code java BuildStamp.java <repository folder> <file to write>}. Prints the stamp; never fails.
     */
    public static void main(String[] args) throws IOException {
        if (args.length != 2) {
            System.err.println("usage: java BuildStamp.java <repository folder> <file to write>");
            return;
        }
        String text = describe(Path.of(args[0]).toAbsolutePath().normalize());
        Path out = Path.of(args[1]);
        if (out.getParent() != null) Files.createDirectories(out.getParent());
        Files.writeString(out, text, StandardCharsets.UTF_8);
        System.out.println("[build-stamp] " + parse(text) + " -> " + out);
    }
}
