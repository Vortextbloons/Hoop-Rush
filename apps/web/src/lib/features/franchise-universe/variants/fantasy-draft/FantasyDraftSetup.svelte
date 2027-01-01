<script lang="ts">
  import { onMount } from 'svelte';
  import { ArrowRight, Check, RotateCcw, Shuffle, Sparkles, Undo2, X } from '@lucide/svelte';
  import {
    OFFSEASON_CAP_LINE_DOLLARS,
    franchiseAbbreviation,
    franchiseIdSchema,
    playerIdSchema,
    seasonKeySchema,
  } from '@hoop-rush/data-contracts';
  import { formatMillions, oneDecimal } from '#lib/format.js';
  import CourtCanvas from '#lib/components/basketball/CourtCanvas.svelte';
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
    completeFantasyPicks,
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
  let draftNotice = $state<string | null>(null);

  const teams = $derived(seasons.find((s) => s.seasonKey === seasonKey)?.teams ?? []);
  const selectedTeam = $derived.by((): UniverseSetupTeam | null => {
    const team = teams.find((entry) => entry.teamId === userTeamId);
    return team !== undefined && seasonKey.length > 0 ? { teamId: team.teamId, name: team.name, seasonKey } : null;
  });
  const summary = $derived(summarizeFantasySelection(players, pickedIds));
  /** Projected payroll of the drafted twelve vs the sim cap line (salaries come from the worker pool). */
  const pickedPayroll = $derived(summary.picked.reduce((sum, player) => sum + (player.salaryDollars ?? 0), 0));
  const payrollKnown = $derived(summary.picked.length > 0 && summary.picked.every((player) => player.salaryDollars !== undefined));
  const overCapLine = $derived(payrollKnown && pickedPayroll > OFFSEASON_CAP_LINE_DOLLARS);
  const starterIds = $derived(new Set(summary.previewStarters.map((p) => p.playerId)));
  const starterBySlot = $derived(summary.previewStarters);
  const benchPlayers = $derived(summary.picked.filter((player) => !starterIds.has(player.playerId)));
  const poolCounts = $derived(fantasySlotPoolCounts(players));
  const filtered = $derived(filterFantasyPool(players, query, positionFilter));
  const visiblePlayers = $derived(filtered.slice(0, VISIBLE_LIMIT));
  const filteredCount = $derived(filtered.length);

  const picksRemaining = $derived(FANTASY_DRAFT_REQUIRED_PICKS - pickedIds.length);
  const canStart = $derived(seasonKey.length > 0 && userTeamId.length > 0 && summary.complete && !controller.busy);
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
    draftNotice = null;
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
      const latest = seasons[seasons.length - 1];
      seasonKey = latest?.seasonKey ?? '';
      userTeamId = latest?.teams[0]?.teamId ?? '';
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
    return { teamId, abbreviation: franchiseAbbreviation(teamId), colors: teamColorsOf(teamId) };
  }

  function teamSnapshot(season: string, teamId: string): UniverseSetupTeam | null {
    const team = seasons.find((entry) => entry.seasonKey === season)?.teams.find((entry) => entry.teamId === teamId);
    return team !== undefined && season.length > 0 ? { teamId: team.teamId, name: team.name, seasonKey: season } : null;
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
    draftNotice = null;
    pickedIds = toggleFantasyPick(pickedIds, playerId);
  }

  function isPicked(playerId: string): boolean {
    return pickedIds.includes(playerId);
  }

  function undoPick(): void {
    if (pickedIds.length === 0) return;
    draftNotice = null;
    pickedIds = pickedIds.slice(0, -1);
  }

  function autoFill(): void {
    if (players.length === 0 || controller.busy) return;
    const preference = filterFantasyPool(players, '', 'all');
    const completed = completeFantasyPicks(players, pickedIds, preference);
    if (completed.length === pickedIds.length) {
      draftNotice = 'No legal completion found in this pool — adjust your picks or try another season.';
      return;
    }
    pickedIds = completed;
    draftNotice = 'Roster completed with the best available players for your spots.';
  }

  function randomTeam(): void {
    if (players.length === 0 || controller.busy) return;
    const shuffled = [...players];
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      const held = shuffled[index];
      const other = shuffled[swap];
      if (held !== undefined && other !== undefined) {
        shuffled[index] = other;
        shuffled[swap] = held;
      }
    }
    const completed = completeFantasyPicks(players, pickedIds, shuffled);
    if (completed.length === pickedIds.length && pickedIds.length < FANTASY_DRAFT_REQUIRED_PICKS) {
      draftNotice = 'No legal completion found in this pool — adjust your picks or try another season.';
      return;
    }
    pickedIds = completed;
    draftNotice =
      pickedIds.length > 0 && summary.picked.length > 0
        ? 'Random legal twelve built around your current picks.'
        : 'Random legal twelve drafted.';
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
      <Select label="Season" value={seasonKey} onchange={(e) => onSeasonChange(e.currentTarget.value)}>
        {#each [...seasons].reverse() as season (season.seasonKey)}
          <option value={season.seasonKey}>{season.seasonKey}</option>
        {/each}
      </Select>
      <Select label="Your team" value={userTeamId} onchange={(e) => onTeamChange(e.currentTarget.value)}>
        {#each teams as team (team.teamId)}
          <option value={team.teamId}>{team.name}</option>
        {/each}
      </Select>
    </div>

    <div class="hs-fantasy-workspace">
      <section class="grid min-w-0 gap-3" aria-label="Season player pool">
        <FilterBar
          bind:search={query}
          searchLabel="Search players"
          searchPlaceholder="Search by name or team…"
          optionsLabel="Filter by position"
          options={[
            { value: 'all' as const, label: 'All · ' + String(players.length) },
            ...FANTASY_DRAFT_SLOTS.map((slot) => ({ value: slot, label: slot + ' · ' + String(poolCounts[slot]) })),
          ]}
          value={positionFilter}
          onchange={(next) => (positionFilter = next)}
        />

        {#if pickedIds.length > 0}
          <div class="hs-fantasy-strip lg:hidden" aria-label="Drafted so far">
            <span class="hs-fantasy-strip-count">{pickedIds.length}/{FANTASY_DRAFT_REQUIRED_PICKS}</span>
            {#each summary.picked as player (player.playerId)}
              <button
                type="button"
                class="hs-fantasy-chip"
                aria-label={`Remove ${player.displayName}`}
                onclick={() => toggle(player.playerId)}
              >
                {player.displayName} · {player.overall}
                <X size={12} aria-hidden="true" />
              </button>
            {/each}
          </div>
        {/if}

        {#if playersLoading}
          <LoadingState variant="skeleton" lines={4} title="Loading players" />
        {:else if playersError !== null}
          <Alert tone="danger" title="Players could not be loaded">
            {playersError}
            {#snippet actions()}
              <Button size="sm" tone="secondary" onclick={() => void loadPlayersForSeason(seasonKey)}>Try again</Button>
            {/snippet}
          </Alert>
        {:else if players.length === 0}
          <EmptyState
            title="No players for this season"
            message="Pick another season, or check back once the catalog finishes loading."
            surface="none"
          />
        {:else}
          <ul class="hs-fantasy-pool grid gap-2 overflow-y-auto pr-1" aria-label="Available players">
            {#each visiblePlayers as player (player.playerId)}
              <li>
                <DraftProspectRow
                  title={player.displayName}
                  picked={isPicked(player.playerId)}
                  aria-pressed={isPicked(player.playerId)}
                  aria-label={`${isPicked(player.playerId) ? 'Remove' : 'Draft'} ${player.displayName}, ${slotLabel(player)}, overall ${String(player.overall)}`}
                  disabled={!isPicked(player.playerId) && pickedIds.length >= FANTASY_DRAFT_REQUIRED_PICKS}
                  onclick={() => toggle(player.playerId)}
                >
                  {#snippet leading()}
                    <DraftTeamPlate size="xs" dark={isDarkLogoTeam(player.teamId)}>
                      <TeamLogo franchiseId={player.teamId} team={teamIdentity(player.teamId)} {seasonKey} size="xs" />
                    </DraftTeamPlate>
                  {/snippet}
                  {#snippet meta()}
                    {slotLabel(player)} · {teamNameOf(player.teamId)}
                  {/snippet}
                  {#snippet trailing()}
                    <span class="grid justify-items-end leading-none">
                      <span class="hs-num text-lg font-extrabold">{player.overall}</span>
                      {#if player.salaryDollars !== undefined}
                        <span class="hs-type-label text-[var(--hs-muted)]">{formatMillions(player.salaryDollars)}</span>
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
              Showing the top {visiblePlayers.length} of {filteredCount} — narrow the search or position to find a player.
            </p>
          {/if}
        {/if}
      </section>

      <Panel as="section" padding="sm" class="hs-fantasy-side grid content-start gap-3" aria-label="Your twelve">
        {#if selectedTeam}
          <div class="hs-fantasy-team-head">
            <DraftTeamPlate size="lg" dark={isDarkLogoTeam(selectedTeam.teamId)}>
              <TeamLogo franchiseId={selectedTeam.teamId} team={teamIdentity(selectedTeam.teamId)} {seasonKey} size="sm" />
            </DraftTeamPlate>
            <span class="min-w-0">
              <strong class="block truncate font-display text-lg leading-none font-extrabold uppercase">
                {selectedTeam.name}
              </strong>
              <span class="hs-mono-num hs-type-label text-[var(--hs-muted)]">
                {seasonKey} · Your franchise
              </span>
            </span>
          </div>
        {/if}

        <div class="hs-fantasy-summary" aria-label="Draft summary">
          <span class="hs-fantasy-summary-item">
            <strong>{pickedIds.length}/{FANTASY_DRAFT_REQUIRED_PICKS}</strong> picks
          </span>
          {#if summary.averageOverall !== null}
            <span class="hs-fantasy-summary-item"><strong>{oneDecimal(summary.averageOverall)}</strong> avg</span>
          {/if}
          {#if payrollKnown}
            <span class="hs-fantasy-summary-item" data-warn={overCapLine ? 'true' : undefined}>
              <strong>{formatMillions(pickedPayroll)}</strong> / {formatMillions(OFFSEASON_CAP_LINE_DOLLARS)} cap line
            </span>
          {/if}
        </div>
        {#if overCapLine}
          <p class="m-0 hs-type-label font-semibold text-[var(--hs-bad)]" role="note">
            Over the cap line — apron trade limits and frozen-pick rules will apply all season.
          </p>
        {/if}
        {#if summary.missingSlots.length > 0 && pickedIds.length > 0}
          <p class="hs-fantasy-missing m-0" role="note">
            No pick covers: <strong>{summary.missingSlots.join(', ')}</strong>
          </p>
        {/if}
        {#if draftNotice !== null}
          <p class="hs-fantasy-notice m-0" role="status">{draftNotice}</p>
        {/if}

        <CourtCanvas
          ariaLabel="Drafted starting five on the court"
          style="--court-min-height: 230px; --court-min-height-sm: 270px; --court-min-height-lg: 300px"
        >
          {#snippet slot({ index, label })}
            {@const starter = starterBySlot[index]}
            {@const slotName = FANTASY_DRAFT_SLOTS[index] ?? label}
            {@const slotMissing = FANTASY_DRAFT_SLOTS[index] !== undefined && summary.missingSlots.includes(FANTASY_DRAFT_SLOTS[index])}
            {#if starter !== undefined}
              <button
                type="button"
                class="hs-fantasy-slot"
                aria-label={`${slotName}: ${starter.displayName}, overall ${starter.overall}. Remove pick.`}
                onclick={() => toggle(starter.playerId)}
              >
                <span class="hs-fantasy-slot-pos">{slotName}</span>
                <span class="hs-fantasy-slot-name">{starter.displayName}</span>
                <span class="hs-fantasy-slot-ovr">{starter.overall}</span>
              </button>
            {:else}
              <span class="hs-fantasy-slot hs-fantasy-slot-empty" data-missing={slotMissing ? 'true' : undefined}>
                <span class="hs-fantasy-slot-pos">{slotName}</span>
                <span class="hs-fantasy-slot-open">Open</span>
              </span>
            {/if}
          {/snippet}
        </CourtCanvas>

        <div class="hs-fantasy-actions">
          <Button size="sm" tone="secondary" disabled={pickedIds.length === 0 || controller.busy} onclick={undoPick}>
            <Undo2 size={14} aria-hidden="true" /> Undo
          </Button>
          <Button size="sm" tone="secondary" disabled={players.length === 0 || controller.busy} onclick={autoFill}>
            <Sparkles size={14} aria-hidden="true" /> Auto-fill
          </Button>
          <Button size="sm" tone="secondary" disabled={players.length === 0 || controller.busy} onclick={randomTeam}>
            <Shuffle size={14} aria-hidden="true" /> Random legal
          </Button>
          {#if pickedIds.length > 0}
            <Button size="sm" tone="ghost" onclick={() => (clearOpen = true)}>
              <RotateCcw size={14} aria-hidden="true" /> Clear
            </Button>
          {/if}
        </div>

        {#if summary.picked.length === 0}
          <p class="hs-body m-0">Tap any player in the pool to draft them onto the court.</p>
        {:else}
          <h4 class="hs-fantasy-bench-title m-0">Bench</h4>
          {#if benchPlayers.length === 0}
            <p class="m-0 hs-type-label text-[var(--hs-muted)]">
              No bench yet — five starters placed, {FANTASY_DRAFT_REQUIRED_PICKS - 5} spots to fill.
            </p>
          {:else}
            <ul class="grid gap-1.5" aria-label="Bench players">
              {#each benchPlayers as player (player.playerId)}
                <li>
                  <DraftProspectRow title={player.displayName}>
                    {#snippet meta()}
                      {slotLabel(player)} · {player.overall}
                    {/snippet}
                    {#snippet trailing()}
                      <Button size="sm" tone="ghost" aria-label={`Remove ${player.displayName}`} onclick={() => toggle(player.playerId)}>
                        <X size={14} aria-hidden="true" />
                      </Button>
                    {/snippet}
                  </DraftProspectRow>
                </li>
              {/each}
            </ul>
          {/if}
          <div class="flex flex-wrap gap-1.5" aria-label="Position coverage">
            {#each FANTASY_DRAFT_SLOTS as slot (slot)}
              <Badge tone={summary.coverage[slot] > 0 ? 'positive' : 'negative'}>
                {slot} ×{summary.coverage[slot]}
              </Badge>
            {/each}
          </div>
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
      primary={{ label: 'Start fantasy draft', icon: startIcon, loading: controller.busy, disabled: !canStart, onclick: start }}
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
    draftNotice = null;
  }}
/>

<style>
  .hs-fantasy-workspace {
    display: grid;
    gap: 1rem;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
  }
  @media (min-width: 1024px) {
    .hs-fantasy-workspace {
      grid-template-columns: minmax(0, 1.9fr) minmax(19rem, 1fr);
    }
    .hs-fantasy-side {
      position: sticky;
      top: 0.75rem;
    }
    .hs-fantasy-pool {
      max-height: calc(100dvh - 15rem);
    }
  }
  .hs-fantasy-pool {
    max-height: 24rem;
  }
  .hs-fantasy-team-head {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
    padding-bottom: 0.7rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-fantasy-summary {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 1.1rem;
    align-items: baseline;
  }
  .hs-fantasy-summary-item {
    font-family: var(--hs-font-mono);
    font-size: 0.78rem;
    color: var(--hs-muted);
    font-variant-numeric: tabular-nums;
  }
  .hs-fantasy-summary-item strong {
    font-family: var(--hs-font-display);
    font-size: 1.25rem;
    font-weight: 800;
    color: var(--hs-ink);
  }
  .hs-fantasy-summary-item[data-warn='true'] strong {
    color: var(--hs-bad-ink);
  }
  .hs-fantasy-missing {
    font-size: 0.82rem;
    color: var(--hs-warn-ink);
  }
  .hs-fantasy-notice {
    font-size: 0.82rem;
    color: var(--hs-good-ink);
  }
  .hs-fantasy-slot {
    display: grid;
    justify-items: center;
    gap: 0.1rem;
    min-width: 3.4rem;
    max-width: 5.2rem;
    padding: 0.35rem 0.45rem;
    border: 1px solid rgb(8 10 14 / 0.55);
    border-radius: 0.45rem;
    background: rgb(8 10 14 / 0.78);
    color: var(--hs-ink);
    font: inherit;
    text-align: center;
    cursor: pointer;
  }
  .hs-fantasy-slot:hover {
    border-color: var(--hs-select);
  }
  .hs-fantasy-slot:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }
  .hs-fantasy-slot-empty {
    cursor: default;
    border-style: dashed;
    background: rgb(8 10 14 / 0.5);
    color: var(--hs-muted);
  }
  .hs-fantasy-slot-empty[data-missing='true'] {
    border-color: var(--hs-bad);
    color: var(--hs-bad-ink);
  }
  .hs-fantasy-slot-pos {
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: var(--hs-rim-text);
  }
  .hs-fantasy-slot-name {
    overflow: hidden;
    max-width: 100%;
    font-size: 0.72rem;
    font-weight: 700;
    line-height: 1.15;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-fantasy-slot-ovr {
    font-family: var(--hs-font-display);
    font-size: 1rem;
    font-weight: 800;
    line-height: 1;
  }
  .hs-fantasy-slot-open {
    font-size: 0.72rem;
    font-weight: 700;
  }
  .hs-fantasy-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .hs-fantasy-bench-title {
    font-family: var(--hs-font-display);
    font-size: 0.95rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--hs-ink);
  }
  .hs-fantasy-strip {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    overflow-x: auto;
    padding-bottom: 0.2rem;
  }
  .hs-fantasy-strip-count {
    flex: none;
    font-family: var(--hs-font-display);
    font-weight: 800;
    color: var(--hs-ink);
  }
  .hs-fantasy-chip {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.3rem;
    min-height: 2.4rem;
    padding: 0.35rem 0.6rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 999px;
    background: rgb(8 10 14 / 0.6);
    color: var(--hs-ink);
    font: inherit;
    font-size: 0.78rem;
    font-weight: 700;
    cursor: pointer;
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
