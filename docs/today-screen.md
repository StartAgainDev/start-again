# TODAY screen (TODAY_V1)

One screen for the whole daily visit, reached with `[T] TODAY` on the hub once the idle run is live.

The visit is three steps:

1. **Collect** — every waiting dividend, plus the daily wire (paid in USD).
2. **Repair** — buy and install a fuse in the system closest to failing. Life support first (least time left), then DEFENSE, POWER, COMMS. A held fuse is used before buying. If the wallet is short, the shortfall is drawn out of that market's position and the rest is put straight back.
3. **Invest** — all spare wallet money goes into its own market.

Keys: `[A]` do all three, `[C]` collect, `[R]` repair one fuse, `[I]` invest spare, `[B]` back.

Rules it keeps:

- It only calls existing economy actions (`collectAll`, `claimWire`, `buyFuse`, `installFuse`, `reinvest`, `payout`). It adds no money and changes no number.
- Hidden while the bunker is frozen under the Single Player door.
- Amounts under 1% of a base fuse are treated as dust and not shown.

The older routes (BANK > MARKETS, the vaults, the fuse panel) still work.
