import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { COLOR_GROUPS, DESI_TOKENS, formatMoney, getTile, isOwnable } from '../data/boardData.ts';
import { chaosEventById, chaosOf } from '../engine/chaos.ts';
import { getLegalActions } from '../engine/legal.ts';
import type { Action, GameEvent, GameState, PlayerId } from '../engine/types.ts';
import { isMuted, playSound, queueSound, setMuted } from '../utils/soundEffects.ts';
import { trackEvent } from '../utils/analytics.ts';
import { roomCodeFromLocation } from '../utils/roomCode.ts';
import { ActivityFeed, TONE } from './ActivityFeed.tsx';
import { ActionBar, AuctionPanel, DebtPanel } from './ActionBar.tsx';
import { BuyDeedCard } from './BuyDeedCard.tsx';
import { CardDrawModal } from './CardDrawModal.tsx';
import { ChatPanel } from './ChatPanel.tsx';
import { DeedPreview } from './DeedPreview.tsx';
import { Dice } from './Dice.tsx';
import { GameBoard } from './GameBoard.tsx';
import { GameResults } from './GameResults.tsx';
import { diceKeyFor } from './motion.ts';
import { OpponentDrawer } from './OpponentDrawer.tsx';
import { PlayerPanel } from './PlayerPanel.tsx';
import { SettingsModal } from './SettingsModal.tsx';
import { TradeOfferPanel } from './TradeOfferPanel.tsx';
import { BuyManageSection, MyProperties } from './MyProperties.tsx';
import { MutatorChips } from './MutatorChips.tsx';
import { useChaosHighlight } from './chaosHighlight.ts';
import { useLandscapePhone } from './landscapePhone.ts';
import { ChaosGuideModal } from './ChaosGuide.tsx';
import { InviteButton } from './InviteButton.tsx';
import type { ChatMessage } from '../net/protocol.ts';
import type { FeedEntry } from './eventText.ts';
import { TurnTimerCountdown } from './TurnTimerCountdown.tsx';
import { DEED_DOCK_MIN_VIEWPORT_PX, DEED_WIDE_VIEWPORT_PX, deedPlacement } from './deedDisplay.ts';
import type { TurnTimerView } from './turnTimer.ts';
import { isWebGLAvailable } from '../render3d/webgl.ts';
import { Z_INDEX, centreOverlayScale, centrePanelInsets, expandedCentrePanelInsets } from '../render3d/overlapLayout.ts';
import { DEFAULT_CAMERA_VIEW } from '../render3d/cameraControl.ts';
import type { CameraViewState } from '../render3d/cameraControl.ts';

const Board3D = lazy(() => import('../render3d/Board3D.tsx'));

const VIEW3D_KEY = 'desi-3d-view';

function loadView3DPreference(): boolean {
  try {
    return localStorage.getItem(VIEW3D_KEY) === '3d';
  } catch {
    return false;
  }
}

function saveView3DPreference(enabled: boolean): void {
  try {
    localStorage.setItem(VIEW3D_KEY, enabled ? '3d' : '2d');
  } catch {
    // storage unavailable — toggle just won't persist
  }
}

let board3DPreloaded = false;

/** Don't preload the 3D chunk on Save-Data or slow (2g/3g) connections. */
function shouldPreloadBoard3D(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  if (conn?.saveData) return false;
  const et = conn?.effectiveType;
  return et !== '2g' && et !== '3g' && et !== 'slow-2g';
}

/** Warm the lazy 3D chunk so toggling to 3D feels instant (no-op if skipped/already warm). */
function preloadBoard3D(): void {
  if (board3DPreloaded || !shouldPreloadBoard3D()) return;
  board3DPreloaded = true;
  void import('../render3d/Board3D.tsx').catch(() => {
    board3DPreloaded = false;
  });
}

const GROUP_LABELS_KEY = 'desi-group-labels';

function loadGroupLabelsPreference(): boolean {
  try {
    return localStorage.getItem(GROUP_LABELS_KEY) === '1';
  } catch {
    return false;
  }
}

function saveGroupLabelsPreference(enabled: boolean): void {
  try {
    localStorage.setItem(GROUP_LABELS_KEY, enabled ? '1' : '0');
  } catch {
    // storage unavailable — toggle just won't persist
  }
}

/** If the 3D view throws at runtime, fall back to 2D instead of losing the game screen. */
class Board3DErrorBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  componentDidCatch(): void {
    this.props.onError();
  }
  render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

const TOKEN_EMOJI: Record<string, string> = Object.fromEntries(DESI_TOKENS.map((t) => [t.id, t.emoji]));
const EMPTY_MUTED_SENDERS: ReadonlySet<string> = new Set();
const EMPTY_EVENTS: GameEvent[] = [];

/** One sentence describing what is happening, derived from the current phase. */
function describePhase(state: GameState, viewerId: PlayerId): string {
  const ph = state.phase;
  const current = state.players[state.currentIdx];
  const yourTurn = current.id === viewerId;
  switch (ph.kind) {
    case 'AWAIT_ROLL':
      if (current.inJail) {
        return yourTurn ? 'Roll for doubles, or pay bail to get out' : `${current.name} is stuck in Thana…`;
      }
      return yourTurn ? 'Your turn to roll' : `${current.name} is rolling…`;
    case 'AWAIT_BUY': {
      const tile = getTile(ph.tileId);
      return `Buy ${tile.name} for ${'price' in tile ? formatMoney(tile.price) : ''}?`;
    }
    case 'AWAIT_END':
      return 'Manage your properties, then end the turn';
    case 'AUCTION': {
      const au = state.auction;
      if (!au) return 'Auction in progress';
      return `Auction: ${getTile(au.tileId).name} — high bid ${formatMoney(au.highBid)}`;
    }
    case 'DEBT': {
      const total = state.debtQueue[0]?.payments.reduce((n, p) => n + p.amount, 0) ?? 0;
      return `Raise ${formatMoney(total)} to clear the debt`;
    }
    case 'RESOLVING':
      return 'Resolving…';
    default:
      return 'Game over';
  }
}

function EventToast({ feed }: { feed: FeedEntry[] }) {
  const latest = feed[feed.length - 1];
  if (!latest) return null;
  return (
    <div className="w-full max-w-[300px] text-center">
      <div
        key={latest.id}
        className={`event-toast inline-block rounded-full border border-white/15 bg-black/75 px-3 py-1 text-xs font-semibold shadow-lg backdrop-blur ${TONE[latest.tone]}`}
      >
        {latest.text}
      </div>
    </div>
  );
}

export function ChaosBanner({ state }: { state: GameState }) {
  const [guideOpen, setGuideOpen] = useState(false);
  const active = chaosOf(state).active;
  if (!active) return null;
  const def = chaosEventById(active.eventId);
  const group =
    active.eventId === 'festival-rush' && active.groupId ? ` (${COLOR_GROUPS[active.groupId].label})` : '';
  return (
    <>
      <div
        role="status"
        className="mb-2 w-full rounded-xl border border-gold/40 bg-gold/10 px-3 py-1.5 text-center text-xs leading-5 text-gold sm:text-sm"
        style={{ width: 'min(100%, calc(100dvh - 130px))' }}
      >
        <span className="font-bold">
          {def.emoji} {def.name}
          {group}
        </span>{' '}
        <span>{def.description}</span>{' '}
        <span className="whitespace-nowrap font-semibold">
          {active.roundsRemaining} round{active.roundsRemaining === 1 ? '' : 's'} left
        </span>
        <button
          type="button"
          onClick={() => setGuideOpen(true)}
          aria-label="Chaos events guide"
          title="Chaos events guide"
          className="ml-2 inline-flex h-11 w-11 items-center justify-center rounded-full border border-gold/50 align-middle text-base font-bold text-gold transition hover:bg-gold/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          ?
        </button>
      </div>
      <ChaosGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
    </>
  );
}

function TileList({ state, onSelect }: { state: GameState; onSelect: (id: number) => void }) {
  return (
    <div className="panel max-h-[70vh] w-full overflow-y-auto p-2 text-xs">
      {Array.from({ length: 40 }, (_, id) => {
        const tile = getTile(id);
        const ps = state.props[id];
        const owner = ps?.ownerId ? state.players.find((p) => p.id === ps.ownerId) : null;
        return (
          <button
            key={id}
            onClick={() => onSelect(id)}
            className="flex w-full items-center justify-between gap-2 border-b border-white/5 px-1 py-1 text-left hover:bg-white/5"
          >
            <span className="flex min-w-0 items-center gap-1">
              <span className="w-4 text-right text-white/30">{id}</span>
              <span className="truncate">{tile.name}</span>
              {ps?.buildings === 5 && <span>🏨</span>}
              {ps?.buildings && ps.buildings < 5 ? <span>🏠{ps.buildings}</span> : null}
              {ps?.mortgaged && <span className="text-amber-300">M</span>}
            </span>
            <span className="flex shrink-0 items-center gap-1 text-white/50">
              {isOwnable(tile) && <span>{formatMoney(tile.price)}</span>}
              {owner && <span className="inline-block h-2 w-2 rounded-full" style={{ background: owner.color }} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function GameScreen({
  state,
  feed,
  events = EMPTY_EVENTS,
  eventBatchId = 0,
  error,
  dispatch,
  thinking,
  viewerId,
  allowAll,
  title,
  onExit,
  reactions,
  onReact,
  chat,
  selfChatId = null,
  mutedChatSenders = EMPTY_MUTED_SENDERS,
  chatUnread = 0,
  chatConnected = true,
  chatRateLimited = false,
  onSendChat = async () => false,
  onMuteChat = () => {},
  onUnmuteChat = () => {},
  onChatVisibilityChange,
  spectator = false,
  spectatorCount = 0,
  banner,
  turnTimer = null,
  auctionTimer = null,
  botCover = false,
  onReclaimSeat,
  onRematch,
  onPlayAgain,
  isHost = false,
}: {
  state: GameState;
  feed: FeedEntry[];
  /** Raw events from the latest action/snapshot (for 3D token animation); feed stays the source for text. */
  events?: GameEvent[];
  /** Monotonically increasing batch id so the same event batch is never processed twice. */
  eventBatchId?: number;
  error: string | null;
  dispatch: (a: Action) => void;
  thinking: boolean;
  viewerId: PlayerId;
  allowAll: boolean;
  title: string;
  onExit: () => void;
  reactions?: Array<{ id: number; playerId: string; emoji: string }>;
  onReact?: (emoji: string) => void;
  /** Online only: recent messages plus the send/mute controls. Local games leave this undefined. */
  chat?: ChatMessage[];
  selfChatId?: string | null;
  mutedChatSenders?: ReadonlySet<string>;
  chatUnread?: number;
  chatConnected?: boolean;
  chatRateLimited?: boolean;
  onSendChat?: (text: string) => Promise<boolean>;
  onMuteChat?: (id: string) => void;
  onUnmuteChat?: (id: string) => void;
  onChatVisibilityChange?: (visible: boolean) => void;
  /** Watching only: no HUD, no action buttons. */
  spectator?: boolean;
  spectatorCount?: number;
  /** Shown under the header (connection / away notices). */
  banner?: ReactNode;
  /** AFK turn-timer view from the latest online snapshot (online only). */
  turnTimer?: TurnTimerView | null;
  /** Server-sent auction deadline view (online only); falls back to a local estimate in local games. */
  auctionTimer?: TurnTimerView | null;
  /** True while the server has a bot covering this viewer's seat (AFK conversion or disconnect). */
  botCover?: boolean;
  /** Reclaim the seat from bot cover (online only). */
  onReclaimSeat?: () => void;
  /** Host-only online rematch from the results overlay. */
  onRematch?: () => void;
  /** Local-only play-again with the same settings. */
  onPlayAgain?: () => void;
  /** True when the viewer is the online host (enables Rematch). */
  isHost?: boolean;
}) {
  const [heatmap, setHeatmap] = useState(false);
  const [listView, setListView] = useState(false);
  const [view3D, setView3D] = useState<boolean>(() => loadView3DPreference());
  const [groupLabels, setGroupLabels] = useState<boolean>(() => loadGroupLabelsPreference());
  const inviteCode = title.match(/^Room\s+([A-Za-z0-9]{6})\b/)?.[1]?.toUpperCase() ?? roomCodeFromLocation();
  const [webglUnavailable] = useState<boolean>(() => !isWebGLAvailable());
  const [viewNotice, setViewNotice] = useState<string | null>(null);
  const use3D = view3D && !webglUnavailable;

  const toggleView3D = useCallback(
    (next: boolean) => {
      if (next && !isWebGLAvailable()) {
        setView3D(false);
        saveView3DPreference(false);
        setViewNotice('3D is not available on this device — showing the 2D board.');
        return;
      }
      setView3D(next);
      saveView3DPreference(next);
      setViewNotice(null);
      trackEvent('view_mode_changed', { mode: next ? '3d' : '2d' });
    },
    [],
  );

  const handleContextLost = useCallback(() => {
    setView3D(false);
    saveView3DPreference(false);
    setViewNotice('3D view stopped (graphics context lost) — switched back to 2D.');
    trackEvent('view_mode_changed', { mode: '2d' });
  }, []);

  // Warm the lazy 3D chunk on idle so toggling to 3D feels instant; skipped on
  // Save-Data / slow connections and when 3D is unavailable or already on.
  useEffect(() => {
    if (view3D || webglUnavailable) return;
    const ric = (
      window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      }
    ).requestIdleCallback;
    if (ric) {
      const id = ric(() => preloadBoard3D(), { timeout: 2000 });
      return () => {
        const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
        cic?.(id);
      };
    }
    const timer = window.setTimeout(() => preloadBoard3D(), 1500);
    return () => window.clearTimeout(timer);
  }, [view3D, webglUnavailable]);
  const [muted, setMutedState] = useState(isMuted());
  const [showSettings, setShowSettings] = useState(false);
  const [afkToastDismissed, setAfkToastDismissed] = useState(false);
  const prevBotCoverRef = useRef(false);
  useEffect(() => {
    if (!botCover) {
      prevBotCoverRef.current = false;
      setAfkToastDismissed(false);
      return;
    }
    if (!prevBotCoverRef.current) setAfkToastDismissed(false); // a fresh conversion episode re-shows the toast
    prevBotCoverRef.current = true;
  }, [botCover]);
  const [selectedTileId, setSelectedTileId] = useState<number | null>(null);
  const [resultsDismissed, setResultsDismissed] = useState(false);
  const [opponentId, setOpponentId] = useState<PlayerId | null>(null);
  const [activeCard, setActiveCard] = useState<FeedEntry | null>(null);
  const [lowerTab, setLowerTab] = useState<'activity' | 'chat'>('activity');
  const chatEnabled = chat !== undefined;
  const lastCardId = useRef<number | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const chaosHighlight = useChaosHighlight(state, events, eventBatchId);
  const [boardWidth, setBoardWidth] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(() => (typeof window === 'undefined' ? 0 : window.innerWidth));
  // Landscape phones get the two-column layout (index.css) and the turn
  // ActionBar moves into the right column so it stays reachable without
  // scrolling; the decision sheet becomes a side sheet there too.
  const landscapePhone = useLandscapePhone();
  const [queueIdle3D, setQueueIdle3D] = useState(true);

  useEffect(() => {
    const update = () => setViewportWidth(window.innerWidth);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  const [locked, setLocked] = useState(false);
  const lockRef = useRef(false);
  const unlockTimer = useRef<number | null>(null);
  const baseTitle = useRef(document.title);
  const gameFinishedRef = useRef(false);

  useEffect(() => {
    const card = [...feed].reverse().find((entry) => entry.card);
    if (card && card.id !== lastCardId.current) {
      lastCardId.current = card.id;
      setActiveCard(card);
    }
  }, [feed]);

  const closeCard = useCallback(() => setActiveCard(null), []);

  const dispatchOnce = useCallback(
    (action: Action) => {
      if (lockRef.current) return;
      lockRef.current = true;
      setLocked(true);
      dispatch(action);
      if (unlockTimer.current !== null) window.clearTimeout(unlockTimer.current);
      unlockTimer.current = window.setTimeout(() => {
        lockRef.current = false;
        setLocked(false);
      }, 1200);
    },
    [dispatch],
  );

  useEffect(() => {
    lockRef.current = false;
    setLocked(false);
    if (unlockTimer.current !== null) {
      window.clearTimeout(unlockTimer.current);
      unlockTimer.current = null;
    }
  }, [state]);

  useEffect(
    () => () => {
      if (unlockTimer.current !== null) window.clearTimeout(unlockTimer.current);
    },
    [],
  );

  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const update = () => {
      const width = el.getBoundingClientRect().width;
      if (width > 0) setBoardWidth(width);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [listView, use3D]);

  // Sound effects: play a sound for each new feed entry (works for local, bots and online opponents)
  const lastSoundId = useRef<number | null>(null);
  useEffect(() => {
    const last = feed[feed.length - 1];
    if (lastSoundId.current === null) {
      // first run: don't replay history
      lastSoundId.current = last ? last.id : -1;
      return;
    }
    if (!last) return;
    const seen = lastSoundId.current;
    lastSoundId.current = last.id;
    if (last.id < seen) return;
    for (const entry of feed) {
      if (entry.id <= seen || !entry.sound) continue;
      if (entry.sound === 'turn') {
        // ping only when it's a human's turn (online: only your own turn)
        const p = state.players.find((x) => x.id === entry.playerId);
        if (!p || p.isBot || (!allowAll && p.id !== viewerId)) continue;
      }
      queueSound(entry.sound);
    }
  }, [feed, state.players, allowAll, viewerId]);

  useEffect(() => {
    if (error) playSound('error');
  }, [error]);

  const lastReactionId = useRef(0);
  useEffect(() => {
    const latest = reactions?.[reactions.length - 1];
    if (!latest || latest.id <= lastReactionId.current) return;
    lastReactionId.current = latest.id;
    playSound('react');
  }, [reactions]);

  useEffect(() => {
    onChatVisibilityChange?.(chatEnabled && lowerTab === 'chat');
    return () => onChatVisibilityChange?.(false);
  }, [chatEnabled, lowerTab, onChatVisibilityChange]);

  const lastChatId = useRef<string | null>(null);
  const lastChatSoundAt = useRef(0);
  useEffect(() => {
    const latest = chat?.[chat.length - 1];
    if (!latest) return;
    if (lastChatId.current === null) {
      lastChatId.current = latest.id;
      return;
    }
    if (latest.id === lastChatId.current) return;
    lastChatId.current = latest.id;
    if (lowerTab === 'chat' || latest.senderId === selfChatId) return;
    if (latest.role === 'system') return;
    if (mutedChatSenders.has(latest.senderId)) return;
    const now = Date.now();
    if (now - lastChatSoundAt.current < 3000) return;
    lastChatSoundAt.current = now;
    playSound('react');
  }, [chat, lowerTab, selfChatId, mutedChatSenders]);

  const current = state.players[state.currentIdx];
  const phase = state.phase;
  const rollKey = `${state.turnNumber}-${state.currentIdx}-${state.turn.doubles}-${JSON.stringify(state.turn.lastDice)}`;
  const diceKey = diceKeyFor(state);
  const gameOver = phase.kind === 'GAME_OVER' ? phase : null;
  const winnerIds = gameOver ? (gameOver.winnerIds ?? (gameOver.winnerId ? [gameOver.winnerId] : [])) : [];
  const gameOverResult = gameOver
    ? {
        winnerId: gameOver.winnerId ?? (winnerIds.length === 1 ? winnerIds[0] : null),
        winnerIds,
        reason: gameOver.reason,
        standings: gameOver.standings ?? [],
      }
    : null;
  const gameOverKey = gameOverResult
    ? `${state.turnNumber}:${gameOverResult.reason}:${gameOverResult.winnerIds.join(',')}`
    : null;
  const prevGameOverKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!gameOverKey) {
      prevGameOverKeyRef.current = null;
      return;
    }
    if (prevGameOverKeyRef.current !== gameOverKey) {
      prevGameOverKeyRef.current = gameOverKey;
      setResultsDismissed(false);
    }
  }, [gameOverKey]);

  const gameMode: 'local' | 'online' = chat !== undefined ? 'online' : 'local';
  useEffect(() => {
    if (phase.kind !== 'GAME_OVER') {
      gameFinishedRef.current = false;
      return;
    }
    if (gameFinishedRef.current) return;
    gameFinishedRef.current = true;
    trackEvent('game_finished', { turns: state.turnNumber, mode: gameMode });
  }, [phase.kind, state.turnNumber, gameMode]);
  const selectedTile = selectedTileId !== null ? getTile(selectedTileId) : null;

  const hud = spectator ? (
    <div className="panel p-3 text-sm text-white/70">
      <div className="font-display text-base font-bold text-sky-200">👀 Spectating</div>
      <p className="mt-1 text-xs">You can watch and send reactions. Tap any tile to see its details.</p>
    </div>
  ) : (
    <MyProperties state={state} viewerId={viewerId} dispatch={dispatchOnce} onSelect={setSelectedTileId} />
  );

  const isYourTurn = current.id === viewerId;
  // In hotseat viewerId tracks the acting seat (App.tsx), which may be a bot
  // seat: never label a bot's turn "Your turn" — show its name with its token.
  const turnText = isYourTurn && !current.isBot ? 'Your turn' : `${current.name}'s turn`;
  const yourTurn = !spectator && isYourTurn;
  const buyPhase = phase.kind === 'AWAIT_BUY' ? phase : null;
  const smallBoard = boardWidth > 0 && boardWidth < 520;
  // Wide-but-not-dockable 3D viewports (1024–1280px) get the buy modal
  // instead of a cramped inline deed card; >=1280px docks inline (below).
  const buyModalOpen =
    yourTurn &&
    buyPhase !== null &&
    (smallBoard ||
      (use3D && viewportWidth >= DEED_WIDE_VIEWPORT_PX && viewportWidth < DEED_DOCK_MIN_VIEWPORT_PX));
  const buyLegal = buyModalOpen ? getLegalActions(state, viewerId) : [];
  const buyAction = buyLegal.find((a) => a.type === 'BUY');
  const passBuyAction = buyLegal.find((a) => a.type === 'PASS_BUY');
  // 3D deed cards are forced visible only on card/dock placements (viewport/
  // board wide enough) once the dice/token queue is idle; 2D is untouched.
  // 3D buy deed: docked inline in the centre column above Buy/Pass only on
  // wide (>=1280px) viewports once the dice/token queue is idle; 1024–1280px
  // uses the buy modal above, narrow boards the modal/sheet paths. 2D untouched.
  const showBuyDeedCard3D =
    buyPhase !== null &&
    !buyModalOpen &&
    boardWidth >= 520 &&
    queueIdle3D &&
    deedPlacement({ use3D, viewportWidthPx: viewportWidth, boardWidthPx: boardWidth }) === 'dock';

  // Decision panels (auction / debt / trade) get the whole centre height:
  // the title, dice slot and status line collapse so the panel's own pinned
  // footer (bid input + Bid/Pass) is always visible without scrolling.
  const decisionKind =
    phase.kind === 'AUCTION'
      ? 'auction'
      : phase.kind === 'DEBT'
        ? 'debt'
        : state.tradeOffer && !spectator
          ? 'trade'
          : null;
  const decisionActive = decisionKind !== null && !spectator;
  // On a small board the centre is too short, so the decision opens as a
  // bottom sheet instead — but only for a viewer who actually has to act
  // (allowAll hotseat: always). Others keep the compact centre panel.
  const viewerCanActOnDecision =
    allowAll ||
    (decisionKind === 'auction' &&
      !!state.auction &&
      !state.auction.passed.includes(viewerId) &&
      state.auction.highBidderId !== viewerId) ||
    (decisionKind === 'debt' && state.debtQueue[0]?.debtorId === viewerId) ||
    (decisionKind === 'trade' &&
      !!state.tradeOffer &&
      (state.tradeOffer.toId === viewerId || state.tradeOffer.fromId === viewerId));
  const panelSheetOpen = !spectator && smallBoard && decisionActive && viewerCanActOnDecision;
  // The auction deed lives inside AuctionPanel (collapsible block above the
  // pinned bid row — see ActionBar), never as a free-floating board card.
  const showAuctionDeedInPanel = use3D && queueIdle3D && !panelSheetOpen;

  useEffect(() => {
    const base = baseTitle.current;
    const sync = () => {
      document.title = yourTurn && document.hidden ? 'Your turn! — Desi Dhandha' : base;
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      document.title = base;
    };
  }, [yourTurn]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const active = document.activeElement;
      if (active && active !== document.body) {
        if (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.tagName === 'BUTTON') {
          return;
        }
        if (active instanceof HTMLElement && (active.isContentEditable || active.getAttribute('role') === 'button')) return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        if (buyModalOpen || panelSheetOpen || activeCard) return;
        if (opponentId) {
          e.preventDefault();
          setOpponentId(null);
          return;
        }
        if (selectedTileId !== null) {
          e.preventDefault();
          setSelectedTileId(null);
        }
        return;
      }
      if (e.repeat || spectator || !isYourTurn) return;
      if (buyModalOpen || panelSheetOpen || activeCard || opponentId || selectedTileId !== null) return;
      const legal = getLegalActions(state, viewerId);
      if (e.key === ' ' || e.key === 'Spacebar' || e.key === 'Enter') {
        const type =
          phase.kind === 'AWAIT_ROLL'
            ? 'ROLL_DICE'
            : phase.kind === 'AWAIT_BUY'
              ? 'BUY'
              : phase.kind === 'AWAIT_END'
                ? 'END_TURN'
                : null;
        if (!type) return;
        const action = legal.find((a) => a.type === type);
        if (!action) return;
        e.preventDefault();
        dispatchOnce(action);
        return;
      }
      if (e.key === 'e' || e.key === 'E') {
        const action = legal.find((a) => a.type === 'END_TURN');
        if (!action) return;
        e.preventDefault();
        dispatchOnce(action);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, viewerId, spectator, isYourTurn, buyModalOpen, panelSheetOpen, activeCard, opponentId, selectedTileId, phase, dispatchOnce]);

  // 3D centre-panel insets derived from the projected felt trapezoid at
  // the live camera (see centrePanelInsets): Board3D reports quantized
  // view changes so the panel — and the buttons inside it — move along
  // with the board as it tilts/rotates/zooms. The auction popup expands
  // beyond the felt rect so the deed rent table, bidder list and pinned
  // bid row all fit without clipping. The compact column's shrink scale
  // also accounts for the panel height (centreOverlayScale): at a flat
  // 40° tilt the felt — and the panel — is much shorter than wide, so a
  // width-only scale would clip the Roll/Buy button row.
  const [cameraView, setCameraView] = useState<CameraViewState>(DEFAULT_CAMERA_VIEW);
  const handleCameraViewChange = useCallback((view: CameraViewState) => setCameraView(view), []);
  const baseCentreInsets = centrePanelInsets(1, 1.5, cameraView);
  const centreInsets =
    use3D && decisionKind === 'auction' && !panelSheetOpen
      ? expandedCentrePanelInsets(baseCentreInsets, 76, 74)
      : baseCentreInsets;
  const overlayScale =
    !use3D || boardWidth <= 0
      ? 1
      : centreOverlayScale(boardWidth, 100 - centreInsets.topPct - centreInsets.bottomPct);

  const boardCenter = (
    <div className="relative flex h-full w-full flex-col overflow-hidden">
      {/* EventToast sits in flow above the centred column so it reserves space. */}
      <div className="pointer-events-none relative z-10 flex shrink-0 justify-center pb-1">
        <EventToast feed={feed} />
      </div>

      <div
        className={`flex min-h-0 w-full flex-1 ${
          decisionActive ? 'overflow-hidden' : 'items-center justify-center overflow-y-auto'
        }`}
      >
        <div
          className={
            decisionActive
              ? 'flex h-full min-h-0 w-full flex-col items-center gap-1 px-1 sm:gap-1.5'
              : 'my-auto flex w-full flex-col items-center gap-1.5 px-1 sm:gap-2'
          }
          // Decision panels fill the centre at natural size (their inner
          // lists scroll instead); the zoom shrink only applies to the
          // compact roll/buy/end layout, as before.
          style={{ zoom: decisionActive ? 1 : overlayScale }}
        >
          {!decisionActive && !(buyPhase && use3D) && (
            <div className="text-center">
              <div className="font-display text-base font-extrabold tracking-wide text-gold sm:text-2xl">Desi Dhandha</div>
              <div className="text-[8px] uppercase tracking-[0.3em] text-white/45 sm:text-[10px]">Chaos Edition</div>
            </div>
          )}

          <div
            key={current.id}
            className="animate-pop flex shrink-0 items-center gap-2 rounded-full border bg-black/30 px-3 py-0.5 text-[11px] font-semibold sm:py-1 sm:text-sm"
            style={{ borderColor: current.color, boxShadow: `0 0 14px -2px ${current.color}` }}
          >
            <span className="text-sm sm:text-xl">{TOKEN_EMOJI[current.tokenId]}</span>
            {turnText}
          </div>

          {state.houseRules.roundLimit !== null && phase.kind !== 'GAME_OVER' && state.round >= state.houseRules.roundLimit ? (
            <div
              role="status"
              className="animate-pop shrink-0 rounded-full border border-amber-300/50 bg-amber-500/20 px-3 py-0.5 text-[10px] font-bold uppercase tracking-widest text-amber-100 sm:text-xs"
            >
              Final round!
            </div>
          ) : null}

          {/* During the buy decision the deed card needs the centre height;
              the dice have already been rolled, so the slot collapses. The
              same goes for auction/debt/trade decisions. */}
          {decisionActive || buyPhase ? null : use3D ? (
            // 3D dice live in the centre of the 3D board; keep the slot's
            // space so the centre panel layout does not jump between modes.
            <div className="dice-slot" aria-hidden="true" />
          ) : (
            <div className="dice-slot">
              <Dice dice={state.turn.lastDice} rollKey={rollKey} diceKey={diceKey} />
            </div>
          )}

          {!decisionActive && (
            <div
              role="status"
              aria-live="polite"
              className="min-h-[1.5rem] px-2 text-center text-[11px] leading-snug text-white/75 sm:text-sm"
            >
              {describePhase(state, viewerId)}
            </div>
          )}

          {decisionActive && !panelSheetOpen ? (
            // The panel fills the remaining centre height: its header and
            // footer (bid input, Bid/Pass, bankrupt) stay pinned, only the
            // bidder/terms list in the middle scrolls.
            <div className="flex min-h-0 w-full flex-1 flex-col">
              {!spectator && !landscapePhone && (
                <ActionBar
                  state={state}
                  viewerId={viewerId}
                  allowAll={allowAll}
                  dispatch={dispatchOnce}
                  thinking={thinking}
                  locked={locked}
                  turnTimer={turnTimer}
                  auctionTimer={auctionTimer}
                  auctionDeedInPanel={showAuctionDeedInPanel}
                  auctionDeedExpandedDefault={viewportWidth >= 1024}
                />
              )}
              {!spectator && state.tradeOffer && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <TradeOfferPanel state={state} viewerId={viewerId} allowAll={allowAll} dispatch={dispatchOnce} />
                </div>
              )}
            </div>
          ) : (
            <>
              {/* 3D buy deed dock: directly above Buy/Pass, same width as the
                  centre column (>=1280px viewports only — deedPlacement). */}
              {showBuyDeedCard3D && buyPhase && (
                <div className="relative w-full" style={{ zIndex: Z_INDEX.deedDock }}>
                  <BuyDeedCard tileId={buyPhase.tileId} state={state} viewerId={viewerId} forceVisible wide />
                </div>
              )}
              <div className="flex min-h-[52px] w-full items-center justify-center">
                {!spectator && !panelSheetOpen && !landscapePhone && (
                  <ActionBar
                    state={state}
                    viewerId={viewerId}
                    allowAll={allowAll}
                    dispatch={dispatchOnce}
                    thinking={thinking}
                    locked={locked}
                    turnTimer={turnTimer}
                  auctionTimer={auctionTimer}
                    auctionDeedInPanel={showAuctionDeedInPanel}
                    auctionDeedExpandedDefault={viewportWidth >= 1440}
                  />
                )}
              </div>

              {!spectator && state.tradeOffer && !panelSheetOpen && (
                <div className="max-h-[26dvh] w-full overflow-y-auto">
                  <TradeOfferPanel state={state} viewerId={viewerId} allowAll={allowAll} dispatch={dispatchOnce} />
                </div>
              )}

              {panelSheetOpen && (
                <div className="rounded-full bg-black/40 px-3 py-1 text-[11px] font-semibold text-white/80">
                  {decisionKind === 'auction' ? 'Auction' : decisionKind === 'debt' ? 'Debt decision' : 'Trade offer'} — see panel below
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="game-root flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden">
      <header className="game-header z-20 flex shrink-0 flex-col items-center justify-between gap-2 border-b border-white/10 bg-black/60 p-2 sm:flex-row sm:px-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-lg font-extrabold tracking-tight text-gold sm:text-2xl">{title}</h1>
          {spectator && <span className="chip bg-sky-500/20 text-sky-200">👀 Spectating</span>}
          {spectatorCount > 0 && <span className="chip bg-white/10 text-white/60">👀 {spectatorCount} watching</span>}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {/* Owner-colors / group-labels / sound toggles step aside on
              landscape phones to keep the header one slim row (sound stays
              reachable in Settings); everything else keeps its place. */}
          {!landscapePhone && (
            <button
              type="button"
              className="btn-ghost !py-1"
              aria-pressed={heatmap}
              aria-label="Owner colors"
              title="Tint owned tiles in their owner's color"
              onClick={() => setHeatmap((v) => !v)}
            >
              {heatmap ? '🎨 Owner colors on' : '🎨 Owner colors'}
            </button>
          )}
          {!landscapePhone && (
            <button
              type="button"
              className="btn-ghost !py-1"
              aria-pressed={groupLabels}
              title="Show short group labels in tile bands"
              onClick={() => {
                const next = !groupLabels;
                setGroupLabels(next);
                saveGroupLabelsPreference(next);
              }}
            >
              {groupLabels ? '🏷️ Group labels on' : '🏷️ Group labels'}
            </button>
          )}
          <button
            type="button"
            className="btn-ghost !py-1"
            aria-pressed={use3D}
            aria-label={use3D ? 'Switch to 2D board' : 'Switch to 3D board'}
            title={use3D ? 'Switch to 2D board' : 'Switch to 3D board'}
            onClick={() => toggleView3D(!view3D)}
            onMouseEnter={() => preloadBoard3D()}
            onFocus={() => preloadBoard3D()}
          >
            {use3D ? '🧊 3D' : '▦ 2D'}
          </button>
          <button className="btn-ghost !py-1 lg:hidden" onClick={() => setListView((v) => !v)}>
            {listView ? '🔲 Board' : '📋 List'}
          </button>
          {!landscapePhone && (
            <button
              className="btn-ghost !py-1"
              onClick={() => {
                const next = !muted;
              setMuted(next);
              setMutedState(next);
              if (!next) playSound('click');
            }}
          >
            {muted ? '🔇 Muted' : '🔊 Sound'}
            </button>
          )}
          <button className="btn-ghost !py-1" onClick={() => setShowSettings(true)} aria-label="Settings">
            ⚙️ Settings
          </button>
          {onReact && (
            <div className="flex gap-1">
              {['👍', '😂', '😱', '🔥'].map((e) => (
                <button
                  key={e}
                  type="button"
                  className="btn-ghost !px-2 !py-1"
                  aria-label={`React ${e}`}
                  onClick={() => onReact(e)}
                >
                  {e}
                </button>
              ))}
            </div>
          )}
          {chat !== undefined && inviteCode ? <InviteButton code={inviteCode} variant="header" /> : null}
          {gameOverResult && resultsDismissed ? (
            <button className="btn-primary !py-1" onClick={() => setResultsDismissed(false)}>
              Results
            </button>
          ) : null}
          <button className="btn-danger !py-1" onClick={onExit}>
            {spectator ? 'Stop watching' : 'Exit'}
          </button>
        </div>
      </header>

      {banner}

      {botCover && !afkToastDismissed && !spectator ? (
        <div
          role="alert"
          className="relative z-20 flex flex-wrap items-center justify-center gap-2 bg-amber-600/90 px-3 py-1.5 text-center text-xs font-semibold text-white"
        >
          <span>⏱ AFK timer: a bot is now playing your seat.</span>
          {onReclaimSeat ? (
            <button
              type="button"
              className="rounded-full bg-white/20 px-2.5 py-0.5 font-bold hover:bg-white/30"
              onClick={onReclaimSeat}
            >
              Take your seat back
            </button>
          ) : null}
          <button
            type="button"
            aria-label="Dismiss AFK bot-cover notice"
            className="shrink-0 rounded px-1"
            onClick={() => setAfkToastDismissed(true)}
          >
            ✕
          </button>
        </div>
      ) : null}

      {viewNotice ? (
        <div
          role="status"
          className="relative z-20 flex items-center justify-center gap-2 bg-amber-600/90 px-3 py-1.5 text-center text-xs font-semibold text-white"
        >
          <span>{viewNotice}</span>
          <button type="button" aria-label="Dismiss" className="shrink-0 rounded px-1" onClick={() => setViewNotice(null)}>
            ✕
          </button>
        </div>
      ) : null}

      <main
        className={`game-main grid flex-1 gap-3 p-2 sm:p-3 lg:min-h-0 ${
          use3D
            ? 'lg:grid-cols-[300px_minmax(0,1fr)_300px]'
            : 'lg:grid-cols-[minmax(320px,1fr)_minmax(0,calc(100dvh-170px))_minmax(320px,1fr)]'
        } lg:grid-rows-[minmax(0,1fr)]`}
      >
        {/* LEFT: My Properties */}
        <aside className="game-side-left order-2 flex min-h-[300px] flex-col lg:order-1 lg:mx-auto lg:min-h-0 lg:w-full lg:max-w-[520px] lg:overflow-hidden">
          {hud}
        </aside>

        {/* CENTER: Board */}
        <section className="game-board-col order-1 flex min-w-0 flex-col items-center justify-center lg:order-2 lg:min-h-0">
          <ChaosBanner state={state} />
          <MutatorChips state={state} />
          {listView ? (
            <TileList state={state} onSelect={setSelectedTileId} />
          ) : use3D ? (
            <div
              ref={boardRef}
              className="game-board-box relative mx-auto"
              style={{ width: 'min(100%, calc(100dvh - 130px))', aspectRatio: '1 / 1' }}
            >
              {/* The canvas itself is pointer-events-none inside Board3D; its
                  picking layer receives taps/hover, and this HUD overlay
                  above it keeps buttons, taps and scrolling working. */}
              <div className="absolute inset-0" style={{ zIndex: Z_INDEX.canvas }}>
                <Board3DErrorBoundary onError={handleContextLost}>
                  <Suspense
                    fallback={<div className="flex h-full items-center justify-center text-sm text-white/70">Loading 3D board…</div>}
                  >
                    <Board3D
                      state={state}
                      events={events}
                      eventBatchId={eventBatchId}
                      smallScreen={boardWidth > 0 && boardWidth < 520}
                      showGroupLabels={groupLabels}
                      onContextLost={handleContextLost}
                      onSelect={setSelectedTileId}
                      selectedTileId={selectedTileId}
                      chaosHighlightTileIds={chaosHighlight?.tileIds ?? []}
                      suspendHover={selectedTileId !== null || activeCard !== null}
                      onQueueIdleChange={setQueueIdle3D}
                      onCameraViewChange={handleCameraViewChange}
                      showOwnerColors={heatmap}
                      viewerId={viewerId}
                    />
                  </Suspense>
                </Board3DErrorBoundary>
              </div>
              {/* Centre panel: in 3D the insets come from the projected felt
                  trapezoid at the live camera (centrePanelInsets) so the
                  panel — buttons included — tracks the board as it
                  tilts/rotates; 2D keeps the narrower centred column. */}
              <div
                className="absolute overflow-hidden"
                style={{
                  zIndex: Z_INDEX.centrePanel,
                  left: use3D ? `${centreInsets.leftPct}%` : '23%',
                  right: use3D ? `${centreInsets.rightPct}%` : '23%',
                  top: use3D ? `${centreInsets.topPct}%` : '26%',
                  bottom: use3D ? `${centreInsets.bottomPct}%` : '22%',
                }}
              >
                {boardCenter}
              </div>
              {/* Deeds no longer float at the top of the board: the buy deed
                  docks inside the centre column above Buy/Pass (boardCenter),
                  and the auction deed is the collapsible block inside
                  AuctionPanel above the pinned bid row. */}
            </div>
          ) : (
            <GameBoard
              state={state}
              heatmap={heatmap}
              showGroupLabels={groupLabels}
              selectedTileId={selectedTileId}
              chaosHighlight={chaosHighlight}
              onSelect={setSelectedTileId}
              diceKey={diceKey}
              containerRef={boardRef}
              overlay={undefined}
              center={boardCenter}
              className="game-board-box"
            />
          )}
        </section>

        {/* RIGHT: Players + Activity/Chat */}
        <aside className="game-side-right order-3 flex min-h-[300px] flex-col gap-3 lg:order-3 lg:mx-auto lg:min-h-0 lg:w-full lg:max-w-[520px] lg:overflow-hidden">
          {/* Landscape phones: the turn ActionBar pins to the top of the
              right column (active player above it in the board centre chip,
              players/feed below) so Roll/Buy/Bid stay reachable at full
              height even when the column itself scrolls. */}
          {landscapePhone && !spectator && !panelSheetOpen && (
            <div className="game-actionbar sticky top-0 z-10 shrink-0 rounded-xl bg-black/70 backdrop-blur-sm">
              <ActionBar
                state={state}
                viewerId={viewerId}
                allowAll={allowAll}
                dispatch={dispatchOnce}
                thinking={thinking}
                locked={locked}
                turnTimer={turnTimer}
                auctionTimer={auctionTimer}
                auctionDeedInPanel={showAuctionDeedInPanel}
                auctionDeedExpandedDefault={viewportWidth >= 1024}
              />
            </div>
          )}
          <div className="shrink-0">
            <PlayerPanel state={state} viewerId={viewerId} onOpen={setOpponentId} turnTimer={turnTimer} />
          </div>
          {chatEnabled ? (
            <div className="panel flex min-h-0 flex-1 flex-col p-2">
              <div className="mb-1 flex items-center gap-1" role="tablist" aria-label="Game panel">
                <button
                  type="button"
                  role="tab"
                  aria-selected={lowerTab === 'activity'}
                  className={`rounded px-2 py-1 text-[10px] font-bold uppercase tracking-widest ${
                    lowerTab === 'activity' ? 'bg-white/10 text-white' : 'text-white/40 hover:text-white/70'
                  }`}
                  onClick={() => setLowerTab('activity')}
                >
                  Activity
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={lowerTab === 'chat'}
                  className={`rounded px-2 py-1 text-[10px] font-bold uppercase tracking-widest ${
                    lowerTab === 'chat' ? 'bg-white/10 text-white' : 'text-white/40 hover:text-white/70'
                  }`}
                  onClick={() => setLowerTab('chat')}
                >
                  Chat
                  {lowerTab !== 'chat' && chatUnread > 0 && (
                    <span className="ml-1 inline-block rounded-full bg-gold px-1.5 text-[9px] font-bold text-black">
                      {chatUnread > 99 ? '99+' : chatUnread}
                    </span>
                  )}
                </button>
              </div>
              <div className="min-h-0 flex-1" role="tabpanel">
                {lowerTab === 'chat' ? (
                  <ChatPanel
                    messages={chat ?? []}
                    selfId={selfChatId}
                    mutedSenders={mutedChatSenders}
                    onMute={onMuteChat}
                    onUnmute={onUnmuteChat}
                    onSend={onSendChat}
                    connected={chatConnected}
                    rateLimited={chatRateLimited}
                  />
                ) : (
                  <ActivityFeed feed={feed} state={state} bare />
                )}
              </div>
            </div>
          ) : (
            <div className="min-h-0 flex-1">
              <ActivityFeed feed={feed} state={state} />
            </div>
          )}
        </aside>
      </main>

      {buyModalOpen && buyPhase && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Buy ${getTile(buyPhase.tileId).name}`}
          className="fixed inset-0 flex items-center justify-center overflow-y-auto bg-black/70 p-4"
          style={{ zIndex: Z_INDEX.modal }}
        >
          <div className="animate-modal-in m-auto flex max-h-full w-full max-w-xs flex-col gap-2 overflow-y-auto">
            <TurnTimerCountdown view={turnTimer} playerId={viewerId} totalSec={state.houseRules.turnTimerSec} tickSound />
            <div className="buy-deed-modal">
              <BuyDeedCard tileId={buyPhase.tileId} state={state} viewerId={viewerId} />
            </div>
            <button
              className={`btn-primary w-full${yourTurn ? ' primary-pulse' : ''}`}
              disabled={locked || !buyAction}
              onClick={() => buyAction && dispatchOnce(buyAction)}
            >
              Buy{' '}
              {(() => {
                const tile = getTile(buyPhase.tileId);
                return 'price' in tile ? formatMoney(tile.price) : '';
              })()}
            </button>
            <button
              className="btn-ghost w-full"
              disabled={locked || !passBuyAction}
              onClick={() => passBuyAction && dispatchOnce(passBuyAction)}
            >
              Pass → Auction
            </button>
            <BuyManageSection state={state} viewerId={viewerId} dispatch={dispatchOnce} />
          </div>
        </div>
      )}

      {panelSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            decisionKind === 'auction'
              ? 'Auction'
              : decisionKind === 'debt'
                ? 'Debt decision'
                : 'Trade offer'
          }
          className="decision-sheet fixed inset-0 flex items-end justify-center bg-black/70 p-3"
          style={{ zIndex: Z_INDEX.modal, paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
        >
          <div className="decision-sheet-panel animate-modal-in panel flex h-[min(88dvh,42rem)] w-full max-w-sm flex-col overflow-hidden">
            <div className="flex min-h-0 flex-1 flex-col">
              {decisionKind === 'auction' && state.auction && (
                <AuctionPanel state={state} viewerId={viewerId} allowAll={allowAll} dispatch={dispatchOnce} locked={locked} showDeed={use3D && queueIdle3D} auctionTimer={auctionTimer} />
              )}
              {decisionKind === 'debt' && (
                <DebtPanel state={state} viewerId={viewerId} allowAll={allowAll} dispatch={dispatchOnce} locked={locked} embedded turnTimer={turnTimer} />
              )}
              {decisionKind === 'trade' && state.tradeOffer && (
                <div className="flex min-h-0 flex-1 flex-col p-3">
                  <TurnTimerCountdown view={turnTimer} playerId={viewerId} totalSec={state.houseRules.turnTimerSec} tickSound />
                  <TradeOfferPanel state={state} viewerId={viewerId} allowAll={allowAll} dispatch={dispatchOnce} />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {selectedTileId !== null && selectedTile && (
        <div
          className="fixed inset-0 flex overflow-y-auto bg-black/60 p-4"
          style={{ zIndex: Z_INDEX.modal }}
          onClick={() => setSelectedTileId(null)}
        >
          <div
            key={selectedTileId}
            className="animate-modal-in m-auto max-h-full w-full max-w-xs overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {isOwnable(selectedTile) ? (
              <DeedPreview tileId={selectedTileId} state={state} onClose={() => setSelectedTileId(null)} />
            ) : (
              <div className="panel max-w-xs p-4">
                <div className="text-lg font-bold">{selectedTile.name}</div>
                <div className="text-xs text-white/50">{selectedTile.type.replaceAll('_', ' ')}</div>
                {selectedTile.type === 'TAX' && <div className="mt-2 text-sm">Pay {formatMoney(selectedTile.amount)}.</div>}
                {selectedTile.isHomeTurf && <div className="mt-2 text-gold">🏠 Home Turf</div>}
                <button className="btn-ghost mt-3 w-full" onClick={() => setSelectedTileId(null)}>
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <SettingsModal
        open={showSettings}
        onClose={() => setShowSettings(false)}
        muted={muted}
        onMutedChange={(next) => {
          setMuted(next);
          setMutedState(next);
        }}
      />

      {activeCard && <CardDrawModal key={activeCard.id} entry={activeCard} onClose={closeCard} />}
      {opponentId && !spectator && (
        <OpponentDrawer
          state={state}
          viewerId={viewerId}
          partnerId={opponentId}
          dispatch={dispatchOnce}
          onClose={() => setOpponentId(null)}
        />
      )}

      {gameOverResult && !resultsDismissed ? (
        <GameResults
          state={state}
          result={gameOverResult}
          viewerId={viewerId}
          online={chatEnabled}
          spectator={spectator}
          onRematch={chatEnabled && isHost && !spectator ? onRematch : undefined}
          onPlayAgain={chatEnabled ? undefined : onPlayAgain}
          onLeave={onExit}
          onViewBoard={() => setResultsDismissed(true)}
        />
      ) : null}

      <div
        className="pointer-events-none fixed bottom-16 right-4 flex flex-col items-end gap-1"
        style={{ zIndex: Z_INDEX.toast }}
      >
        {reactions?.map((r) => (
          <div key={r.id} className="reaction-float rounded-full bg-black/60 px-2 py-1 text-sm shadow">
            {r.emoji}
          </div>
        ))}
      </div>

      {error && (
        <div key={error} className="animate-toast-in fixed bottom-3 left-1/2 rounded-xl bg-red-700/90 px-3 py-2 text-xs font-semibold text-white shadow-lg" style={{ zIndex: Z_INDEX.toast }}>
          {error}
        </div>
      )}
    </div>
  );
}