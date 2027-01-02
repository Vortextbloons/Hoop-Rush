# Shared UI primitives (Universe edition)

The New edition **owns its primitives here** rather than importing the legacy
app's components across apps. The legacy files under `apps/web` resolve their
own `#lib/*` imports and pull in legacy-only styles (broadcast/havoc skins,
bits-ui dialogs), so a cross-app Vite/TS alias would drag the legacy shell
into a deliberately independent app. Instead this directory carries a small,
strong set re-cut for the New edition, with the same prop contracts where
they make sense (`Button`, `ActionLink`, `Badge`, `Panel`, `ModeCard`, ...)
so future feature work can move between editions by eye.

Visual language: the primitives are styled by the tokens in `src/app.css`
(`--color-*`, `--ui-*`) — ink-navy surfaces, burnt-orange primary, bone ink,
sharp small-radius panels. Mode skins override tokens on a wrapper
(`--mode-accent` via `data-mode-accent` / the `accent` prop on `ModeCard`);
do not add mode-name branches inside primitives.

| Component          | Renders                          | Notes                                                                 |
| ------------------ | -------------------------------- | --------------------------------------------------------------------- |
| `Button.svelte`    | `<button>`                       | `tone`, `size`, `variant="action\|chip\|surface"`, `loading` disables + `aria-busy`. |
| `ActionLink.svelte`| `<a>`                            | Navigation counterpart of `Button`. No disabled state — render other content instead. |
| `IconButton.svelte`| icon-only `<button>`             | `label` becomes the accessible name. |
| `Badge.svelte`     | `<span>`                         | Tones: `neutral`, `primary`, `accent`, `positive`, `negative`. |
| `Panel.svelte`     | `div`/`section`/`article`/`li`   | Surface only; `padding="none\|sm\|md\|lg"`. |
| `PageShell.svelte` | width wrapper                    | `width="sm\|md\|lg\|xl\|full"`, `padding`. |
| `SectionHeading.svelte` | heading + description + actions | `level` 1–4, condensed display type. |
| `ModeCard.svelte`  | mode entry card (`<a>`/`<div>`)  | Artwork, highlights, CTA, per-mode `accent`. |
| `Alert.svelte`     | inline notice                    | Tones `info\|success\|warning\|danger`; icon + `role` follow tone. |
| `EmptyState.svelte`| empty/loading/error block        | `kind="loading\|error"` adds status/alert semantics; `error` focuses itself and supports `retry`. |
| `LoadingState.svelte` | loading block                 | `variant="text\|skeleton"`, `role="status"`. |
| `SegmentedControl.svelte` | group of pressed buttons  | Arrow/Home/End keyboard support; scrolls horizontally, never truncates. |
| `StatTile.svelte`  | `<dt>`/`<dd>` pair               | `label`, `value`, `note`, `tone`, `surface="tile"`. |
| `DialogShell.svelte` | native `<dialog>`              | `open` bindable, `title`/`header`, `footer` snippet, backdrop + Esc close, native focus handling. |

`types.ts` exports `ButtonTone`, `ButtonSize`, `BadgeTone`, `AlertTone`.

League-mode compositions that need basketball-specific presentation live in
`../league/`; mode-specific work stays in each mode's own folder when later
tasks add it — primitives here must never import engine, persistence, or
legacy feature code.
