# Local commands (Windows)

[Handoff](handoff.md) · [Development notes](development.md) · [Status](../STATUS.md)

The commands the owner runs on his Windows machine, one per scenario, each **a single line** to paste into `cmd`.
Steps are joined with `&&`, so a line stops at the first step that fails. Maven, npm and code are always started
with `call` (they are .cmd files; without `call`, cmd ends the line after them). An assistant giving a command puts
one line of note before it and replaces `<zip>` with the delivery's zip name.

Machine values: repository `C:\All_GitHub_Desktop\agentic-java-debugger-for-vscode`; try-out settings in
`extension\try-out.properties` (copy `try-out.properties.example`; `demoFolder` = the Java project VS Code opens;
never committed).

Needs once: JDK 21+ and Maven; VS Code with "Add to PATH" (`code --version` works); Node.js 22 or 24
(`node -v & npm -v`); the Extension Pack for Java in VS Code; Claude Code (`claude`).

## 1. A delivery

**1a. New zip with code: unpack, build (no tests), install the extension into VS Code, open the demo project.**
Close the VS Code windows that use the extension first (an installed extension is replaced at their next start).
```
cd /d C:\All_GitHub_Desktop\agentic-java-debugger-for-vscode && tar -xf "%USERPROFILE%\Downloads\<zip>" -C . && call extension\scripts\try-out.cmd
```

**1b. New zip with docs only: unpack it.**
```
cd /d C:\All_GitHub_Desktop\agentic-java-debugger-for-vscode && tar -xf "%USERPROFILE%\Downloads\<zip>" -C .
```

**1c. First time only: create the try-out settings** (Notepad opens; set `demoFolder`, save).
```
cd /d C:\All_GitHub_Desktop\agentic-java-debugger-for-vscode\extension && copy try-out.properties.example try-out.properties && notepad try-out.properties
```

**1d. After cloning on another machine: build and install the extension from the checkout** (needs 1c first).
```
cd /d C:\All_GitHub_Desktop\agentic-java-debugger-for-vscode && call extension\scripts\try-out.cmd
```

## 2. Tests

**2a. Java unit tests** (`report`, `mcp-server`; no IDE needed).
```
cd /d C:\All_GitHub_Desktop\agentic-java-debugger-for-vscode && call mvn clean verify
```

**2b. Extension unit tests** (`vscode-unit-tests-without-vscode`; no VS Code needed).
```
cd /d C:\All_GitHub_Desktop\agentic-java-debugger-for-vscode\extension && call npm install --no-audit --no-fund && call npm run test:unit
```

**2c. Tests inside a real VS Code** (`vscode-extension-tests-with-test-vscode`): downloads a separate VS Code and the
Java debugger into `extension\.vscode-test` the first time; uses port 18766, so your own VS Code is not touched. Needs
the Java modules built (1a or 2a).
```
cd /d C:\All_GitHub_Desktop\agentic-java-debugger-for-vscode\extension && call npm run test:vscode
```

## 3. Claude Code

**3a. What Claude Code has registered** (Windows: Command `cmd`, Args `/c …\.vscode-agentdebug\start-mcp-server.cmd`).
```
claude mcp get vscode-debugger
```

**3b. Which skill is installed** (prints the line "skill v0.1.0 …").
```
findstr /c:"skill v" "%USERPROFILE%\.claude\skills\vscode-debugger\SKILL.md"
```

## 4. VS Code

**4a. Remove the extension** (to test from scratch; run **Agentic Debugger: Remove Setup** in VS Code first).
```
code --uninstall-extension learningfromexperience.agentic-debugger-java
```
