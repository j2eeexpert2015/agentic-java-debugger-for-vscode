package org.learningfromexperience.eclipse.agentdebug.mcp;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.LongPredicate;
import java.util.function.LongSupplier;

import org.learningfromexperience.agentdebug.report.format.Json;

/**
 * Which VS Code window the agent means, when several are open (VS Code repository addition, 4 Dec 2026; not in the
 * Eclipse plugin, which has one workbench).
 *
 * <p>Every VS Code window with the extension writes an endpoint file into {@code AGENTDEBUG_ENDPOINTS_DIR}
 * ({@code ~/.vscode-agentdebug/endpoints/<pid>.json}): its bridge port, its token file, its open folders and the
 * process ID of its extension host. The first window gets the configured port; the others get a free one. This class
 * picks the window whose open folder holds the agent's working folder (the MCP server's own working folder, which the
 * agent starts it in); the deepest folder wins. A file whose process has ended is ignored. When no window matches,
 * the only window there is, else the fixed port and token file as before (so Eclipse and a single window behave as
 * they always did).
 *
 * <p>Read again at most every 2 seconds, so a window opened or closed later is found. Never throws.
 *
 * @author Ayan Dutta
 */
final class Endpoints {

    static final String ENV_DIR = "AGENTDEBUG_ENDPOINTS_DIR";
    static final long CACHE_MILLIS = 2_000;

    /** Where to connect. */
    record Target(int port, Path tokenFile, String why) {
    }

    /** One window's endpoint file. */
    record Endpoint(long pid, int port, Path tokenFile, List<String> folders) {
    }

    private final Path dir;
    private final Path workingFolder;
    private final LongPredicate alive;
    private final LongSupplier clock;
    private long readAt = Long.MIN_VALUE;
    private List<Endpoint> cached = List.of();

    Endpoints(Path dir, Path workingFolder, LongPredicate alive, LongSupplier clock) {
        this.dir = dir;
        this.workingFolder = workingFolder;
        this.alive = alive;
        this.clock = clock;
    }

    static Endpoints fromEnvironment(Map<String, String> env) {
        String configured = env == null ? null : env.get(ENV_DIR);
        Path dir = configured == null || configured.isBlank() ? null : Path.of(configured.strip());
        return new Endpoints(dir, Path.of(System.getProperty("user.dir", ".")).toAbsolutePath(),
                pid -> ProcessHandle.of(pid).map(ProcessHandle::isAlive).orElse(false), System::currentTimeMillis);
    }

    /** The window to talk to; the fixed port and token file when there are no endpoint files. */
    synchronized Target target(int fixedPort, Path fixedTokenFile) {
        if (dir == null) return new Target(fixedPort, fixedTokenFile, "fixed");
        List<Endpoint> endpoints = endpoints();
        Endpoint best = null;
        int bestLength = -1;
        String here = normal(workingFolder.toString());
        for (Endpoint endpoint : endpoints) {
            for (String folder : endpoint.folders()) {
                String f = normal(folder);
                if (f.isEmpty()) continue;
                boolean inside = here.equals(f) || here.startsWith(f.endsWith("/") ? f : f + "/");
                if (inside && f.length() > bestLength) {
                    best = endpoint;
                    bestLength = f.length();
                }
            }
        }
        if (best != null) return new Target(best.port(), best.tokenFile(), "window with " + workingFolder);
        if (endpoints.size() == 1) return new Target(endpoints.get(0).port(), endpoints.get(0).tokenFile(), "only window");
        return new Target(fixedPort, fixedTokenFile, "fixed");
    }

    private List<Endpoint> endpoints() {
        long now = clock.getAsLong();
        if (readAt != Long.MIN_VALUE && now - readAt < CACHE_MILLIS) return cached;
        readAt = now;
        List<Endpoint> found = new ArrayList<>();
        if (Files.isDirectory(dir)) {
            try (DirectoryStream<Path> files = Files.newDirectoryStream(dir, "*.json")) {
                for (Path file : files) {
                    Endpoint endpoint = parse(read(file));
                    if (endpoint != null && alive.test(endpoint.pid())) found.add(endpoint);
                }
            } catch (IOException | RuntimeException unreadable) {
                // A file being written or removed right now: the next read sees it.
            }
        }
        cached = List.copyOf(found);
        return cached;
    }

    private static String read(Path file) {
        try {
            return Files.readString(file, StandardCharsets.UTF_8);
        } catch (IOException | RuntimeException unreadable) {
            return null;
        }
    }

    /** One endpoint file's JSON, or null when it is not one. Pure; unit-tested. */
    static Endpoint parse(String json) {
        Map<String, Object> o = Json.obj(Json.parse(json));
        try {
            String pid = Json.str(o.get("pid"));
            String port = Json.str(o.get("port"));
            String token = Json.str(o.get("tokenFile"));
            if (pid == null || port == null || token == null || token.isBlank()) return null;
            List<String> folders = new ArrayList<>();
            for (Object folder : Json.arr(o.get("folders"))) if (folder instanceof String f) folders.add(f);
            int p = Integer.parseInt(port);
            if (p < 1 || p > 65_535) return null;
            return new Endpoint(Long.parseLong(pid), p, Path.of(token), List.copyOf(folders));
        } catch (RuntimeException invalid) {
            return null;
        }
    }

    /** Forward slashes, no trailing slash; lower case on Windows, where file names ignore case. */
    static String normal(String path) {
        String p = path == null ? "" : path.strip().replace('\\', '/');
        while (p.length() > 1 && p.endsWith("/")) p = p.substring(0, p.length() - 1);
        boolean windows = System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("win");
        return windows ? p.toLowerCase(Locale.ROOT) : p;
    }
}
