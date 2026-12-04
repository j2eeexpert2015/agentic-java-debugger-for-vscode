# Connect GitHub Copilot (optional)

**Agentic Debugger: Set Up GitHub Copilot**

1. Offers the `vscode-debugger` MCP server to Copilot from this extension. No settings file is changed. The first time
   Copilot starts it, VS Code asks you to trust it.
2. Installs the debugging skill for Copilot in `~/.copilot/skills/vscode-debugger`.
3. If you tick it, adds the **Agentic Debugger** agent to this workspace (`.github/agents/agentic-debugger.agent.md`).

Then open Copilot Chat, pick the **Agentic Debugger** agent, and describe a bug.

Copilot's own Agent mode can also see the tools. To keep them out of it, untick `vscode-debugger` in that mode's tool
picker.

**Agentic Debugger: Remove GitHub Copilot Setup** takes it all back.
