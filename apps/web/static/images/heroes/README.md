# Home hero art

Custom hero renders supplied by the user (AI-generated, Dec 2026) — original
creations provided for this project, so no third-party credit or license
attribution applies. They are wired as `discovery.heroArtwork` in
`apps/web/src/lib/modes/catalog.ts` and shown as the large right-side art on
the Home hero:

- `rewrite.png` — green 90s warm-up jacket, ball on hip
- `classic.png` — blue retro jersey, jump-shot follow-through
- `sandbox.png` — gray practice gear with headband, low crossover
- `havoc.png` — dunk takeoff, orange/violet rim light
- `cap-rush.png` — veteran in navy jacket holding the ball
- `full-court.png` — point guard directing, ball in other hand

All six are 864×1152 (3:4) on solid black, lossless-optimized PNGs
(322–442KB each). The black backgrounds blend into the Home stage's dark
gradient, with CSS fade masks on the left/bottom edges.

**Fallback:** if a file here is removed or fails to load, the Home hero
gracefully falls back to the real CC-licensed photo in `../modes/`
(`discovery.artwork`; credits in `../README.md`). The fallback path is kept
intentionally — do not remove the `modes/` photos.
