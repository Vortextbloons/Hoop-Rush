<script lang="ts">
  import {
    POSITIONS,
    type CapRushDraftState,
    type CapRushPlayerSeasonLine,
    type CapRushStoredGame,
  } from '@hoop-rush/data-contracts';
  import type { CapRushSeasonView } from '@hoop-rush/application/cap-rush';
  import { capRushPlayerSeasonLines } from '@hoop-rush/engine';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import PlayerStatsSection from '#lib/components/basketball/PlayerStatsSection.svelte';
  import { seasonStatColumns } from '#lib/components/season-stat-columns.js';
  import {
    formatAverage,
    formatMillions,
    formatShootingPercentage,
    trueShootingPct,
    usagePct,
    usagePossessions,
  } from '#lib/format.js';
  import type { CapRushArt } from './cap-rush-art.ts';
  import { capRushTeamUsage, initialsOf } from './cap-rush-presentation.ts';

  let {
    draft,
    season,
    storedGames = [],
    art = null,
  }: {
    draft: CapRushDraftState;
    season: CapRushSeasonView;
    storedGames?: readonly CapRushStoredGame[];
    art?: CapRushArt | null;
  } = $props();

  const locked = $derived(draft.locked);
  const played = $derived(season.games.length);
  const hasBoxScores = $derived(storedGames.length > 0);
  const boxScoresComplete = $derived(played > 0 && storedGames.length === played);
  const picksBySlot = $derived(new Map(draft.picks.map((pick) => [pick.slot, pick])));
  const slotLines = $derived(
    locked === null
      ? []
      : capRushPlayerSeasonLines({ locked, games: storedGames })
          .slice()
          .sort((left, right) => POSITIONS.indexOf(left.slot) - POSITIONS.indexOf(right.slot)),
  );
  const teamUsagePossessions = $derived(capRushTeamUsage(slotLines));
  const seasonColumns = seasonStatColumns<CapRushPlayerSeasonLine>({
    points: (line) => formatAverage(line.points, line.gamesPlayed),
    rebounds: (line) => formatAverage(line.rebounds, line.gamesPlayed),
    assists: (line) => formatAverage(line.assists, line.gamesPlayed),
    steals: (line) => formatAverage(line.steals, line.gamesPlayed),
    blocks: (line) => formatAverage(line.blocks, line.gamesPlayed),
    turnovers: (line) => formatAverage(line.turnovers, line.gamesPlayed),
    fgPct: (line) => formatShootingPercentage(line.fieldGoalsMade, line.fieldGoalsAttempted),
    threePct: (line) => formatShootingPercentage(line.threesMade, line.threesAttempted),
    ftPct: (line) => formatShootingPercentage(line.freeThrowsMade, line.freeThrowsAttempted),
    tsPct: (line) =>
      trueShootingPct(line.points, line.fieldGoalsAttempted, line.freeThrowsAttempted),
    usagePct: (line) =>
      usagePct(
        usagePossessions(line.fieldGoalsAttempted, line.freeThrowsAttempted, line.turnovers),
        teamUsagePossessions,
      ),
  });
</script>

<PlayerStatsSection
  title="Season averages"
  ariaLabel="Season player averages"
  description={hasBoxScores && !boxScoresComplete
    ? `Only the ${storedGames.length} box scores accepted in this session are loaded, so the averages below cover those games rather than the full ${played}-game season.`
    : null}
  rows={hasBoxScores ? slotLines : null}
  columns={seasonColumns}
  rowKey={(line) => line.slot}
  playerLabel="Slot"
  tableClass="text-[11px]"
  statCellClass="font-mono"
  stickyIdentity
>
  {#snippet actions()}
    <p class="ui-micro">
      {#if boxScoresComplete}
        {storedGames.length} stored {storedGames.length === 1 ? 'game' : 'games'}
      {:else if hasBoxScores}
        {storedGames.length} of {played} box scores
      {:else}
        No stored box scores
      {/if}
    </p>
  {/snippet}
  {#snippet identity(line)}
    {@const pick = picksBySlot.get(line.slot) ?? null}
    {@const face = art !== null && pick !== null ? art.faceFor(pick.card.source) : null}
    <span class="flex min-w-0 items-center gap-2">
      <span class="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] font-bold">
        {line.slot}
      </span>
      {#if art !== null}
        {#if face !== null}
          <PlayerPortrait
            player={face}
            manifest={art.manifest}
            size="sm"
            fallbackInitials={initialsOf(line.displayName)}
          />
        {:else}
          <span
            class="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-surface-3 font-display text-xs font-extrabold text-muted-foreground"
            aria-hidden="true"
          >
            {initialsOf(line.displayName)}
          </span>
        {/if}
      {/if}
      <span class="min-w-0">
        <span class="block truncate text-xs font-bold">{line.displayName}</span>
        <span class="font-mono text-[11px] text-muted-foreground uppercase">
          {formatMillions(line.salaryDollars)}
        </span>
      </span>
    </span>
  {/snippet}
  {#snippet empty()}
    <p class="text-xs leading-relaxed text-muted-foreground">
      Season averages need the stored box scores from this run. They appear as games are played and
      accepted in this session.
    </p>
  {/snippet}
</PlayerStatsSection>
