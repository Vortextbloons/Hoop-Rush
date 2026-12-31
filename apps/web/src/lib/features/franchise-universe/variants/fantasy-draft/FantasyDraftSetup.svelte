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
  import { formatMillions, oneDecimal } from '#lib/format.js';
  import DraftActionBar from '#lib/components/basketball/draft/DraftActionBar.svelte';
  import DraftProspectRow from '#lib/components/basketball/draft/DraftProspectRow.svelte';
  import DraftTeamPlate from '#lib/components/basketball/draft/DraftTeamPlate.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import FilterBar from '#lib/components/ui/FilterBar.svelte';
  import { isDarkLogoTeam, teamColorsOf } from '../../universe-presentation.js';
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
    UniverseSeasonPlayer,
    UniverseSetupComponentProps,
    UniverseSetupTeam,
    UniverseStartingSeason,
  } from '../../entry/universe-types.js';

  const VISIBLE_LIMIT = 80;

  let { controller, onstart, onteamchange }: UniverseSetupComponentProps = $props();

  let seasons = $state<readonly UniverseStartingSeason[]>([]);
  let loading = $state(true);
  let loadError = $state<string | null>(null);
  let seasonKey = $state('');
  let userTeamId = $state('');
  let players = $state<readonly UniverseSeasonPlayer[]>([]);
  let playersLoading = $state(false);
  let playersError = $state<string | null>(null);
  let pickedIds = $state<readonly string[]>([]);
  let query = $state('');
  let positionFilter = $state<FantasyDraftPositionFilter>('all');
  let playersRequest = 0;
  let clearOpen = $state(false);

  const teams = $derived(seasons.find((s) => s.seasonKey === seasonKey)?.teams ?? []);
  const selectedTeam = $derived.by((): UniverseSetupTeam | null => {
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
  const filtered = $derived(filterFantasyPool(players, query, positionFilter));
  const visiblePlayers = $derived(filtered.slice(0, VISIBLE_LIMIT));
  const filteredCount = $derived(filtered.length);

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
  function slotLabel(player: UniverseSeasonPlayer): string {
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

  function teamSnapshot(season: string, teamId: string): UniverseSetupTeam | null {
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
        <FilterBar
          bind:search={query}
          searchLabel="Search players"
          searchPlaceholder="Search by name or team…"
          optionsLabel="Filter by position"
          options={[
            { value: 'all' as const, label: 'All · ' + String(players.length) },
            ...FANTASY_DRAFT_SLOTS.map((slot) => ({
              value: slot,
              label: slot + ' · ' + String(poolCounts[slot]),
            })),
          ]}
          value={positionFilter}
          onchange={(next) => (positionFilter = next)}
        />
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
          <ul
            class="hs-fantasy-pool grid max-h-[24rem] gap-2 overflow-y-auto pr-1"
            aria-label="Available players"
          >
            {#each visiblePlayers as player (player.playerId)}
              <li>
                <DraftProspectRow
                  title={player.displayName}
                  picked={isPicked(player.playerId)}
                  aria-pressed={isPicked(player.playerId)}
                  aria-label={`${isPicked(player.playerId) ? 'Remove' : 'Draft'} ${player.displayName}, ${slotLabel(player)}, overall ${String(player.overall)}`}
                  disabled={!isPicked(player.playerId) &&
                    pickedIds.length >= FANTASY_DRAFT_REQUIRED_PICKS}
                  onclick={() => toggle(player.playerId)}
                >
                  {#snippet leading()}
                    <DraftTeamPlate size="xs" dark={isDarkLogoTeam(player.teamId)}>
                      <TeamLogo
                        franchiseId={player.teamId}
                        team={teamIdentity(player.teamId)}
                        {seasonKey}
                        size="xs"
                      />
                    </DraftTeamPlate>
                  {/snippet}
                  {#snippet meta()}
                    {slotLabel(player)} · {teamNameOf(player.teamId)}
                  {/snippet}
                  {#snippet trailing()}
                    <span class="grid justify-items-end leading-none">
                      <span class="hs-num text-lg font-extrabold">{player.overall}</span>
                      {#if player.salaryDollars !== undefined}
                        <span class="hs-type-label text-[var(--hs-muted)]"
                          >{formatMillions(player.salaryDollars)}</span
                        >
                      {/if}
                    </span>
                    {#if isPicked(player.playerId)}
                      <Check size={16} aria-hidden="true" />
                    {/if}
                  {/snippet}
                </DraftProspectRow>
              </li>
            {/each}
          </ul>
          {#if filteredCount === 0}
            <EmptyState
              surface="none"
              title="No matching players"
              retryLabel="Clear filters"
              retry={() => {
                query = '';
                positionFilter = 'all';
              }}
            />
          {:else if filteredCount > visiblePlayers.length}
            <p class="hs-body m-0">
              Showing the top {visiblePlayers.length} of {filteredCount} — narrow the search or position
              to find a player.
            </p>
          {/if}
        {/if}
      </section>

      <Panel as="section" padding="sm" class="grid gap-3" aria-label="Your twelve">
        {#if selectedTeam}
          <div class="hs-fantasy-team-head">
            <DraftTeamPlate size="lg" dark={isDarkLogoTeam(selectedTeam.teamId)}>
              <TeamLogo
                franchiseId={selectedTeam.teamId}
                team={teamIdentity(selectedTeam.teamId)}
                {seasonKey}
                size="sm"
              />
            </DraftTeamPlate>
            <span class="min-w-0">
              <strong
                class="block truncate font-display text-lg leading-none font-extrabold uppercase"
              >
                {selectedTeam.name}
              </strong>
              <span class="hs-mono-num hs-type-label text-[var(--hs-muted)]">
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
            <Badge tone="accent">Avg {oneDecimal(summary.averageOverall)}</Badge>
          {/if}
          {#if pickedIds.length > 0}
            <Button size="sm" tone="ghost" onclick={() => (clearOpen = true)}>
              <RotateCcw size={14} aria-hidden="true" /> Clear
            </Button>
          {/if}
        </div>

        {#if payrollKnown}
          <div class="grid gap-1" aria-label="Projected payroll">
            <p class="hs-mono-num m-0 hs-type-label text-[var(--hs-muted)]">
              Drafted payroll <strong class="text-[var(--hs-ink)]">
                {formatMillions(pickedPayroll)}
              </strong>
              · Cap line {formatMillions(OFFSEASON_CAP_LINE_DOLLARS)}
            </p>
            {#if overCapLine}
              <p class="m-0 hs-type-label font-semibold text-[var(--hs-bad)]" role="note">
                Over the cap line — apron trade limits and frozen-pick rules will apply all season.
              </p>
            {/if}
          </div>
        {/if}

        {#if summary.picked.length > 0}
          <div class="grid gap-1.5" aria-label="Position coverage">
            {#each FANTASY_DRAFT_SLOTS as slot (slot)}
              <div class="flex items-center gap-2 hs-type-ui">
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
        {/if}
        {#if summary.picked.length === 0}
          <p class="hs-body m-0">Tap any player in the pool to draft them here.</p>
        {:else}
          <ul class="grid gap-1.5" aria-label="Drafted players">
            {#each summary.picked as player (player.playerId)}
              <li>
                <DraftProspectRow title={player.displayName}>
                  {#snippet meta()}
                    {slotLabel(player)} · {player.overall}{starterIds.has(player.playerId)
                      ? ' · starting five preview'
                      : ''}
                  {/snippet}
                  {#snippet trailing()}
                    <Button
                      size="sm"
                      tone="ghost"
                      aria-label={`Remove ${player.displayName}`}
                      onclick={() => toggle(player.playerId)}
                    >
                      <X size={14} aria-hidden="true" />
                    </Button>
                  {/snippet}
                </DraftProspectRow>
              </li>
            {/each}
          </ul>
        {/if}
      </Panel>
    </div>

    {#snippet startIcon()}
      <ArrowRight size={16} aria-hidden="true" />
    {/snippet}
    <DraftActionBar
      align="start"
      primaryWidth="100%"
      hint={startHint}
      primary={{
        label: 'Start fantasy draft',
        icon: startIcon,
        loading: controller.busy,
        disabled: !canStart,
        onclick: start,
      }}
    />
  {/if}
</div>

<ConfirmDialog
  open={clearOpen}
  onOpenChange={(open) => (clearOpen = open)}
  title="Clear your twelve?"
  description="All {pickedIds.length} drafted players will be removed. This cannot be undone."
  confirmLabel="Clear picks"
  cancelLabel="Keep picks"
  onConfirm={() => {
    clearOpen = false;
    pickedIds = [];
  }}
/>

<style>
  .hs-fantasy-team-head {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
    padding-bottom: 0.7rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  /* Phones: the pool scrolls in a viewport-relative window so the
     "Your twelve" panel and Start button stay within easy reach. */
  @media (max-width: 639px) {
    .hs-fantasy-pool {
      max-height: 40dvh;
      padding-right: 0;
    }
  }
</style>
