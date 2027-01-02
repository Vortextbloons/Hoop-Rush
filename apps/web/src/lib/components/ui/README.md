# Shared UI primitives

Reusable building blocks live in `src/lib/components/ui/`. Shared basketball
presentation that is not a general primitive lives in
`src/lib/components/basketball/`. Mode components compose these instead of
repeating button, panel, badge, and segmented-control markup.

## Components

| Component                 | Renders                              | Notes                                                                                                                                                                                                                                            |
| ------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Button.svelte`           | native `<button>`                    | Defaults to `type="button"`. `loading` disables the control and sets `aria-busy`. Accepts native button attributes and events.                                                                                                                   |
| `ActionLink.svelte`       | native `<a>`                         | Use for navigation. There is deliberately no disabled state; render different content instead of a dead link.                                                                                                                                    |
| `IconButton.svelte`       | native `<button>`                    | Requires `label`, which becomes the accessible name. Use for icon-only actions.                                                                                                                                                                  |
| `Panel.svelte`            | `div`, `section`, `article`, or `li` | Surface only. Choose padding with `padding="none \| sm \| md \| lg"`.                                                                                                                                                                            |
| `Card.svelte`             | `div`, `section`, `article`, or `li` | Equal-height flex column surface (`header`/`footer` snippets, `padding="none \| sm \| md \| lg"`, default `md`). Footer is pinned to the bottom (`data-has-footer="true"` + `margin-top: auto`). Use inside `CardGrid`.                                 |
| `CardGrid.svelte`         | CSS grid of cards                    | `columns` (1–4 desktop), `mobile` (1–2), `gap="sm \| md \| lg"`. Equal-height rows (`grid-auto-rows: 1fr` + stretched `Card`s).                                                                                                                    |
| `Badge.svelte`            | `<span>`                             | Semantic tones: `neutral`, `primary`, `accent`, `positive`, `negative`.                                                                                                                                                                          |
| `SegmentedControl.svelte` | `role="group"` of pressed buttons    | For immediate option groups such as "Per game / Totals". Not a tab list; it does not change panels. Buttons keep natural width and the control scrolls horizontally when they overflow — labels never truncate. |
| `PageHeader.svelte`       | page header                          | Eyebrow, title, description, and an optional `actions` snippet.                                                                                                                                                                                  |
| `PageShell.svelte`        | page-width wrapper                   | `width="sm \| md \| lg \| xl \| full"` and `padding="none \| sm \| md \| lg \| xl"`. Replaces hand-written `mx-auto max-w-*` shells.                                                                                                             |
| `SectionHeading.svelte`   | eyebrow, heading, description        | `level` picks `h2` through `h4`; `size` picks the display scale; optional `actions` snippet.                                                                                                                                                     |
| `StatGrid.svelte`         | `<dl>` of stat tiles                 | `columns` is the desktop count, `mobile` the small-screen count. Put `StatTile` children inside.                                                                                                                                                 |
| `StatTile.svelte`         | `<dt>`/`<dd>` pair                   | `label`, `value`, `note`, `size`, `tone`, and `surface="tile"` for a bordered card. A default snippet overrides the value.                                                                                                                       |
| `Alert.svelte`            | inline notice                        | Tones `info`, `success`, `warning`, `danger` set the colour and `role`. Optional `title`, `icon`, and `actions` snippets.                                                                                                                        |
| `EmptyState.svelte`       | empty/loading/error block            | `title`, `message`, optional `actions`. `kind="loading \| error"` adds status/alert semantics; `error` accepts `retry` and `retryLabel`, and focuses itself unless `focusOnError={false}`. Use `surface="none"` inline inside an existing panel. |
| `LoadingState.svelte`     | loading block                        | `variant="text \| skeleton"`, optional `title`, `message`, and skeleton `lines`. Announces as `role="status"`.                                                                                                                                   |
| `ActionRow.svelte`        | action cluster                       | `primary`, `secondary`, and `tertiary` snippets in one wrapping row. Use for play again / history / full report clusters.                                                                                                                        |
| `Disclosure.svelte`       | native `<details>`                   | `summary`, optional `meta` and `open`; body is the default snippet. Keyboard behaviour comes from `<details>`/`<summary>`.                                                                                                                       |
| `ModeCard.svelte`         | mode/format selection card           | `title`, `description`, `cta`, optional `imageSrc`, `facts`, `progress`. Renders an `<a>` with `href`, a `<button>` with `onclick`, otherwise a `<div>`; `disabled` and `selected` are visual states.                                            |
| `Tabs.svelte`             | WAI-ARIA `tablist`                   | Keyboard arrows/Home/End + roving tabindex. `variant="underline \| pill"`, `fullWidth`, optional `badge` & `icon` snippets per option. Pair with `role="tabpanel"` matching `idPrefix`.                                                          |
| `Select.svelte`           | labeled native `<select>`            | Uniform tokens, focus ring, `size="sm \| md"`, `hideLabel`, `hint`, `error`.                                                                                                                                                                     |
| `TextField.svelte`        | labeled `<input>`                    | Supports `text \| search \| number`, optional `prefix`, `leading`/`trailing` snippets, `hint`, `error`, `size="sm \| md"`.                                                                                                                       |
| `Meter.svelte`            | `role="meter"` bar                   | Clamped fill or multi-segment `segments` array with optional animated `markerPercent`.                                                                                                                                                           |
| `ConfirmDialog.svelte`    | blocking confirm modal               | Built on `DialogShell` + `Button` (`tone="primary \| danger"`, `loading`, `zLayer`).                                                                                                                                                             |
| `StepIndicator.svelte`    | `<ol>` progress indicator            | `steps` with `complete \| current \| upcoming`, `variant="horizontal \| chips"`, `aria-current="step"`.                                                                                                                                          |
| `TogglePill.svelte`       | chrome toggle pill                   | Shared pill button backing `LiteModeToggle`.                                                                                                                                                                              |
| `FilterBar.svelte`        | search + pill filter bar             | Composes `TextField` + scrollable 44px-friendly mobile pill chips + optional `countLabel` and `trailing` snippet.                                                                                                                                |
| `TabPanelHost.svelte`     | `Tabs` + keyed tabpanel              | Owns `role="tabpanel"` wiring, enter animation, and reduced-motion-aware scroll reveal when the tab changes. `idPrefix` drives `{idPrefix}-tab-*` / `{idPrefix}-panel-*`.                                                                       |

`types.ts` exports the shared `ButtonTone`, `ButtonSize`, and `BadgeTone`
unions. Prefer the typed variants over passing one-off color classes.

### Button composition

Use the default action for commands, `variant="chip"` for filter toggles and
`variant="surface"` for interactive rows, portraits and cards with their own
layout. Surface controls retain native semantics, disabled and keyboard focus
treatment without action padding. Use `bind:ref` for imperative focus.
`SegmentedControl` and `Tabs` share arrow, Home and End navigation.

### Panel and type scale

Use Panel padding `roomy` for spacious sections or `dossier` with
`variant="dossier"` for a full-height detail column. The dossier variant
sets `--ui-type-scale` and label sizes together. StatTile and SectionHeading
support `size="roomy"` and `size="dossier"`. StatTile also has an explicit
`variant="compact"` for dense grids. Keep reserved footers in Card or DialogShell.

### Draft controls

`basketball/draft/DraftActionBar` wraps SimActionCluster for pick, start and
auto-draft commands. Pass the disabled reason as `hint`. Use DraftProspectRow
for selectable pool entries, DraftTeamPlate for crests and DraftSlotConfirmRow
for slot outcomes. CeremonyControls owns playback and skip actions.

### DialogShell

`DialogShell.svelte` wraps bits-ui dialog roots for every sheet/center modal.

- Existing props are unchanged (`open`, `onOpenChange`, `header`, children,
  `size="sm|md|lg|xl"`, `layout="sheet|center"`, `zLayer`, `grabHandle`,
  `showClose`, `closeLabel`, `closeTestId`, `contentTestId`, `closeClass`,
  `contentClass`, `overlayClass`, `headerClass`, focus/keydown/outside
  behaviors).
- Optional additions: `footer` snippet + `footerClass` (pinned, sticky,
  safe-area-aware action row), `size="fill"` (uncapped width on the layout),
  `padding="default|none|sm|md|lg"`, and `maxWidth` / `width` inline overrides
  that beat the size preset without `!important`.
- Dialog frame spacing is token-driven through CSS variables on the content
  element: `--ui-dialog-pad-top`, `--ui-dialog-pad-inline-start`,
  `--ui-dialog-pad-inline-end`, `--ui-dialog-pad-bottom`,
  `--ui-dialog-footer-pad-block`, `--ui-dialog-footer-pad-inline`,
  `--ui-dialog-footer-bg`, `--ui-dialog-footer-line`, and
  `--ui-dialog-footer-gap`. Set them via `contentClass` for one-off modal
  geometry.

```svelte
<DialogShell
  {open}
  {onOpenChange}
  layout="center"
  size="fill"
  padding="none"
  maxWidth="min(62rem, calc(100vw - 2rem))"
  contentClass="my-dialog"
>
  {#snippet header()}...{/snippet}
  ...
  {#snippet footer()}
    <Button tone="secondary" onclick={close}>Close</Button>
    <Button tone="primary" onclick={save}>Save</Button>
  {/snippet}
</DialogShell>
```

### Cards and grids

`Card` and `CardGrid` replace bespoke equal-height card rows. Both accept
`class`/attributes passthrough and are styled by `--ui-card-*` tokens
(`--ui-card-bg`, `--ui-card-line`, `--ui-card-radius`, `--ui-card-shadow`,
`--ui-card-ink`, `--ui-card-header-gap`, `--ui-card-body-gap`,
`--ui-card-footer-gap`, `--ui-card-footer-pad-top`, `--ui-card-footer-line`) so
mode skins can theme cards without mode branches.

```svelte
<CardGrid columns={3} mobile={1} gap="md">
  <Card as="article" padding="md">
    {#snippet header()}<h3 class="ui-section-title">Scout report</h3>{/snippet}
    <p>Body content stretches to equal height.</p>
    {#snippet footer()}<Button tone="primary">Draft</Button>{/snippet}
  </Card>
</CardGrid>
```

### Sim action cluster

`components/basketball/SimActionCluster.svelte` keeps a sim header's primary
action in a reserved slot (same width/height across phases; a disabled
placeholder when `reservePrimary` is set and `primary` is null) with utility
controls grouped before it. `primary` takes a `SimPrimaryAction`
(`{ label, onclick, icon?, tone?, disabled?, loading?, testId?, ariaLabel? }`);
`utilities` and `leading` are snippets. Tune the slot with
`--sim-action-primary-width` / `--sim-action-primary-height`.

`SeasonSimSurface.svelte` uses it for its speed/stop/`simActions` controls. New
callers can pass a structured `primaryAction` (`null` keeps the reserved slot
disabled, omit it for the legacy snippet-only layout) plus
`primaryPlaceholder`; existing `simActions` snippets keep rendering in the
utility group.

### Ceremony deck and controls

`lib/ui/ceremony.svelte.ts` exports `useCeremonyDeck` (plus `CeremonyStep` /
`CeremonyDeck` types), a rune utility for timed, skippable ceremonies:

```ts
const deck = useCeremonyDeck({
  steps: () => slides.map((slide) => ({ id: slide.id, label: slide.label, holdMs: holdFor(slide) })),
  holdMs: 4000,
  spaceAction: 'toggle-play', // or 'next' for Draft Pick Theater
  onFinish: () => (recapOpen = true),
});
```

It owns the index/queue, per-step autoplay, manual override (any `next`/`prev`/
`goTo` pauses autoplay), `play`/`pause`/`togglePlay`, `skipToRecap`, `replay`,
`reset`, `start`, `handleKeydown` (ArrowLeft/Right/Home/End + Space, guarded
against interactive targets and `[data-ceremony-ignore-keys]`), timer cleanup
via `$effect`, and reduced-motion detection via `prefersReducedMotion` (autoplay
stays off; `isPlaying` false). Attach the handler with
`<svelte:window onkeydown={deck.handleKeydown} />`.

`components/screens/CeremonyControls.svelte` renders token-driven progress dots,
Back/Next, Auto-play/Pause, and Skip-to-recap with accessible labels. Pass the
deck plus optional labels/flags (`showDots`, `showPlayPause`, `showSkip`,
`showStatus`, `status`, `trailing` snippet). It is designed for Awards Night,
Lottery Stage, and Draft Pick Theater; feature adoption happens in the next
wave.

Two text roles cover the small-type scale: `.ui-label` for section eyebrows and
`.ui-micro` for stat labels and metadata. Do not hand-roll
`font-mono text-[9px] … uppercase` combinations.

Uniform layout/interactive constants live in `lib/styles/foundations.css` (`:root`):
`--shell-max-width` (`80rem`), `--ui-header-height`, `--ui-pill-radius`,
`--ui-chip-*`, `--ui-tab-*`, `--ui-field-*`, and `--ui-active-*` /
`--ui-active-soft-*`. Use `.ui-chip-strip` + `.ui-chip` for scrollable filter,
sort, and mode-selection pills so active states, touch targets, and focus rings
stay uniform while mode skins (`html[data-mode='rewrite']`, `.broadcast-root`,
`.havoc-world`) keep their custom geometry and palette.

## Usage

```svelte
<Button tone="primary" loading={controller.busy} onclick={() => controller.startDraft()}>
  Start draft
</Button>

<ActionLink href={resolve('havoc/')}>Start a Havoc run</ActionLink>

<Panel as="section" padding="md" aria-label="Payroll and apron status">...</Panel>

<Badge tone="positive">Under cap</Badge>

<SegmentedControl
  label="Stat values"
  value={statsTotals ? 'totals' : 'game'}
  onchange={(next) => (statsTotals = next === 'totals')}
  options={[
    { value: 'game', label: 'Per game' },
    { value: 'totals', label: 'Totals' },
  ]}
/>

<PageShell as="section" width="lg" padding="md" aria-label="Season report">
  <Panel as="section" padding="md">
    <SectionHeading eyebrow="The box score" title="Season statistics" level={3} />

    <StatGrid class="mt-4" columns={3} mobile={2}>
      <StatTile label="Points / game" size="lg" value={formatAverage(points, games)} />
      <StatTile label="Allowed / game" size="lg" value={formatAverage(allowed, games)} />
      <StatTile label="Margin / game" size="lg" tone="negative" value="-3.1" />
    </StatGrid>

    <Alert tone="warning" title="Perfect season">
      {#snippet icon()}<Trophy size={22} aria-hidden="true" />{/snippet}
      No losses in the regular season.
    </Alert>

    {#if !hasMvp}
      <EmptyState class="mt-4" title="No league MVP" surface="none" />
    {/if}
  </Panel>
</PageShell>
```

History screens share `#lib/components/basketball/HistoryEntryCard.svelte`.
The mode supplies its own record, badges, and metadata through snippets, so
Cap Rush keeps cap/postseason badges while Havoc keeps its completion state.

## Basketball compositions

`PlayoffBracket.svelte` is the single presentation owner for playoff brackets.
Mode adapters (`LeagueBracket.svelte` for Cap Rush, Cap Rush multiplayer, and Full
Court; `RewriteBracket.svelte` for Rewrite) only map team names, seeds, identities,
logos, placements, and series length. Keep bracket layout, team-row contrast, court
backdrop, reveal/hover motion, and responsive fallbacks there instead of cloning the
bracket markup.

`components/basketball/PlayerStatsSection.svelte` composes the repeated player
stats block: heading/description/actions, roster and per-game/totals controls,
a horizontally scrollable `PlayerStatsTable`, a footnote, an empty state, and an
optional mobile `cards` snippet. Modes keep data selection, aggregation, and
column formatting.

```svelte
<PlayerStatsSection
  title="Series player stats"
  ariaLabel="Series player stats"
  sideOptions={[
    { value: 'you', label: 'You' },
    { value: 'opp', label: 'Opponent' },
  ]}
  {side}
  onsidechange={(next) => (side = next)}
  values={totals ? 'totals' : 'game'}
  onvalueschange={(next) => (totals = next === 'totals')}
  {rows}
  {columns}
  rowKey={(row) => row.playerId}
  note={`${totals ? 'Series totals' : 'Per-game averages'} · ${rows.length} players`}
>
  {#snippet identity(row)}
    <span class="ui-stats-player">
      <span class="ui-stats-player-text">
        <span class="ui-stats-player-name">{row.displayName}</span>
        <span class="ui-stats-player-meta">{row.slot}</span>
      </span>
    </span>
  {/snippet}
</PlayerStatsSection>
```

Columns can set `hideBelow: 'sm' | 'md'` for responsive visibility and
`cellClass` for emphasis. Pass `stickyIdentity` when the first column must stay
visible during horizontal scrolling, and set `--ui-stats-line`,
`--ui-stats-row-line`, `--ui-stats-muted`, or `--ui-stats-player-width` on an
ancestor to theme a table without mode checks. `surface="none"` leaves the
section unstyled inside an existing mode panel.

`PlayerStatsControls.svelte` is the controls-only form for modes that supply
their own table or box score, such as the Havoc championship:
`<PlayerStatsControls valuesLabel="Season values" {values} {onvalueschange} />`.

`CourtCanvas.svelte` (`basketball/`) draws the shared five-man court — wood,
key, arc, rim, and the five slot spots from `COURT_SLOT_POSITIONS` in
`#lib/player-positions.js` — and hands each slot's index, label, and spot to
its `slot` snippet. `LineupCourt` and `CapRushLineup` (mirrored) compose it and keep only their slot content;
surface differences are CSS variables (`--court-slot-width`,
`--court-min-height-sm`, one-off geometry) set on the canvas, mirroring the
`PlayerStatsSection` theming above. `slotIdPrefix` keeps
`court-slot-{index}` scroll/focus targets working.

`PlayerTraitChips.svelte` (`basketball/`) renders the compact
strength/weakness chips below a draft card's nameplate from a
`PlayerProfileView` via `traitChipsOf` in `#lib/players/player-profile.js`.
Catalog-backed surfaces build that view with `buildSourcePlayerProfile` in
`#lib/players/source-player-profile.js` (slot resolution + cohort lookup +
`buildPlayerProfile` in one call) instead of hand-rolling the same derived
in every card, lineup, and inspector.

Cap Rush must not hand-roll the Cap Roulette mutation workspace twice:
`CapRushSpinDecision.svelte` and `CapRushSpinReceipts.svelte` (with view
types in `cap-rush-spin-workspace.ts`) under `features/cap-rush/` own the
budget tiles, target/purchase pickers, closed states, and receipt history
for both the solo draft board and the multiplayer preparation room. Each
parent maps its domain objects into the shared views and keeps its own
heading, skip/lock actions, and placement.

## Shared basketball workspace compositions

These compositions implement the Hot Seat visual system with shared semantic
tokens (`--ui-accent*`, `--ui-select-bg/fg`, `--ui-surface-*`, `--ui-ink*`,
`--ui-line*`, `--ui-good/warn/bad`) so any mode can skin them by remapping
tokens. Modes map domain data into the plain view models in `lib/ui/player-view.ts`;
the components never import engine or data-contract domain types.

| Component | Use / notes |
| --- | --- |
| `PlayerPortrait.svelte` | Circle/cutout/hero/thumb portraits with shared-art resolution and monogram fallback. Replaces the old Hot Seat-only portrait. |
| `GeneratedPortrait.svelte` | Faces.js appearance renderer: a generated player's permanent `PlayerAppearanceConfig` drawn as local inline SVG with intent-based framing (`avatar` tight face incl. chin, `portrait` full head, `bust` letterboxed full composition — never the full-canvas top-anchored slice that cropped mouths/chins) and optional current-club jersey colors. `PlayerPortrait` maps variant/size to framing and renders it when an `appearance` prop is passed (generated players, Character Creator preview). |
| `RatingRing.svelte` | Animated OVR ring (`xs`–`lg`), extracted from Hot Seat. Registered `--ui-ring-*` transitions live in `foundations-motion.css`. Color comes from the Rush Heat tiers in `basketball/player-hero.ts` (`OVERALL_TIERS`): a conic heat-trail gradient (tracked by each tier's `data-tier` label) shared by the trade overall ring and profile rating bars — recolor there, never per-component. Extremes animate: Overdrive at 99+ (molten spin, faster at a perfect 100) and Deep Freeze at ≤50 (slow reverse creep with a cold dimming pulse) — thresholds/helpers (`isOverdriveOverall`, `isPerfectOverall`, `isFrozenOverall`) also live in `player-hero.ts`. |
| `RosterList.svelte` | Selectable roster rows: portrait, badges, meta, OVR ring, minutes, optional row-action snippet; selected state uses `--ui-select-bg/fg`. Hot Seat's `HotSeatRosterList` and Rewrite's roster tab are thin adapters. |
| `MutationList.svelte` | Havoc mutation entries with name, sampled-height/specialist tags, description, and downside. Helpers live in `./mutation-presentation.ts`; used by Havoc, Havoc multiplayer, and the Cap Rush spin receipts. |
| `PlayerFace.svelte` | Shared-art face lookup + `PlayerPortrait` with initials fallback (caller keeps fallback styling via `fallbackClass`). Used by Havoc lineup/MVP/squad views, Havoc multiplayer rail/championship, and `GamecastBattleBox`. |
| `PlayerSpotlight.svelte` | Master-detail selected player panel: portrait frame, name lockup, badges, status cells, optional meta/actions snippets, per-game production block and key-attribute bars, ← → cycling. |
| `MinutesBoard.svelte` | Team minute budget meter (segmented per group, sticky-compacting on scroll, optional contextual auto-balance action) + grouped rows with a compact −/numeric/+/lock cluster, ticked slider with drag value bubble, press-hold steppers, optional presets and row-extras snippets. Layout breakpoints are container-based: stacked rows on narrow boards, one-line rows mid-width, two-column groups on wide boards. Used by Hot Seat and Rewrite. |
| `LineupSlots.svelte` | Five starting-five slot cards with animated replacement picker and injured auto-replace note. |
| `RotationPreview.svelte` | "Rotation preview" panel: projected starters/reserves, flags, fatigue meter, warnings, total badge. |
| `trade/TradePieceOptionRow.svelte` | Selectable trade asset row (player/pick/swap/live pick) from a plain `TradePieceOptionView`: portrait or ticket avatar, overall ring or trailing readout, tags, frozen/locked chips, gold selected state. Used by the Hot Seat trade board, shop picker, and draft-night builder; MyNBA maps its assets into the same view. |
| `trade/TradeSalaryTotals.svelte` | Before → after payroll totals with a signed delta pill, from formatted labels + a delta tone. |
| `trade/TradeVerdictBar.svelte` | Shared trade verdict bar (tone icon, label, detail, optional reasons and execute action) driven by a plain `TradeVerdictView`. |
| `trade/trade-view.ts` | Neutral trade view types (`TradePieceOptionView`, `TradeVerdictView`, `TradeSalaryDeltaTone`) and `salaryDeltaToneOf`. Modes build these from domain data; the components never import engine types. |

`lib/ui/motion.ts` owns `flipDurationMs`, `prefersReducedMotion`, and
`revealTabPanel`; `lib/ui/ceremony.svelte.ts` owns `useCeremonyDeck` (see
above); `foundations-motion.css` owns `.ui-enter`, `.ui-enter-fast`,
`.ui-fade-enter`, `.ui-value-pop`, and `.ui-tab-panel`. Mode skins bridge their
palette onto the shared tokens: `html[data-mode='rewrite']`/`.broadcast-root`
(lime/broadcast) and `.hs-root`/`.hs-theme` (arena/team rim/gold).

## Result screens

`src/lib/components/screens/` holds the shared final-report frame. Modes keep
their data selection, labels, and formatting; the shells only arrange markup.
Every component forwards `class` and arbitrary attributes to its root.

| Component                | Renders                                                                                                         |
| ------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `ResultScreen.svelte`    | Eyebrow, title, optional `badges`/`hero`/`actions` snippets, body children, and a `footer` snippet.             |
| `ResultHero.svelte`      | Large score with `tone="default \| champion \| defeat"`, optional `caption`, `meta`, `secondary`, and `badges`. |
| `MvpCard.svelte`         | Player name, team, slot, up to four stats, optional `portrait` snippet, and `emptyCopy` when no player exists.  |
| `ComparisonTable.svelte` | `rows` of `{ label, left, right, note?, highlight?, bold? }` with configurable column labels.                   |
| `BoxScorePanel.svelte`   | Team scores plus optional per-period table; the default snippet holds the mode's own stat columns.              |
| `SeriesRecap.svelte`     | Per-game score rows with W/L, optional OT flag and standout line; `onselect(gameNumber)` fires.                 |

Types for the shared row/cell shapes live in `ui/types.ts`.

## Theming

Dark-only. The default theme is the original orange dark palette (`@theme`
in `src/app.css`); every mode inherits it unless it is Rewrite or Havoc.
`lib/styles/foundations.css` owns the `--ui-*` primitive defaults, the shared
`--bcast-*` broadcast palette, and the Rewrite mode skin.

Shell mode skins: `routes/+layout.svelte` derives `html[data-mode]` from the
route id — `rewrite` for `/rewrite…`, `havoc` for `/havoc…`, `default`
otherwise — and sets `meta[name=theme-color]` to match (`#0c0d11` / `#141b39`
/ `#0f1115`). A skin redefines the shared `--color-*` / `--ui-*` tokens, so
the whole shell (body background, header, focus rings, scrollbars,
selection) follows the active mode. Rewrite's skin is the broadcast
obsidian/lime system with sharp geometry (`--ui-panel-radius: 0.35rem`,
`--ui-control-radius: 0.25rem`); Havoc's navy/gold/pink skin lives in
`lib/styles/havoc-tokens.css` (`html[data-mode='havoc']`, `.havoc-world`,
`.havoc-theme`, `.bc-theme-havoc`).

Inside a `.broadcast-root` (Rewrite screens), `lib/styles/broadcast.css`
remaps the same tokens and derives `--bcast-accent` / `--bcast-accent-2` /
`--bcast-accent-ink` from the inline `--rw-accent` / `--rw-accent-2` that
`themeVars()` sets on the frame element, so the featured team's colors paint
the frame itself. `--rw-*` remains as a compatibility alias layer over
`--bcast-*`. On narrow screens (≤640px) the frame is edge-to-edge.

Mode wrappers can still override scoped CSS variables rather than branching
inside a primitive:

```css
.havoc-world {
  --ui-control-bg: var(--h-gold);
  --ui-control-fg: var(--h-ink);
  --ui-control-hover-transform: translateY(-2px);
  --ui-panel-bg: var(--h-surface-1);
  --ui-panel-line: var(--h-line);
  --ui-panel-radius: 22px;
}

.room-page {
  --ui-control-bg: var(--color-primary);
  --ui-control-transform: none;
  --ui-control-radius: 7px;
  --ui-secondary-border: var(--color-line-strong);
}
```

`.havoc-world` is a token-only skin; page layout (min-height, radial wash)
lives on `.havoc-page` in the Havoc route layout, so dialogs borrowing
`.havoc-world` are not stretched to viewport height.

Add a new token to `foundations.css` when a mode needs a different shape or
color. Do not add mode-name conditions to the primitives. When a mode has a
genuinely different interaction model, keep a mode component and compose the
primitives inside it.
