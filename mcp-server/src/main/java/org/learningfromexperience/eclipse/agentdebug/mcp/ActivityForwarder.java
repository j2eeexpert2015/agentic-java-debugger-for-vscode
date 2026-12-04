package org.learningfromexperience.eclipse.agentdebug.mcp;

import java.io.IOException;
import java.io.PrintStream;

import org.learningfromexperience.agentdebug.report.ActivityEvents;
import org.learningfromexperience.agentdebug.report.DebugReportListener;
import org.learningfromexperience.agentdebug.report.IdeLook;
import org.learningfromexperience.agentdebug.report.ReportEvent;
import org.learningfromexperience.agentdebug.report.activity.ActivityApp;
import org.learningfromexperience.agentdebug.report.activity.ActivityStore;

/**
 * Sends the investigation events to the IDE for the live <b>Agent Activity</b> view (OPEN-36).
 *
 * <p><b>Decoupled like the report.</b> It is a {@link DebugReportListener} next to the HTML report writer, fed with the
 * same events by its own {@code AsyncReportRecorder}: its own queue and thread, so a slow or absent IDE view never
 * delays or changes a tool result, and it knows nothing of the report (ADR-009). Switched off with
 * {@code AGENTDEBUG_LIVE=off}, independently of {@code AGENTDEBUG_REPORT}.
 *
 * <p><b>Wire format, two forms.</b>
 * <ul>
 *   <li><b>Events</b> (Eclipse, the default): one bridge command per event, {@code ACTIVITY_EVENT <base64url(JSON)>},
 *       authenticated like every bridge command; the JSON is {@link ActivityEvents}, the same the HTML report is built
 *       from. The Eclipse plugin builds the view's model itself ({@code ActivityStore}).</li>
 *   <li><b>Model</b> ({@code AGENTDEBUG_LIVE_FORMAT=model}, set by the VS Code extension's launcher): an IDE without
 *       Java cannot run {@code ActivityStore}, so this forwarder keeps its own store and sends the ready model after
 *       every event, {@code ACTIVITY_MODEL <base64url(JSON)>} ({@link ActivityApp#liveModel}). The IDE only calls
 *       {@code adUpdate(model)}. The latest model always contains everything, so a dropped or failed send loses
 *       nothing that the next one does not bring.</li>
 * </ul>
 *
 * <p><b>The IDE's look.</b> The IDE answers each event (or model) with its look ({@code "ideLook":"dark"} or
 * {@code "light"}) and its build ({@code "ideBuild"}); both are kept in {@link IdeLook}, so the HTML report opens in the
 * same look and names the IDE part's build (1 Dec 2026; the model form since 4 Dec 2026, VS Code).
 *
 * <p><b>Older IDE plugins.</b> An IDE that does not know the command answers "Unknown command": the forwarder then
 * stops sending for the rest of the session and says so once on stderr. When the IDE cannot be reached the event is
 * dropped (said once); debugging itself reports that problem.
 *
 * @author Ayan Dutta
 */
final class ActivityForwarder implements DebugReportListener {

    /** Sends one bridge command and returns the IDE's one-line reply. */
    @FunctionalInterface
    interface Bridge {
        String send(String command) throws IOException;
    }

    static final String COMMAND = "ACTIVITY_EVENT";
    /** The model form's command (VS Code). */
    static final String MODEL_COMMAND = "ACTIVITY_MODEL";
    /** Events larger than this are not sent (a bridge line must stay small); the view then misses one step. */
    static final int MAX_JSON_CHARS = 64_000;
    /** A model larger than this is not sent; the next, after the investigation ends, usually is not either (said once). */
    static final int MAX_MODEL_CHARS = 4_000_000;

    private final Bridge bridge;
    private final PrintStream log;
    /** Non-null in the model form: the view's state, built here from the same events. */
    private final ActivityStore store;
    private boolean unsupported;
    private boolean unreachableSaid;
    private boolean tooLargeSaid;

    ActivityForwarder(Bridge bridge, PrintStream log) {
        this(bridge, log, false);
    }

    /** @param modelForm true: send the ready model ({@code ACTIVITY_MODEL}) instead of the events */
    ActivityForwarder(Bridge bridge, PrintStream log, boolean modelForm) {
        this.bridge = bridge;
        this.log = log;
        this.store = modelForm ? new ActivityStore() : null;
    }

    @Override
    public void investigationStarted(ReportEvent.InvestigationStarted e) {
        send(ActivityEvents.json(e));
    }

    @Override
    public void stepStarted(ReportEvent.StepStarted e) {
        send(ActivityEvents.json(e));
    }

    @Override
    public void stepRecorded(ReportEvent.StepRecorded e) {
        send(ActivityEvents.json(e));
    }

    @Override
    public void investigationFinished(ReportEvent.InvestigationFinished e) {
        send(ActivityEvents.json(e));
    }

    @Override
    public void eventsDropped(long count) {
        send(ActivityEvents.dropped(count));
    }

    /** True once the IDE answered that it has no Agent Activity view (for tests and diagnostics). */
    boolean unsupported() {
        return unsupported;
    }

    /** True in the model form ({@code AGENTDEBUG_LIVE_FORMAT=model}). */
    boolean modelForm() {
        return store != null;
    }

    private void send(String text) {
        if (unsupported) return;
        String command;
        if (store != null) {
            // The store never throws; an unreadable event only leaves the model unchanged.
            store.accept(ActivityEvents.encode(text));
            String model = ActivityApp.liveModel(store.current(), store.droppedEvents());
            if (model.length() > MAX_MODEL_CHARS) {
                if (!tooLargeSaid) {
                    tooLargeSaid = true;
                    log.println("[Agentic Debugger] Agent Activity: the investigation's model is too large to send ("
                            + model.length() + " characters); the view stops updating, the report is not affected");
                }
                return;
            }
            command = MODEL_COMMAND + " " + ActivityEvents.encode(model);
        } else {
            if (text.length() > MAX_JSON_CHARS) return;
            command = COMMAND + " " + ActivityEvents.encode(text);
        }
        try {
            String reply = bridge.send(command);
            IdeLook.seen(reply);   // Eclipse's look, for the HTML report (1 Dec 2026)
            if (reply != null && reply.contains("Unknown command")) {
                unsupported = true;
                log.println("[Eclipse Agentic Debugger] The Eclipse plugin has no Agent Activity view yet; "
                        + "live events are off for this session (update the plugin)");
            }
        } catch (IOException unreachable) {
            if (!unreachableSaid) {
                unreachableSaid = true;
                log.println("[Eclipse Agentic Debugger] Agent Activity: Eclipse not reachable, event dropped ("
                        + unreachable.getMessage() + ")");
            }
        }
    }
}
