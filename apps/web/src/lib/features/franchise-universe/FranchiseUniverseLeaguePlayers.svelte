<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, ChevronDown, Search, Star } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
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
  const retiredRows = $derived(
    includeRetired && query.trim() === '' && preset === null
      ? [...(run.retiredPlayers ?? [])].sort((a, b) => b.careerTotals.regular.points - a.careerTotals.regular.points).slice(0, 40)
      : [],
  );

  const hasFilters = $derived(
    query.trim() !== '' || teamId !== '' || position !== '' || preset !== null || freeAgentsOnly || rookiesOnly || injuredOnly,
  );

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

  const perGameText = (value: number | null | undefined): string => (value === null || value === undefined ? '—' : value.toFixed(1));
</script>

<Panel as="section" padding="md" class="hs-glass grid gap-3" aria-label="League player directory">
  <div class="flex flex-wrap items-start justify-between gap-2">
    <div class="min-w-0">
      <p class="hs-kicker">League · {run.seasonKey}</p>
      <h3 class="hs-heading m-0 mt-0.5">Players</h3>
      <p class="m-0 mt-1 text-xs text-[var(--hs-muted)]">
        Every rostered and unsigned player, sortable and filterable. Open anyone's profile; shop rivals during the window.
      </p>
    </div>
    <span class="hs-type-label font-semibold text-[var(--hs-dim)]">
      {filtered.length} player{filtered.length === 1 ? '' : 's'}
    </span>
  </div>

  <div class="hs-dir-presets" role="group" aria-label="Preset searches">
    {#each LEAGUE_DIRECTORY_PRESETS as option (option.id)}
      <Button
        variant="chip"
        data-active={preset === option.id ? 'true' : undefined}
        aria-pressed={preset === option.id}
        onclick={() => {
          preset = preset === option.id ? null : option.id;
          visibleCount = 80;
        }}
      >
        {option.label}
      </Button>
    {/each}
  </div>

  <div class="hs-dir-filters">
    <TextField
      label="Search players"
      type="search"
      size="sm"
      hideLabel
      placeholder="Search the league…"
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
    <div class="hs-dir-toggles">
      <Button
        variant="chip"
        data-active={freeAgentsOnly ? 'true' : undefined}
        aria-pressed={freeAgentsOnly}
        onclick={() => (freeAgentsOnly = !freeAgentsOnly)}
      >
        Free agents
      </Button>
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
        data-active={injuredOnly ? 'true' : undefined}
        aria-pressed={injuredOnly}
        onclick={() => (injuredOnly = !injuredOnly)}
      >
        Injured
      </Button>
      <Button
        variant="chip"
        data-active={includeRetired ? 'true' : undefined}
        aria-pressed={includeRetired}
        onclick={() => (includeRetired = !includeRetired)}
      >
        Include retired
      </Button>
      {#if hasFilters}
        <Button variant="chip" onclick={clearFilters}>Clear all</Button>
      {/if}
    </div>
  </div>

  {#if filtered.length === 0 && retiredRows.length === 0}
    <EmptyState
      surface="none"
      title="No players match those filters"
      message="Try a preset, clear the filters, or search a different name."
      actions={hasFilters ? clearFiltersAction : null}
    />
    {#snippet clearFiltersAction()}
      <Button size="sm" tone="secondary" onclick={clearFilters}>Clear filters</Button>
    {/snippet}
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
        <div class="hs-dir-row" role="row" data-user={row.isUserPlayer ? 'true' : undefined}>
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
              aria-label={`View ${row.player.displayName} profile`}
              onclick={() => controller.openPlayerProfile(row.player.playerId)}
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
          <span class="hs-dir-col-wide tabular-nums">{perGameText(row.perGame?.pointsPerGame)}</span>
          <span class="hs-dir-col-wide tabular-nums">{perGameText(row.perGame?.reboundsPerGame)}</span>
          <span class="hs-dir-col-wide tabular-nums">{perGameText(row.perGame?.assistsPerGame)}</span>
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
            · retired {record.retiredSeasonKey} · {record.careerTotals.regular.points.toLocaleString()} career points ·
            {record.careerTotals.championships} title{record.careerTotals.championships === 1 ? '' : 's'}
          </p>
        {/each}
      </div>
    {/if}
  {/if}
</Panel>

<style>
  .hs-dir-presets,
  .hs-dir-toggles {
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
    .hs-dir-row {
      grid-template-columns: minmax(0, 1.7fr) 3rem 2.4rem 2.4rem;
    }
    .hs-dir-col-salary {
      display: none;
    }
  }
</style>
