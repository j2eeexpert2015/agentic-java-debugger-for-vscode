// Agent Activity: the same live page as Eclipse's view and the HTML report (activity-app.js / .css from the report
// module), in a webview, with VS Code's backgrounds and fonts (media/activity-vscode.css). The MCP server builds the
// page's model and sends it (ACTIVITY_MODEL); this panel only hands it to the page (adUpdate), and answers with VS
// Code's look and this extension's build, so the HTML report opens in the same look and names the build. Above the
// page: the program start as VS Code reports it (observe/launchSteps.ts). The page's buttons come back as messages:
// open a source line, open the report, Terminate.

import { existsSync } from 'node:fs';
import * as vscode from 'vscode';
import { error, ok } from '../bridge/protocol';
import { isValidTypeName } from '../java/javaNames';
import { EXCLUDE, findTypeFile } from '../java/javaWorkspace';
import type { LaunchView } from '../observe/launchSteps';

export interface ActivityActions {
  /** Cleans up every open investigation; one line per investigation. */
  terminate(): Promise<string[]>;
  openOnStart(): boolean;
  /** This extension's build stamp, for the line under the page and the report. */
  build: string;
}

interface Model {
  id?: string;
  none?: boolean;
  reportFile?: string;
}

export class ActivityPanel implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private latest: string | undefined;
  private latestModel: Model = {};
  private latestLaunch: LaunchView | undefined;
  private readonly seen = new Set<string>();

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly actions: ActivityActions,
    private readonly log: (line: string) => void,
  ) {}

  /** The bridge's ACTIVITY_MODEL: base64url of the model JSON. Returns the bridge reply; never throws. */
  accept(encoded: string): string {
    let json: string;
    let model: Model;
    try {
      json = Buffer.from(encoded.trim(), 'base64url').toString('utf8');
      model = JSON.parse(json) as Model;
    } catch {
      return error('Invalid activity model');
    }
    this.latest = json;
    this.latestModel = model;
    const id = model.id;
    if (id && !this.seen.has(id)) {
      this.seen.add(id);
      if (this.actions.openOnStart()) this.show(true);
    }
    this.post();
    const kind = vscode.window.activeColorTheme.kind;
    const dark = kind === vscode.ColorThemeKind.Dark || kind === vscode.ColorThemeKind.HighContrast;
    return ok({ ideLook: dark ? 'dark' : 'light', ideBuild: this.actions.build });
  }

  /** The program start as VS Code reports it; shown above the page (undefined: nothing to show). */
  launch(view: LaunchView | undefined): void {
    this.latestLaunch = view === undefined ? undefined : JSON.parse(JSON.stringify(view)) as LaunchView;
    if (this.panel) void this.panel.webview.postMessage({ type: 'launch', launch: this.latestLaunch ?? null });
  }

  get reportFile(): string | undefined {
    return this.latestModel.reportFile;
  }

  /** Opens (or reveals) the panel beside the editor, without taking the focus from the agent's terminal. */
  show(preserveFocus = false): void {
    if (this.panel) {
      this.panel.reveal(undefined, preserveFocus);
      return;
    }
    const media = vscode.Uri.joinPath(this.extensionUri, 'media');
    this.panel = vscode.window.createWebviewPanel('agenticDebugger.activity', 'Agent Activity',
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus },
      { enableScripts: true, localResourceRoots: [media] });
    this.panel.webview.html = this.html(this.panel.webview);
    this.panel.webview.onDidReceiveMessage((m) => this.onMessage(m));
    this.panel.onDidChangeViewState((e) => {
      if (e.webviewPanel.visible) this.post();
    });
    this.panel.onDidDispose(() => {
      this.panel = undefined;
    });
  }

  private post(): void {
    if (!this.panel) return;
    if (this.latest !== undefined) void this.panel.webview.postMessage({ type: 'update', model: JSON.parse(this.latest) });
    void this.panel.webview.postMessage({ type: 'launch', launch: this.latestLaunch ?? null });
  }

  private toast(text: string): void {
    if (this.panel && text) void this.panel.webview.postMessage({ type: 'toast', text });
  }

  private async onMessage(message: { type?: string; name?: string; a?: string; b?: string }): Promise<void> {
    try {
      if (message.type === 'ready') {
        this.post();
        return;
      }
      if (message.type !== 'action') return;
      switch (message.name) {
        case 'open':
          this.toast(await this.openSource(message.a ?? '', Number(message.b ?? '0')));
          break;
        case 'openReport':
          this.toast(await this.openReport());
          break;
        case 'stop':
          this.toast(await this.terminate());
          break;
        default:
          break;
      }
    } catch (failure) {
      this.toast(`Failed: ${String(failure)}`);
    }
  }

  /** Terminate: asks first, then cleans up every open investigation. */
  async terminate(): Promise<string> {
    const choice = await vscode.window.showWarningMessage(
      'Terminate the investigation? The agent\'s program is ended and its breakpoints and exception breakpoints are '
        + 'removed. Your own breakpoints and programs are left alone.',
      { modal: true }, 'Terminate');
    if (choice !== 'Terminate') return '';
    const lines = await this.actions.terminate();
    for (const line of lines) this.log(line);
    void vscode.window.showInformationMessage(lines.join(' '));
    return lines[0] ?? '';
  }

  async openReport(): Promise<string> {
    const file = this.latestModel.reportFile;
    if (!file) return 'No report for this investigation yet';
    if (!existsSync(file)) return 'The report file is not there any more';
    const opened = await vscode.env.openExternal(vscode.Uri.file(file));
    return opened ? 'Opening the report' : 'Could not open the report';
  }

  /** Opens a class's source at a line (fully qualified name, or a simple name when unique). */
  private async openSource(cls: string, line: number): Promise<string> {
    const name = cls.trim();
    if (!name) return 'Nothing to open';
    let uri: vscode.Uri | undefined;
    if (isValidTypeName(name) && name.includes('.')) {
      try {
        uri = await findTypeFile(name);
      } catch {
        uri = undefined;
      }
    }
    if (!uri) {
      const simple = name.substring(name.lastIndexOf('.') + 1).split('$')[0];
      const found = await vscode.workspace.findFiles(`**/${simple}.java`, EXCLUDE, 2);
      if (found.length !== 1) return `Source not found for ${name}`;
      uri = found[0];
    }
    const at = Math.max(0, (Number.isFinite(line) ? line : 1) - 1);
    await vscode.window.showTextDocument(uri, { selection: new vscode.Range(at, 0, at, 0), preview: true });
    return `Opened ${name}${line > 0 ? `:${line}` : ''}`;
  }

  private html(webview: vscode.Webview): string {
    const asset = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', ...name.split('/')));
    const light = vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.Light
      || vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.HighContrastLight;
    // The shared page uses inline event handlers (onclick=...), as in Eclipse's browser; they need 'unsafe-inline'.
    // Everything else is locked down: no remote content, only this extension's media folder.
    const csp = [
      "default-src 'none'",
      `img-src ${webview.cspSource} data:`,
      `font-src ${webview.cspSource}`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `script-src ${webview.cspSource} 'unsafe-inline'`,
    ].join('; ');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asset('activity/activity-app.css')}">
<link rel="stylesheet" href="${asset('activity-vscode.css')}">
<title>Agent Activity</title>
</head>
<body${light ? ' class="light"' : ''}>
<div id="top"></div><main id="app"></main><div id="pop" role="dialog"></div>
<script src="${asset('activity/activity-app.js')}"></script>
<script src="${asset('host.js')}"></script>
</body>
</html>`;
  }

  dispose(): void {
    this.panel?.dispose();
  }
}
