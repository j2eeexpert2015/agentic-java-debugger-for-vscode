# Where this module came from

`report/` is a copy of the `report` module of the Eclipse Agentic Debugger, so that this repository builds on its own.

| What | Value |
|---|---|
| Source | `j2eeexpert2015/agentic-debugger-for-eclipse`, folder `report` |
| First copy | 30 Nov 2026, commit `ee5a8f4` ("Document debugger conclusion verification") |
| Synced | 4 Dec 2026 to main `0b75092` ("Timeline follows in Tabs mode ... (OPEN-100) (#17)"): three-way merge, base `ee5a8f4`. Taken as Eclipse has them: everything except the rows below |
| Package names | Unchanged (`org.learningfromexperience.agentdebug.report.*`) |

## Rules

- The Eclipse repository is never changed from here. Improvements flow by deliberate copying, in either direction.
- Every change made here to a copied file is listed below, so a later sync knows what to keep.
- To take a newer Eclipse version: three-way merge each file (base: the commit above), re-apply the rows below,
  update the commit above, and run the report tests (`docs/local-commands.md`, 2a).

## Changes made here

| Date | File | Change | Why | Copy back to Eclipse? |
|---|---|---|---|---|
| 30 Nov 2026 | `activity/ActivityApp.java` | `liveModel(inv, dropped)`: the update call's model as plain JSON plus `reportFile` | VS Code has no Java: the MCP server sends the ready model (`ACTIVITY_MODEL`) | No |
| 30 Nov 2026 | `test/.../ActivityAppLiveModelTest.java` (new) | ALM-U1..U3 | Same | No |
| 4 Dec 2026 | `activity/ActivityApp.java` | `host(ide, product)` (set once by the MCP server); `ide` field in the model for any IDE but Eclipse; `buildsLine()`: "Agentic Debugger for Java · extension build … · MCP server build …"; `liveModel` carries the builds line | The page names VS Code's parts; the build line names the right product | Possibly (an `ide` field would also replace IntelliJ's mode check) |
| 4 Dec 2026 | `BuildStamp.java` | `line(product, part, ide, server)`; the old `line(plugin, server)` calls it | Same | Yes (harmless) |
| 4 Dec 2026 | `resources/.../activity-app.js` | `isVS()`, `ideName()`, `stopLabel()`: with `M.ide` other than Eclipse, `hostText()` names "VS Code extension", "Bridge · Java debugger (DAP)", "Java debugger", "DAP event"; `hostLinks()` the same; "Stopped in VS Code", "nothing more happens in VS Code", "VS Code ended the investigation", "VS Code cannot verify them"; the stop button reads **Terminate**; call-log routes shorten "VS Code extension" to "extension" | Try-out 30 Nov: the live view said "Eclipse plugin / Bridge · JDT debugger"; Ayan wants the button named Terminate | Possibly (Eclipse also chose "Terminate" on 29 Nov) |
| 4 Dec 2026 | `test/.../ActivityAppLiveModelTest.java` | ALM-U1 with the builds line; ALM-U4 (host IDE) | Same | No |
| 4 Dec 2026 | `pom.xml` | Surefire `user.home` = `target/test-home` | Tests never write into the real home folder (sample reports appeared in `~/.eclipse-agentdebug/reports` after 1a) | Yes |
| 5 Dec 2026 | `.../activity/ActivityPage.java`, `test/.../ActivityPageTest.java` | "Reported by the agent itself; Eclipse cannot verify it" → "…; the debugger cannot verify it" (header and Markdown) | The VS Code report said "Eclipse" (try-out 5 Dec) | Yes (neutral for both) |

Apart from these rows, no copied file has been changed.
