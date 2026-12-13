import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export interface LiveBridgeDiscovery {
  pid: number;
  port: number;
  token: string;
  version: string;
  startedAt?: number;
}

export interface LiveBridgeConnection extends LiveBridgeDiscovery {
  discoveryPath: string;
}

export function resolveDiscoveryPath(): string {
  const custom = process.env.LOCUS_BRIDGE_FILE?.trim();
  if (custom) {
    return custom;
  }

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA?.trim();
    if (localAppData) {
      return path.join(localAppData, 'locus', 'mcp-bridge.json');
    }
  } else if (process.platform === 'darwin') {
    const home = process.env.HOME?.trim() || os.homedir();
    if (home) {
      return path.join(home, 'Library', 'Caches', 'locus', 'mcp-bridge.json');
    }
  } else {
    const xdg = process.env.XDG_CACHE_HOME?.trim();
    if (xdg) {
      return path.join(xdg, 'locus', 'mcp-bridge.json');
    }
    const home = process.env.HOME?.trim() || os.homedir();
    if (home) {
      return path.join(home, '.cache', 'locus', 'mcp-bridge.json');
    }
  }

  return path.join(os.tmpdir(), 'locus', 'mcp-bridge.json');
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    return code === 'EPERM';
  }
}

export async function probeLiveBridge(): Promise<LiveBridgeConnection | null> {
  const discoveryPath = resolveDiscoveryPath();
  let raw: string;
  try {
    raw = await readFile(discoveryPath, 'utf8');
  } catch {
    return null;
  }

  let parsed: Partial<LiveBridgeDiscovery>;
  try {
    parsed = JSON.parse(raw) as Partial<LiveBridgeDiscovery>;
  } catch {
    return null;
  }

  if (
    typeof parsed.pid !== 'number' ||
    typeof parsed.port !== 'number' ||
    typeof parsed.token !== 'string' ||
    !parsed.token ||
    parsed.port <= 0 ||
    parsed.port > 65535
  ) {
    return null;
  }

  if (!isPidAlive(parsed.pid)) {
    return null;
  }

  try {
    const res = await fetch(`http://127.0.0.1:${parsed.port}/health`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${parsed.token}`,
      },
      signal: AbortSignal.timeout(800),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; version?: string };
    if (!data?.ok) return null;
    return {
      pid: parsed.pid,
      port: parsed.port,
      token: parsed.token,
      version: data.version || parsed.version || 'unknown',
      startedAt: parsed.startedAt,
      discoveryPath,
    };
  } catch {
    return null;
  }
}

export async function callLiveBridge(
  conn: LiveBridgeConnection,
  method: string,
  params: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  const res = await fetch(`http://127.0.0.1:${conn.port}/rpc`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${conn.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ method, params }),
    signal: AbortSignal.timeout(50_000),
  });

  const text = await res.text();
  let parsed: { ok?: boolean; result?: Record<string, unknown>; error?: string };
  try {
    parsed = JSON.parse(text) as {
      ok?: boolean;
      result?: Record<string, unknown>;
      error?: string;
    };
  } catch {
    throw new Error(`Locus live bridge HTTP ${res.status}: ${text.slice(0, 200)}`);
  }

  if (!res.ok || !parsed.ok) {
    throw new Error(parsed.error || `Locus live bridge HTTP ${res.status}`);
  }

  return parsed.result ?? {};
}
