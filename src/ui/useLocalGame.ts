import { useCallback, useEffect, useRef, useState } from 'react';
import { createGame } from '../engine/setup.ts';
import { createRng } from '../engine/rng.ts';
import { reduce } from '../engine/reduce.ts';
import { migrateGameState } from '../engine/standings.ts';
import { nextBotAction } from '../engine/bots/chooseAction.ts';
import {
  createBotTradeMemory,
  noteBotTradeResolution,
  recordBotTradeProposal,
} from '../engine/bots/tradeBot.ts';
import type { BotTradeMemory } from '../engine/bots/tradeBot.ts';
import type { Action, GameEvent, GameState } from '../engine/types.ts';
import type { BotLevel } from '../engine/bots/chooseAction.ts';
import { describeEvent } from './eventText.ts';
import type { FeedEntry } from './eventText.ts';
import { TRADE_OFFER_EXPIRY_MS } from '../data/boardData.ts';
import { DICE_SETTLE_MS, diceKeyFor, prefersReducedMotion } from './motion.ts';
import type { LocalConfig } from './types.ts';
import { playSoundCue } from '../utils/soundEffects.ts';

const MAX_FEED = 80;

function appendEvents(
  prev: FeedEntry[],
  events: GameEvent[],
  state: GameState,
  startId: number,
): { feed: FeedEntry[]; nextId: number } {
  let id = startId;
  const entries: FeedEntry[] = [];
  for (const event of events) {
    const entry = describeEvent(event, state, id++);
    if (entry) entries.push(entry);
    if (event.type === 'CARD_DRAWN' && event.soundCue) playSoundCue(event.soundCue);
  }
  const feed = [...prev, ...entries].slice(-MAX_FEED);
  return { feed, nextId: id };
}

export function useLocalGame(config: LocalConfig, onExit: () => void, initialState?: GameState) {
  const rngRef = useRef(createRng(Math.floor(Math.random() * 2 ** 31)));
  const botIds = useRef<Set<string>>(new Set(config.seats.filter((s) => s.isBot).map((s) => s.id)));
  const levelOf = useRef<(id: string) => BotLevel>((id) => config.seats.find((s) => s.id === id)?.level ?? 'BALANCED');
  const idRef = useRef(0);
  const initialRef = useRef<{ state: GameState; events: GameEvent[] } | null>(null);
  if (!initialRef.current) {
    // Dev visual-check fixtures pass a hand-built state; normal games create one.
    initialRef.current = initialState
      ? { state: migrateGameState(initialState), events: [] }
      : createGame(
          {
            players: config.seats.map((s) => ({
              id: s.id,
              name: s.name,
              tokenId: s.tokenId,
              color: s.color,
              isBot: s.isBot,
            })),
            houseRules: config.houseRules,
          },
          rngRef.current,
        );
  }

  const [state, setState] = useState<GameState>(initialRef.current.state);
  const [feed, setFeed] = useState<FeedEntry[]>(() => {
    const { feed: initialFeed, nextId } = appendEvents([], initialRef.current!.events, initialRef.current!.state, 0);
    idRef.current = nextId;
    return initialFeed;
  });
  const [error, setError] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  const [eventBatch, setEventBatch] = useState<{ events: GameEvent[]; batchId: number }>(() => ({
    events: initialRef.current!.events,
    batchId: 0,
  }));
  const eventBatchIdRef = useRef(0);
  const botTradeMemoryRef = useRef<BotTradeMemory>(createBotTradeMemory());
  const botOfferSeenRef = useRef<{ id: number; fromId: string } | null>(null);
  const stateRef = useRef(state);
  const diceStartedKey = useRef<string | null>(null);
  const diceStartedAt = useRef(0);

  const dispatch = useCallback((action: Action) => {
    const previous = stateRef.current;
    const result = reduce(previous, action, rngRef.current);
    if (result.error) {
      setError(result.error);
      return;
    }
    noteBotTradeResolution(botTradeMemoryRef.current, previous, result.events);
    if (action.type === 'PROPOSE_TRADE') {
      recordBotTradeProposal(botTradeMemoryRef.current, result.state, action.playerId);
    }
    stateRef.current = result.state;
    setState(result.state);
    setError(null);
    setEventBatch({ events: result.events, batchId: ++eventBatchIdRef.current });
    setFeed((old) => {
      const { feed: next, nextId } = appendEvents(old, result.events, result.state, idRef.current);
      idRef.current = nextId;
      return next;
    });
  }, []);

  useEffect(() => {
    const diceKey = diceKeyFor(state);
    const now = Date.now();
    if (state.turn.lastDice) {
      if (diceStartedKey.current !== diceKey) {
        diceStartedKey.current = diceKey;
        diceStartedAt.current = now;
      }
    } else {
      diceStartedKey.current = null;
    }

    if (state.phase.kind === 'GAME_OVER') {
      setThinking(false);
      return;
    }

    const openOffer = state.tradeOffer;
    if (
      openOffer &&
      botIds.current.has(openOffer.fromId) &&
      !botIds.current.has(openOffer.toId) &&
      state.players[state.currentIdx]?.id === openOffer.fromId &&
      (state.phase.kind === 'AWAIT_ROLL' || state.phase.kind === 'AWAIT_BUY' || state.phase.kind === 'AWAIT_END')
    ) {
      if (botOfferSeenRef.current?.id !== openOffer.id) {
        botOfferSeenRef.current = { id: openOffer.id, fromId: openOffer.fromId };
      }
      const offerId = openOffer.id;
      const expiryTimer = window.setTimeout(() => {
        if (stateRef.current.tradeOffer?.id === offerId) {
          dispatch({ type: 'EXPIRE_TRADE', playerId: 'SERVER', offerId });
        }
      }, TRADE_OFFER_EXPIRY_MS);
      setThinking(false);
      return () => window.clearTimeout(expiryTimer);
    }
    botOfferSeenRef.current = null;

    const action = nextBotAction(
      state,
      botIds.current,
      levelOf.current,
      createRng(state.turnNumber * 7919 + state.currentIdx),
      botTradeMemoryRef.current,
    );
    if (!action) {
      setThinking(false);
      return;
    }
    setThinking(true);
    let delay: number;
    const isTradeAction =
      action.type === 'PROPOSE_TRADE' ||
      action.type === 'ACCEPT_TRADE' ||
      action.type === 'DECLINE_TRADE' ||
      action.type === 'CANCEL_TRADE';
    if ((action.type === 'END_TURN' || isTradeAction) && state.turn.lastDice !== null) {
      const settleMs = prefersReducedMotion() ? 0 : DICE_SETTLE_MS;
      const elapsed = diceStartedKey.current === diceKey ? now - diceStartedAt.current : settleMs;
      delay = Math.max(0, settleMs - elapsed);
    } else {
      delay = 500 + Math.random() * 200;
    }
    const timer = window.setTimeout(() => dispatch(action), delay);
    return () => window.clearTimeout(timer);
  }, [state, dispatch]);

  return { state, feed, events: eventBatch.events, eventBatchId: eventBatch.batchId, error, dispatch, thinking, onExit };
}
