# Connect Claude Code

**Set Up** first shows what it will write, then:

1. puts the MCP server and a small launcher script in `~/.vscode-agentdebug`;
2. registers the `vscode-debugger` server with Claude Code (`claude mcp add`, user level);
3. installs the `vscode-debugger` skill in `~/.claude/skills/vscode-debugger`.

Nothing else is changed: no VS Code settings, no `launch.json`, no breakpoints. **Remove Setup** takes it all back.

If Claude Code was running, exit it and start it again so it picks up the new server.
