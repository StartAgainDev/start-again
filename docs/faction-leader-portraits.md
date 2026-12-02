# Faction Leader portraits (v8.92)

Each of the 12 Faction Leaders has its own painted portrait: `leaders/leader_<faction>_<slot>.webp`
(480x640, about 45 KB each). `primary` is the Phase-2 leader, `secondary` is the Wasteland / Phase-1 leader.
Shown in the Faction Leader picker, the Leadership panel (active leader and reserve).
Nations and Domestic themes reuse the same faces (aliased by `applyFactionTheme`).
If a file is missing, the existing crest-with-initials fallback shows instead.

Art direction (from the leadership-card notes): painted portrait, modern dress, faction flag as the hero,
no lettering anywhere in the art, faction accent colour dominant, calm three-quarter gaze.

| Faction | Flag and palette | Primary (Phase 2) | Secondary (Wasteland) |
| --- | --- | --- | --- |
| The Old Republic | Rising sun, faded gold on ink blue; the government that survived underground | President (woman, 50s, restored capitol dome behind her) | Senator (man, 60s, archive desk and ledger) |
| NCC | Black eagle and white star on blood red; the freight lifeline | General (woman, 50s, arms crossed, convoy and sandbags) | Colonel (man, 40s, radio handset and road atlas at a checkpoint) |
| Ironworks Union | Crossed hammer and wrench on burnt orange; the furnaces that stayed lit | Chairman (man, 50s, hand on an anvil, forge glow) | Foreman (woman, 40s, goggles, hard hat and shift clipboard) |
| Commonwealth | Torch and laurel on steel blue; the checkpoint that refused | Prime Minister (man, 50s, open-handed address, civic hall) | Speaker (woman, 50s, gavel at a crowded lectern) |
| UFA | Six interlocked gold rings on deep green and bronze; the water-wars truce | Secretary-General (man, 60s, treaty table, reservoir) | Envoy (woman, 30s, folder and earpiece at a negotiating-room door) |
| The Bloom | Sprout cracking stone on moss green; the remediation works | Steward (woman, 40s, kneeling, hand on a sprout in cracked concrete) | Warden (man, 30s, vine-wrapped staff at an overgrown fence) |

Primary / Secondary gender split follows the leadership-card notes: Primary is a woman for Old Republic, NCC and
Bloom, and a man for Ironworks, Commonwealth and UFA.
All faces are fictional.

## Pathway Leader portraits (v8.93)

All 24 Pathway Leaders now have their own portrait: `leaders/<mil|sci>_<faction>_<primary|reserve>.webp`
(480x640). 6 factions x Military / Science x primary / reserve.

| Path | Primary (starts face-up) | Reserve |
| --- | --- | --- |
| Military | Wasteland Commander (field kit) | Supreme Commander (high command, map table) |
| Science | Science Officer (lab) | Field Scientist (field kit and sample case) |

Where they show: the Pathway picker (primary face), the Officer / Commander picker (one face per card), the
Leadership panel (active leader, reserve card, and dead-leader pile thumbnails). Helper:
`pathwayLeaderPortrait(faction, path, slot)`. Generalist keeps its scales crest on purpose (no leader to portray).
`leaders/relic_book.webp` is the Start Again Book art in the hand. The old `faction_*.png` fallbacks now point at
the faction primary leader webp, so no portrait slot references a missing file.

Slot audit (Playwright, all 3 themes x 6 factions x 2 paths x primary/reserve, 2,433 image checks, run twice):
36 distinct portrait files used, 36 exist on disk, zero failed loads, zero broken images.
