// Tests that run inside a real VS Code (downloaded by @vscode/test-electron). Unit tests run without VS Code
// (npm run test:unit). The Java debugger extension is installed because this extension depends on it.
// AGENTDEBUG_VSCODE_PORT gives the test window its own bridge port, so the tests never collide with your VS Code.
import { defineConfig } from '@vscode/test-cli';

export default defineConfig({
  files: 'out/test/suite/**/*.test.js',
  version: 'stable',
  workspaceFolder: './test-fixtures/empty',
  installExtensions: ['vscjava.vscode-java-debug'],
  env: { AGENTDEBUG_VSCODE_PORT: '18766' },
  // The extension runs only in trusted folders; the test folder is trusted by switching the prompt off.
  launchArgs: ['--disable-workspace-trust'],
  mocha: { ui: 'tdd', timeout: 120000 },
});
