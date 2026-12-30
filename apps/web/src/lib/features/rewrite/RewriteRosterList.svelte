<script lang="ts">
  import type { RewriteRosterRow } from './rewrite-roster-types.js';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import { fatigueTone, freshnessLabel, tierLabel } from './rewrite-presentation.js';

  let {
    rosterRows,
    pinnedTargets,
    selectedPlayerId,
    onSelect,
  }: {
    rosterRows: readonly RewriteRosterRow[];
    pinnedTargets: Record<string, number>;
    selectedPlayerId: string | null;
    onSelect: (playerId: string) => void;
  } = $props();

  const sortedRows = $derived(
    [...rosterRows].sort(
      (left, right) =>
        right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
        right.expectedMinutes - left.expectedMinutes ||
        left.player.displayName.localeCompare(right.player.displayName),
    ),
  );
</script>

<!-- Clean 2K-style roster viewer: scan the roster, then inspect a player above. -->
<Panel as="section" padding="md" aria-labelledby="rw-roster-list-title" class="grid gap-3.5">
  <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-1.5">
    <div>
      <p class="bcast-kicker">ROSTER VIEWER</p>
      <h3
        id="rw-roster-list-title"
        class="mt-0.5 mb-0 font-display text-[1.35rem] leading-none font-extrabold uppercase"
      >
        Player List
      </h3>
    </div>
    <p class="rw-list-hint">Sorted by overall rating · tap a player to inspect above</p>
  </div>

  <div class="overflow-x-auto rounded-[0.22rem] border border-[var(--rw-line)]">
    <table class="rw-list-table">
      <thead>
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Pos</th>
          <th scope="col" class="center">OVR</th>
          <th scope="col">Tier</th>
          <th scope="col" class="num" title="Planned minutes">Plan</th>
          <th scope="col" class="num" title="Real minutes per game">Real</th>
          <th scope="col">Fatigue</th>
          <th scope="col" class="num">Fit</th>
        </tr>
      </thead>
      <tbody>
        {#each sortedRows as row (row.player.playerId)}
          {@const selected = selectedPlayerId === row.player.playerId}
          {@const isPinned = pinnedTargets[row.player.playerId] !== undefined}
          <tr
            data-selected={selected ? 'true' : undefined}
            data-out={row.injuryGames > 0 ? 'true' : undefined}
            onclick={() => onSelect(row.player.playerId)}
          >
            <th scope="row">
              <button
                type="button"
                class="rw-list-player"
                aria-label={`Inspect ${row.player.displayName}`}
                onclick={(event) => {
                  event.stopPropagation();
                  onSelect(row.player.playerId);
                }}
              >
                <PlayerFace
                  player={row.player}
                  size="sm"
                  ring={selected ? 'none' : 'soft'}
                  legacyMask
                />
                <span class="rw-list-id">
                  <span class="rw-list-name">
                    {row.player.displayName}
                    {#if row.player.isRookie}
                      <em class="rw-list-rookie">R</em>
                    {/if}
                  </span>
                  <span class="rw-list-meta">
                    age {row.player.age}
                    {#if row.injuryGames > 0}
                      · <b class="rw-list-injury">
                        {row.injuryLabel ?? 'OUT'} ({row.injuryGames}G)
                      </b>
                    {/if}
                    {#if row.warning}
                      · <b class="rw-list-warning" title={row.warning.message}>
                        {row.warning.kind === 'star-underused' ? 'Low star min' : 'Bench heavy'}
                      </b>
                    {/if}
                  </span>
                </span>
              </button>
            </th>
            <td data-label="Pos" class="rw-list-pos">
              {formatPositions(row.player.positions.playable)}
            </td>
            <td data-label="OVR" class="center rw-list-ovr">
              {row.player.summaryRatings.overallRating}
            </td>
            <td data-label="Tier">
              <span class="rw-list-tier" data-tier={row.tier}>{tierLabel(row.tier)}</span>
            </td>
            <td data-label="Plan" class="num rw-list-plan">
              {Math.round(row.expectedMinutes)}{#if isPinned}<i
                  class="rw-list-pin"
                  aria-label="Pinned minute target"
                ></i>{/if}
            </td>
            <td data-label="Real" class="num rw-list-real">
              {row.realMinutes.toFixed(1)}
            </td>
            <td data-label="Fatigue">
              <div class="rw-list-fatigue">
                <Meter
                  value={row.fatigue}
                  max={100}
                  size="sm"
                  tone={fatigueTone(row.fatigue)}
                  ariaLabel={`Fatigue for ${row.player.displayName}`}
                  valueText={`${freshnessLabel(row.fatigue)} ${Math.round(row.fatigue)}%`}
                />
                <span class="rw-list-condition" data-tone={fatigueTone(row.fatigue)}>
                  <i aria-hidden="true"></i>
                  {freshnessLabel(row.fatigue)}
                </span>
              </div>
            </td>
            <td data-label="Fit" class="num rw-list-fit">{row.fit}%</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  <p class="m-0 text-[0.74rem] leading-[1.5] text-[var(--rw-muted)]">
    Showing all {sortedRows.length} players. Edit tiers and minutes on Rotation Board; check positional
    balance on Position Minutes.
  </p>
</Panel>

<style>
  .rw-list-hint {
    margin: 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .rw-list-table {
    width: 100%;
    min-width: 52rem;
    border-collapse: collapse;
    font-size: 0.78rem;
  }

  .rw-list-table thead th {
    padding: 0.62rem 0.75rem;
    border-bottom: 1px solid var(--rw-line-strong);
    background: #0d0e13;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-align: left;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .rw-list-table thead th.num,
  .rw-list-table tbody td.num {
    text-align: right;
  }
  .rw-list-table thead th.center,
  .rw-list-table tbody td.center {
    text-align: center;
  }

  .rw-list-table tbody tr {
    cursor: pointer;
    border-bottom: 1px solid rgb(255 255 255 / 0.1);
    background: #171922;
    transition: background-color 110ms ease;
  }
  .rw-list-table tbody tr:nth-child(even):not([data-selected='true']):not([data-out='true']) {
    background: #12141b;
  }
  .rw-list-table tbody tr:hover:not([data-selected='true']) {
    background: #232735;
  }
  .rw-list-table tbody tr[data-out='true']:not([data-selected='true']) {
    background: rgb(239 68 68 / 0.12);
  }
  .rw-list-table tbody td,
  .rw-list-table tbody th {
    padding: 0.6rem 0.75rem;
    text-align: left;
    vertical-align: middle;
  }

  .rw-list-player {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    width: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .rw-list-player:focus-visible {
    outline: 2px solid var(--rw-lime);
    outline-offset: 3px;
    border-radius: 0.16rem;
  }
  .rw-list-id {
    display: grid;
    gap: 0.18rem;
    min-width: 9rem;
  }
  .rw-list-name {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-weight: 700;
    line-height: 1.15;
  }
  .rw-list-rookie {
    display: grid;
    place-items: center;
    width: 0.95rem;
    height: 0.95rem;
    border-radius: 0.14rem;
    background: #272a36;
    color: #d4f536;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-style: normal;
    font-weight: 800;
  }
  .rw-list-meta {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    line-height: 1.25;
  }
  .rw-list-injury {
    color: var(--rw-bad);
  }
  .rw-list-warning {
    color: var(--rw-warn);
    text-transform: uppercase;
  }

  .rw-list-pos {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    white-space: nowrap;
  }
  .rw-list-ovr {
    font-family: var(--font-display);
    font-size: 1.18rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .rw-list-tier {
    display: inline-flex;
    align-items: center;
    padding: 0.26rem 0.52rem;
    border: 1px solid rgb(255 255 255 / 0.18);
    border-radius: 0.18rem;
    background: #0a0b0f;
    color: #8c93a5;
    font-family: var(--font-display);
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    line-height: 1;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .rw-list-tier[data-tier='star'] {
    border-color: rgb(212 245 54 / 0.55);
    background: rgb(212 245 54 / 0.16);
    color: #d4f536;
  }
  .rw-list-tier[data-tier='rotation'] {
    background: #3b4257;
    color: #ffffff;
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.18);
  }

  .rw-list-plan {
    color: #ffffff;
    font-family: var(--font-mono);
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .rw-list-pin {
    display: inline-block;
    width: 0.3rem;
    height: 0.3rem;
    margin-left: 0.25rem;
    border-radius: 999px;
    background: var(--rw-lime);
    vertical-align: middle;
  }
  .rw-list-real {
    color: var(--rw-real);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .rw-list-fatigue {
    display: grid;
    min-width: 6rem;
    gap: 0.3rem;
  }
  .rw-list-condition {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .rw-list-condition i {
    display: inline-block;
    width: 0.38rem;
    height: 0.38rem;
    border-radius: 999px;
    background: currentColor;
  }
  .rw-list-condition[data-tone='positive'] {
    color: var(--rw-good);
  }
  .rw-list-condition[data-tone='accent'],
  .rw-list-condition[data-tone='warning'] {
    color: var(--rw-warn);
  }
  .rw-list-condition[data-tone='negative'] {
    color: var(--rw-bad);
  }

  .rw-list-fit {
    font-family: var(--font-display);
    font-size: 0.98rem;
    font-weight: 800;
  }

  /* Selected row uses the Rewrite lime highlight. */
  .rw-list-table tbody tr[data-selected='true'] {
    background: var(--rw-lime) !important;
    color: #0b0d10 !important;
    border-bottom: 2px solid #0b0d10 !important;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.45);
  }
  .rw-list-table tbody tr[data-selected='true'] :is(td, th, span, b, em) {
    color: #0b0d10 !important;
  }
  .rw-list-table tbody tr[data-selected='true'] :global(.player-face) {
    border: 2px solid #0b0d10 !important;
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.25);
  }
  .rw-list-table tbody tr[data-selected='true'] .rw-list-tier {
    border-color: rgb(11 13 16 / 0.4);
    background: rgb(11 13 16 / 0.14);
    color: #0b0d10 !important;
    box-shadow: none;
  }
  .rw-list-table tbody tr[data-selected='true'] .rw-list-pin {
    background: #0b0d10;
  }
  .rw-list-table tbody tr[data-selected='true'] :global(.ui-meter-track) {
    background: #0b0d10 !important;
    height: 0.52rem !important;
    padding: 1.5px !important;
    border-radius: 999px !important;
  }
  .rw-list-table tbody tr[data-selected='true'] .rw-list-condition {
    width: fit-content;
    padding: 0.12rem 0.38rem;
    border-radius: 0.16rem;
    background: #0b0d10;
  }
  .rw-list-table tbody tr[data-selected='true'] .rw-list-condition[data-tone='positive'] {
    color: #4ade80 !important;
  }
  .rw-list-table tbody tr[data-selected='true'] .rw-list-condition[data-tone='accent'],
  .rw-list-table tbody tr[data-selected='true'] .rw-list-condition[data-tone='warning'] {
    color: #fbbf24 !important;
  }
  .rw-list-table tbody tr[data-selected='true'] .rw-list-condition[data-tone='negative'] {
    color: #f87171 !important;
  }

  @media (max-width: 680px) {
    .rw-list-hint {
      display: none;
    }
  }
</style>
