# Juice v1 (v8.90): sound, motion and feedback

Presentation-only layer for the board. It watches the game and reacts; it never writes game state,
so rules, AI, saves and the bunker layer are unchanged.

## What the player gets

| Moment | Sound | Visual |
| --- | --- | --- |
| Roll | Dice rattle, then a bright rising note for EVEN or a low note for ODD (parity decides combat) | Die tumbles |
| Token moves | One "tok" per square, climbing a pentatonic scale | Token hops square by square with a trail; landing thump, ring and tile flash |
| Gear gained / spent | Coin run (scales with amount) / downward blips | Floating `+3 gear` / `-2 gear` at the token |
| Heart gained / lost | Warm chime / low hit | Pink float, or red float, flash and shake |
| VP gained | Rising arpeggio (bigger for 2+) | Gold `+1 VP` float, ring and sparks |
| Claim placed / lost | Stamp and ring / crumble | Ring, sparks, tile flash, `CLAIMED` |
| Siege Camp built | Three hammer clanks | Orange ring and flash |
| Territory captured | Timpani, brass swell, arpeggio | Screen flash, shake, confetti, banner |
| Phase II reached | Rising sweep and sub boom | Double shockwave and banner |
| Collapse crossed, Trap, Danger | Rumble, snap, dissonant sting | Shake on rumble and trap |
| Win | Fanfare | Confetti and flash |
| Turn change | Soft two-note chime | Ripple on the active token |
| Cards, Tech, Council, Milestone | Swish, blips, gavel, sparkle | none |

## Rules of the mix

- Every sound is synthesized with Web Audio (no files, works offline) and pitch-jittered so repeats do not grate.
- AI turns play at half volume and never shake the board.
- Sounds for an action wait until the token finishes hopping, so audio matches what the player sees.
- A compressor, per-sound throttles and a voice cap keep busy turns from turning into noise.
- `prefers-reduced-motion` turns off hops, shake, flash and confetti; sound stays.

## Controls

A small bar at the bottom right: sound on/off, volume slider, effects on/off. Settings persist
(`saJuice_v1`). Console helpers: `saJuice.demo()` plays every sound in turn, `saJuice.names()` lists them.

## How it hooks in (no engine edits)

- Wraps `window.drawBoard` to paint effects on top (same pattern as the Coach square flash).
- Wraps `window.drawTokens` to swap `p.pos` for the hop position, restored in a `finally`.
- Wraps `window.log` to map log tags to sounds.
- Polls player fields (gear, heart, vp, claims, camps, territories, phase, cards) every 110 ms and turns changes into events.
- Observes the `#die` element for roll results.
