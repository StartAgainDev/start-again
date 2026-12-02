# Terminal Tap Controls (`TAP_CONTROLS_V1`)

## What Is Tappable
- **Inline menu options**: Any printed `[KEY] label` token on the active screen (including multi-option lines such as `[M] MOVE A FUSE   [I] INSTALL   [C] AIM SENSORS   [B] BACK`) renders as a `<button>` that submits `KEY` directly.
- **Choice bar (`#saTermBar`)**: Appears directly above the prompt with buttons parsed from the active prompt text (labeled from the current screen where available, e.g. `M · MOVE A FUSE`, `K · RECALL KEY`, `B · BACK`).
- **Holds**: `— PRESS ENTER TO CONTINUE —` shows a full-width `CONTINUE` button and also continues on click anywhere on desktop (matching existing touch behavior).
- **Amount prompts**: `marketReinvest` (wallet balance) and `vaultAmt` (allowed vault ceiling) show `25%`, `50%`, `ALL`, and `B · BACK` chips; typing a custom number still works.
- **Operator name**: Shows an `ANONYMOUS` button (submits empty string) while keeping typing available.
- **Overlays & chrome**: `DISCONNECT` (two-tap confirm), `SITE FILE` plates (tap to dismiss), and the `YOU DIED` acknowledgement button (`#saTermDeathAck`) are all real buttons with 44px minimum touch height on mobile.

## How the Generic Mechanism Works
1. `parsePromptSpec(promptText)` parses bracketed specs (`[1-6 / S]`, `[P1-P3 / 1-5 / B]`, `[Y/N / 1-3]`, `[B=back]`, `[K] = recall key`) and parenthesized helpers (`(X=cancel)`) into ordered `{ key, label }` entries.
2. `parseLineOptions(lineText)` scans printed lines for `[KEY] label` tokens while ignoring non-options (`[OK]`, `[[START AGAIN]]`, `[● WATCHING]`, `[1-4]`).
3. `tapScreenEpoch` and `tapPromptEpoch` scope live inline buttons to the active prompt; `hideInput()` retires all prior buttons (`disabled = true`) so old menu lines never fire on later screens. Sub-prompts on the same screen (e.g. `MOVE FROM [1-6]`) fall back to the most recent matching epoch in the same screen.
4. `submitChoice(val)` dispatches through the shared `dispatchInputValue(v)` path without focusing `#saTermInput`, and `askInput()` skips auto-focus on coarse touch pointers so tapping choices never pops the phone keyboard.
5. Any new terminal screen that follows the `[X] label` + prompt convention works automatically without per-screen wiring.

## Known Gaps
- **Typed secrets stay typed**: `PASSWORD ([B] = back) >` (`START AGAIN`) and `BUNKER PASSWORD ([K] = recall key / [B] = back) >` (rotating bunker key) require typing the secret, though `[K]` and `[B]` are tappable buttons.
- **Optional secret prompts without a back key**: `vaultSeedPw` (`PASSWORD >`) and `vaultAuthCode` (`OVERRIDE CODE >`, for 10–15% vault reroutes) require typing and do not list a `[B]` helper key in their prompt.
- **Live browser verification**: Verified in Node via `npm test` (including `tests/tap_controls_v1.cjs`), not yet driven in a live browser at desktop/390px viewports.


## Changes after browser testing (v8.96)

- A choice is never shown twice. The menu line itself is the tap target; the bar by the prompt only carries keys that have no line on screen (for example `X · CANCEL`, `B · BACK` on a password prompt, `Y`/`N`, the amount chips, CONTINUE).
- On touch screens each option line becomes a full-width row at least 44px tall. On desktop the line keeps its exact layout and highlights on hover.
- Inline options are `span role="button"` elements, so turning a line into a tap target does not move it.
- Menus taller than the screen open at their first option, not their last.
- The two typed secrets can be tapped where they are printed: the red `[START AGAIN]` in the memorandum, and the bunker key after `[K]` recall. Typing still works.
