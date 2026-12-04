package org.learningfromexperience.agentdebug.report.activity;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.ZoneId;
import java.util.List;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.learningfromexperience.agentdebug.report.ReportEvent;
import org.learningfromexperience.agentdebug.report.format.ReportFormat;

/**
 * The page drawn by one script for the Agent Activity view and the HTML report (29 Nov 2026). The drawing itself is
 * checked in a browser (docs/design/activity-layout.md); these tests pin what Java promises the script: the page,
 * the update call, the model and the self-contained report with its no-script fallback.
 */
class ActivityAppTest {

    private static final ZoneId ZONE = ZoneId.of("Asia/Kolkata");

    private static ActivityStore.Step step(String kind, String title, String status, long ms, String start, String end,
                                           String... details) {
        return new ActivityStore.Step(kind, title, status, List.of(details), ms, start, end);
    }

    private static ActivityStore.Investigation inv(boolean finished, List<ActivityStore.Step> steps) {
        return new ActivityStore.Investigation("eef84716-1111-2222-3333-444455556666", "NORMAL", "claude-code 2.1.332",
                "Why is the <b>total</b> wrong?", true, "2026-11-29T08:31:30Z", steps, 0, finished ? "FINISHED" : null,
                finished ? "The rate is **0**." : null, finished ? List.of("Removed own breakpoint OrderService:24") : List.of(),
                finished ? "C:/r/OrdersApplication-v1.html" : null, finished ? "2026-11-29T08:31:52Z" : null,
                finished ? ActivityStore.PROGRAM_ENDED : ActivityStore.PROGRAM_PAUSED, finished ? null : "OrderService.quote:24",
                "2026-11-29T08:31:50Z",
                finished ? "{\"title\":\"Rate is 0\",\"trackedValue\":{\"name\":\"rate\",\"expected\":\"10\",\"actual\":\"0\"}}" : null,
                "eclipse-debugger 0.1.8", "claude-sonnet-5-5", "low");
    }

    private static List<ActivityStore.Step> steps(boolean running) {
        return List.of(
                step("LAUNCH", "Started application in debug mode: OrdersApplication", "OK", 685,
                        "2026-11-29T08:31:34Z", "2026-11-29T08:31:34.685Z", "Started a new JVM in debug mode.",
                        ReportFormat.TECHNICAL_DETAILS, "Tool: start_java_application"),
                running ? step("INSPECT", "Expanded variable: order", "RUNNING", 0, "2026-11-29T08:31:40Z", null)
                        : step("STOP", "Paused at breakpoint: OrderService.quote, line 24", "OK", 55,
                        "2026-11-29T08:31:37Z", "2026-11-29T08:31:37.055Z", "Thread: main (index 0)",
                        "Frames: OrderService.quote:24  <  OrderController.quote:31", "",
                        "Variable    Type    Value", "--------    ----    -----", "rate        int     0",
                        ReportFormat.TECHNICAL_DETAILS, "Tool: wait_for_stop"));
    }

    @Test
    @DisplayName("AA-U1: the view's page has the script and the update entry point, light unless dark was chosen")
    void aaU1() {
        String light = ActivityApp.shell(false), dark = ActivityApp.shell(true);
        assertTrue(light.startsWith("<!DOCTYPE html>"));
        assertTrue(light.contains("function adUpdate(") && light.contains("function adToast("), "what ActivityPanel calls");
        assertTrue(light.contains("<body class=\"light\">"), "light by default");
        assertTrue(dark.contains("<body>"), "dark when chosen");
        assertTrue(light.contains("id=\"top\"") && light.contains("id=\"app\"") && light.contains("id=\"pop\""));
    }

    @Test
    @DisplayName("AA-U2: an update is one adUpdate call with the model; '<' never appears raw")
    void aaU2() {
        String js = ActivityApp.update(inv(false, steps(true)), 0, ZONE);
        assertTrue(js.startsWith("adUpdate({") && js.endsWith("});"), js);
        assertTrue(js.contains("\"live\":true") && js.contains("\"id\":\"eef84716-1111-2222-3333-444455556666\""), js);
        assertFalse(js.contains("<"), "every '<' escaped, so the model is safe in a script: " + js);
        assertTrue(js.contains("\\u003cb\\u003etotal"), "the request, escaped: " + js);
        assertTrue(js.contains("\"program\":\"PAUSED\"") && js.contains("\"programWhere\":\"OrderService.quote:24\""), js);
        assertTrue(js.contains("\"status\":\"RUNNING\"") && js.contains("\"lastActivity\":"), js);
        String running = js.substring(js.indexOf("\"title\":\"Expanded variable: order\""));
        assertFalse(running.substring(0, running.indexOf('}')).contains("\"end\""), "a running step has no end");
        assertTrue(ActivityApp.update(null, 2, ZONE).equals("adUpdate({\"live\":true,\"dropped\":2,\"none\":true});"));
    }

    @Test
    @DisplayName("AA-U3: the report is one file: the model inside, nothing loaded, a no-script fallback, light by default")
    void aaU3() {
        String html = ActivityApp.report(inv(true, steps(false)), 0, ZONE, "Agentic Debugger for Eclipse");
        assertTrue(html.startsWith("<!DOCTYPE html>"));
        assertTrue(html.contains("<title>Debugging OrdersApplication - debugging session report - 14:01:30</title>"), html);
        assertTrue(html.contains("<body class=\"light\">"), "light by default");
        assertTrue(html.contains("window.AD_MODEL={\"live\":false"), "the final model inside");
        assertTrue(html.contains("\"analysis\":{\"title\":\"Rate is 0\""), "the agent's findings, re-written as JSON");
        assertFalse(html.contains("\"lastActivity\""), "no receive time: a report rebuilt from its events comes out the same");
        assertFalse(html.contains("\"hasReport\":true"), "no Open report button inside the report itself");
        assertFalse(html.contains("<link") || html.contains(" src=\""), "nothing linked or loaded");
        assertFalse(html.contains("<b>total</b>"), "the request escaped everywhere");
        int noscript = html.indexOf("<noscript>");
        assertTrue(noscript > 0 && html.indexOf("</noscript>") > noscript, "the earlier page as the no-script fallback");
        String fallback = html.substring(noscript, html.indexOf("</noscript>"));
        assertTrue(fallback.contains("<span class=\"lbl\">Request") && fallback.contains("<h2>From the agent</h2>"),
                "what the trials' REPORT CHECK looks for");
        assertFalse(fallback.contains("<script"), "no script in the fallback");
    }

    @Test
    @DisplayName("AA-U4: the script ships next to the class and has no literal that would end the script element")
    void aaU4() {
        String page = ActivityApp.shell(false);
        String script = page.substring(page.lastIndexOf("<script>") + 8, page.lastIndexOf("</script>"));
        assertFalse(script.contains("</script") || script.contains("<!--"), "the script must not close itself");
        assertTrue(script.contains("function rows(") && script.contains("function callMap("), "call log, call path");
        assertTrue(script.contains("adCall('stop')") && script.contains("openReport") && script.contains("adCall('open'")
                && script.contains("copyReportPath"), "the actions ActivityPanel answers");
    }

    @Test
    @DisplayName("AA-U5: the live model names the report file for the end notice; a report never names it")
    void aaU5() {
        String live = ActivityApp.update(inv(true, steps(false)), 0, ZONE);
        assertTrue(live.contains("\"hasReport\":true") && live.contains("\"reportPath\":\"C:/r/OrdersApplication-v1.html\""), live);
        assertFalse(ActivityApp.update(inv(false, steps(true)), 0, ZONE).contains("reportPath"), "no report yet");
        assertFalse(ActivityApp.report(inv(true, steps(false)), 0, ZONE, "Agentic Debugger for Eclipse").contains("\"reportPath\""),
                "not inside the report itself");
    }

    @Test
    @DisplayName("AA-U6: the script finds the line about breakpoints kept out of a generated class by the text the MCP server writes (OPEN-85)")
    void aaU6() {
        String page = ActivityApp.shell(false);
        assertTrue(page.contains("var SKIP_PRE='" + ReportEvent.SKIPPED_GENERATED + "'"), "same text in Java and in the script");
        assertTrue(page.contains("function skipsOf(") && page.contains("skipNote("), "Preparation and All tool calls show it");
    }

    @Test
    @DisplayName("AA-U7: All tool calls marks the running call (live) and, with nothing running, the newest row (last); live only")
    void aaU7() {
        String page = ActivityApp.shell(false);
        assertTrue(page.contains("var live=!!(M&&M.live)&&!st.fin&&!RPL.on;"), "never in a report, a finished run or a replay");
        assertTrue(page.contains("(live&&st.cur===s?' live':'')") && page.contains("(live&&!st.cur&&k===L.length-1?' last':'')"),
                "the running call, else the newest row");
        assertTrue(page.contains("#tcb tr.live td{animation:tclive") && page.contains("body.still #tcb tr.live td"),
                "glows, and stops with Animation unticked");
    }

    @Test
    @DisplayName("AA-U8: no small scroll bars: the call log and every other section take the height they need, the page scrolls")
    void aaU8() {
        String page = ActivityApp.shell(false);
        assertTrue(page.contains(".rcol #p1log #logsc{max-height:none!important;overflow:visible!important}"), "call log full length");
        assertFalse(page.contains("max-height:440px"), "no 440 px window any more");
        assertTrue(page.contains("html,body{height:auto!important;overflow:visible!important}"), "the page scrolls");
        assertTrue(page.contains(".lcol #dbg,#tcb,.flowcol{max-height:none!important;overflow:visible!important"), "timeline");
        assertTrue(page.contains("#top{position:sticky!important;top:0"), "the status bar stays in view");
        assertFalse(page.contains("LG_MAX"), "no fixed window cut to whole entries any more");
    }

    @Test
    @DisplayName("AA-U9: the report opens light or dark as asked; the page can follow a new look in place (adLook)")
    void aaU9() {
        ActivityStore.Investigation done = inv(true, List.of());
        assertTrue(ActivityApp.report(done, 0, ZONE, "P").contains("</head><body class=\"light\">"), "light by default");
        assertTrue(ActivityApp.report(done, 0, ZONE, "P", false).contains("</head><body class=\"light\">"));
        assertTrue(ActivityApp.report(done, 0, ZONE, "P", true).contains("</head><body>"), "dark");
        assertTrue(ActivityApp.shell(false).contains("function adLook(dark){"), "the live page follows without loading again");
    }

    @Test
    @DisplayName("AA-U10: one Timeline box holds the tool calls by step (All calls: the flat list); every section folds (Runtime sequence and Agent details start folded); two columns from 760 px")
    void aaU10() {
        String page = ActivityApp.shell(false);
        assertFalse(page.contains("id=\"tc\""), "no separate All tool calls box");
        assertTrue(page.contains("<b>Timeline</b><span class=\"secsub\">what '+esc(agt())+' asked and what the program did, step by step"),
                "what the agent (Claude) asked (2 Dec)");
        assertTrue(page.contains("function timeline(st,c)") && page.contains("function groupOf(s,A)") && page.contains(">By step</button>")
                && page.contains(">All calls</button>"), "calls inside their step, or all in one list");
        assertTrue(page.contains("id=\"tcb\""), "the rows stay in #tcb (the UI test counts them there)");
        assertTrue(page.contains("tlFolded=!tlFolded") && page.contains("lgFolded=!lgFolded") && page.contains("p1Folded=!p1Folded")
                && page.contains("rsFolded=!rsFolded"), "Timeline, Call log, Agent and debugger, Runtime sequence fold");
        assertTrue(page.indexOf("id=\"rs\"") < page.indexOf("id=\"ad\""), "Runtime sequence above Agent and debugger");
        assertTrue(page.contains("rsFolded=true") && page.contains("agFolded=true"), "Runtime sequence and Agent details start folded");
        assertTrue(page.contains("<b>'+esc(AgD())+' details</b>") && page.contains("function agentDetails(a)"),
                "the agent's facts in a section of their own, \"Agent (Claude) details\" (2 Dec)");
        assertTrue(page.contains("<div class=\"lcol\"><div id=\"hd\"></div><section class=\"part\" id=\"dbg\">"),
                "left: prompt and Agent details on top, then the Timeline");
        assertTrue(page.contains("<div class=\"rcol\"><div id=\"cc\"></div><section class=\"part\" id=\"rs\">"),
                "right: the Conclusion on top, then Runtime sequence");
        assertTrue(page.contains("finCard='<div class=\"card fin'") && page.contains("Go to the Conclusion"),
                "the Conclusion is drawn on the right; the Timeline points to it");
        assertTrue(page.contains("@media (min-width:760px)") && !page.contains("880px") && !page.contains(">=880"),
                "two columns from 760 px");
    }

    @Test
    @DisplayName("AA-U11: One page | Tabs (default, since 2 Dec); tabs in Ayan's order, each section full width; Communication and call log side by side; the Conclusion jumps open its tab")
    void aaU11() {
        // Windows line endings: GitHub's Windows runner checks the page out with \r\n (no .gitattributes), and one
        // check below spans a line break (1 Dec 2026, CI failure after agent-view-tabs-1)
        String page = ActivityApp.shell(false).replace("\r\n", "\n");
        assertTrue(page.contains("var AV_TABS=[['tl','Timeline'],['ad','Communication and call log'],['rs','Runtime sequence'],['pr','Prompt'],\n"
                + "  ['cc','Conclusion'],['ag','Agent details']];"), "the six tabs, in order");
        assertTrue(page.contains("var avOn=true,avTab='tl';"), "Tabs on Timeline is the default since 2 Dec (Ayan 17:42)");
        assertTrue(page.contains("function avSet(view,tab){") && page.contains("function avBar(){") && page.contains("tcFit();lgFit();avBar();"),
                "the bar is drawn with the page");
        assertTrue(page.contains("if(to==='fin'&&avOn)return avSet(null,'cc');") && page.contains("onclick=\"if(avOn)return avSet(null,\\'cc\\');"),
                "the end pop-up and the Timeline link open the Conclusion tab");
        assertTrue(page.indexOf("var AV_TABS=") < page.indexOf("(function(){if(window.AD_MODEL)adUpdate(window.AD_MODEL);else draw(0);})();"),
                "the page is first drawn after the tab code is there");
        assertTrue(page.contains("body.av-ad #ad .p1b{display:grid!important;grid-template-columns:760px minmax(0,1fr)!important;"),
                "diagram at its One page size, call log beside it");
        assertFalse(page.contains("max-width:1100px"), "no 1100 px cap: each tab is full width");
        assertFalse(page.contains("localStorage"), "no browser storage: it made Eclipse's Edge time out on the Windows runner");
        assertTrue(page.contains("body.av #hd,body.av #cc,body.av #dbg,body.av #rs,body.av #ad{display:none!important}"),
                "Tabs shows one section at a time");
    }

    @Test
    @DisplayName("AA-U12 the builds line (OPEN-95): the live page gets what Eclipse passes; the report names the plugin build Eclipse reported and its own")
    void aaU12() {
        assertTrue(ActivityApp.update(inv(false, steps(true)), 0, ZONE, "plugin build 3f2c1a9 line").contains("\"builds\":\"plugin build 3f2c1a9 line\""));
        assertFalse(ActivityApp.update(inv(false, steps(true)), 0, ZONE).contains("\"builds\""), "no line unless Eclipse passes one");
        assertFalse(ActivityApp.update(null, 0, ZONE, "x").contains("builds"), "no investigation, no line");
        org.learningfromexperience.agentdebug.report.IdeLook.reset();
        try {
            String before = ActivityApp.report(inv(true, steps(false)), 0, ZONE, "Demo");
            assertTrue(before.contains("plugin build unknown"), "Eclipse said nothing yet");
            assertTrue(before.contains("MCP server build " + org.learningfromexperience.agentdebug.report.BuildStamp.current()));
            org.learningfromexperience.agentdebug.report.IdeLook.seen("{\"status\":\"success\",\"ideLook\":\"dark\",\"ideBuild\":\"3f2c1a9 + changes\"}");
            assertTrue(ActivityApp.report(inv(true, steps(false)), 0, ZONE, "Demo").contains("plugin build 3f2c1a9 + changes"));
        } finally {
            org.learningfromexperience.agentdebug.report.IdeLook.reset();
        }
        String script = ActivityApp.shell(false).replace("\r\n", "\n");
        assertTrue(script.contains("bstamp();\n  tcFit();lgFit();avBar();"), "drawn with the page");
        assertTrue(script.contains("#bst{"), "its style");
    }

    @Test
    @DisplayName("AA-U13 the agent's name in brackets, Tabs on Timeline for every new investigation, durations, no sideways scroll (2 Dec)")
    void aaU13() {
        String page = ActivityApp.shell(false).replace("\r\n", "\n");
        assertTrue(page.contains("return /claude/.test(l)?'Claude':/copilot/.test(l)?'GitHub Copilot':c?agentName().name:'';}"),
                "the same rule as AgentName.java");
        assertTrue(page.contains("function agt(){var w=agWho();return w?'the agent ('+w+')':'the agent';}"), "unknown: plain 'the agent'");
        for (String gone : new String[] {"'The agent is working on its next step'", "'The agent is planning its first step'",
                "this is the agent&#39;s reading", "<span class=\"tag agent\">AGENT</span>", "FROM THE AGENT<",
                "as passed on by the agent<", "<b>Agent details</b>", "No call from the agent for a while"})
            assertFalse(page.contains(gone), "named now: " + gone);
        assertTrue(page.contains("chip:'AGENT WORKING',label:AGT()+' WORKING'"), "the chip keeps its colour key, shows the name");
        assertTrue(page.contains("(t[0]==='ag'?esc(AgD())+' details':t[1])"), "the tab says Agent (Claude) details");
        assertTrue(page.contains("if(newId){avOn=true;avTab='tl';avOpen();"), "a new investigation goes back to Tabs, Timeline");
        assertTrue(page.contains("s=Math.round(s);if(s<3600)return Math.floor(s/60)+' min '+s%60+' s';"), "no '2 min 60 s'");
        assertTrue(page.contains("return Math.floor(m/60)+' h '+m%60+' min';"), "hours");
        assertTrue(page.contains("#avbar .avtabs{display:flex;flex:1;min-width:0;flex-wrap:wrap;overflow:visible}"), "tabs wrap");
        assertTrue(page.contains("#ag .p1sum{flex:1;min-width:0;width:0;"), "the folded line cuts with ...");
        assertFalse(page.contains("hdr=[l.indexOf('Type'),l.indexOf('Value')];i++;continue;"), "only a separator line is skipped");
    }

    @Test
    @DisplayName("AA-U14 Tabs on the Timeline tab follows the Timeline as it grows, at any width, only with Follow (OPEN-100)")
    void aaU14() {
        String page = ActivityApp.shell(false).replace("\r\n", "\n");
        assertTrue(page.contains("var k=(M&&M.steps?M.steps.length:0)+'|'+c.key;if(k===tlKey)return;tlKey=k;"),
                "only when the Timeline grows: a scroll up by the user stays until the next step");
        assertTrue(page.contains("var why=!M||!M.live?'not live':!follow?'Follow off':RPL.on?'replay':!avOn?'One page':avTab!=='tl'?'tab '+avTab:'';"),
                "live, Follow ticked, not replaying, Tabs, Timeline tab");
        assertTrue(page.contains("var b=document.getElementById('p2b'),last=b&&b.lastElementChild,"), "to the end of the Timeline");
        assertTrue(page.contains("  lastKey=c.key;\n  tlFollow(c);\n"), "after every draw");
        assertTrue(page.contains("if(newId){avOn=true;avTab='tl';avOpen();tlKey='';"), "a new investigation follows from its start");
        assertTrue(page.contains("if(tlLog.length>12)tlLog.shift();"), "the last decisions are kept for the UI test");
    }
}
