package org.learningfromexperience.agentdebug.report;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.stream.Stream;

/**
 * Names of report files (OPEN-30): one HTML file per investigation, named so a person recognizes it,
 * {@code <application>-v<n>.html}, for example {@code OrdersApplication-v3.html} (Ayan, 29 Nov: a version number
 * instead of the date and time, which made long names that were hard to tell apart).
 *
 * <p>The application is what the investigation launched (main class, or test class and method); without a launch it
 * is {@value #NO_TARGET}. The version is one more than the highest already in the folder for that application: the
 * first report is {@code -v1}; with {@code -v1} and {@code -v2} there, the next is {@code -v3}; a deleted version is
 * not reused while a higher one exists. Files named the old way ({@code OrdersApplication_2026-11-24_10-39-31.html})
 * are left alone and do not count. The date and time are in the report itself.
 *
 * <p>Part of the event model on purpose: the MCP server decides the path, so it can print it and tell the agent,
 * and the writer only writes there (ADR-009, the model knows nothing about any writer).
 *
 * @author Ayan Dutta
 */
public final class ReportFiles {

    public static final String NO_TARGET = "Investigation";
    public static final String EXTENSION = ".html";
    private static final String VERSION = "-v";
    private static final int MAX_TARGET_LENGTH = 80;

    private ReportFiles() { }

    /** {@code OrdersApplication-v3.html}. */
    public static String fileName(String target, int version) {
        return safe(target) + VERSION + version + EXTENSION;
    }

    /**
     * The next version's file in {@code folder} for {@code target}: one more than the highest version there or in
     * {@code taken} (reports chosen but not written yet), never an existing file. The chosen path is added to
     * {@code taken}. {@code start} and {@code zone} are no longer part of the name (29 Nov); kept so callers stay as
     * they are.
     */
    public static Path reserve(Path folder, String target, Instant start, ZoneId zone, Set<Path> taken) {
        int version = highestVersion(folder, target, taken) + 1;
        Path candidate = folder.resolve(fileName(target, version)).toAbsolutePath().normalize();
        while (Files.exists(candidate) || taken.contains(candidate))
            candidate = folder.resolve(fileName(target, ++version)).toAbsolutePath().normalize();
        taken.add(candidate);
        return candidate;
    }

    /** The highest {@code n} of {@code <target>-v<n>.html} in the folder and in {@code taken}; 0 when none. */
    static int highestVersion(Path folder, String target, Set<Path> taken) {
        String stem = safe(target) + VERSION;
        int highest = 0;
        List<String> names = new ArrayList<>();
        if (Files.isDirectory(folder)) {
            try (Stream<Path> files = Files.list(folder)) {
                files.forEach(f -> names.add(f.getFileName().toString()));
            } catch (IOException | RuntimeException unreadable) {
                // An unreadable folder: start at v1; reserve() still never picks an existing file.
            }
        }
        for (Path t : taken) if (t.getFileName() != null) names.add(t.getFileName().toString());
        for (String name : names) {
            // Windows file names ignore case, so "ordersapplication-v2.html" counts too.
            if (name.length() <= stem.length() + EXTENSION.length() || !name.regionMatches(true, 0, stem, 0, stem.length())
                    || !name.regionMatches(true, name.length() - EXTENSION.length(), EXTENSION, 0, EXTENSION.length()))
                continue;
            String digits = name.substring(stem.length(), name.length() - EXTENSION.length());
            if (!digits.matches("[0-9]{1,9}")) continue;
            highest = Math.max(highest, Integer.parseInt(digits));
        }
        return highest;
    }

    /** Keeps letters, digits, '.', '-' and '_'; anything else becomes '-'. Blank gives {@value #NO_TARGET}. */
    static String safe(String target) {
        if (target == null || target.isBlank()) return NO_TARGET;
        StringBuilder out = new StringBuilder();
        for (char c : target.strip().toCharArray())
            out.append(Character.isLetterOrDigit(c) || c == '.' || c == '-' || c == '_' ? c : '-');
        String cleaned = out.toString().replaceAll("-{2,}", "-").replaceAll("^[-.]+|[-.]+$", "");
        if (cleaned.isEmpty()) return NO_TARGET;
        return cleaned.length() > MAX_TARGET_LENGTH ? cleaned.substring(0, MAX_TARGET_LENGTH) : cleaned;
    }
}
