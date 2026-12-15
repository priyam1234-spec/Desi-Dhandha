import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import type { Ack } from '../src/net/protocol.ts';
import { CREATE_RATE_LIMIT, JOIN_RATE_LIMIT, RATE_LIMITED_MESSAGE } from './rateLimit.ts';

const PORT = 3218;
const URL = `http://localhost:${PORT}`;

let server: ChildProcess | null = null;

interface Health {
  ok: boolean;
  rooms: number;
  players: number;
  spectators: number;
}

function ack(socket: Socket, event: string, payload: unknown, timeoutMs = 10_000): Promise<Ack> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for ${event} ack`)), timeoutMs);
    socket.emit(event, payload, (res: Ack) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

function connect(): Promise<Socket> {
  const socket = io(URL, { transports: ['websocket'], reconnection: false, timeout: 2000 });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('socket connect timeout')), 5000);
    socket.on('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function health(): Promise<Health> {
  const res = await fetch(`${URL}/health`);
  expect(res.status).toBe(200);
  return (await res.json()) as Health;
}

async function waitForHealth(check: (h: Health) => boolean, timeoutMs = 5000): Promise<Health> {
  const deadline = Date.now() + timeoutMs;
  let last = await health();
  while (Date.now() < deadline) {
    if (check(last)) return last;
    await new Promise((r) => setTimeout(r, 50));
    last = await health();
  }
  throw new Error(`health did not reach the expected state: ${JSON.stringify(last)}`);
}

async function waitForServer(): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${URL}/health`);
      if (res.ok) {
        const body = (await res.json()) as Health;
        if (body.ok && body.rooms === 0) return;
      }
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start in time');
}

beforeAll(async () => {
  const tsxCli = join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs');
  expect(existsSync(tsxCli)).toBe(true);
  server = spawn(process.execPath, [tsxCli, 'server/index.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(PORT),
      IDLE_DELETE_MS: '300',
      IDLE_SCAN_MS: '40',
      IDLE_PAUSE_MS: '60000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await waitForServer();
}, 60_000);

afterAll(() => {
  server?.kill();
  server = null;
});

describe('server lifecycle and limits', () => {
  it('serves /health with aggregate counts and a six-character room code', async () => {
    const host = await connect();
    try {
      const created = await ack(host, 'room:create', { name: 'Host', tokenId: 'auto' });
      expect(created.ok).toBe(true);
      expect(created.code).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ]{6}$/);

      const body = await health();
      expect(body).toMatchObject({ ok: true, rooms: 1, players: 1, spectators: 0 });
      const raw = JSON.stringify(body);
      expect(raw).not.toContain(created.code!);
      expect(raw).not.toContain('Host');
      expect(Object.keys(body).sort()).toEqual(['ok', 'players', 'rooms', 'spectators']);

      // Everyone left a pre-game room: it is freed immediately.
      host.emit('room:leave');
      const empty = await waitForHealth((h) => h.rooms === 0);
      expect(empty.players).toBe(0);
    } finally {
      host.close();
    }
  });

  it('deletes a room after every player has left and the idle timeout passes', async () => {
    const host = await connect();
    const created = await ack(host, 'room:create', { name: 'Idle', tokenId: 'auto' });
    expect(created.ok).toBe(true);
    expect((await health()).rooms).toBe(1);

    // Disconnect without leaving: the lobby keeps the seat for the grace period,
    // but no human is present, so the idle scan must reclaim the room.
    host.disconnect();
    const empty = await waitForHealth((h) => h.rooms === 0, 8000);
    expect(empty.players).toBe(0);
  });

  it('rate-limits create-room attempts with a friendly message', async () => {
    const host = await connect();
    try {
      const results: Ack[] = [];
      for (let i = 0; i < CREATE_RATE_LIMIT + 5; i += 1) {
        results.push(await ack(host, 'room:create', { name: `R${i}`, tokenId: 'auto' }));
      }
      const successes = results.filter((r) => r.ok);
      const blocked = results.filter((r) => !r.ok);
      expect(successes.length).toBeLessThanOrEqual(CREATE_RATE_LIMIT);
      expect(blocked.length).toBeGreaterThan(0);
      expect(blocked.every((r) => r.error === RATE_LIMITED_MESSAGE)).toBe(true);
      expect(blocked[0].error).toMatch(/wait a minute/i);
    } finally {
      host.close();
    }
  });

  it('rate-limits join-room attempts with a friendly message', async () => {
    const guest = await connect();
    try {
      const results: Ack[] = [];
      for (let i = 0; i < JOIN_RATE_LIMIT + 3; i += 1) {
        results.push(await ack(guest, 'room:join', { code: 'ZZZZZZ', name: 'Guest', tokenId: 'auto' }));
      }
      const notFound = results.filter((r) => r.error === 'Room not found');
      const blocked = results.filter((r) => r.error === RATE_LIMITED_MESSAGE);
      expect(notFound.length).toBeLessThanOrEqual(JOIN_RATE_LIMIT);
      expect(blocked.length).toBeGreaterThan(0);
    } finally {
      guest.close();
    }
  });
});
