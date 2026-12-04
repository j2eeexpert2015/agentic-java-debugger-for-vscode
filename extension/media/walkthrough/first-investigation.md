# A first investigation

1. Open the Java project's folder in VS Code and wait until the Java status in the status bar shows the project is
   loaded.
2. Open a terminal (**Terminal > New Terminal**) and run `claude`.
3. Describe the bug, for example: *"The order total for two items with a 10% discount is wrong. Debug it."*

Claude Code starts an investigation, sets breakpoints, starts the program in VS Code's debugger and reads the real
values. **Agent Activity** opens beside the editor and shows every step while it happens. At the end, the agent's
breakpoints and program are cleaned up (yours stay) and an HTML report is written to the project's `debug-reports`
folder.

**Terminate** in Agent Activity stops the investigation at any time.
