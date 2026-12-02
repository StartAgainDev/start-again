# Idle daily loop: economy core

`IDLE_DAILY_V1` · 3 December 2026 · economy core only (the screens are a separate change)

> Markets pay a dividend once per real day. Collect it, buy a fuse, keep the bunker alive.

The bunker had no reward for coming back. Markets had no time dimension: REINVEST added an instant 15% and PAYOUT returned everything, which made an infinite money loop. The 24 vendor fuses never came back, and BTC, ETH and GEARS wallets could never afford a fuse. This change gives the player a daily reason to return and a daily reward, all inside the bunker. The tier separation in `docs/bunker-loss-condition.md` is unchanged: nothing reads or writes nation, district or World Ring state.

## Rules

| Rule | Behaviour |
|---|---|
| No instant profit | REINVEST adds exactly the amount to the position. PAYOUT returns the principal plus any pending dividend. REINVEST then PAYOUT is zero-sum at any speed. |
| Daily dividend | Each market accrues `position × ECON_DAILY_RATE` per 24h of wall-clock time into its own pending bucket. The bucket holds at most one day's worth; after that accrual stops, and nothing is lost. COLLECT moves pending into the wallet. |
| Salvage | Vendors refurbish one blown fuse a day: one fuse moves from the salvage bin back to stock per 24h of wall-clock time. This happens only while a blown fuse is waiting and stock is below `ECON_TOTAL_SUPPLY`. |
| Daily wire | Once per rolling 20h (real time), a National Vault reroute also wires a fixed stipend into the markets wallet. A BTC reroute wires BTC, any fiat reroute wires USD, and a GEARS reroute wires GEARS. |
| Per-currency price | Each currency has its own base fuse price. All vendors share the +8% per purchase growth. |
| Days survived | Whole days of wall-clock time billed to the bunker since the opening. Frozen time under Single Player does not count, because it is never billed. |

### One clock

`ECON.accrue(dt)` is called only from `_advanceOne`, with the same wall-clock `fullDt` that drives baseline decay. The live tick and the offline catch-up go through `advanceBy` into `_advanceOne`, so they cannot drift apart. A frozen bunker never reaches `_advanceOne`, so it earns nothing. The exception is the daily wire, which runs on real time (`Date.now()`), because it is a bank window rather than a bunker system.

`resumeRun` now always arms the live tick. Before, it armed the tick only when something was degraded, so a fully repaired bunker earned nothing during a live session after a reload.

## Fuse accounting (ledger v2)

The ledger now books the whole bunker, not only fuses bought through the economy.

- `totalSupply = ECON_TOTAL_SUPPLY (24 vendor) + 24 grid fuses = 48`
- `installed`: fuses lit on the grid right now. This always equals the sum of `FUSE[*].lit`; `syncGrid()` re-derives it.
- `destroyed`: the salvage bin. It holds blown fuses (opening assault, sabotage, baseline decay) and fuses consumed by HOME sleep.
- Invariant: `availableStock + heldByPlayer + installed + destroyed === totalSupply`, with `0 ≤ availableStock ≤ ECON_TOTAL_SUPPLY`.

The grid itself is the source of truth, because the opening assault decrements fuses directly without calling `onFuseBlown`. `syncGrid()` runs on every blow, every accrue, every install and every save:

- When the grid drops, the difference moves from installed to destroyed.
- When the grid rises without `installFuse` (debug or test edits), the difference is drawn from destroyed, then from stock. Only if both are empty does `totalSupply` grow, so the books always balance.
- A MOVE between systems changes nothing.

Salvage only ever moves a fuse from destroyed to stock, so no fuse can appear that was not previously blown. If stock is already full, the surplus stays in the bin.

An old save (ledger v1, vendor-only `totalSupply: 24`) migrates on load:

- Stock, held fuses and `purchaseCount` are kept.
- `installed` is set to the saved grid.
- The rest of the 48 is booked as destroyed, so it becomes salvageable.
- New fields (`pending`, `daily.restockAccum`, `daily.wireTs`, `daily.survivedSecs`) default to 0.

The save stays at `v: 1` under `SA_ECON_STATE_V1`.

## Constants (knobs, TBD balance)

| Constant | Value |
|---|---|
| `ECON_REINVEST_BONUS` | 0 (was 0.15) |
| `ECON_DAILY_RATE` | 0.12 per day |
| `ECON_FUSE_BASE` | USD 100, XRP 100, BTC 10, ETH 1, GEARS 20 (five base fuses of each starter grant) |
| `ECON_FUSE_PRICE_GROWTH` | 0.08 per purchase, shared across vendors (unchanged) |
| `ECON_RESTOCK_SECS` | 24h |
| `ECON_WIRE_COOLDOWN_S` | 20h |
| `ECON_WIRE_STIPEND` | BTC 10, USD 100, GEARS 20 (one base fuse each) |
| `ECON_DIVIDEND_SHOW` | 1% of a currency's base fuse price (the `hasDividend()` threshold) |

## Simulation

The simulation used the VM harness on the real `advanceBy` / `restoreBunkerRun` code. The setup:

- The real opening assault, then a rescue at 90s that moves four COMMS fuses into AIR (AIR back to 4/4).
- Each visit is a reload after the absence.
- Policy on each visit: collect all, claim the USD wire, pay positions out, repair in the order AIR, DEFENSE, POWER, WATER, THERMAL, COMMS (buying in the currency with the most buying power), then reinvest everything left.
- Five random seeds.

| Daily rate | Daily player: first day short of money | Daily player: death | Every-third-day player |
|---|---|---|---|
| 0.05 | day 16 | days 19–23 | — |
| 0.10 | day 25 | days 28–38 | dies days 6–21 |
| **0.12** | **day 40** | **days 44–46** | **dies days 6–21** |
| 0.15+ | never (60-day cap) | alive at 60 | — |
| 0.12, never reinvests | day 12 | day 18 | — |
| unlimited money | — | — | dies days 6–24 |

The daily player at 0.12 (seed 1) gets gradually harder:

| Day | Fuse price (USD) | Wealth in fuses at that day's price |
|---|---|---|
| 1 | 159 | 13.9 |
| 3 | 185 | 14.2 |
| 7 | 252 | 14.4 |
| 14 | 432 | 13.7 |
| 21 | 740 | 11.8 |
| 28 | 1,268 | 8.8 |
| 35 | 2,172 | 4.5 |
| 40 | 2,956 | 1.7 (first day short) |

Stock holds at 19, because salvage replaces the one fuse bought each day.

REINVEST versus BUY is a real choice. At 0.12 a fuse is repaid by about 8 days of dividend on the money it cost, and a player who never reinvests runs out about 4 weeks earlier.

The every-third-day player is killed by the life-support clocks, not by the economy: the same seeds die on the same days with unlimited money. Two baseline-decay hits on AIR inside one three-day absence are fatal, because a repaired AIR keeps its drained reserve (the 24h gradual-refill rule). This is a life-support tuning follow-up.

## Tests

`tests/idle_daily_v1.cjs` (17 checks):

- The API surface.
- REINVEST/PAYOUT zero-sum, plus a 2,000-step fuzz that creates no wealth.
- Accrual and the one-day cap.
- Accrual through `advanceBy`.
- Offline accrual equals live accrual.
- A frozen bunker accrues nothing.
- COLLECT and collect-all.
- PAYOUT includes pending.
- Ledger v2 through the real opening assault.
- Salvage: one per day, nothing from nothing, the stock cap.
- Install keeps the ledger coherent.
- The wire window.
- Per-currency prices.
- Days survived.
- Every new field round-trips through save and restore.
- Old v1 save migration.

`tests/local_economy_v1.cjs` now asserts that REINVEST adds exactly the amount, and its install test uses the ledger v2 meaning of `installed`.
