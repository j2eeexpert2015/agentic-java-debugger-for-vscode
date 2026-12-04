# What is needed

- **Java 21 or later** to run the MCP server. The extension uses, in this order: the setting
  `agenticDebugger.javaHome`, the Java extension's `java.jdt.ls.java.home`, `JAVA_HOME`, `java` on the PATH.
- **Extension Pack for Java** (at least *Language Support for Java* and *Debugger for Java*). VS Code installs the
  debugger with this extension.
- **Claude Code** command line (`claude`) on the PATH.
- A **trusted** folder with a Java project (Maven, Gradle or plain sources) that VS Code's Java support has loaded.

**Check Setup** lists each item as OK or NOT OK and says what to do.
