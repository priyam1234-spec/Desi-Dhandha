import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { getLegalActions } from '../src/engine/legal.ts';
import type { Action, GameState } from '../src/engine/types.ts';
import type { Ack, RoomSnapshot } from '../src/net/protocol.ts';

const PORT = 3219;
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitForServer(): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const probe = io(URL, { transports: ['websocket'], reconnection: false, timeout: 1000 });
    const ok = await new Promise<boolean>((resolve) => {
      probe.on('connect', () => resolve(true));
      probe.on('connect_error', () => resolve(false));
    });
    probe.close();
    if (ok) return;
    await sleep(250);
  }
  throw new Error('server did not start in time');
}

beforeAll(async () => {
  const tsxCli = join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs');
  expect(existsSync(tsxCli)).toBe(true);
  server = spawn(process.execPath, [tsxCli, 'server/index.ts'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(PORT), IDLE_PAUSE_MS: '600000', IDLE_DELETE_MS: '1800000' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await waitForServer();
}, 60_000);

afterAll(() => {
  server?.kill();
  server = null;
});

async function waitFor<T>(read: () => T | undefined | null, label: string, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = read();
    if (value) return value;
    await sleep(20);
  }
  throw new Error(`timed out waiting for ${label}`);
}

function nextManualAction(state: GameState): { playerId: string; action: Action } | null {
  const phase = state.phase;
  if (phase.kind === 'RESOLVING') return null;

  const choose = (playerId: string, types: Action['type'][]) => {
    const legal = getLegalActions(state, playerId);
    for (const type of types) {
      const action = legal.find((candidate) => candidate.type === type);
      if (action) return { playerId, action };
    }
    return null;
  };

  if (phase.kind === 'AUCTION') {
    if (!state.auction) return null;
    const passed = new Set(state.auction.passed);
    const actor = state.players.find((player) => !player.bankrupt && !passed.has(player.id));
    return actor ? choose(actor.id, ['AUCTION_PASS']) : null;
  }
  if (phase.kind === 'DEBT') {
    const debtorId = state.debtQueue[0]?.debtorId;
    return debtorId ? choose(debtorId, ['SELL_BUILDING', 'MORTGAGE', 'DECLARE_BANKRUPTCY']) : null;
  }

  const currentId = state.players[state.currentIdx].id;
  if (phase.kind === 'AWAIT_BUY') return choose(currentId, ['PASS_BUY']);
  if (phase.kind === 'AWAIT_ROLL') return choose(currentId, ['ROLL_DICE']);
  if (phase.kind === 'AWAIT_END') return choose(currentId, ['END_TURN']);
  return null;
}

describe('room:rematch and late arrivals after GAME_OVER', () => {
  it('keeps seats/rules/spectators, resets state, ignores stale actions, and serves GAME_OVER snapshots to joiners', async () => {
    const host = io(URL, { transports: ['websocket'], reconnection: false });
    const guest = io(URL, { transports: ['websocket'], reconnection: false });
    const spectator = io(URL, { transports: ['websocket'], reconnection: false });
    const sockets: Socket[] = [host, guest, spectator];
    let latest: RoomSnapshot | null = null;
    const readLatest = (): RoomSnapshot | null => latest;
    const errors: string[] = [];
    host.on('room:snapshot', (snap: RoomSnapshot) => {
      latest = snap;
    });
    host.on('room:error', (message: string) => errors.push(message));

    try {
      const created = await ack(host, 'room:create', { name: 'Host', tokenId: 'auto' });
      expect(created.ok).toBe(true);
      const code = created.code!;
      const hostId = created.playerId!;
      const joined = await ack(guest, 'room:join', { code, name: 'Guest', tokenId: 'auto' });
      expect(joined.ok).toBe(true);
      const guestId = joined.playerId!;
      const guestToken = joined.token!;

      const spectated = await ack(spectator, 'room:spectate', { code, name: 'Watcher' });
      expect(spectated).toMatchObject({ ok: true, spectator: true });

      const rules = await ack(host, 'lobby:rules', {
        gameMode: 'quick',
        roundLimit: 8,
        maxBuildsPerTurn: 2,
        auctionTimerSec: 0,
        mutators: ['rent-rush', 'underdog-boost'],
      });
      expect(rules).toMatchObject({ ok: true });

      const started = await ack(host, 'room:start', {});
      expect(started).toMatchObject({ ok: true });
      const startedSnap = await waitFor(() => (readLatest()?.state ? readLatest() : null), 'started state');
      const beforePlayers = startedSnap.lobby.players.map((player) => ({
        id: player.id,
        name: player.name,
        tokenId: player.tokenId,
        color: player.color,
        isBot: player.isBot,
        level: player.level,
      }));
      const beforeRules = startedSnap.lobby.houseRules;
      expect(beforeRules).toMatchObject({
        gameMode: 'quick',
        roundLimit: 8,
        requireFullSetForBuilding: false,
        evenBuilding: false,
        mutators: ['rent-rush', 'underdog-boost'],
      });

      const socketByPlayer = new Map<string, Socket>([
        [hostId, host],
        [guestId, guest],
      ]);

      let guard = 0;
      while (readLatest()?.state?.phase.kind !== 'GAME_OVER' && guard < 3000) {
        guard += 1;
        const snap = readLatest();
        if (!snap?.state) {
          await sleep(20);
          continue;
        }
        const next = nextManualAction(snap.state);
        if (!next) {
          await sleep(20);
          continue;
        }
        const socket = socketByPlayer.get(next.playerId);
        if (!socket) throw new Error(`no test socket for actor ${next.playerId}`);
        const beforeVersion = snap.version;
        socket.emit('action', next.action);
        await waitFor(
          () => {
            const current = readLatest();
            return current && (current.version !== beforeVersion || current.state?.phase.kind === 'GAME_OVER') ? current : null;
          },
          `snapshot after ${next.action.type}`,
          5000,
        ).catch(() => undefined);
      }

      const overSnap = await waitFor(
        () => (readLatest()?.state?.phase.kind === 'GAME_OVER' ? readLatest() : null),
        'GAME_OVER snapshot',
        30_000,
      );
      expect(overSnap.state?.stats.netWorthByRound).toHaveLength(8);

      guest.close();
      const rejoinedGuest = io(URL, { transports: ['websocket'], reconnection: false });
      sockets.push(rejoinedGuest);
      let rejoinedSnap: RoomSnapshot | null = null;
      rejoinedGuest.on('room:snapshot', (snap: RoomSnapshot) => {
        rejoinedSnap = snap;
      });
      const rejoined = await ack(rejoinedGuest, 'room:rejoin', { code, playerId: guestId, token: guestToken });
      expect(rejoined).toMatchObject({ ok: true, playerId: guestId });
      await waitFor(
        () => (rejoinedSnap?.state?.phase.kind === 'GAME_OVER' ? rejoinedSnap : null),
        'rejoined GAME_OVER snapshot',
      );

      const lateSpectator = io(URL, { transports: ['websocket'], reconnection: false });
      sockets.push(lateSpectator);
      let lateSnap: RoomSnapshot | null = null;
      lateSpectator.on('room:snapshot', (snap: RoomSnapshot) => {
        lateSnap = snap;
      });
      const lateSpectated = await ack(lateSpectator, 'room:spectate', { code, name: 'Late' });
      expect(lateSpectated).toMatchObject({ ok: true, spectator: true });
      await waitFor(
        () => (lateSnap?.state?.phase.kind === 'GAME_OVER' ? lateSnap : null),
        'late spectator GAME_OVER snapshot',
      );

      const guestRematch = await ack(rejoinedGuest, 'room:rematch', {});
      expect(guestRematch).toMatchObject({ ok: false, error: 'Only the host can rematch' });
      const spectatorRematch = await ack(spectator, 'room:rematch', {});
      expect(spectatorRematch.ok).toBe(false);

      const hostRematch = await ack(host, 'room:rematch', {});
      expect(hostRematch).toMatchObject({ ok: true });
      const lobbySnap = await waitFor(
        () => {
          const current = readLatest();
          return current && current.state === null && !current.lobby.started ? current : null;
        },
        'rematch lobby snapshot',
      );
      expect(lobbySnap.lobby.code).toBe(code);
      expect(lobbySnap.lobby.hostId).toBe(hostId);
      expect(
        lobbySnap.lobby.players.map((player) => ({
          id: player.id,
          name: player.name,
          tokenId: player.tokenId,
          color: player.color,
          isBot: player.isBot,
          level: player.level,
        })),
      ).toEqual(beforePlayers);
      expect(lobbySnap.lobby.houseRules).toEqual(beforeRules);
      expect(lobbySnap.lobby.spectators).toBe(2);

      errors.length = 0;
      host.emit('action', { type: 'ROLL_DICE', playerId: hostId });
      await waitFor(() => errors.find((message) => message.includes('Game is not ready')) ?? null, 'stale action rejection');
      await sleep(150);
      expect(readLatest()?.state).toBeNull();

      const restarted = await ack(host, 'room:start', {});
      expect(restarted).toMatchObject({ ok: true });
      const fresh = await waitFor(
        () => {
          const current = readLatest();
          return current?.state && current.state.phase.kind === 'AWAIT_ROLL' ? current.state : null;
        },
        'fresh game state',
      );
      expect(fresh.round).toBe(1);
      expect(fresh.stats.netWorthByRound).toHaveLength(0);
      // Mutators survive the rematch into the fresh game.
      expect(fresh.houseRules.mutators).toEqual(['rent-rush', 'underdog-boost']);
    } finally {
      for (const socket of sockets) socket.close();
    }
  }, 60_000);
});
