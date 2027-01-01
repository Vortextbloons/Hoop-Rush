<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import { ArrowRight, Search } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import { useUniverseController } from './universe-context.js';
  import { appearanceWithTeamJersey, teamIdentityOf } from './universe-presentation.js';
  import {
    loadSearchRecents,
    saveSearchRecent,
    searchUniversePlayers,
    searchUniverseTeams,
    type UniverseSearchHit,
  } from './universe-search.ts';

  /**
   * Global quick search: Ctrl/Cmd+K (or `/`) from anywhere in the hub, a
   * header button on desktop, and a full-width sheet on phones. Partial
   * names match accent-insensitively across rosters, free agents, and
   * retired records; team names/abbreviations match too.
   */
  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();
  let query = $state('');
  let recents = $state<readonly string[]>(loadSearchRecents());
  let inputEl = $state<HTMLInputElement | null>(null);

  $effect(() => {
    if (controller.searchOpen) {
      if (query === '') recents = loadSearchRecents();
      queueMicrotask(() => inputEl?.focus());
    }
  });

  const playerHits = $derived(searchUniversePlayers(run, query, 8));
  const teamHits = $derived(searchUniverseTeams(run, query, 4));
  const watchedPlayers = $derived.by(() => {
    if (query.trim() !== '') return [];
    const byId = new Map<string, UniverseState['players'][number]>();
    for (const player of [...run.players, ...run.freeAgentPlayers]) byId.set(player.playerId, player);
    return controller.watchlistIds.map((id) => byId.get(id)).filter((player) => player !== undefined);
  });

  function remember(term: string): void {
    recents = saveSearchRecent(term);
  }

  function openPlayer(hit: UniverseSearchHit): void {
    remember(query.trim() === '' ? hitName(hit) : query);
    controller.setSearchOpen(false);
    query = '';
    if (hit.kind === 'player') {
      controller.openPlayerProfile(hit.player.playerId);
    } else {
      controller.openRetiredProfile(hit.record.playerId);
    }
  }

  function hitName(hit: UniverseSearchHit): string {
    return hit.kind === 'player' ? hit.player.displayName : hit.record.displayName;
  }

  function openTeam(teamId: string): void {
    remember(query);
    controller.setSearchOpen(false);
    query = '';
    controller.requestTeamSheet(teamId);
  }

  function openDirectory(): void {
    remember(query);
    controller.setSearchOpen(false);
    query = '';
    controller.requestLeagueSection('players');
  }

  const standingsByTeam = $derived.by(() => {
    const map = new Map<string, string>();
    const standings = controller.standings;
    if (standings !== null) {
      for (const row of [...standings.east, ...standings.west]) {
        map.set(row.teamId, `${row.wins}–${row.losses}`);
      }
    }
    return map;
  });
</script>

<DialogShell
  open={controller.searchOpen}
  onOpenChange={(open) => controller.setSearchOpen(open)}
  layout="sheet"
  size="lg"
  grabHandle
  contentClass="hs-dialog hs-theme hs-search-palette"
  overlayClass="hs-dialog-overlay"
  closeLabel="Close player search"
>
  {#snippet header()}
    <div class="min-w-0">
      <p class="m-0 text-xs font-semibold text-[var(--hs-muted)]">Find anybody in the league</p>
      <h3 class="m-0 font-display text-xl leading-tight font-extrabold break-words uppercase">Search</h3>
    </div>
  {/snippet}

  <div class="hs-search-body">
    <label class="hs-search-field">
      <Search size={17} aria-hidden="true" />
      <input
        bind:this={inputEl}
        bind:value={query}
        type="search"
        placeholder="Search players or teams…"
        aria-label="Search players or teams"
        autocomplete="off"
      />
      <kbd aria-hidden="true">Esc</kbd>
    </label>

    {#if query.trim() === ''}
      {#if recents.length > 0}
        <div>
          <p class="hs-label m-0 mb-1.5">Recent searches</p>
          <div class="hs-search-recents">
            {#each recents as recent (recent)}
              <button type="button" class="hs-search-recent" onclick={() => (query = recent)}>{recent}</button>
            {/each}
          </div>
        </div>
      {/if}
      {#if watchedPlayers.length > 0}
        <div>
          <p class="hs-label m-0 mb-1.5">Your watchlist</p>
          <div class="hs-search-list">
            {#each watchedPlayers as player (player.playerId)}
              <button
                type="button"
                class="hs-search-row"
                onclick={() =>
                  openPlayer({ kind: 'player', player, team: run.teams.find((t) => t.teamId === player.teamId) ?? null, perGame: null })}
              >
                <PlayerPortrait
                  playerId={player.playerId}
                  displayName={player.displayName}
                  appearance={appearanceWithTeamJersey(player)}
                  variant="circle"
                />
                <span class="hs-search-main">
                  <strong>{player.displayName}</strong>
                  <span>{formatPositions(player.positions.playable)} · {Math.round(player.summaryRatings.overallRating)} OVR</span>
                </span>
              </button>
            {/each}
          </div>
        </div>
      {/if}
      <p class="m-0 text-xs text-[var(--hs-muted)]">
        Try a last name, a team abbreviation, or a free agent. Press <kbd>Ctrl</kbd> + <kbd>K</kbd> from anywhere.
      </p>
    {:else if playerHits.length === 0 && teamHits.length === 0}
      <p class="m-0 text-sm text-[var(--hs-muted)]">No players or teams match “{query.trim()}”.</p>
    {:else}
      {#if playerHits.length > 0}
        <div>
          <p class="hs-label m-0 mb-1.5">Players</p>
          <div class="hs-search-list">
            {#each playerHits as hit (hit.kind === 'player' ? hit.player.playerId : hit.record.playerId)}
              {#if hit.kind === 'player'}
                <button type="button" class="hs-search-row" onclick={() => openPlayer(hit)}>
                  <PlayerPortrait
                    playerId={hit.player.playerId}
                    displayName={hit.player.displayName}
                    appearance={appearanceWithTeamJersey(hit.player)}
                    variant="circle"
                  />
                  <span class="hs-search-main">
                    <strong>{hit.player.displayName}</strong>
                    <span>
                      {hit.team?.abbreviation ?? 'FA'} · {formatPositions(hit.player.positions.playable)}{#if hit.perGame !== null}
                        · {hit.perGame.pointsPerGame.toFixed(1)} PPG{/if}
                    </span>
                  </span>
                  <span class="hs-search-ovr">{Math.round(hit.player.summaryRatings.overallRating)}</span>
                </button>
              {:else}
                <button type="button" class="hs-search-row" onclick={() => openPlayer(hit)}>
                  <span class="hs-search-main">
                    <strong>{hit.record.displayName}</strong>
                    <span>
                      Retired {hit.record.retiredSeasonKey} · {hit.record.careerTotals.regular.points.toLocaleString()} career points
                    </span>
                  </span>
                  <span class="hs-search-ovr">{hit.record.overall}</span>
                </button>
              {/if}
            {/each}
          </div>
        </div>
      {/if}
      {#if teamHits.length > 0}
        <div>
          <p class="hs-label m-0 mb-1.5">Teams</p>
          <div class="hs-search-list">
            {#each teamHits as hit (hit.team.teamId)}
              <button type="button" class="hs-search-row" onclick={() => openTeam(hit.team.teamId)}>
                <TeamLogo team={teamIdentityOf(hit.team)} seasonKey={run.seasonKey} size="sm" />
                <span class="hs-search-main">
                  <strong>{hit.team.displayName}</strong>
                  <span>{standingsByTeam.get(hit.team.teamId) ?? `${hit.team.conference === 'east' ? 'East' : 'West'}ern Conference`}</span>
                </span>
              </button>
            {/each}
          </div>
        </div>
      {/if}
      <button type="button" class="hs-search-all" onclick={openDirectory}>
        View all player results <ArrowRight size={14} aria-hidden="true" />
      </button>
    {/if}
  </div>
</DialogShell>

<style>
  .hs-search-body {
    display: grid;
    gap: 0.9rem;
    min-width: 0;
  }
  .hs-search-field {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-height: 3rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.65rem;
    background: rgb(8 10 14 / 0.55);
    color: var(--hs-dim);
    padding: 0 0.7rem;
  }
  .hs-search-field:focus-within {
    border-color: var(--hs-select);
    outline: 2px solid color-mix(in oklab, var(--hs-select) 45%, transparent);
    outline-offset: 1px;
  }
  .hs-search-field input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    font-size: 1rem;
    outline: none;
  }
  .hs-search-field kbd,
  .hs-search-body kbd {
    border: 1px solid var(--hs-line);
    border-radius: 0.3rem;
    padding: 0.1rem 0.4rem;
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    color: var(--hs-dim);
  }
  .hs-search-recents {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .hs-search-recent {
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(8 10 14 / 0.45);
    color: var(--hs-ink);
    cursor: pointer;
    font: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    padding: 0.35rem 0.7rem;
  }
  .hs-search-recent:hover {
    border-color: var(--hs-select);
  }
  .hs-search-list {
    display: grid;
  }
  .hs-search-row {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    width: 100%;
    min-height: 3.25rem;
    border: 0;
    border-bottom: 1px solid var(--hs-line-soft);
    background: transparent;
    color: var(--hs-ink);
    cursor: pointer;
    text-align: left;
    padding: 0.45rem 0.4rem;
    font: inherit;
  }
  .hs-search-row:hover {
    background: rgb(243 241 235 / 0.05);
  }
  .hs-search-row :global(.hs-portrait) {
    width: 2.2rem;
    height: 2.2rem;
    flex: none;
  }
  .hs-search-main {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
    flex: 1;
  }
  .hs-search-main strong {
    overflow: hidden;
    font-size: 0.92rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-search-main span {
    font-size: 0.74rem;
    color: var(--hs-muted);
  }
  .hs-search-ovr {
    font-family: var(--hs-font-display);
    font-size: 1.15rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: var(--hs-rim-text);
  }
  .hs-search-all {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    justify-self: start;
    border: 0;
    background: transparent;
    color: var(--hs-rim-text);
    cursor: pointer;
    font: inherit;
    font-size: 0.82rem;
    font-weight: 700;
    padding: 0.25rem 0.2rem;
  }
  .hs-search-all:hover {
    text-decoration: underline;
  }
</style>
