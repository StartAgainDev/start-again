# Orders and readiness

`ORDERS_V1` · 3 December 2026 · bunker idle loop only

> There is always one named next goal, with its reward. Completing goals raises READINESS, and READINESS hands chores over to the bunker.

This applies three lessons from AdVenture Communist to the bunker idle loop:

- Lesson 2: always one current goal with a stated reward.
- Lesson 5: levels are earned by completing goals.
- Lesson 6: chores are handed over as rewards.

Everything stays inside the bunker. Nothing here reads or writes nation-game state (`docs/bunker-loss-condition.md`).

## The rules

- **One order at a time.** The player always has exactly one current order, in plain words, with its reward.
- **The opening is scripted.** Eight orders teach the daily loop in the order the player meets it. After them, five daily orders rotate forever, so the player never runs out of things to do.
- **Rewards are automatic.** A reward is granted the moment the order completes, with one line: `ORDER COMPLETE: <order> Reward: <reward>.` That line shows on the next screen: fuse panel, market screens, hub, welcome-back report or the `[O]` screen.
- **No money without real time.** Scripted orders pay once. A daily order can complete at most once per bunker day. A bunker day is wall-clock time billed through `ECON.accrue`, so frozen Single Player time never counts. A daily order also counts only actions taken after it opens.
- **Fuse rewards respect the 48-fuse ledger.** The fuse comes from the salvage bin first (`destroyed`), then from vendor stock. If neither has one, the player gets 100 USD instead.
- **Never punish.** There are no streaks and no expiring orders, and missing days costs nothing. A waiting order simply waits.

## Scripted opening

| # | Order | Reward | Completes when |
|---|---|---|---|
| 1 | Get AIR back to 4/4. | 1 fuse | AIR is 4/4 |
| 2 | Invest money in any market ([2] BANK > [M], then [R]). | 10 USD | any INVEST |
| 3 | Claim the daily vault wire ([2] BANK > [V]). | 2 GEARS | a wire is claimed |
| 4 | Buy one fuse at NEW MARKETS. | 10 USD | a fuse is bought |
| 5 | Install a held fuse into a system. | 2 GEARS | a held fuse is installed |
| 6 | Come back tomorrow and collect a dividend. | 10 USD | a dividend is collected on a later bunker day |
| 7 | Get DEFENSE to 4/4. | 10 USD | DEFENSE is 4/4 |
| 8 | Reach day 3 in the bunker. | 10 USD | DAY 3 IN THE BUNKER |

The eight scripted orders pay 1 fuse, 50 USD and 4 GEARS in total, once per run. The rewards are kept deliberately small. The daily economy sits near a tipping point: a daily player who gets a few extra fuses early grows wealth faster than prices rise and never dies (see Balance).

## Daily orders

These repeat in this order, forever:

| Order | Reward |
|---|---|
| Collect a dividend today. | 25 USD |
| Have every system at 3/4 or better. | 5 GEARS |
| Reach day N in the bunker. | 2.5 BTC |
| Invest money in any market today. | 25 XRP |
| Claim the daily vault wire today. | 25 USD |

Each daily reward is a quarter of a base fuse. The first daily order opens on the bunker day after the scripted opening ends. While an order is not open yet, it shows `(opens on day N)`.

## Readiness and unlocks

READINESS starts at 1 and rises by 1 for every 3 orders completed. The wording is "readiness", not "clearance", because the fiction already gives the player top clearance.

| READINESS | Unlock | What it does |
|---|---|---|
| 2 | AUTO-COLLECT | Waiting dividends are banked when a session is restored. This is still capped at one day, and the player still has to come back. |
| 3 | AUTO-WIRE | The daily wire is claimed on return when it is ready, in the last currency the player used (USD by default). |
| 4 | AUTO-INSTALL | Held fuses are seated into the weakest system on return. Ties go to AIR, then WATER, THERMAL, DEFENSE, POWER and COMMS. |

The automations run only in `restoreBunkerRun`, after the absence has been applied, and only if the player survived it.

## Where it shows

The order surfaces appear only during a live idle run (`openingApplied && !bunkerFrozen`), so they are hidden under the Single Player freeze.

- **Hub.** Two lines directly under the header (one call, `ordersHubInto(out, 4)`):
  - `ORDER: Get AIR back to 4/4. Reward: 1 fuse.`
  - `READINESS 2 · 1/3 to next   NEXT UNLOCK at READINESS 3: AUTO-WIRE`
- **Hub menu.** `  [O] ORDERS — standing orders & readiness` appears before `[S] SOUND`, and the prompt is `SELECT [1-6 / O / S] >`.
- **Welcome-back report.** After the NEXT line come the automation lines (`AUTO-COLLECT: +36 USD`, `AUTO-WIRE: +100 USD`, `AUTO-INSTALL: 1 fuse seated (AIR 4/4)`), then any celebration lines, then the `ORDER:` line.
- **`[O] ORDERS` screen.** Shows the current order, the readiness level and orders completed, each automation as ON or locked, the next unlock, and "Orders never expire. Missed days cost nothing."
- **Celebrations.** The fuse panel, the market list and the market detail screen each print waiting celebration lines (one call each).

## API

| Call | Returns or does |
|---|---|
| `ORDERS.current()` | `{id, text, reward, daily, opensOnDay, number}` |
| `ORDERS.readiness()` | the READINESS level |
| `ORDERS.hubLines()` | the hub lines |
| `ORDERS.check()` | call after any action; `saveBunkerState` already calls it; returns the ids completed |
| `ORDERS.autos()` | `{collect, wire, install}` |
| Also | `orderLine()`, `readinessLine()`, `nextUnlock()`, `takeFlash()`, `reportLines()`, `onRestore()` |

Orders count actions from `ECON.log`, so no economy function changed.

## Persistence

ORDERS is saved under `SA_ORDERS_STATE_V1` on the ECON save lifecycle:

- It is written inside `saveBunkerState`, right after `ORDERS.check()`, so a reward and the wallet are saved together.
- It is removed in `clearBunkerSave`.
- It is restored in `restoreBunkerRun`.
- It is reset when a new run opens.

Saves from before ORDERS existed migrate cleanly. Scripted orders the run has already done are skipped in sequence:

- AIR is 4/4.
- Any position is above zero.
- A wire has been claimed.
- A fuse has been bought (this covers both buy and install).
- At least one bunker day has passed.
- DEFENSE is 4/4.
- The run has reached day 3.

Skipped orders count toward READINESS but pay nothing. An unknown save version starts at order 1.

## Balance

The simulation used the real code with a daily player. The setup was the real opening, a rescue that brings AIR to 4/4, and a reload every 24h. The policy on each visit:

- Collect everything and claim the USD wire.
- Pay positions out.
- Repair, buying in the currency with the most buying power.
- Reinvest everything left.

| Daily player, 20 seeds | Death (min / median / max) | First day short of money (median) |
|---|---|---|
| Without orders | days 44 / 46 / 48 | day 40 |
| With orders (shipped rewards) | days 72 / 73 / 77 | day 69 |

The every-24h player completes about 74 orders in 73 days and reaches READINESS 4 (AUTO-INSTALL) after about a week. The dividend rate, fuse prices, life support, sabotage and HOME are unchanged.

Other reward sets tried (10 seeds, median death):

| Reward set | Median death |
|---|---|
| Fuses on orders 1, 6 and 8, plus 50 USD / 10 GEARS on the others | alive at the 80-day cap |
| 1 fuse (order 1), plus 25 USD / 5 GEARS | 80 (cap) |
| No fuse rewards, 25 to 50 USD | 58 |
| No fuse rewards, 10 USD / 2 GEARS | 51 |
| Shipped: 1 fuse (order 1), plus 10 USD / 2 GEARS | 73 |

A fuse reward is worth far more than its price, because a fuse that is not bought does not raise the shared +8% price curve. To make orders a smaller boost, replace the order 1 fuse with 10 USD (median death about day 51).
