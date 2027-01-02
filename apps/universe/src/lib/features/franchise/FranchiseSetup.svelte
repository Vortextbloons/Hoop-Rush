<script lang="ts">
  import {
    UNIVERSE_DEFAULT_SETTINGS,
    UNIVERSE_MIN_ROSTER_SIZE,
    UNIVERSE_SETTING_DEFINITIONS,
    labelForUniverseSettingValue,
    type UniverseSettings,
  } from '@hoop-rush/data-contracts';
  import type { UniverseDraftPlayer } from '@hoop-rush/application/franchise-universe';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import TeamBadge from '#lib/components/basketball/TeamBadge.svelte';
  import SaveShelf from '#lib/components/league/SaveShelf.svelte';
  import type { SaveShelfItem } from '#lib/components/league/types.ts';
  import type { FranchiseController } from '#lib/franchise/app-controller.svelte.ts';
  import { filterSummaries, summariesToSaveShelfItems } from '#lib/saves/view-models.ts';
  import { createDraftPoolRequestGuard, formatDollars, validateFantasyPicks } from './view-models.ts';

  let { controller }: { controller: FranchiseController } = $props();

  let setupKind = $state<'franchise' | 'fantasy-draft'>('franchise');
  let seasonsLoading = $state(false);
  let seasonsError = $state<string | null>(null);
  let selectedSeasonKey = $state('');
  let selectedTeamId = $state('');
  let teamSearch = $state('');
  let settings = $state<UniverseSettings>({ ...UNIVERSE_DEFAULT_SETTINGS });
  let saveName = $state('');

  let draftPlayers = $state<UniverseDraftPlayer[]>([]);
  let draftLoading = $state(false);
  let draftError = $state<string | null>(null);
  let draftPoolSeasonKey = $state('');
  const draftPoolGuard = createDraftPoolRequestGuard();
  let fantasyPicks = $state<string[]>([]);
  let fantasySearch = $state('');
  let fantasyPosition = $state('all');

  const selectedSeason = $derived(controller.startingSeasons.find((season) => season.seasonKey === selectedSeasonKey) ?? null);

  const shelfItems = $derived(
    summariesToSaveShelfItems(filterSummaries(controller.summaries, { kind: 'franchise' }), {
      activeRunIds: new Set(controller.activeRunId === null ? [] : [controller.activeRunId]),
    }),
  );
  const teams = $derived(selectedSeason?.teams ?? []);
  const filteredTeams = $derived(
    teams.filter((team) => {
      const query = teamSearch.trim().toLowerCase();
      return query === '' || team.name.toLowerCase().includes(query) || (team.starPlayerName ?? '').toLowerCase().includes(query);
    }),
  );
  const selectedTeam = $derived(teams.find((team) => team.teamId === selectedTeamId) ?? null);
  const fantasyPool = $derived(
    draftPlayers.filter((player) => {
      const query = fantasySearch.trim().toLowerCase();
      if (query !== '' && !player.displayName.toLowerCase().includes(query)) return false;
      if (fantasyPosition !== 'all' && player.position !== fantasyPosition) return false;
      return true;
    }),
  );
  const fantasyPayroll = $derived(
    draftPlayers.filter((player) => fantasyPicks.includes(player.playerId)).reduce((sum, player) => sum + (player.salaryDollars ?? 0), 0),
  );

  $effect(() => {
    void loadSeasons();
  });

  $effect(() => {
    // Keep a valid team selection when the season changes.
    if (selectedTeamId !== '' && !teams.some((team) => team.teamId === selectedTeamId)) {
      selectedTeamId = '';
    }
    if (selectedTeamId === '' && teams.length > 0) {
      // No silent default: the player picks their team explicitly.
    }
  });

  $effect(() => {
    if (setupKind === 'fantasy-draft' && selectedSeasonKey !== '') {
      void loadDraftPool(selectedSeasonKey);
    }
  });

  async function loadSeasons(): Promise<void> {
    seasonsLoading = true;
    seasonsError = null;
    try {
      const seasons = await controller.loadStartingSeasons();
      if (selectedSeasonKey === '' && seasons.length > 0) {
        // Default to the most recent catalog season.
        const latest = [...seasons].sort((a, b) => b.seasonKey.localeCompare(a.seasonKey))[0];
        if (latest !== undefined) selectedSeasonKey = latest.seasonKey;
      }
    } catch (error) {
      seasonsError = error instanceof Error ? error.message : 'Starting seasons could not be loaded.';
    } finally {
      seasonsLoading = false;
    }
  }

  async function loadDraftPool(seasonKey: string): Promise<void> {
    const requestId = draftPoolGuard.begin(seasonKey);
    const isCurrent = (): boolean => draftPoolGuard.isCurrent(requestId, seasonKey) && selectedSeasonKey === seasonKey;
    // A new pool request immediately invalidates the previous season's
    // picks/pool so stale selections are never eligible while loading.
    draftLoading = true;
    draftError = null;
    draftPlayers = [];
    draftPoolSeasonKey = '';
    fantasyPicks = [];
    try {
      const players = await controller.listDraftPlayers(seasonKey);
      if (!isCurrent()) return;
      draftPlayers = players;
      draftPoolSeasonKey = seasonKey;
    } catch (error) {
      if (!isCurrent()) return;
      draftError = error instanceof Error ? error.message : 'Draft pool could not be loaded.';
      draftPlayers = [];
      draftPoolSeasonKey = '';
    } finally {
      if (isCurrent()) draftLoading = false;
    }
  }

  function onSeasonChange(): void {
    // Invalidate the old pool/picks synchronously on switch; the pool-load
    // effect starts the guarded request for the new season right after.
    draftPoolGuard.invalidate();
    fantasyPicks = [];
    draftPlayers = [];
    draftPoolSeasonKey = '';
    draftError = null;
    draftLoading = false;
  }

  function togglePick(playerId: string): void {
    if (fantasyPicks.includes(playerId)) {
      fantasyPicks = fantasyPicks.filter((id) => id !== playerId);
    } else if (fantasyPicks.length < UNIVERSE_MIN_ROSTER_SIZE) {
      fantasyPicks = [...fantasyPicks, playerId];
    }
  }

  async function resume(item: SaveShelfItem): Promise<void> {
    await controller.selectRun(item.runId);
  }

  function scrollToNew(): void {
    document.getElementById('new-franchise')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function start(): Promise<void> {
    if (selectedSeasonKey === '' || selectedTeamId === '') return;
    const baseSettings: UniverseSettings = { ...settings };
    const name =
      saveName.trim() === ''
        ? `${selectedTeam?.name ?? 'Franchise'} ${setupKind === 'fantasy-draft' ? 'Fantasy' : 'Franchise'}`
        : saveName.trim();
    if (setupKind === 'franchise') {
      await controller.startFranchise(
        { kind: 'franchise', seasonKey: selectedSeasonKey as never, userTeamId: selectedTeamId as never, settings: baseSettings },
        name,
      );
    } else {
      // Start requires the CURRENT season's loaded pool (not loading, no
      // error) and picks that all belong to it — never a stale pool.
      if (
        draftLoading ||
        draftError !== null ||
        draftPoolSeasonKey !== selectedSeasonKey ||
        !validateFantasyPicks(fantasyPicks, draftPlayers, UNIVERSE_MIN_ROSTER_SIZE)
      )
        return;
      await controller.startFantasyDraft(
        {
          kind: 'fantasy-draft',
          seasonKey: selectedSeasonKey as never,
          userTeamId: selectedTeamId as never,
          playerIds: [...fantasyPicks] as never,
          settings: baseSettings,
        },
        name,
      );
    }
  }

  const fantasyReady = $derived(
    !draftLoading &&
      draftError === null &&
      draftPoolSeasonKey === selectedSeasonKey &&
      validateFantasyPicks(fantasyPicks, draftPlayers, UNIVERSE_MIN_ROSTER_SIZE),
  );
  const canStart = $derived(
    selectedSeasonKey !== '' && selectedTeamId !== '' && !controller.isBusy && (setupKind === 'franchise' || fantasyReady),
  );
</script>

<div class="grid gap-6">
  <SectionHeading
    level={1}
    title="Franchise Universe"
    description="Run any franchise in any season. Manage the roster, work the phones, chase the draft — across as many seasons as you like, in as many save slots as you like."
  />

  {#if controller.error !== null}
    <Alert tone="danger" title="Something needs attention">{controller.error}</Alert>
  {/if}
  {#if controller.shelfError !== null}
    <Alert tone="warning" title="Saves could not be loaded">{controller.shelfError}</Alert>
  {/if}

  {#if shelfItems.length > 0}
    <SaveShelf
      items={shelfItems}
      busyRunId={controller.activeActionRunId}
      newLabel="New franchise"
      emptyTitle="No franchise saves yet"
      emptyMessage="Start a season below and it will be saved here."
      onResume={(item) => void resume(item)}
      onSelect={(item) => void resume(item)}
      onRename={(item, name) => void controller.renameRun(item.runId, name)}
      onDelete={(item) => void controller.deleteRun(item.runId)}
      onNew={scrollToNew}
    />
  {/if}

  <Panel as="section" padding="lg" aria-label="New franchise">
    <span id="new-franchise" class="anchor-target" tabindex="-1">
      <SectionHeading
        level={2}
        title="Start a new universe"
        description="Pick a season and a team, tune the nine Universe rules, and the league builds itself around your choices. Rules set here drive the simulation in your save."
      />
    </span>

    <div class="mt-4">
      <SegmentedControl
        label="Setup type"
        value={setupKind}
        options={[
          { value: 'franchise', label: 'Franchise season' },
          { value: 'fantasy-draft', label: 'Fantasy draft' },
        ]}
        onchange={(value) => (setupKind = value as 'franchise' | 'fantasy-draft')}
      />
    </div>

    {#if seasonsLoading && controller.startingSeasons.length === 0}
      <p class="mt-4 text-sm text-muted-foreground" role="status">Loading seasons from the league catalog…</p>
    {:else if seasonsError !== null}
      <div class="mt-4">
        <Alert tone="danger" title="Seasons unavailable">
          {seasonsError}
          {#snippet actions()}
            <Button size="sm" variant="chip" onclick={() => void loadSeasons()}>Try again</Button>
          {/snippet}
        </Alert>
      </div>
    {:else}
      <div class="form-grid mt-4">
        <label>
          Starting season
          <select class="sel-input" bind:value={selectedSeasonKey} onchange={onSeasonChange}>
            {#each [...controller.startingSeasons].sort((a, b) => b.seasonKey.localeCompare(a.seasonKey)) as season (season.seasonKey)}
              <option value={season.seasonKey}>{season.seasonKey}</option>
            {/each}
          </select>
        </label>
        <label>
          Search teams
          <input class="sel-input" type="search" placeholder="Team or star player…" bind:value={teamSearch} />
        </label>
        <label>
          Save name <span class="text-muted-foreground">(optional)</span>
          <input
            class="sel-input"
            type="text"
            maxlength="64"
            bind:value={saveName}
            placeholder={selectedTeam === null ? 'My Franchise' : `${selectedTeam.name} Franchise`}
          />
        </label>
      </div>

      <h3 class="font-display mt-5 text-lg font-bold tracking-tight uppercase">Choose your team</h3>
      {#if filteredTeams.length === 0}
        <EmptyState title="No teams match" message="Try a different search or season." surface="none" />
      {:else}
        <ul class="team-grid mt-2">
          {#each filteredTeams as team (team.teamId)}
            <li>
              <button
                type="button"
                class="team-pick"
                aria-pressed={selectedTeamId === team.teamId}
                onclick={() => (selectedTeamId = team.teamId)}
              >
                <TeamBadge franchiseId={team.teamId} displayName={team.name} size="sm" />
                <span class="min-w-0">
                  <span class="block truncate font-semibold">{team.name}</span>
                  <span class="block truncate text-sm text-muted-foreground">
                    {#if team.starPlayerName != null}{team.starPlayerName}{#if team.topOverall != null}
                        · {Math.round(team.topOverall)} OVR{/if}{:else}—{/if}
                  </span>
                </span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}

      {#if setupKind === 'fantasy-draft'}
        <h3 class="font-display mt-6 text-lg font-bold tracking-tight uppercase">
          Draft your core {fantasyPicks.length}/{UNIVERSE_MIN_ROSTER_SIZE}
          {#if fantasyPicks.length > 0}
            <span class="text-sm normal-case text-muted-foreground">· {formatDollars(fantasyPayroll)} payroll</span>
          {/if}
        </h3>
        <p class="mt-1 text-sm text-muted-foreground">
          Pick exactly {UNIVERSE_MIN_ROSTER_SIZE} players from the {selectedSeasonKey} pool. The league fills the rest of the rosters around your
          core.
        </p>
        <div class="form-grid mt-3">
          <label>
            Search players
            <input class="sel-input" type="search" placeholder="Player name…" bind:value={fantasySearch} />
          </label>
          <label>
            Position
            <select class="sel-input" bind:value={fantasyPosition}>
              <option value="all">All positions</option>
              {#each ['PG', 'SG', 'SF', 'PF', 'C'] as position (position)}
                <option value={position}>{position}</option>
              {/each}
            </select>
          </label>
        </div>
        {#if draftLoading}
          <p class="mt-3 text-sm text-muted-foreground" role="status">Loading the draft pool…</p>
        {:else if draftError !== null}
          <Alert tone="danger" title="Draft pool unavailable">{draftError}</Alert>
        {:else if fantasyPool.length === 0}
          <EmptyState title="No players match" message="Try a different search or position." surface="none" />
        {:else}
          <ul class="pool-list mt-3">
            {#each fantasyPool.slice(0, 120) as player (player.playerId)}
              <li data-picked={fantasyPicks.includes(player.playerId) || undefined}>
                <label>
                  <input
                    type="checkbox"
                    checked={fantasyPicks.includes(player.playerId)}
                    disabled={!fantasyPicks.includes(player.playerId) && fantasyPicks.length >= UNIVERSE_MIN_ROSTER_SIZE}
                    onchange={() => togglePick(player.playerId)}
                  />
                  <span class="min-w-0 flex-1">
                    <span class="font-semibold">{player.displayName}</span>
                    <span class="block text-sm text-muted-foreground">
                      {player.position} · {player.playable.join('·')} · {player.overall} OVR
                      {#if player.salaryDollars !== undefined}· {formatDollars(player.salaryDollars)}{/if}
                    </span>
                  </span>
                </label>
              </li>
            {/each}
          </ul>
        {/if}
      {/if}

      <h3 class="font-display mt-6 text-lg font-bold tracking-tight uppercase">Universe rules</h3>
      <p class="mt-1 max-w-2xl text-sm text-muted-foreground">
        All nine rules are saved with your universe and drive the simulation. History drift and draft class quality lock at creation; the
        rest can be retuned later in Settings. Rebuild Rush scenarios lock every rule.
      </p>
      <div class="settings-list mt-3">
        {#each UNIVERSE_SETTING_DEFINITIONS as definition (definition.key)}
          {@const stopLabel = labelForUniverseSettingValue(definition, settings[definition.key])}
          <div class="setting-row">
            <div class="min-w-0 flex-1">
              <p class="flex flex-wrap items-center gap-2 font-semibold">
                {definition.label}
                <Badge tone={definition.editPolicy === 'creation-only' ? 'accent' : 'neutral'}>
                  {definition.editPolicy === 'creation-only' ? 'Locks at creation' : 'Editable later'}
                </Badge>
                {#if stopLabel !== null}<Badge tone="neutral">{stopLabel}</Badge>{/if}
              </p>
              <p class="mt-0.5 text-sm text-muted-foreground">{definition.help}</p>
              <p class="mt-0.5 text-sm text-muted-foreground">{definition.minLabel} → {definition.maxLabel}</p>
            </div>
            <div class="setting-control">
              <label class="sr-only" for={`setup-setting-${definition.key}`}>{definition.label} value</label>
              <input
                id={`setup-setting-${definition.key}`}
                type="range"
                min={definition.min}
                max={definition.max}
                step={definition.step}
                value={settings[definition.key]}
                oninput={(event) => {
                  const value = Number((event.currentTarget as HTMLInputElement).value);
                  settings = { ...settings, [definition.key]: value };
                }}
              />
              <span class="setting-value">{settings[definition.key]}{definition.unit ?? ''}</span>
            </div>
          </div>
        {/each}
      </div>

      <div class="mt-5 flex flex-wrap items-center gap-3">
        <Button tone="primary" loading={controller.isBusy} disabled={!canStart} onclick={() => void start()}>
          {setupKind === 'fantasy-draft' ? 'Draft & start season' : 'Start franchise'}
        </Button>
        {#if selectedTeamId === ''}
          <span class="text-sm text-muted-foreground">Pick a team to begin.</span>
        {:else if setupKind === 'fantasy-draft' && !fantasyReady}
          <span class="text-sm text-muted-foreground">
            Pick {UNIVERSE_MIN_ROSTER_SIZE - fantasyPicks.length} more player{UNIVERSE_MIN_ROSTER_SIZE - fantasyPicks.length === 1
              ? ''
              : 's'}.
          </span>
        {/if}
      </div>
    {/if}
  </Panel>
</div>

<style>
  .anchor-target {
    display: block;
    scroll-margin-top: 5rem;
  }
  .sel-input {
    max-width: 100%;
  }
  .form-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
    gap: 0.75rem;
  }
  .form-grid label {
    display: grid;
    gap: 0.25rem;
    font-size: 0.875rem;
    font-weight: 600;
  }
  .team-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
    gap: 0.5rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .team-pick {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 0.625rem;
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-control-radius-sm);
    background: var(--color-surface-1);
    color: inherit;
    cursor: pointer;
    padding: 0.5rem 0.75rem;
    text-align: left;
  }
  .team-pick[aria-pressed='true'] {
    border-color: var(--mode-universe, var(--color-primary));
    outline: 1px solid var(--mode-universe, var(--color-primary));
  }
  .pool-list {
    display: grid;
    gap: 0.25rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .pool-list li {
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-control-radius-sm);
    padding: 0.375rem 0.75rem;
  }
  .pool-list li[data-picked] {
    border-color: color-mix(in oklab, var(--color-primary) 55%, var(--color-line-soft));
  }
  .pool-list label {
    display: flex;
    align-items: baseline;
    gap: 0.5rem;
    cursor: pointer;
  }
  .settings-list {
    display: grid;
    gap: 0.5rem;
  }
  .setting-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem 1.25rem;
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-control-radius-sm);
    padding: 0.625rem 0.75rem;
  }
  .setting-control {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    margin-left: auto;
  }
  .setting-control input[type='range'] {
    width: 11rem;
    max-width: 42vw;
  }
  .setting-value {
    min-width: 3.25rem;
    font-family: var(--font-mono);
    font-size: 0.875rem;
    text-align: right;
  }
</style>
