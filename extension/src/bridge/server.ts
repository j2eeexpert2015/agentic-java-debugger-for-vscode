// The bridge server the MCP server connects to: 127.0.0.1 only, one request line per connection, authenticated with a
// random token that only the current user can read (same protocol as the Eclipse plugin's EclipseBridgeServer).
// Pure Node: no VS Code imports, so the unit tests start it without VS Code.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { join } from 'node:path';
import { error } from './protocol';

export const HOST = '127.0.0.1';
/** Time a client gets to send its one request line. */
export const REQUEST_READ_TIMEOUT_MS = 5_000;
/** Longest accepted request line (a live-view model can be a few megabytes). */
export const MAX_REQUEST_CHARS = 8_000_000;
export const ACTIVITY_MODEL_PREFIX = 'ACTIVITY_MODEL ';

export interface BridgeServerOptions {
  port: number;
  /** Folder of the token file (bridge-<port>.token). */
  tokenDirectory: string;
  /** Lanes, deadlines and the commands themselves. */
  dispatch: (command: string) => Promise<string>;
  /** The live view's model, outside the lanes so it never waits behind a debugger command. Returns the reply. */
  activityModel?: (encoded: string) => string;
  /**
   * When the port is taken (another VS Code window has it), listen on a free port instead (several windows, 1b);
   * the window's endpoint file tells the MCP server which port. False: fail with EADDRINUSE as before.
   */
  fallbackToFreePort?: boolean;
  log: (line: string) => void;
}

/** The token file name the MCP server computes for a port (DebugMcpServer.TOKEN_FILE). */
export function tokenFileName(port: number): string {
  return port === 8765 ? 'bridge.token' : `bridge-${port}.token`;
}

export class BridgeServer {
  private server: Server | undefined;
  private token = '';
  private readonly sockets = new Set<Socket>();

  constructor(private readonly options: BridgeServerOptions) {}

  /** The token file of the port this window listens on (the configured port until it listens). */
  get tokenFile(): string {
    return join(this.options.tokenDirectory, tokenFileName(this.running ? this.boundPort : this.options.port));
  }

  /** True when this window listens on another port than the configured one (that port was taken). */
  get onFallbackPort(): boolean {
    return this.running && this.boundPort !== this.options.port;
  }

  get port(): number {
    return this.options.port;
  }

  get running(): boolean {
    return this.server?.listening === true;
  }

  /** The port actually bound (differs from port only in tests, which ask for port 0). */
  get boundPort(): number {
    const address = this.server?.address();
    return typeof address === 'object' && address ? address.port : this.options.port;
  }

  /**
   * Claims the port first, then publishes the token (a second VS Code window that cannot get the port never
   * overwrites the first window's token). Rejects with EADDRINUSE when the port is taken.
   */
  async start(): Promise<void> {
    if (this.running) return;
    this.token = randomBytes(32).toString('base64url');
    let server = createServer((socket) => this.handle(socket));
    try {
      await listen(server, this.options.port);
    } catch (failure) {
      if ((failure as NodeJS.ErrnoException)?.code !== 'EADDRINUSE' || !this.options.fallbackToFreePort) throw failure;
      server = createServer((socket) => this.handle(socket));
      await listen(server, 0);
    }
    server.on('error', (e) => this.options.log(`Bridge error: ${e.message}`));
    this.server = server;
    try {
      mkdirSync(this.options.tokenDirectory, { recursive: true });
      // Readable by this user only (ignored on Windows, where the user's profile folder already is private).
      writeFileSync(this.tokenFile, this.token, { encoding: 'utf8', mode: 0o600 });
    } catch (failure) {
      this.server = undefined;
      server.close();
      throw failure;
    }
    this.options.log(`BRIDGE_START port=${this.boundPort}`);
  }

  private handle(socket: Socket): void {
    this.sockets.add(socket);
    socket.on('close', () => this.sockets.delete(socket));
    socket.setEncoding('utf8');
    socket.setTimeout(REQUEST_READ_TIMEOUT_MS, () => socket.destroy());
    let buffer = '';
    let done = false;
    socket.on('error', () => socket.destroy());
    socket.on('data', (chunk: string) => {
      if (done) return;
      buffer += chunk;
      if (buffer.length > MAX_REQUEST_CHARS) {
        done = true;
        socket.end(error('Request too large', 'BAD_REQUEST') + '\n');
        return;
      }
      const newline = buffer.indexOf('\n');
      if (newline < 0) return;
      done = true;
      socket.setTimeout(0);
      const line = buffer.substring(0, newline).replace(/\r$/, '');
      this.reply(line).then(
        (answer) => socket.end(answer + '\n'),
        (failure) => socket.end(error(`Bridge failure: ${String(failure)}`, 'BRIDGE_FAILURE') + '\n'),
      );
    });
  }

  /** One request line to one reply line; never rejects for a bad request. */
  async reply(line: string): Promise<string> {
    if (line === 'PING') return 'PONG';
    const first = line.indexOf(' ');
    const second = first < 0 ? -1 : line.indexOf(' ', first + 1);
    if (first < 0 || second < 0 || line.substring(0, first) !== 'AUTH') {
      return error('Authentication required');
    }
    if (!this.authorized(line.substring(first + 1, second))) return error('Invalid authentication token');
    const command = line.substring(second + 1);
    if (command.startsWith(ACTIVITY_MODEL_PREFIX)) {
      if (!this.options.activityModel) return error('Unknown command');
      try {
        return this.options.activityModel(command.substring(ACTIVITY_MODEL_PREFIX.length));
      } catch (failure) {
        return error(`Activity model not accepted: ${String(failure)}`);
      }
    }
    return this.options.dispatch(command);
  }

  private authorized(supplied: string): boolean {
    const expected = Buffer.from(this.token, 'utf8');
    const given = Buffer.from(supplied, 'utf8');
    return this.token !== '' && expected.length === given.length && timingSafeEqual(expected, given);
  }

  /** Stops listening and removes the token file if it is still this window's. */
  async close(): Promise<void> {
    const server = this.server;
    if (!server) return;
    const tokenFile = this.tokenFile;
    const port = this.boundPort;
    this.server = undefined;
    for (const socket of this.sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      if (readFileSync(tokenFile, 'utf8') === this.token) rmSync(tokenFile, { force: true });
    } catch {
      // Already gone.
    }
    this.options.log(`BRIDGE_STOP port=${port}`);
  }
}

function listen(server: Server, port: number): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, 10, () => {
      server.off('error', reject);
      resolve();
    });
  });
}
