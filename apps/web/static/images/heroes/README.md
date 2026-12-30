# Home hero art drop-in slot

Drop generated/custom hero renders here:

- `rewrite.png`
- `classic.png`
- `sandbox.png`
- `havoc.png`
- `cap-rush.png`
- `full-court.png`

These filenames are already wired as `discovery.heroArtwork` in
`apps/web/src/lib/modes/catalog.ts` and are used as the large right-side art
on the Home hero. **Until a file exists, Home gracefully falls back to the
real CC-licensed photo in `../modes/`** (see the credits list in
`../README.md`), so no placeholder is required.

Recommended render shape: portrait or square-ish athlete/scene cutout with a
dark/transparent-feeling background edge, so the CSS left/bottom fade masks
blend it into the black stage. Avoid embedded text, logos, and watermarks.
