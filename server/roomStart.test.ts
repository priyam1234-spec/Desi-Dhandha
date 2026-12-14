import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import type { Ack } from '../src/net/protocol.ts';

const PORT = 3217;
const URL = `http://localhost:${PORT}`;

let server: ChildProcess | null = null;

function ack(socket: Socket, event: string, payload: unknown, timeoutMs = 10_000): Promise<Ack> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for ${event} ack`)), timeoutMs);
    socket.emit(event, payload, (res: Ack) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

async function waitForServer(): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const probe = io(URL, { transports: ['websocket'], reconnection: false, timeout: 1000 });
      const ok = await new Promise<boolean>((resolve) => {
        probe.on('connect', () => resolve(true));
        probe.on('connect_error', () => resolve(false));
      });
      probe.close();
      if (ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('server did not start in time');
}

beforeAll(async () => {
  const tsxCli = join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs');
  expect(existsSync(tsxCli)).toBe(true);
  server = spawn(process.execPath, [tsxCli, 'server/index.ts'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await waitForServer();
}, 60_000);

afterAll(() => {
  server?.kill();
  server = null;
});

describe('room:start ack (regression: payload+ack signature)', () => {
  it('fires the ack callback on success and on error, with the client emit shape ({}, ack)', async () => {
    const host = io(URL, { transports: ['websocket'], reconnection: false });
    const guest = io(URL, { transports: ['websocket'], reconnection: false });
    try {
      const created = await ack(host, 'room:create', { name: 'Host', tokenId: 'auto' });
      expect(created.ok).toBe(true);
      const code = created.code!;

      const joined = await ack(guest, 'room:join', { code, name: 'Guest', tokenId: 'auto' });
      expect(joined.ok).toBe(true);

      // Error path first: a non-host start must still fire its ack with the rejection.
      const guestStart = await ack(guest, 'room:start', {});
      expect(guestStart).toMatchObject({ ok: false, error: 'Only the host can start' });

      // Success path: this previously never fired (server read {} as the ack).
      const hostStart = await ack(host, 'room:start', {});
      expect(hostStart).toMatchObject({ ok: true });

      // And a second start reports the error through the ack too.
      const again = await ack(host, 'room:start', {});
      expect(again).toMatchObject({ ok: false, error: 'Already started' });
    } finally {
      host.close();
      guest.close();
    }
  }, 60_000);
});
