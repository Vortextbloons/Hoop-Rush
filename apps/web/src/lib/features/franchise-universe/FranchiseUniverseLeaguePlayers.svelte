<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, ChevronDown, Search, Star } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import { useUniverseController } from './universe-context.js';
  import { appearanceWithTeamJersey, deadlineStatusOf, formatMoneyForScenario } from './universe-presentation.js';
  import {
    EMPTY_LEAGUE_DIRECTORY_FILTERS,
    LEAGUE_DIRECTORY_PRESETS,
    filterLeagueDirectory,
    leagueDirectoryRows,
    sortLeagueDirectory,
    type LeagueDirectoryPreset,
    type LeagueDirectorySort,
  } from './universe-league-players.ts';

  let { run, onTeamSelect }: { run: UniverseState; onTeamSelect: (teamId: string) => void } = $props();

  const controller = useUniverseController();
  const tradeOpen = $derived(deadlineStatusOf(run).open && !controller.busy);

  let query = $state('');
  let teamId = $state('');
  let position = $state('');
  let preset = $state<LeagueDirectoryPreset | null>(null);
  let sort = $state<LeagueDirectorySort>('overall');
  let freeAgentsOnly = $state(false);
  let rookiesOnly = $state(false);
  let injuredOnly = $state(false);
  let includeRetired = $state(false);
  let visibleCount = $state(80);
  let selectedPlayerId = $state<string | null>(null);

  const allRows = $derived(leagueDirectoryRows(run));
  const filtered = $derived(
    sortLeagueDirectory(
      filterLeagueDirectory(allRows, {
        ...EMPTY_LEAGUE_DIRECTORY_FILTERS,
        query,
        teamId: teamId === '' ? null : teamId,
        position: position === '' ? null : position,
        freeAgentsOnly,
        rookiesOnly,
        injuredOnly,
        preset,
      }),
      sort,
    ),
  );
  const visibleRows = $derived(filtered.slice(0, visibleCount));
  const selectedRow = $derived.by(() => {
    if (selectedPlayerId !== null) {
      const found = filtered.find((row) => row.player.playerId === selectedPlayerId);
      if (found !== undefined) return found;
    }
    return filtered[0] ?? null;
  });
  const retiredRows = $derived(
    includeRetired && query.trim() === '' && preset === null
      ? [...(run.retiredPlayers ?? [])].sort((a, b) => b.careerTotals.regular.points - a.careerTotals.regular.points).slice(0, 40)
      : [],
  );

  const hasFilters = $derived(
    query.trim() !== '' || teamId !== '' || position !== '' || preset !== null || freeAgentsOnly || rookiesOnly || injuredOnly,
  );

  // Presets grouped by the scouting job they do, not one wrapping strip.
  const presetGroups: readonly { readonly label: string; readonly ids: readonly LeagueDirectoryPreset[] }[] = [
    { label: 'Player type', ids: ['under-23-stars', 'former-players'] },
    { label: 'Trade opportunities', ids: ['trade-block', 'expiring-contracts', 'available-centers', 'highest-paid'] },
    { label: 'Statistics', ids: ['top-scorers'] },
  ];
  function presetLabel(id: LeagueDirectoryPreset): string {
    return LEAGUE_DIRECTORY_PRESETS.find((option) => option.id === id)?.label ?? id;
  }

  // Your weakest primary-position group by average overall — a real hole,
  // derived from your own roster, offered as a one-tap scouting shortcut.
  const weakestPosition = $derived.by(() => {
    const mine = run.players.filter((player) => player.teamId === run.userTeamId);
    const byPosition = new Map<string, { total: number; count: number }>();
    for (const player of mine) {
      const pos = player.positions.primary;
      const entry = byPosition.get(pos) ?? { total: 0, count: 0 };
      entry.total += player.summaryRatings.overallRating;
      entry.count += 1;
      byPosition.set(pos, entry);
    }
    let weakest: { pos: string; avg: number } | null = null;
    for (const [pos, entry] of byPosition) {
      const avg = entry.total / Math.max(1, entry.count);
      if (weakest === null || avg < weakest.avg) weakest = { pos, avg };
    }
    return weakest;
  });

  function clearFilters(): void {
    query = '';
    teamId = '';
    position = '';
    preset = null;
    freeAgentsOnly = false;
    rookiesOnly = false;
    injuredOnly = false;
    visibleCount = 80;
  }

  function exploreTrade(playerId: UniverseState['players'][number]['playerId']): void {
    if (!tradeOpen) return;
    controller.openShopTarget({ kind: 'player', playerId });
  }

  function selectRow(playerId: string): void {
    selectedPlayerId = playerId;
  }

  const fmt = (value: number | null | undefined): string => (value === null || value === undefined ? '—' : value.toFixed(1));
</script>

<Panel as="section" padding="md" class="hs-glass grid gap-3" aria-label="League player directory">
  <div class="flex flex-wrap items-baseline justify-between gap-2">
    <h3 class="hs-heading m-0">Players</h3>
    <span class="hs-type-label font-semibold text-[var(--hs-dim)]">{filtered.length} players · {run.seasonKey}</span>
  </div>

  <div class="hs-dir-layout">
    <!-- Selected player: first in DOM so it leads on mobile, right rail on desktop -->
    <aside class="hs-dir-spotlight" aria-label="Selected player">
      {#if selectedRow !== null}
        {@const row = selectedRow}
        {@const watched = controller.isWatchedPlayer(row.player.playerId)}
        <div class="hs-dir-spot-art">
          <PlayerPortrait
            playerId={row.player.playerId}
            displayName={row.player.displayName}
            appearance={appearanceWithTeamJersey(row.player)}
            variant="cutout"
          />
          <span class="hs-dir-spot-ovr">
            <RatingRing overall={Math.max(0, Math.min(100, row.overall))} size="lg" />
          </span>
        </div>
        <div class="hs-dir-spot-body">
          <strong class="hs-dir-spot-name">{row.player.displayName}</strong>
          <span class="hs-dir-spot-meta">
            {row.positionsLabel} · Age {row.age} · {row.isFreeAgent ? 'Unsigned' : row.teamName}
            {#if row.isRookie}
              · Rookie{/if}
          </span>
          <div class="hs-dir-spot-badges">
            {#if row.onTradeBlock}<Badge tone="accent">Trade block</Badge>{/if}
            {#if row.injuredGamesRemaining > 0}<Badge tone="negative">Out ~{row.injuredGamesRemaining}G</Badge>{/if}
            {#if row.isUserPlayer}<Badge tone="positive">Your player</Badge>{/if}
            {#if row.formerUserTeam && !row.isUserPlayer}<Badge tone="neutral">Former player</Badge>{/if}
          </div>
          <dl class="hs-dir-spot-stats">
            <div>
              <dt>PPG</dt>
              <dd>{fmt(row.perGame?.pointsPerGame)}</dd>
            </div>
            <div>
              <dt>RPG</dt>
              <dd>{fmt(row.perGame?.reboundsPerGame)}</dd>
            </div>
            <div>
              <dt>APG</dt>
              <dd>{fmt(row.perGame?.assistsPerGame)}</dd>
            </div>
            <div>
              <dt>MPG</dt>
              <dd>{fmt(row.perGame?.minutesPerGame)}</dd>
            </div>
            <div>
              <dt>STL</dt>
              <dd>{fmt(row.perGame?.stealsPerGame)}</dd>
            </div>
            <div>
              <dt>BLK</dt>
              <dd>{fmt(row.perGame?.blocksPerGame)}</dd>
            </div>
          </dl>
          <p class="hs-dir-spot-contract">
            {formatMoneyForScenario(row.salaryDollars, run.header.scenarioId)}
            {#if !row.isFreeAgent}
              · {row.yearsRemaining} yr{row.yearsRemaining === 1 ? '' : 's'} left
            {/if}
            · Potential {row.potential}
            {#if row.improvement !== null}+ {row.improvement} this season{/if}
          </p>
          <div class="hs-dir-spot-actions">
            {#if !row.isUserPlayer && !row.isFreeAgent}
              <Button
                size="sm"
                tone="primary"
                disabled={!tradeOpen}
                title={tradeOpen ? `Explore trade for ${row.player.displayName}` : 'Trade window closed'}
                onclick={() => exploreTrade(row.player.playerId)}
              >
                <ArrowLeftRight size={14} aria-hidden="true" /> Explore trade
              </Button>
            {/if}
            <Button size="sm" tone="secondary" onclick={() => controller.openPlayerProfile(row.player.playerId)}>Profile</Button>
            <Button size="sm" tone="ghost" aria-pressed={watched} onclick={() => controller.toggleWatchedPlayer(row.player.playerId)}>
              <Star size={14} fill={watched ? 'currentColor' : 'none'} aria-hidden="true" />
              {watched ? 'Watching' : 'Watch'}
            </Button>
          </div>
        </div>
      {:else}
        <p class="hs-dir-spot-empty">Select a player to see their line and contract.</p>
      {/if}
    </aside>

    <div class="hs-dir-main grid min-w-0 gap-3">
      <div class="hs-dir-filters">
        <TextField
          label="Search players"
          type="search"
          size="sm"
          hideLabel
          placeholder="Search players…"
          autocomplete="off"
          bind:value={query}
        >
          {#snippet leading()}
            <Search size={15} aria-hidden="true" />
          {/snippet}
        </TextField>
        <select class="hs-dir-select" bind:value={teamId} aria-label="Filter by team" onchange={() => (visibleCount = 80)}>
          <option value="">All teams</option>
          {#each [...run.teams].sort((a, b) => a.displayName.localeCompare(b.displayName)) as team (team.teamId)}
            <option value={team.teamId}>{team.displayName}</option>
          {/each}
        </select>
        <select class="hs-dir-select" bind:value={position} aria-label="Filter by position" onchange={() => (visibleCount = 80)}>
          <option value="">All positions</option>
          {#each ['PG', 'SG', 'SF', 'PF', 'C'] as pos (pos)}
            <option value={pos}>{pos}</option>
          {/each}
        </select>
        <select class="hs-dir-select" bind:value={sort} aria-label="Sort players">
          <option value="overall">Sort: Overall</option>
          <option value="points">Sort: Points</option>
          <option value="salary">Sort: Salary</option>
          <option value="age">Sort: Youngest</option>
          <option value="improvement">Sort: Most improved</option>
        </select>
      </div>

      <div class="hs-dir-preset-groups">
        {#each presetGroups as group (group.label)}
          <div class="hs-dir-preset-group">
            <span class="hs-dir-preset-label">{group.label}</span>
            <span class="hs-dir-presets" role="group" aria-label={group.label}>
              {#each group.ids as id (id)}
                <Button
                  variant="chip"
                  data-active={preset === id ? 'true' : undefined}
                  aria-pressed={preset === id}
                  onclick={() => {
                    preset = preset === id ? null : id;
                    visibleCount = 80;
                  }}
                >
                  {presetLabel(id)}
                </Button>
              {/each}
              {#if group.label === 'Player type'}
                <Button
                  variant="chip"
                  data-active={rookiesOnly ? 'true' : undefined}
                  aria-pressed={rookiesOnly}
                  onclick={() => (rookiesOnly = !rookiesOnly)}
                >
                  Rookies
                </Button>
                <Button
                  variant="chip"
                  data-active={freeAgentsOnly ? 'true' : undefined}
                  aria-pressed={freeAgentsOnly}
                  onclick={() => (freeAgentsOnly = !freeAgentsOnly)}
                >
                  Free agents
                </Button>
              {/if}
              {#if group.label === 'Trade opportunities'}
                <Button
                  variant="chip"
                  data-active={injuredOnly ? 'true' : undefined}
                  aria-pressed={injuredOnly}
                  onclick={() => (injuredOnly = !injuredOnly)}
                >
                  Injured
                </Button>
                {#if weakestPosition !== null}
                  <Button
                    variant="chip"
                    data-active={position === weakestPosition.pos ? 'true' : undefined}
                    aria-pressed={position === weakestPosition.pos}
                    aria-label={`Find ${weakestPosition.pos} help for your weakest spot`}
                    onclick={() => {
                      position = position === weakestPosition.pos ? '' : weakestPosition.pos;
                      visibleCount = 80;
                    }}
                  >
                    Fill your {weakestPosition.pos} hole
                  </Button>
                {/if}
              {/if}
              {#if group.label === 'Statistics'}
                <Button
                  variant="chip"
                  data-active={includeRetired ? 'true' : undefined}
                  aria-pressed={includeRetired}
                  onclick={() => (includeRetired = !includeRetired)}
                >
                  Include retired
                </Button>
              {/if}
            </span>
          </div>
        {/each}
        {#if hasFilters}
          <Button variant="chip" onclick={clearFilters}>Clear all</Button>
        {/if}
      </div>

      {#if filtered.length === 0 && retiredRows.length === 0}
        <EmptyState
          surface="none"
          title="No players match those filters"
          message="Try a preset, clear the filters, or search a different name."
        >
          {#snippet actions()}
            {#if hasFilters}
              <Button size="sm" tone="secondary" onclick={clearFilters}>Clear filters</Button>
            {/if}
          {/snippet}
        </EmptyState>
      {:else}
        <div class="hs-dir-table" role="table" aria-label="League players">
          <div class="hs-dir-row hs-dir-head" role="row">
            <span role="columnheader">Player</span>
            <span role="columnheader">Team</span>
            <span role="columnheader">Pos</span>
            <span role="columnheader">Age</span>
            <span role="columnheader">OVR</span>
            <span role="columnheader" class="hs-dir-col-wide">PPG</span>
            <span role="columnheader" class="hs-dir-col-wide">RPG</span>
            <span role="columnheader" class="hs-dir-col-wide">APG</span>
            <span role="columnheader" class="hs-dir-col-salary">Salary</span>
          </div>
          {#each visibleRows as row (row.player.playerId)}
            {@const watched = controller.isWatchedPlayer(row.player.playerId)}
            {@const isSelected = selectedRow?.player.playerId === row.player.playerId}
            <div
              class="hs-dir-row"
              role="row"
              data-user={row.isUserPlayer ? 'true' : undefined}
              data-selected={isSelected ? 'true' : undefined}
            >
              <span class="hs-dir-player">
                <span class="hs-dir-face">
                  <PlayerPortrait
                    playerId={row.player.playerId}
                    displayName={row.player.displayName}
                    appearance={appearanceWithTeamJersey(row.player)}
                    variant="circle"
                  />
                </span>
                <Button
                  variant="surface"
                  class="hs-dir-name"
                  aria-label={`Select ${row.player.displayName} for scouting panel`}
                  aria-pressed={isSelected}
                  onclick={() => selectRow(row.player.playerId)}
                >
                  <strong>{row.player.displayName}</strong>
                  {#if row.isUserPlayer}
                    <span class="hs-dir-you">You</span>
                  {/if}
                  {#if row.onTradeBlock}
                    <Badge tone="accent">Trade block</Badge>
                  {/if}
                  {#if row.injuredGamesRemaining > 0}
                    <Badge tone="negative">Out ~{row.injuredGamesRemaining}G</Badge>
                  {/if}
                </Button>
                <button
                  type="button"
                  class="hs-dir-watch"
                  data-active={watched ? 'true' : undefined}
                  aria-pressed={watched}
                  aria-label={watched ? `Remove ${row.player.displayName} from watchlist` : `Watch ${row.player.displayName}`}
                  onclick={() => controller.toggleWatchedPlayer(row.player.playerId)}
                >
                  <Star size={14} fill={watched ? 'currentColor' : 'none'} aria-hidden="true" />
                </button>
              </span>
              <span class="hs-dir-team">
                {#if row.isFreeAgent}
                  Unsigned
                {:else}
                  <Button
                    variant="surface"
                    class="hs-dir-team-link"
                    aria-label={`View ${row.teamName} team sheet`}
                    onclick={() => onTeamSelect(row.player.teamId)}
                  >
                    {row.teamAbbreviation}
                  </Button>
                {/if}
              </span>
              <span>{row.primaryPosition}</span>
              <span class="tabular-nums">{row.age}</span>
              <span class="hs-dir-ovr tabular-nums">{row.overall}</span>
              <span class="hs-dir-col-wide tabular-nums">{fmt(row.perGame?.pointsPerGame)}</span>
              <span class="hs-dir-col-wide tabular-nums">{fmt(row.perGame?.reboundsPerGame)}</span>
              <span class="hs-dir-col-wide tabular-nums">{fmt(row.perGame?.assistsPerGame)}</span>
              <span class="hs-dir-col-salary tabular-nums">
                {formatMoneyForScenario(row.salaryDollars, run.header.scenarioId)}
                {#if !row.isUserPlayer && !row.isFreeAgent}
                  <Button
                    variant="surface"
                    class="hs-dir-trade"
                    disabled={!tradeOpen}
                    title={tradeOpen ? `Explore trade for ${row.player.displayName}` : 'Trade window closed'}
                    aria-label={`Explore trade for ${row.player.displayName}`}
                    onclick={() => exploreTrade(row.player.playerId)}
                  >
                    <ArrowLeftRight size={13} aria-hidden="true" />
                  </Button>
                {/if}
              </span>
            </div>
          {/each}
        </div>

        {#if filtered.length > visibleCount}
          <div class="flex justify-center">
            <Button size="sm" tone="secondary" onclick={() => (visibleCount += 80)}>
              <ChevronDown size={14} aria-hidden="true" /> Show more ({filtered.length - visibleCount} left)
            </Button>
          </div>
        {/if}

        {#if retiredRows.length > 0}
          <div class="hs-dir-retired">
            <p class="hs-label m-0 text-[var(--hs-rim-text)]">Retired legends still in the books</p>
            {#each retiredRows as record (record.playerId)}
              <p class="m-0 text-sm text-[var(--hs-muted)]">
                <button
                  type="button"
                  class="hs-dir-retired-link"
                  aria-label={`View ${record.displayName} career profile`}
                  onclick={() => controller.openRetiredProfile(record.playerId)}
                >
                  <strong>{record.displayName}</strong>
                </button>
                · retired {record.retiredSeasonKey} · {record.careerTotals.regular.points.toLocaleString()} career points · {record
                  .careerTotals.championships} title{record.careerTotals.championships === 1 ? '' : 's'}
              </p>
            {/each}
          </div>
        {/if}
      {/if}
    </div>
  </div>
</Panel>

<style>
  .hs-dir-layout {
    display: grid;
    gap: 0.9rem;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
  }
  @media (min-width: 1080px) {
    .hs-dir-layout {
      grid-template-columns: minmax(0, 1.9fr) minmax(17rem, 1fr);
    }
    .hs-dir-spotlight {
      position: sticky;
      top: 0.75rem;
      order: 2;
    }
    .hs-dir-main {
      order: 1;
    }
  }
  .hs-dir-spotlight {
    min-width: 0;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 0.56rem;
    background:
      radial-gradient(80% 60% at 50% 0%, color-mix(in oklab, var(--hs-rim) 16%, transparent) 0%, transparent 65%),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
  }
  .hs-dir-spot-art {
    position: relative;
    display: grid;
    place-items: end center;
    height: 11rem;
    overflow: hidden;
    background: radial-gradient(70% 90% at 50% 100%, color-mix(in oklab, var(--hs-rim) 22%, transparent) 0%, transparent 70%);
  }
  .hs-dir-spot-art :global(.player-portrait) {
    height: 100%;
  }
  /* The well is wide and short, so the default cutout `cover` zoom crops
     everything below the forehead. Contain keeps the whole bust visible
     for transparent NBA cutouts; legacy framed JPEGs keep their fill. */
  .hs-dir-spot-art :global(.hs-portrait-img[data-nba='true']) {
    object-fit: contain;
    object-position: center bottom;
  }
  .hs-dir-spot-ovr {
    position: absolute;
    right: 0.7rem;
    bottom: 0.7rem;
    display: grid;
    place-items: center;
    border-radius: 999px;
    background: rgb(8 10 14 / 0.72);
  }
  .hs-dir-spot-body {
    display: grid;
    gap: 0.55rem;
    padding: 0.85rem 0.95rem 1rem;
  }
  .hs-dir-spot-name {
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 1.7rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--hs-ink);
  }
  .hs-dir-spot-meta {
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
    color: var(--hs-muted);
  }
  .hs-dir-spot-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .hs-dir-spot-stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.55rem 0.8rem;
    margin: 0.2rem 0 0;
    padding: 0.65rem 0;
    border-block: 1px solid var(--hs-line-soft);
  }
  .hs-dir-spot-stats div {
    display: grid;
    gap: 0.1rem;
  }
  .hs-dir-spot-stats dt {
    font-family: var(--hs-font-mono);
    font-size: 0.66rem;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: var(--hs-muted);
  }
  .hs-dir-spot-stats dd {
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-dir-spot-contract {
    margin: 0;
    font-family: var(--hs-font-mono);
    font-size: 0.78rem;
    line-height: 1.5;
    color: var(--hs-muted);
  }
  .hs-dir-spot-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .hs-dir-spot-empty {
    margin: 0;
    padding: 1rem;
    font-size: 0.88rem;
    color: var(--hs-muted);
  }
  .hs-dir-preset-groups {
    display: grid;
    gap: 0.4rem;
  }
  .hs-dir-preset-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.7rem;
  }
  .hs-dir-preset-label {
    flex: none;
    width: 9.5rem;
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: var(--hs-dim);
  }
  .hs-dir-presets {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .hs-dir-filters {
    display: grid;
    gap: 0.5rem;
    grid-template-columns: repeat(auto-fit, minmax(9.5rem, 1fr));
    align-items: end;
  }
  .hs-dir-select {
    min-height: 2.5rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.45rem;
    background: rgb(8 10 14 / 0.5);
    color: var(--hs-ink);
    font: inherit;
    font-size: 0.8rem;
    font-weight: 600;
    padding: 0.45rem 0.55rem;
    width: 100%;
  }
  .hs-dir-select:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }
  .hs-dir-table {
    min-width: 0;
  }
  .hs-dir-row {
    display: grid;
    align-items: center;
    gap: 0.5rem;
    grid-template-columns: minmax(0, 1.7fr) 3.4rem 2.6rem 2.4rem 2.6rem 3.6rem 3.6rem 3.6rem 7.5rem;
    padding: 0.42rem 0.35rem;
    border-bottom: 1px solid var(--hs-line-soft);
    font-size: 0.82rem;
    color: var(--hs-muted);
  }
  .hs-dir-row[data-user='true'] {
    background: color-mix(in oklab, var(--hs-select) 7%, transparent);
  }
  .hs-dir-row[data-selected='true'] {
    background: color-mix(in oklab, var(--hs-select) 12%, transparent);
    box-shadow: inset 2px 0 0 var(--hs-select);
  }
  .hs-dir-head {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .hs-dir-player {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }
  .hs-dir-face {
    display: grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    flex: none;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(25 30 40 / 0.9);
  }
  :global(.hs-dir-name) {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    padding: 0.1rem 0.2rem;
  }
  :global(.hs-dir-name strong) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.85rem;
  }
  :global(.hs-dir-name:hover strong) {
    text-decoration: underline;
  }
  .hs-dir-you {
    flex: none;
    padding: 0.08rem 0.32rem;
    border-radius: 999px;
    background: var(--hs-select);
    color: var(--hs-select-ink);
    font-size: 0.56rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .hs-dir-watch {
    display: grid;
    place-items: center;
    flex: none;
    width: 1.9rem;
    height: 1.9rem;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--hs-dim);
    cursor: pointer;
  }
  .hs-dir-watch:hover {
    color: var(--hs-ink);
  }
  .hs-dir-watch[data-active='true'] {
    color: var(--hs-gold-bright);
  }
  :global(.hs-dir-team-link) {
    border: 0;
    background: transparent;
    color: var(--hs-rim-text);
    font: inherit;
    font-weight: 700;
    cursor: pointer;
    padding: 0.1rem 0.2rem;
  }
  :global(.hs-dir-team-link:hover) {
    text-decoration: underline;
  }
  .hs-dir-ovr {
    color: var(--hs-ink);
    font-weight: 800;
  }
  .hs-dir-col-salary {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    justify-content: flex-end;
  }
  :global(.hs-dir-trade) {
    display: inline-grid;
    place-items: center;
    width: 1.8rem;
    height: 1.8rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(8 10 14 / 0.5);
    color: var(--hs-rim-text);
    cursor: pointer;
  }
  :global(.hs-dir-trade:disabled) {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .hs-dir-retired {
    display: grid;
    gap: 0.3rem;
    border-top: 1px solid var(--hs-line-soft);
    padding-top: 0.6rem;
  }
  .hs-dir-retired-link {
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    cursor: pointer;
    font: inherit;
    padding: 0;
  }
  .hs-dir-retired-link:hover {
    text-decoration: underline;
  }
  @media (max-width: 820px) {
    .hs-dir-row {
      grid-template-columns: minmax(0, 1.7fr) 3.2rem 2.4rem 2.2rem 2.6rem 6.8rem;
    }
    .hs-dir-col-wide {
      display: none;
    }
  }
  @media (max-width: 520px) {
    /* Five tracks for the five visible columns (player/team/pos/age/OVR):
       with only four, OVR wrapped under the avatar. Salary stays hidden;
       the row watch star hides too (watching stays in the spotlight) so
       the name column keeps its width. */
    .hs-dir-row {
      grid-template-columns: minmax(0, 1.7fr) 2.8rem 2.4rem 2.2rem 2.6rem;
    }
    .hs-dir-col-salary {
      display: none;
    }
    .hs-dir-watch {
      display: none;
    }
    .hs-dir-preset-label {
      width: auto;
    }
  }
</style>
