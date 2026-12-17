import { createInterface } from 'node:readline';
import packageJson from '../../package.json';
import { createMcpHandler, type JsonRpcRequest } from './protocol';

const VERSION =
  typeof (packageJson as { version?: string }).version === 'string'
    ? (packageJson as { version: string }).version
    : '0.0.0';

function printHelp(): void {
  process.stderr.write(
    [
      `Locus MCP Server v${VERSION}`,
      '',
      'Usage: node mcp/dist/server.mjs [options]',
      '',
      'Options:',
      '  --headless   Force headless Node.js mode (ignore running Locus window)',
      '  --compact    Expose 11 tools (10 system + locus_run_tool) instead of 58 tools',
      '  --version    Print version and exit',
      '  --help       Show this help message',
      '',
      'Environment variables:',
      '  LOCUS_MCP_HEADLESS=1   Same as --headless',
      '  LOCUS_MCP_COMPACT=1    Same as --compact',
      '  LOCUS_BRIDGE_FILE=...  Custom path to mcp-bridge.json discovery file',
      '',
    ].join('\n')
  );
}

function redirectConsoleToStderr(): void {
  const toStderr = (...args: unknown[]) => {
    const line = args
      .map((a) => (typeof a === 'string' ? a : JSON.stringify(a)))
      .join(' ');
    process.stderr.write(`[locus-mcp] ${line}\n`);
  };
  console.log = toStderr;
  console.info = toStderr;
  console.debug = toStderr;
  console.warn = toStderr;
}

function startStdioServer(): void {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    printHelp();
    process.exit(0);
  }
  if (argv.includes('--version') || argv.includes('-v')) {
    process.stdout.write(`${VERSION}\n`);
    process.exit(0);
  }

  redirectConsoleToStderr();

  const headlessOnly =
    argv.includes('--headless') ||
    process.env.LOCUS_MCP_HEADLESS === '1' ||
    process.env.LOCUS_MCP_HEADLESS === 'true';

  const compact =
    argv.includes('--compact') ||
    process.env.LOCUS_MCP_COMPACT === '1' ||
    process.env.LOCUS_MCP_COMPACT === 'true';

  const handler = createMcpHandler({ headlessOnly, compact });

  const rl = createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  let queue = Promise.resolve();

  const send = (payload: unknown) => {
    process.stdout.write(`${JSON.stringify(payload)}\n`);
  };

  rl.on('line', (rawLine) => {
    const line = rawLine.trim();
    if (!line) return;

    queue = queue.then(async () => {
      let msg: JsonRpcRequest;
      try {
        msg = JSON.parse(line) as JsonRpcRequest;
      } catch {
        send({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error' },
        });
        return;
      }

      if (!msg || typeof msg !== 'object' || typeof msg.method !== 'string') {
        if (msg && typeof msg === 'object' && 'id' in msg) {
          send({
            jsonrpc: '2.0',
            id: (msg as { id?: string | number | null }).id ?? null,
            error: { code: -32600, message: 'Invalid Request' },
          });
        }
        return;
      }

      const response = await handler.handleMessage(msg);
      if (response) {
        send(response);
      }
    }).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`[locus-mcp] unhandled message error: ${message}\n`);
    });
  });

  rl.on('close', () => {
    void queue
      .catch(() => {})
      .finally(() => {
        process.exitCode = 0;
      });
  });
}

startStdioServer();
