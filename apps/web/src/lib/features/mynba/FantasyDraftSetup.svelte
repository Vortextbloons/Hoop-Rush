<script lang="ts">
  import { onMount } from 'svelte';
  import { ArrowRight, Check, RotateCcw, X } from '@lucide/svelte';
  import {
    OFFSEASON_CAP_LINE_DOLLARS,
    franchiseAbbreviation,
    franchiseIdSchema,
    playerIdSchema,
    seasonKeySchema,
  } from '@hoop-rush/data-contracts';
  import { formatMillions } from '#lib/format.js';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import { isDarkLogoTeam, teamColorsOf } from '../hot-seat/hot-seat-presentation.js';
  import {
    FANTASY_DRAFT_REQUIRED_PICKS,
    FANTASY_DRAFT_SLOTS,
    fantasySlotPoolCounts,
    filterFantasyPool,
    summarizeFantasySelection,
    toggleFantasyPick,
    type FantasyDraftPositionFilter,
  } from './fantasy-draft-selection.js';
  import type {
    MyNbaSeasonPlayer,
    MyNbaSetupComponentProps,
    MyNbaSetupTeam,
    MyNbaStartingSeason,
  } from './my-nba-types.js';

  const VISIBLE_LIMIT = 80;

  let { controller, onstart, onteamchange }: MyNbaSetupComponentProps = $props();

  let seasons = $state<readonly MyNbaStartingSeason[]>([]);
  let loading = $state(true);
  let loadError = $state<string | null>(null);
  let seasonKey = $state('');
  let userTeamId = $state('');
  let players = $state<readonly MyNbaSeasonPlayer[]>([]);
  let playersLoading = $state(false);
  let playersError = $state<string | null>(null);
  let pickedIds = $state<readonly string[]>([]);
  let query = $state('');
  let positionFilter = $state<FantasyDraftPositionFilter>('all');
  let playersRequest = 0;

  const teams = $derived(seasons.find((s) => s.seasonKey === seasonKey)?.teams ?? []);
  const selectedTeam = $derived.by((): MyNbaSetupTeam | null => {
    const team = teams.find((entry) => entry.teamId === userTeamId);
    return team !== undefined && seasonKey.length > 0
      ? { teamId: team.teamId, name: team.name, seasonKey }
      : null;
  });
  const summary = $derived(summarizeFantasySelection(players, pickedIds));
  /** Projected payroll of the drafted twelve vs the sim cap line (salaries come from the worker pool). */
  const pickedPayroll = $derived(
    summary.picked.reduce((sum, player) => sum + (player.salaryDollars ?? 0), 0),
  );
  const payrollKnown = $derived(
    summary.picked.length > 0 &&
      summary.picked.every((player) => player.salaryDollars !== undefined),
  );
  const overCapLine = $derived(payrollKnown && pickedPayroll > OFFSEASON_CAP_LINE_DOLLARS);
  const starterIds = $derived(new Set(summary.previewStarters.map((p) => p.playerId)));
  const poolCounts = $derived(fantasySlotPoolCounts(players));
  const visiblePlayers = $derived(
    filterFantasyPool(players, query, positionFilter).slice(0, VISIBLE_LIMIT),
  );
  const filteredCount = $derived(filterFantasyPool(players, query, positionFilter).length);
  const picksRemaining = $derived(FANTASY_DRAFT_REQUIRED_PICKS - pickedIds.length);
  const canStart = $derived(
    seasonKey.length > 0 && userTeamId.length > 0 && summary.complete && !controller.busy,
  );
  const startHint = $derived.by(() => {
    if (picksRemaining > 0) {
      return `Draft ${String(picksRemaining)} more ${picksRemaining === 1 ? 'player' : 'players'} to reach ${String(FANTASY_DRAFT_REQUIRED_PICKS)}.`;
    }
    if (!summary.canFieldFive) {
      return summary.missingSlots.length > 0
        ? `No picked player can cover ${summary.missingSlots.join(', ')} — swap a pick so every spot has a playable starter.`
        : 'These twelve cannot field five distinct starters — swap a pick so each spot gets its own playable starter.';
    }
    return 'Your twelve is legal. Name the save above and start the season.';
  });

  function teamNameOf(teamId: string): string {
    return teams.find((team) => team.teamId === teamId)?.name ?? teamId;
  }

  /** Primary position plus any other playable slots, e.g. "SG (PG)". */
  function slotLabel(player: MyNbaSeasonPlayer): string {
    const extra = player.playable.filter((slot) => slot !== player.position);
    return extra.length > 0 ? `${player.position} (${extra.join('/')})` : player.position;
  }

  async function loadPlayersForSeason(key: string): Promise<void> {
    const request = (playersRequest += 1);
    players = [];
    pickedIds = [];
    if (key.length === 0) return;
    playersLoading = true;
    playersError = null;
    try {
      const rows = await controller.listDraftPlayers(key);
      if (request !== playersRequest) return;
      players = rows;
    } catch (cause) {
      if (request !== playersRequest) return;
      playersError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (request === playersRequest) playersLoading = false;
    }
  }

  async function load(): Promise<void> {
    loading = true;
    loadError = null;
    onteamchange?.(null);
    try {
      seasons = await controller.listStartingSeasons();
      seasonKey = seasons[0]?.seasonKey ?? '';
      userTeamId = seasons[0]?.teams[0]?.teamId ?? '';
      onteamchange?.(teamSnapshot(seasonKey, userTeamId));
      await loadPlayersForSeason(seasonKey);
    } catch (cause) {
      loadError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    void load();
  });

  function teamIdentity(teamId: string) {
    return {
      teamId,
      abbreviation: franchiseAbbreviation(teamId),
      colors: teamColorsOf(teamId),
    };
  }

  function teamSnapshot(season: string, teamId: string): MyNbaSetupTeam | null {
    const team = seasons
      .find((entry) => entry.seasonKey === season)
      ?.teams.find((entry) => entry.teamId === teamId);
    return team !== undefined && season.length > 0
      ? { teamId: team.teamId, name: team.name, seasonKey: season }
      : null;
  }

  function onSeasonChange(next: string): void {
    seasonKey = next;
    userTeamId = seasons.find((s) => s.seasonKey === next)?.teams[0]?.teamId ?? '';
    onteamchange?.(teamSnapshot(seasonKey, userTeamId));
    void loadPlayersForSeason(next);
  }

  function onTeamChange(next: string): void {
    userTeamId = next;
    onteamchange?.(teamSnapshot(seasonKey, userTeamId));
  }

  function toggle(playerId: string): void {
    pickedIds = toggleFantasyPick(pickedIds, playerId);
  }

  function isPicked(playerId: string): boolean {
    return pickedIds.includes(playerId);
  }

  function start(): void {
    if (!canStart) return;
    // Pool rows and selects carry plain strings (validated upstream);
    // parse to the branded ids the setup contract requires. Throws only
    // on programmer error, since every value came from a validated list.
    onstart({
      kind: 'fantasy-draft',
      seasonKey: seasonKeySchema.parse(seasonKey),
      userTeamId: franchiseIdSchema.parse(userTeamId),
      playerIds: pickedIds.map((playerId) => playerIdSchema.parse(playerId)),
    });
  }
</script>

<div class="grid gap-4">
  <p class="hs-body m-0 max-w-[62ch]">
    Pick a season and team, then draft {FANTASY_DRAFT_REQUIRED_PICKS} players from that year onto your
    roster. Field a legal five from playable positions — the sim runs your twelve, ungraded, on your own
    clock.
  </p>

  {#if loading}
    <LoadingState variant="skeleton" lines={4} title="Loading seasons" />
  {:else if loadError !== null || seasons.length === 0}
    <EmptyState
      kind="error"
      title="Seasons could not be loaded"
      message={loadError ?? 'No starting seasons are available yet.'}
      retry={() => void load()}
      retryLabel="Reload seasons"
    />
  {:else}
    <div class="grid gap-3 sm:grid-cols-2">
      <Select
        label="Season"
        value={seasonKey}
        onchange={(e) => onSeasonChange(e.currentTarget.value)}
      >
        {#each seasons as season (season.seasonKey)}
          <option value={season.seasonKey}>{season.seasonKey}</option>
        {/each}
      </Select>
      <Select
        label="Your team"
        value={userTeamId}
        onchange={(e) => onTeamChange(e.currentTarget.value)}
      >
        {#each teams as team (team.teamId)}
          <option value={team.teamId}>{team.name}</option>
        {/each}
      </Select>
    </div>

    <div class="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
      <section class="grid min-w-0 gap-3" aria-label="Season player pool">
        <TextField
          label="Search players"
          type="search"
          bind:value={query}
          placeholder="Search by name or team…"
        />

        <div class="flex flex-wrap gap-1.5" role="group" aria-label="Filter by position">
          <button
            type="button"
            class="hs-fantasy-chip"
            aria-pressed={positionFilter === 'all'}
            data-active={positionFilter === 'all' ? 'true' : undefined}
            onclick={() => (positionFilter = 'all')}
          >
            All · {players.length}
          </button>
          {#each FANTASY_DRAFT_SLOTS as slot (slot)}
            <button
              type="button"
              class="hs-fantasy-chip"
              aria-pressed={positionFilter === slot}
              data-active={positionFilter === slot ? 'true' : undefined}
              onclick={() => (positionFilter = slot)}
            >
              {slot} · {poolCounts[slot]}
            </button>
          {/each}
        </div>

        {#if playersLoading}
          <LoadingState variant="skeleton" lines={4} title="Loading players" />
        {:else if playersError !== null}
          <Alert tone="danger" title="Players could not be loaded">
            {playersError}
            {#snippet actions()}
              <Button
                size="sm"
                tone="secondary"
                onclick={() => void loadPlayersForSeason(seasonKey)}
              >
                Try again
              </Button>
            {/snippet}
          </Alert>
        {:else if players.length === 0}
          <EmptyState
            title="No players for this season"
            message="Pick another season, or check back once the catalog finishes loading."
            surface="none"
          />
        {:else}
          <ul class="grid max-h-[24rem] gap-2 overflow-y-auto pr-1" aria-label="Available players">
            {#each visiblePlayers as player (player.playerId)}
              <li>
                <button
                  type="button"
                  aria-pressed={isPicked(player.playerId)}
                  aria-label={`${isPicked(player.playerId) ? 'Remove' : 'Draft'} ${player.displayName}, ${slotLabel(player)}, overall ${String(player.overall)}`}
                  disabled={!isPicked(player.playerId) &&
                    pickedIds.length >= FANTASY_DRAFT_REQUIRED_PICKS}
                  class="hs-fantasy-row"
                  data-picked={isPicked(player.playerId) ? 'true' : undefined}
                  onclick={() => toggle(player.playerId)}
                >
                  <span
                    class="hs-fantasy-team-logo"
                    data-plate={isDarkLogoTeam(player.teamId) ? 'true' : undefined}
                    aria-hidden="true"
                  >
                    <TeamLogo
                      franchiseId={player.teamId}
                      team={teamIdentity(player.teamId)}
                      {seasonKey}
                      size="xs"
                    />
                  </span>
                  <span class="min-w-0 flex-1 text-left">
                    <strong class="block truncate">{player.displayName}</strong>
                    <span class="hs-mono-num text-[0.75rem] text-[var(--hs-muted)]">
                      {slotLabel(player)} · {teamNameOf(player.teamId)}{player.salaryDollars !==
                      undefined
                        ? ` · ${formatMillions(player.salaryDollars)}`
                        : ''}
                    </span>
                  </span>
                  <span class="hs-num text-lg font-extrabold">{player.overall}</span>
                  {#if isPicked(player.playerId)}
                    <Check size={16} aria-hidden="true" />
                  {/if}
                </button>
              </li>
            {/each}
          </ul>
          {#if filteredCount === 0}
            <p class="hs-body m-0">No players match that search and position.</p>
          {:else if filteredCount > visiblePlayers.length}
            <p class="hs-body m-0">
              Showing the top {visiblePlayers.length} of {filteredCount} — narrow the search or position
              to find a player.
            </p>
          {/if}
        {/if}
      </section>

      <aside class="hs-fantasy-preview grid gap-3" aria-label="Your twelve">
        {#if selectedTeam}
          <div class="hs-fantasy-team-head">
            <span
              class="hs-fantasy-team-logo hs-fantasy-team-logo-lg"
              data-plate={isDarkLogoTeam(selectedTeam.teamId) ? 'true' : undefined}
              aria-hidden="true"
            >
              <TeamLogo
                franchiseId={selectedTeam.teamId}
                team={teamIdentity(selectedTeam.teamId)}
                {seasonKey}
                size="sm"
              />
            </span>
            <span class="min-w-0">
              <strong
                class="block truncate font-display text-lg leading-none font-extrabold uppercase"
              >
                {selectedTeam.name}
              </strong>
              <span class="hs-mono-num text-[0.75rem] text-[var(--hs-muted)]">
                {seasonKey} · Your franchise
              </span>
            </span>
          </div>
        {/if}
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="hs-num m-0 text-base font-extrabold">Your twelve</h3>
          <Badge tone={summary.complete ? 'positive' : 'neutral'}>
            {pickedIds.length} / {FANTASY_DRAFT_REQUIRED_PICKS}
          </Badge>
          {#if summary.averageOverall !== null}
            <Badge tone="accent">Avg {summary.averageOverall.toFixed(1)}</Badge>
          {/if}
          {#if pickedIds.length > 0}
            <Button
              size="sm"
              tone="ghost"
              onclick={() => {
                pickedIds = [];
              }}
            >
              <RotateCcw size={14} aria-hidden="true" /> Clear
            </Button>
          {/if}
        </div>

        {#if payrollKnown}
          <div class="grid gap-1" aria-label="Projected payroll">
            <p class="hs-mono-num m-0 text-[0.75rem] text-[var(--hs-muted)]">
              Drafted payroll <strong class="text-[var(--hs-ink)]">
                {formatMillions(pickedPayroll)}
              </strong>
              · Cap line {formatMillions(OFFSEASON_CAP_LINE_DOLLARS)}
            </p>
            {#if overCapLine}
              <p class="m-0 text-[0.75rem] font-semibold text-[var(--hs-bad)]" role="note">
                Over the cap line — apron trade limits and frozen-pick rules will apply all season.
              </p>
            {/if}
          </div>
        {/if}

        <div class="grid gap-1.5" aria-label="Position coverage">
          {#each FANTASY_DRAFT_SLOTS as slot (slot)}
            <div class="flex items-center gap-2 text-[0.8125rem]">
              <span class="hs-mono-num w-8 font-bold">{slot}</span>
              <span
                class="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full"
                style="background: var(--hs-surface-2)"
                aria-hidden="true"
              >
                <span
                  class="block h-full rounded-full"
                  style={`width: ${String(Math.min(100, summary.coverage[slot] * 34))}%; background: ${summary.coverage[slot] > 0 ? 'var(--hs-select)' : 'transparent'}`}
                ></span>
              </span>
              <span class="hs-mono-num w-16 text-right text-[var(--hs-muted)]">
                {summary.coverage[slot] > 0 ? `×${summary.coverage[slot]}` : 'missing'}
              </span>
            </div>
          {/each}
        </div>

        {#if summary.picked.length === 0}
          <p class="hs-body m-0">Tap any player in the pool to draft them here.</p>
        {:else}
          <ul class="grid gap-1.5" aria-label="Drafted players">
            {#each summary.picked as player (player.playerId)}
              <li class="flex items-center gap-2">
                <span class="min-w-0 flex-1">
                  <strong class="block truncate text-[0.875rem]">{player.displayName}</strong>
                  <span class="hs-mono-num text-[0.75rem] text-[var(--hs-muted)]">
                    {slotLabel(player)} · {player.overall}{starterIds.has(player.playerId)
                      ? ' · starting five preview'
                      : ''}
                  </span>
                </span>
                <button
                  type="button"
                  class="hs-fantasy-remove"
                  aria-label={`Remove ${player.displayName}`}
                  onclick={() => toggle(player.playerId)}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </aside>
    </div>

    <div class="grid gap-2">
      <Button tone="primary" loading={controller.busy} disabled={!canStart} onclick={start}>
        Start fantasy draft
        <ArrowRight size={16} aria-hidden="true" />
      </Button>
      <p class="hs-body m-0" aria-live="polite">{startHint}</p>
    </div>
  {/if}
</div>

<style>
  .hs-fantasy-row {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 0.75rem;
    padding: 0.6rem 0.85rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.4rem;
    background: var(--hs-surface-1);
    color: var(--hs-ink);
    cursor: pointer;
    transition:
      border-color 150ms ease,
      background-color 150ms ease;
  }

  .hs-fantasy-row:hover:not(:disabled) {
    border-color: var(--hs-line-strong);
    background: var(--hs-surface-2);
  }

  .hs-fantasy-row:focus-visible,
  .hs-fantasy-chip:focus-visible,
  .hs-fantasy-remove:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-fantasy-row[data-picked='true'] {
    border-color: var(--hs-select);
    box-shadow: inset 3px 0 0 var(--hs-select);
  }

  .hs-fantasy-row:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }

  .hs-fantasy-chip {
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: var(--hs-surface-1);
    color: var(--hs-muted);
    padding: 0.3rem 0.7rem;
    font-size: 0.8125rem;
    font-weight: 700;
    cursor: pointer;
  }

  .hs-fantasy-chip[data-active='true'] {
    border-color: var(--hs-select);
    color: var(--hs-ink);
    background: var(--hs-surface-2);
  }

  .hs-fantasy-preview {
    border: 1px solid var(--hs-line);
    border-radius: 0.5rem;
    background: var(--hs-surface-1);
    padding: 0.9rem;
  }

  .hs-fantasy-team-head {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
    padding-bottom: 0.7rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-fantasy-team-logo {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 2rem;
    height: 2rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: radial-gradient(circle at 36% 28%, rgb(243 241 235 / 0.14), rgb(8 10 14 / 0.3));
  }

  .hs-fantasy-team-logo[data-plate='true'] {
    border-color: rgb(255 255 255 / 0.4);
    background: #e7ebf2;
  }

  .hs-fantasy-team-logo-lg {
    width: 2.6rem;
    height: 2.6rem;
  }

  .hs-fantasy-team-logo :global(.team-logo[data-size='xs']) {
    width: 1.25rem;
    height: 1.25rem;
  }

  .hs-fantasy-team-logo :global(.team-logo[data-size='sm']) {
    width: 1.6rem;
    height: 1.6rem;
  }

  .hs-fantasy-remove {
    display: grid;
    place-items: center;
    width: 1.75rem;
    height: 1.75rem;
    flex-shrink: 0;
    border: 1px solid var(--hs-line);
    border-radius: 0.35rem;
    background: var(--hs-surface-2);
    color: var(--hs-muted);
    cursor: pointer;
  }

  .hs-fantasy-remove:hover {
    color: var(--hs-ink);
    border-color: var(--hs-line-strong);
  }
</style>
