# Game Rules — Desi Chaos Edition

Authoritative rules for `src/engine/`. Numbers live in `src/data/boardData.ts`; this file says what the engine does with them.

**Rules marked ⚙️ are default decisions that fill gaps in the original spec.** The owner can change them; don't change them silently.

---

## 0. House-rule config (lobby toggles)

The engine takes a `HouseRules` object at game start. Defaults:

| Key | Default | Meaning |
|---|---|---|
| `gameMode` | `'classic'` | `'classic'` runs until one player remains. `'quick'` ends when `roundLimit` is reached. |
| `roundLimit` | `null` | Quick mode: `8`, `12` or `16` rounds. `null` = no round limit (Classic). The **Quick preset** sets `12`, `maxBuildsPerTurn: 2` and derives M2,000 starting cash; the host may still change the limit and builds afterwards. |
| `requireFullSetForBuilding` | `true` | Standard rule: you must own the full unmortgaged colour set before building. `false` = custom rule: build on any property you own. |
| `maxBuildsPerTurn` | `1` | Custom rule: a player may place at most this many houses or hotels per turn; `null` = unlimited (build as many as cash/supply allow). Replaces the old `oneBuildPerTurn` boolean (`true` → `1`, `false` → `null`); saved/lobby data with the legacy key is migrated automatically. |
| `evenBuilding` | `true` | Standard rule: build and sell evenly across a complete set. `false` = custom rule: build/sell on any owned property, in any order. |
| `sellRefundPct` | `50` | Buildings sell back at 50% of `houseCost` (configurable, e.g. 80%). |
| `freeParkingJackpot` | `false` | ⚙️ Legacy reserved flag. `true` migrates to the `'free-parking-jackpot'` mutator (see §8.5) and the two are kept in sync. |
| `tradingAnytime` | `false` | Trades can only be proposed by the player whose turn it is (see §7). `true` = any time. |
| `turnTimerSec` | `0` | **Online AFK turn timer** (server-enforced, see §9). `0` = off. Allowed values: `0, 30, 60, 90, 120`. |
| `auctionTimerSec` | `15` | ⚙️ Auction ends this long after the last bid. |
| `chaosLevel` | `'medium'` | Chaos events (see §8). `'off'` = none; `'mild'` fires every 4th round from round 3 (3, 7, 11…); `'medium'` every 3rd round from round 2 (2, 5, 8…); `'wild'` every 2nd round from round 2 (2, 4, 6…). Legacy `chaosEvents` boolean migrates `true` → `'mild'`, `false` → `'off'`; old saved states without either key migrate to `'off'`. |
| `mutators` | `[]` | Optional lobby toggles applied to the whole game (see §8.5). Whitelist of at most 5 ids; unknown ids are rejected online and filtered out during migration. Old saved states without the key migrate to `[]`. |

Starting cash is **not a stored house rule**: `createGame` derives it from `gameMode` (Classic M1,500, Quick M2,000), so clients cannot set arbitrary amounts. The server rejects every unknown rule key and any `gameMode`/`roundLimit`/`chaosLevel` outside the allowed values.

> Note: the 50% refund means every building sold loses half its value, which keeps bankruptcy a real risk.

The server validates every lobby rules patch: unknown keys and out-of-range/wrong-type values are rejected. When the server rejects an action, the client receives a stable error code plus the human-readable reason (e.g. `BUILD_LIMIT: You've reached the build limit for this turn (1)`), never a bare "illegal action".

---

## 1. Setup & economy

- Each player starts with **M1500 in Classic** or **M2,000 in Quick**, derived from `gameMode`. GO salary **M200**, collected when **passing or landing** on GO — never when sent to Thana, and never when moving **backwards**.
- Turn order: everyone rolls two dice; highest total goes first, then clockwise. ⚙️ Ties re-roll among the tied players only.
- Money is conserved: the only sources and sinks are the Bank (salary, taxes, card amounts, building purchases and sales, mortgages, auctions won). The test suite asserts this invariant.

## 2. Turn flow, dice & Thana

1. Roll two dice, move, resolve the tile.
2. **Doubles** grant another roll after the tile resolves. **3 consecutive doubles** send the player straight to Thana without resolving the tile and without collecting GO.
3. Landing on **Go To Thana**, or drawing a Thana card, sends the player to Thana and **ends the turn immediately**, even on doubles.

### Thana
Landing on Thana normally is *Just Visiting*. A player in Thana can still collect rent, build, trade and bid in auctions. They get out by:
- **(a) Rolling doubles** (up to 3 turns). That same doubles roll is the move: they leave Thana and move the dice total from the Thana tile. Example: rolling 1+1 moves them 2 spaces, from tile 10 to tile 12 (Electric Company), and the tile resolves normally. ⚙️ That roll does **not** also give an extra roll.
- **(b) Playing a Get Out of Thana Free card**, or **(c) paying M50 bail**, before rolling. They then roll and move normally, and ⚙️ doubles **do** give an extra roll.
- On the **3rd failed turn** bail is mandatory: pay M50 (or play a card) and move by the roll just made. If they can't pay, the debt flow in §8 starts.

## 3. Buying, auctions, rent

- Landing on an unowned property/station/utility: **Buy** at list price, or **Pass**, which starts an **Auction**. While the Buy/Pass prompt is open, the buyer may still **sell buildings and mortgage** properties to raise cash before deciding; building and unmortgaging stay disabled until the buy prompt is resolved.
- **Auction:** all non-bankrupt players (including players in Thana) may bid. ⚙️ Opens at M10, minimum raise M10, bids can't exceed the bidder's cash on hand. Ends `auctionTimerSec` after the last bid. No bids = the tile stays with the Bank, and the next player to land there can buy it again. The bid row offers **+10/+50/+100 quick bids** (each capped at your cash; the engine still validates) and, online, a **visible countdown to the server's auction deadline** — ⏰ plus bold text in the last 5 s (never colour alone), resetting on each new bid.
- **Rent** is charged automatically. Mortgaged tiles collect nothing. Owners in Thana still collect.
  - **Property:** the ladder on the tile. With a full colour set, none mortgaged, and **no buildings**: **2× base rent**.
  - **Railway:** M25 / M50 / M100 / M200 for 1 / 2 / 3 / 4 owned.
  - **Utility:** 4× dice total (1 owned), 10× (both).
- **Taxes:** Income Tax M200, Luxury Tax M100, paid to the Bank (the Chai Tapri jackpot — when implemented, see §0 — would take them instead).

## 4. Building

Requirements: own the property and it must not be mortgaged. With `requireFullSetForBuilding: true` (default) you must also own the **whole colour set**, none of it mortgaged. With it off (custom rule) a player can build on any single property they own without collecting the rest of the colour. Either way, a mortgaged property anywhere in your colour set blocks building on that set until it is unmortgaged.

- **Houses:** up to 4 per property, then a **Hotel** (the 5th level, which returns the 4 houses to the supply and needs a free hotel).
- **Buildings per turn (`maxBuildsPerTurn`, default 1):** each player may place at most this many houses or hotels during their turn, no matter how much cash they have; `null` removes the cap entirely. The counter resets when the turn passes (an extra roll for doubles is still the same turn) and selling a building does not restore allowance. Selling and mortgaging are still unrestricted.
- **Even building (`evenBuilding: true`, default):** within a colour set, you may only build on a property tied for the fewest buildings, and only sell from one tied for the most. `false` (custom rule) = any owned property, any order, any mix of levels.
- **Supply:** **32 houses, 12 hotels.** When the supply has no houses left, nobody can build a house until houses are sold back to the Bank; the same applies to hotels.
- **Shortage contention** ⚙️ *(pending owner confirmation)*: if 2 or more players want the last remaining house(s) at the same time, the remaining houses are auctioned one at a time among the interested players, starting at `houseCost`.
- **Selling:** any time, at `sellRefundPct` of `houseCost` (default **50%**), including to raise cash for debt. With `evenBuilding` on, buildings must be sold evenly across the set (see above).
  - Hotel → 4 houses refunds **1× houseCost × refund%** (e.g. M25 on a M50 property) and needs 4 houses free in the supply.
  - ⚙️ If the supply has fewer than 4 houses, the hotel can only be sold **entirely**: refund **5× houseCost × refund%** (e.g. M125 on a M50 property), leaving 0 houses.

## 5. Mortgaging

- **A property can be mortgaged only if no property in its colour set has buildings on it** — sell the whole set's buildings first. Mortgaging pays out its `mortgageValue` (50% of price, `MORTGAGE_RATE`).
- Mortgaged tiles collect no rent (railways/utilities still count mortgaged tiles they own toward rent — see §3). A mortgaged tile in a set cancels the 2× full-set rent and blocks **all building** on that set until it's unmortgaged, regardless of `requireFullSetForBuilding`. Buildings already on the set's other properties stay and keep collecting rent.
- **Unmortgage cost** = `mortgageValue + 10%` (`MORTGAGE_INTEREST_RATE`), rounded **up** to the next whole M1 (M75 → M83; M35 → M39). The 10% interest charged when receiving a mortgaged property in a trade/bankruptcy is likewise rounded up (M35 → M4).

## 6. Cards

- Each deck is shuffled at game start (server RNG), with a draw pile and a discard pile; when the draw pile is empty, shuffle the discards back in.
- **Get Out of Thana Free** (one per deck) leaves the deck while held and goes to the **bottom of its deck** when played. If a player goes bankrupt, their cards go to the creditor, or back to the bottom of their decks if the creditor is the Bank.
- **Placeholders:** `{player}`, `{target}` (random *other* non-bankrupt player), `{amount}`, `{houseRepairCost}`, `{hotelRepairCost}`. Never hardcode money in card text.
- **Card actions:**
  - `MOVE_TO`: move forward to the tile. If `collectGo` is true, collect salary when the move wraps past GO or lands on it. Then resolve the tile.
  - `MOVE_TO_NEAREST`: move forward to the nearest railway/utility. Unowned → may buy (else auction). Owned by another player → `DOUBLE_RAILWAY_RENT` pays 2× the owner's normal railway rent, `TEN_TIMES_DICE` rolls and pays 10× the total. Owned by you → nothing. Wrapping past GO collects salary.
  - `MOVE_BACK`: move back N tiles, **never collecting GO**, and **resolve the tile you land on**. From Kismat at tile 7 you land on Income Tax; from tile 36 you land on Chanda and draw again. Chains always terminate: the only card tile `MOVE_BACK` can reach is Chanda (tile 33), and no Chanda card moves a player onto another card tile.
  - `COLLECT_FROM_ALL` / `PAY_TO_ALL`: each other non-bankrupt player pays or is paid. A player who can't pay enters the debt flow (§8) owing the drawer.
  - `REPAIRS`: per house and per hotel on the drawer's properties.
- **Custom cards:** **Not yet implemented.** The data limits (`CUSTOM_CARD_LIMITS`) and engine deck-merge exist, but there is no creator UI, no server wiring, and no host-removal flow yet. When implemented: text is escaped when rendered; the host can remove any card before the game starts; custom cards are shuffled into the matching deck.

## 7. Trading

- **Trades can only be proposed by the player whose turn it is** (`tradingAnytime: false`), so waiting players can't slow the game down. Other players can still open the opponent drawer to inspect portfolios at any time; only the **Propose Trade** button is disabled off-turn. Proposals are also blocked during an auction or while a debt is unresolved.
- A trade can include **cash, unimproved properties, and Get Out of Thana Free cards**. A property can't be traded if *any* property in its colour group has buildings.
- The recipient accepts, declines, or counters. A player has at most one outgoing offer at a time. ⚙️ An offer expires after 60 seconds, when the proposer's turn ends, or when the proposer or recipient goes bankrupt.
- Execution is **atomic**: it fails entirely if either side can't cover the cash.
- **Receiving a mortgaged property:** pay the **10% interest immediately** (rounded up, see §5) and keep it mortgaged, or pay the full unmortgage cost now to clear it.

## 8. Debt & bankruptcy

When a player owes more cash than they have, they enter the **debt flow**: they can sell buildings and mortgage (trades are blocked while a debt is unresolved — see §7), and they can't end their turn until the debt is paid or they declare bankruptcy.

A player is **bankrupt** when their cash plus everything they could liquidate (buildings sold at the refund rate, plus mortgage values of all properties) can't cover the debt.

- **Owed to one player:** all buildings are sold to the Bank at the refund rate and that cash joins their cash. The creditor receives all remaining cash, all properties (still mortgaged) and Thana cards. The creditor pays **only the 10% interest** on each received mortgaged property and keeps it for themselves (still mortgaged; they can unmortgage later at the normal cost). ⚙️ If they're short on cash, the unpaid interest becomes a debt to the Bank, resolved before their turn ends.
- **Owed to the Bank:** properties return **unmortgaged** and are auctioned immediately, buildings return to the supply, and Thana cards go to the bottom of their decks.
- ⚙️ **Owed to several players at once** (`PAY_TO_ALL`, a pile of card payments): if cash + liquidation value covers the full total, the player must raise it and pay everyone. If not, they're bankrupt and their remaining cash is split **equally among the creditors**, with any remainder to the first creditor in turn order. Their properties and cards go to the Bank (auction).
- **Last solvent player wins.** If the last opponent goes bankrupt on the final turn of a round-limited game, this takes priority over the round limit.

### Round limit (Quick mode)

A round is one full pass through the active seats: it starts at 1 and only increments when the seat order wraps. Extra rolls for doubles and Thana turns do not change the round. When the last seat finishes round `roundLimit`, the game ends **immediately**, before the next player's turn and before any start-of-turn debt, interest, event or payment is applied.

Final standings rank active players by **net worth**, then **cash**, then **property count**; players tied on all three share a rank and all rank-1 players win (a tie). Net worth is cash + property equity (unmortgaged: list price; mortgaged: mortgage value) + buildings at `houseCost`. Eliminated players are listed after active players, latest elimination first. The same result is stored on `GAME_OVER` as `winnerId` (first winner, or `null` for a tie), `winnerIds`, `reason` (`LAST_PLAYER` or `ROUND_LIMIT`) and `standings`.

### Chaos events

When `chaosLevel` is not `'off'`, a chaos event is rolled at the moment the round counter increments (inside `advanceTurn`, before the next player's turn starts), on the scheduled rounds in §0. An event never starts on the final round (`round === roundLimit`) or after `GAME_OVER`. Only one timed event is active at a time: a timed event's `roundsRemaining` decrements at each round wrap, expires before any new pick that same wrap, and no new event is picked while one is still active.

Selection is random among **eligible** events, excluding the last 3 events used (`state.chaos.recent`), drawn from a dedicated seeded chaos RNG stream (`state.chaos.rngState`, seeded from the game seed at creation) that never touches the main dice/card RNG. If no event is eligible, the round is skipped. Amounts live in `CHAOS_AMOUNTS` in `boardData.ts`; definitions live in `src/engine/chaos.ts`.

**Hard limits:** no chaos event can end the game, create debt or bankruptcy, or change property ownership. Cash amounts paid *by* players are capped at the cash they hold (they can reach M0, never below). Chaos cash flows go through the Bank like any other payment, so money conservation (`bankFlow`) still holds. Jugaad Fix only clears a property's mortgaged flag (ownership unchanged), and Wrong Platform only exchanges two players' board positions (no landing resolution, no GO salary, Thana status unchanged).

**Rent:** a timed rent modifier applies **after** the normal rent calculation (full-set doubling and buildings included), rounded **up** (`Math.ceil`). The card rent shortcuts (`DOUBLE_RAILWAY_RENT`, `TEN_TIMES_DICE`) are likewise chaos-adjusted after their own rule. The same adjusted rent is used for payments and for every rent number shown in the UI.

**Highlights & guide:** tiles affected by the active (timed) or most recent (instant, ~4 s) event glow on the board — gold outline plus the event's icon in a corner tile badge on 2D, gold overlay rings on 3D; reduced motion shows a static outline. Affected tiles are computed by the pure engine function `getChaosAffectedTiles` from each event's own definition. The in-game guide (About modal "Chaos events" section, and the "?" button on the chaos banner) is generated from the same definitions (`chaosGuideEntries`); tests fail if any event lacks a one-line description or is missing from the tables below by name.

**Timed events** (active for the stated number of rounds, including the round they start in):

| Event | Duration | Effect |
|---|---|---|
| 🌧️ Monsoon | 2 rounds | Coastal cities (Kochi, Panaji (Goa), Mumbai, Chennai, Kolkata) rent ×0.5 |
| 🏏 IPL Season | 2 rounds | Railway rent ×1.5 |
| 🌞 Heatwave | 2 rounds | Utility rent ×2 |
| 🚧 Railway Strike | 1 round | Railway rent 0 |
| 🔦 Power Cut | 1 round | Utility rent 0 |
| 🚀 Startup Boom | 2 rounds | Green + Dark Blue rent ×1.5 |
| 🎉 Festival Rush | 2 rounds | One owned colour group's rent ×2 (group chosen at random) |
| 📉 Recession | 2 rounds | All rent ×0.75 |
| 🏗️ Construction Boom | 2 rounds | Rent on built tiles (buildings > 0) ×1.25 |
| 💸 Bonus Salary | 2 rounds | Passing/landing on GO pays double |
| 🧳 Tourist Boom | 2 rounds | Light Blue + Orange rent ×1.5 |
| 🎬 Bollywood Premiere | 2 rounds | Yellow + Red rent ×1.5 |
| 💥 Double Dhamaka | 1 round | All rent ×2 |
| 🧊 Rent Freeze | 1 round | All rent 0 |
| 🪧 Salary Strike | 2 rounds | Passing/landing on GO pays half (rounded up) |
| 🕊️ Amnesty Week | 2 rounds | Leaving Thana by paying bail costs 0 (including the forced third-turn bail) |

**Instant events** (applied once, at the wrap):

| Event | Effect |
|---|---|
| 🪔 Diwali Bonus | Every active player +M100 |
| 🧾 Tax Season | Every active player pays M10 per owned property, capped at cash on hand |
| 🎟️ Lucky Draw | One random active player +M200 |
| 📩 Tax Refund | Every active player gets 5% of their cash back, minimum M20, maximum M150 |
| 🏛️ Wealth Tax | The player(s) with the highest net worth each pay M100, capped at cash on hand |
| ☕ Chai Break | The player(s) with the lowest cash each get +M150 |
| 🚂 Rail Dividend | +M50 per railway owned (only eligible if someone owns a railway) |
| 🏙️ Real Estate Boom | +M100 per complete colour set owned (only eligible if someone owns a complete set) |
| 🕶️ Pickpocket! | One random active player pays M100, capped at cash on hand |
| 🔓 Thana Break | Every player in Thana is released free (Get Out of Thana Free cards are kept) |
| 🚔 Raid! | The unique richest player by net worth (ties excluded) who is not in Thana is sent to Thana via the normal send-to-Thana path |
| 🏆 Cricket Win Bonus | The active player(s) with the most properties each get +M150 (only eligible if someone owns a property and the active players are not all tied) |
| 🛍️ Shopping Spree | Every active player pays 5% of their cash (rounded up, minimum M10, maximum M100), capped at cash on hand |
| 🫖 Kitty Party | Each active player pays min(M20, cash) into a pot; one random active player receives the whole pot (needs at least 2 active players) |
| 🔧 Jugaad Fix | One random active player who has a mortgaged property gets one random mortgaged property unmortgaged for free; ownership is unchanged (only eligible if someone has a mortgaged property) |
| 🔍 Building Inspection | One random active player who owns buildings pays M20 per house and M100 per hotel, capped at cash on hand (only eligible if someone has buildings) |
| 🚉 Wrong Platform | Two random active players who are not in Thana swap board positions; no landing effects and no GO salary (needs at least 2 such players on different tiles) |

**Eligibility** beyond the table: Festival Rush needs at least one owned colour group; Wealth Tax, Chai Break, Lucky Draw, Pickpocket and Kitty Party need at least 2 active players; Thana Break needs at least one player in Thana; Raid needs a single unique richest active player who is not in Thana; Cricket Win Bonus needs a property leader (someone owns a property and not all active players are tied); Jugaad Fix needs a mortgaged property; Building Inspection needs buildings on the board; Wrong Platform needs at least two active players not in Thana on different tiles. All other events are always eligible.

---

## 8.5 Mutators (optional lobby toggles)

`HouseRules.mutators` is a whitelist of at most 5 ids (default `[]`), chosen in the lobby (locally, or by the online host via the validated `lobby:rules` gate) and applied to the whole game, including rematches. Active mutators show as chips in the HUD; tapping a chip lists them. They compose with Quick round limits, Chaos events and the turn timer.

| Mutator | Effect |
|---|---|
| 🅿️ Chai Tapri Jackpot | Income Tax, Luxury Tax, bank-bound card fines (PAY/REPAIRS) and Thana bail (voluntary or forced) go into a pot instead of vanishing; landing on Chai Tapri collects the whole pot. The pot is shown in the HUD, is **not** part of net worth, and chaos event payments never go into it. |
| 🎁 Random Starting Deals | At game start each player gets 2 random unowned streets for free (no railways/utilities), from two different colour groups, so nobody can start with a complete set. Seeded by the setup RNG. |
| 📈 Rent Rush | All rent ×1.5 for the whole game. Stacks multiplicatively with Chaos events and Hot Property; `Math.ceil` is applied once after all multipliers (payments and deed cards use the same function). |
| 🔥 Hot Property | At the start of each round (round 1 included) one random owned, unmortgaged property has rent ×2 for that round. Shown in a HUD chip and on the property's card; changes every round. |
| 🐢 Underdog Boost | At the start of each round from round 2, the active player(s) with the lowest net worth each receive M50 from the Bank. Ties all get paid; bankrupt players are excluded. |

Round-start order: Underdog Boost payout → Hot Property re-roll → Chaos expiry/start/instant. A Quick-game final-round wrap ends the game before any of these.

---

## 9. Multiplayer

- **Server-authoritative:** the server runs the engine, owns the RNG (dice, shuffles, `{target}` picks) and validates every action. Clients send *intents* and receive *state + events*.
- **Room codes:** 6 letters from `BCDFGHJKLMNPQRSTVWXZ` (⚙️ no vowels, so codes can't spell words). Check for collisions among live rooms; a room with no human present pauses its bot loop after 5 minutes and is deleted after 30 minutes.
- **Reconnect:** ⚙️ a dropped player keeps their seat for 60 seconds, then a Casual bot takes over. They can reclaim the seat by rejoining with the same nickname and room code. If the host drops, host rights pass to the next-joined human.
- **Lobby:** nickname, token (`DESI_TOKENS`, unique per player), theme colour (unique), house rules (host only, including Classic/Quick and the Quick round limit), custom cards (**not yet implemented** — see §6), bots.

### AFK turn timer (`turnTimerSec`, online only)

- **Scope:** online games only, human-controlled seats only (never bot seats). Default `0` = off; the host picks `0/30/60/90/120` in the lobby before the game starts.
- **What's timed:** the pending decision of whoever must act — rolling (incl. Thana bail/card choices, which are part of `AWAIT_ROLL`), buying (`AWAIT_BUY`), ending the turn (`AWAIT_END`), resolving debt (`DEBT` — the debtor), and responding to an open trade offer (the recipient; the proposer waits). **Excluded:** auctions keep their own `auctionTimerSec`; bot turns are timed by the bot loop's 1 s delay instead.
- **Server-owned deadline:** the server tracks a deadline per decision and sends it in every snapshot (`turnDeadline {playerId, phase, atMs}` plus `serverNow`), so clients render a skew-corrected countdown from server time. The deadline resets whenever the acting player, the phase, or the applied-action version changes — any completed action starts a fresh deadline for the next decision.
- **On expiry** the server plays one *safe* Casual-bot action for that player (from `getLegalActions` only): roll, pass on buy (never buys), liquidate debt (sell → mortgage → bankruptcy), end turn, or decline an open trade. It never builds, bids, proposes trades or uses Thana cards/bail on the player's behalf. The resulting feed entries are tagged **Auto-played**. If a manual action races the expiry, the first valid action wins and the stale timer is cancelled.
- **Strikes:** each auto-play adds an AFK strike; any manual action resets the count to 0. At **2 consecutive strikes** the seat converts to Casual bot cover (same mechanism as a disconnect after the 60 s grace) and the room is notified — the player sees a toast and can reclaim the seat instantly with "Take your seat back" (the normal rejoin flow, which also clears strikes); their manual actions are ignored while covered.
- **Pauses:** the timer freezes while the acting player's socket is disconnected (the grace period and bot-cover flow own the seat then), while the room is idle-paused, and in a room with no humans connected. Local (hot-seat) games have no turn timer.

## 10. Bots

Bots are plain functions: `chooseAction(state, playerId, legalActions, rng) → action`. They only pick from `getLegalActions(...)`, so they can't break the rules.

| Level | Buying | Building | Trading | Auctions |
|---|---|---|---|---|
| **Casual** | Buys ~60% of the time if affordable | Builds only when flush | **Does not propose trades yet** (incoming offers only: accepts clearly good ones) | Bids up to ~80% of price |
| **Balanced** | Buys if M200+ stays in hand | Builds when a set completes, keeps a cash buffer | **Does not propose trades yet** (incoming offers only: accepts fair ones) | Bids up to value, adjusted for set progress |
| **Shark** | Prioritises completing sets and blocking opponents' sets | Builds hard, uses non-even building | **Does not propose trades yet** (incoming offers only: evaluates by set-completion gain) | Bids aggressively for set-completing tiles |

**Bot trade proposals are not yet implemented:** all bot levels only evaluate incoming offers (accept/decline by value, never counter). The "proposes trades" behaviour in this table is the intended design once proposals land.

All bots sell buildings back at the configured refund rate when raising cash, and (once proposals exist) will only propose trades on their own turn. Bot actions get a short artificial delay so humans can follow.

## 11. UI/UX requirements

- **Desktop 3-column layout (stacks on mobile):** left = My HUD (cash, net worth, token, Thana cards, owned properties grouped by colour with Build / Sell / Mortgage actions); centre = 11×11 board, dice, activity feed, Title Deed preview, Owner Overlay/Heatmap toggle; right = opponent strip. With a round limit set, the HUD shows **Round N of M** and the centre shows a **Final round!** banner during the last round. Game over shows the reason, any tie, and the final standings.
- **Home Turf:** golden badge and highlight on Kolkata and Howrah Railway Station (`isHomeTurf`).
- **Ownership display:** owner-coloured border + corner token badge, striped overlay if mortgaged. Heatmap mode tints the tile background with the owner's colour.
- **Accessibility:** never rely on colour alone. The token badge or a letter must always show ownership, and heatmap mode adds a pattern per player. Mobile gets a pan/zoom board plus a list view.
- **Opponent drawer:** click an opponent → all their properties, buildings, mortgages, and **Propose Trade** (enabled only on your own turn; the drawer itself opens any time) → side-by-side Trade Builder modal (properties, Thana cards, cash sliders) without leaving the board.
- **Deed preview** shows rent ladder, `houseCost`, "Hotel = houseCost + 4 houses", mortgage value and unmortgage cost, derived from the data (never typed by hand).
- **Sound:** `src/utils/soundEffects.ts` synthesises cues with the Web Audio API. Unlock the AudioContext on the first user click, persist mute in `localStorage`, and rate-limit the floating reaction buttons (about 1 per second per player).
- **Turn-timer countdown (online):** shown for the timed player in their player row, above the action buttons, and inside the debt/mobile decision sheets. The last 10 s are urgent — colour **plus** ⏰ icon and bold "Hurry" text (never colour alone), no pulsing under reduced-motion, and one tick sound at 5 s that respects the persisted mute.
- **Landscape phones:** no orientation lock. Short landscape viewports (≤500px tall, ≤1023px wide) reflow to two columns — a height-driven square board on the left; players, the turn ActionBar (pinned sticky at the top of the column), activity feed and My Properties stacked in a compact right column; decision bottom sheets dock as right side sheets so the board stays visible. Left/right safe-area insets are respected, and the header sheds the owner-colours / group-labels / sound toggles in landscape (sound remains in Settings). Verified headless at 844×390, 667×375 and 932×430: whole board visible, ActionBar reachable without scrolling the page, no horizontal scroll.