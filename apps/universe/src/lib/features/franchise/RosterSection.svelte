<script lang="ts">
  import {
    FRANCHISE_PREPS,
    FRANCHISE_SCHEMES,
    UNIVERSE_TRAINING_FOCUSES,
    type FranchisePrepId,
    type FranchiseSchemeId,
    type UniverseOffseasonProgram,
    type UniverseRotationProjection,
    type UniverseTrainingFocus,
    type UniverseTrainingIntensity,
  } from '@hoop-rush/data-contracts';

  const TRAINING_INTENSITIES = ['light', 'standard', 'heavy'] as const;
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import DialogShell from '#lib/components/ui/DialogShell.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { FranchiseController } from '#lib/franchise/app-controller.svelte.ts';
  import {
    REST_DAY_OPTIONS,
    filterPlayersByName,
    formatDollars,
    rosterRows,
    overallOf,
    seededRestDays,
    waivePreviewFor,
  } from './view-models.ts';

  let { controller }: { controller: FranchiseController } = $props();

  const run = $derived(controller.state);
  const rows = $derived(run === null ? [] : rosterRows(run));
  const freeAgents = $derived(run === null ? [] : [...run.freeAgentPlayers].sort((a, b) => overallOf(b) - overallOf(a)));
  let faQuery = $state('');
  const visibleFreeAgents = $derived(filterPlayersByName(freeAgents, faQuery));

  let rotation = $state<UniverseRotationProjection | null>(null);
  let rotationError = $state<string | null>(null);
  let selectedStarters = $state<string[]>([]);
  let minuteDraft = $state<Record<string, number>>({});
  let restDraft = $state<Record<string, number>>({});
  // Drafts seed once per run (and after their own saves), never on every revision.
  let seededRunId = $state<string | null>(null);
  let rotationDirty = $state(false);
  let coachingDirty = $state(false);
  let waiveOpen = $state(false);
  let waivePlayerId = $state<string | null>(null);
  const waivePlayer = $derived(
    run === null || waivePlayerId === null ? null : (run.players.find((p) => p.playerId === waivePlayerId) ?? null),
  );
  const waiveRow = $derived(rows.find((row) => row.playerId === waivePlayerId) ?? null);

  let devPlayerId = $state('');
  let intensity = $state('standard');
  let focus = $state('');
  let program = $state('');
  let scheme = $state('');
  let prep = $state('');
  let faKind = $state<'standard-minimum' | 'ten-day' | 'two-way'>('standard-minimum');
  let faYears = $state('1');
  let negotiatedWaive = $state(false);

  function seedRotationDrafts(): void {
    const current = controller.state;
    if (current === null) return;
    selectedStarters = [...(current.coaching.startingFive ?? [])];
    const minutes: Record<string, number> = {};
    const rests: Record<string, number> = {};
    for (const player of current.players) {
      if (player.teamId === current.userTeamId) {
        minutes[player.playerId] = current.coaching.minuteTargets?.[player.playerId] ?? 0;
        rests[player.playerId] = seededRestDays(current, player.playerId);
      }
    }
    minuteDraft = minutes;
    restDraft = rests;
    rotationDirty = false;
  }

  function seedCoachingDrafts(): void {
    const coaching = controller.state?.coaching;
    if (coaching === undefined) return;
    devPlayerId = coaching.developmentPlayerId ?? '';
    intensity = coaching.trainingIntensity ?? 'standard';
    focus = coaching.trainingFocus ?? '';
    program = coaching.offseasonProgram ?? '';
    scheme = coaching.schemeId ?? '';
    prep = coaching.prepId ?? '';
    coachingDirty = false;
  }

  $effect(() => {
    const current = controller.state;
    if (current === null) return;
    // Seed once per run: unrelated commands (sims, trades) must not clobber
    // unsaved rotation/coaching edits. Saves reseed explicitly on success.
    if (seededRunId !== current.runId) {
      seededRunId = current.runId;
      seedRotationDrafts();
      if (!coachingDirty) seedCoachingDrafts();
    }
    void loadRotation(current.revision);
  });

  async function loadRotation(revision: number): Promise<void> {
    rotationError = null;
    try {
      const projection = await controller.query('rotation');
      if (controller.state?.revision !== revision) return;
      rotation = projection;
    } catch (error) {
      if (controller.state?.revision === revision) {
        rotationError = error instanceof Error ? error.message : 'Rotation projection could not be loaded.';
      }
    }
  }

  function toggleStarter(playerId: string): void {
    rotationDirty = true;
    if (selectedStarters.includes(playerId)) {
      selectedStarters = selectedStarters.filter((id) => id !== playerId);
    } else if (selectedStarters.length < 5) {
      selectedStarters = [...selectedStarters, playerId];
    }
  }

  async function saveStarters(): Promise<void> {
    if (selectedStarters.length !== 5) return;
    const outcome = await controller.dispatch(
      { type: 'set-hot-seat-rotation', startingFive: [...selectedStarters] as never },
      'Saving starting five',
    );
    if (outcome !== null && outcome.result.status !== 'rejected') seedRotationDrafts();
  }

  async function saveMinutes(): Promise<void> {
    const targets: Record<string, number> = {};
    for (const row of rows) {
      const value = Math.trunc(Math.min(48, Math.max(0, Number(minuteDraft[row.playerId] ?? 0))));
      targets[row.playerId] = value;
    }
    const outcome = await controller.dispatch({ type: 'set-hot-seat-rotation', minuteTargets: targets }, 'Saving minutes');
    if (outcome !== null && outcome.result.status !== 'rejected') seedRotationDrafts();
  }

  async function saveCoaching(): Promise<void> {
    const outcome = await controller.dispatch(
      {
        type: 'set-hot-seat-coaching',
        developmentPlayerId: devPlayerId === '' ? null : (devPlayerId as never),
        trainingIntensity: intensity as UniverseTrainingIntensity,
        trainingFocus: focus === '' ? null : (focus as UniverseTrainingFocus),
        offseasonProgram: program === '' ? null : (program as UniverseOffseasonProgram),
        schemeId: scheme === '' ? null : (scheme as FranchiseSchemeId),
        prepId: prep === '' ? null : (prep as FranchisePrepId),
      },
      'Saving coaching plan',
    );
    if (outcome !== null && outcome.result.status !== 'rejected') seedCoachingDrafts();
  }

  function askWaive(playerId: string): void {
    waivePlayerId = playerId;
    waiveOpen = true;
  }

  async function saveRest(playerId: string): Promise<void> {
    const outcome = await controller.dispatch(
      { type: 'set-hot-seat-rest', playerId: playerId as never, restDays: restDraft[playerId] ?? 0 },
      'Updating rest',
    );
    if (outcome !== null && outcome.result.status !== 'rejected' && controller.state !== null) {
      restDraft = { ...restDraft, [playerId]: seededRestDays(controller.state, playerId) };
    }
  }

  async function confirmWaive(): Promise<void> {
    if (waivePlayer === null) return;
    const outcome = await controller.dispatch(
      { type: 'waive-hot-seat-player', playerId: waivePlayer.playerId, negotiated: negotiatedWaive },
      negotiatedWaive ? 'Buying out player' : 'Waiving player',
    );
    if (outcome !== null && outcome.result.status !== 'rejected') {
      waiveOpen = false;
      waivePlayerId = null;
    }
  }
</script>

{#if run !== null}
  <div class="grid gap-4">
    {#if rotationError !== null}
      <Alert tone="warning" title="Rotation projection unavailable">{rotationError}</Alert>
    {:else if rotation !== null}
      <Panel as="section" padding="md" aria-label="Rotation projection">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-display text-xl font-bold tracking-tight uppercase">Projected rotation</h3>
          <Badge tone="neutral">{rotation.minuteTotal} total minutes</Badge>
        </div>
        <p class="mt-2 text-sm text-muted-foreground">
          Starters:
          {rotation.starters.map((id) => rows.find((row) => row.playerId === id)?.displayName ?? id).join(' · ') || 'None set'}
        </p>
        {#each rotation.warnings as warning (warning)}
          <Alert tone="warning">{warning}</Alert>
        {/each}
      </Panel>
    {/if}

    <Panel as="section" padding="md" aria-label="Roster">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h3 class="font-display text-xl font-bold tracking-tight uppercase">Roster</h3>
        <span class="text-sm text-muted-foreground">
          {selectedStarters.length}/5 starters picked · tick five players, then save.
        </span>
      </div>

      {#if rows.length === 0}
        <EmptyState title="No roster yet" message="Your roster will appear here once the run is created." surface="none" />
      {:else}
        <div class="table-scroll mt-3">
          <table>
            <caption class="sr-only">Your roster</caption>
            <thead>
              <tr>
                <th scope="col"><span class="sr-only">Starting five</span></th>
                <th scope="col">Player</th>
                <th scope="col">Pos</th>
                <th scope="col">OVR</th>
                <th scope="col">Age</th>
                <th scope="col">Salary</th>
                <th scope="col">Health</th>
                <th scope="col">Minutes</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {#each rows as row (row.playerId)}
                <tr data-starter={row.isStarter || undefined}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Start ${row.displayName}`}
                      checked={selectedStarters.includes(row.playerId)}
                      disabled={!selectedStarters.includes(row.playerId) && selectedStarters.length >= 5}
                      onchange={() => toggleStarter(row.playerId)}
                    />
                  </td>
                  <td>
                    <span class="font-semibold">{row.displayName}</span>
                    {#if row.developmentFocus}<Badge tone="accent">Development focus</Badge>{/if}
                    <span class="block text-sm text-muted-foreground">
                      {row.yearsRemaining}y · {row.optionType.replaceAll('-', ' ')} · {row.rosterSlot.replaceAll('-', ' ')}
                    </span>
                  </td>
                  <td>{row.primaryPosition}<span class="block text-sm text-muted-foreground">{row.playable}</span></td>
                  <td>{row.overall}</td>
                  <td>{row.age}</td>
                  <td>{formatDollars(row.salaryDollars)}</td>
                  <td>
                    {#if row.restDaysRemaining > 0}
                      <Badge tone="accent">Resting · {row.restDaysRemaining}d left</Badge>
                    {/if}
                    {#if row.injuredGames > 0}
                      <Badge tone="negative">Out {row.injuredGames}g</Badge>
                      <span class="block text-sm">{row.injuryLabel}</span>
                    {:else if row.fatigue >= 70}
                      <Badge tone="accent">Fatigue {Math.round(row.fatigue)}</Badge>
                    {:else}
                      <span class="text-sm text-muted-foreground">Fatigue {Math.round(row.fatigue)}</span>
                    {/if}
                  </td>
                  <td>
                    <label class="sr-only" for={`min-${row.playerId}`}>Minute target for {row.displayName}</label>
                    <input
                      id={`min-${row.playerId}`}
                      class="num-input"
                      type="number"
                      min="0"
                      max="48"
                      step="1"
                      value={minuteDraft[row.playerId] ?? 0}
                      oninput={(event) => {
                        rotationDirty = true;
                        const value = Number((event.currentTarget as HTMLInputElement).value);
                        minuteDraft = { ...minuteDraft, [row.playerId]: Number.isFinite(value) ? Math.trunc(value) : 0 };
                      }}
                    />
                  </td>
                  <td>
                    <div class="flex flex-wrap items-center gap-1.5">
                      <Button size="sm" variant="chip" disabled={controller.isBusy} onclick={() => askWaive(row.playerId)}>Waive</Button>
                      <Button
                        size="sm"
                        variant="chip"
                        disabled={controller.isBusy}
                        onclick={() =>
                          void controller.dispatch(
                            {
                              type: 'convert-hot-seat-roster-slot',
                              playerId: row.playerId,
                              toSlot: row.rosterSlot === 'two-way' ? 'standard' : 'two-way',
                            },
                            'Converting contract',
                          )}
                      >
                        {row.rosterSlot === 'two-way' ? 'To standard' : 'To two-way'}
                      </Button>
                      <span class="inline-flex items-center gap-1">
                        <label class="sr-only" for={`rest-${row.playerId}`}>Rest days for {row.displayName}</label>
                        <select
                          id={`rest-${row.playerId}`}
                          class="sel-input"
                          value={restDraft[row.playerId] ?? 0}
                          onchange={(event) => {
                            restDraft = { ...restDraft, [row.playerId]: Number((event.currentTarget as HTMLSelectElement).value) };
                          }}
                        >
                          {#each REST_DAY_OPTIONS as days (days)}
                            <option value={days}>{days}d</option>
                          {/each}
                        </select>
                        <Button size="sm" variant="chip" disabled={controller.isBusy} onclick={() => void saveRest(row.playerId)}>
                          Rest
                        </Button>
                      </span>
                    </div>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}

      <div class="mt-4 flex flex-wrap items-center gap-3">
        <Button tone="primary" disabled={controller.isBusy || selectedStarters.length !== 5} onclick={() => void saveStarters()}>
          Save starting five
        </Button>
        <Button variant="surface" disabled={controller.isBusy} onclick={() => void saveMinutes()}>Save minute targets</Button>
        {#if rotationDirty}
          <Button size="sm" variant="chip" disabled={controller.isBusy} onclick={() => seedRotationDrafts()}>Reset unsaved changes</Button>
          <span class="text-sm text-muted-foreground">Unsaved rotation edits — other moves will not overwrite them.</span>
        {/if}
        <label class="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" bind:checked={negotiatedWaive} /> Negotiated buyouts when waiving
        </label>
      </div>
      <p class="mt-2 text-sm text-muted-foreground">
        Minute targets are per-game intentions out of 48; the staff balances the full 240. Rest days pause a player from the rotation.
        Waiving always asks first — the checkbox above chooses a negotiated buyout (15% discount) instead of a straight waive.
      </p>
    </Panel>

    <Panel as="section" padding="md" aria-label="Coaching plan">
      <h3 class="font-display text-xl font-bold tracking-tight uppercase">Coaching & development</h3>
      <div class="form-grid mt-3">
        <label>
          Development focus
          <select class="sel-input" bind:value={devPlayerId} onchange={() => (coachingDirty = true)}>
            <option value="">No focus player</option>
            {#each rows as row (row.playerId)}
              <option value={row.playerId}>{row.displayName} ({row.overall} OVR)</option>
            {/each}
          </select>
        </label>
        <label>
          Training intensity
          <select class="sel-input" bind:value={intensity} onchange={() => (coachingDirty = true)}>
            {#each TRAINING_INTENSITIES as level (level)}
              <option value={level}>{level}</option>
            {/each}
          </select>
        </label>
        <label>
          Training focus
          <select class="sel-input" bind:value={focus} onchange={() => (coachingDirty = true)}>
            <option value="">Team default</option>
            {#each UNIVERSE_TRAINING_FOCUSES as item (item)}
              <option value={item}>{item}</option>
            {/each}
          </select>
        </label>
        <label>
          Offseason program
          <select class="sel-input" bind:value={program} onchange={() => (coachingDirty = true)}>
            <option value="">None</option>
            {#each ['skills', 'strength', 'recovery', 'chemistry'] as item (item)}
              <option value={item}>{item}</option>
            {/each}
          </select>
        </label>
        <label>
          System
          <select class="sel-input" bind:value={scheme} onchange={() => (coachingDirty = true)}>
            <option value="">Staff choice</option>
            {#each FRANCHISE_SCHEMES as item (item)}
              <option value={item}>{item.replaceAll('-', ' ')}</option>
            {/each}
          </select>
        </label>
        <label>
          Opponent prep
          <select class="sel-input" bind:value={prep} onchange={() => (coachingDirty = true)}>
            <option value="">Automatic</option>
            {#each FRANCHISE_PREPS as item (item)}
              <option value={item}>{item.replaceAll('-', ' ')}</option>
            {/each}
          </select>
        </label>
      </div>
      <div class="mt-4">
        <Button tone="primary" disabled={controller.isBusy} onclick={() => void saveCoaching()}>Save coaching plan</Button>
        {#if coachingDirty}
          <Button size="sm" variant="chip" disabled={controller.isBusy} onclick={() => seedCoachingDrafts()}>Reset unsaved changes</Button>
          <span class="text-sm text-muted-foreground">Unsaved coaching edits — other moves will not overwrite them.</span>
        {/if}
      </div>
    </Panel>

    <Panel as="section" padding="md" aria-label="Free agents">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h3 class="font-display text-xl font-bold tracking-tight uppercase">Free agents</h3>
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <label>
            Search free agents
            <input class="sel-input" type="search" placeholder="Player name…" bind:value={faQuery} />
          </label>
          <label>
            Deal
            <select class="sel-input" bind:value={faKind}>
              <option value="standard-minimum">Standard minimum</option>
              <option value="ten-day">10-day</option>
              <option value="two-way">Two-way</option>
            </select>
          </label>
          {#if faKind === 'standard-minimum'}
            <label>
              Years
              <select class="sel-input" bind:value={faYears}>
                <option value="1">1</option>
                <option value="2">2</option>
              </select>
            </label>
          {/if}
        </div>
      </div>
      {#if freeAgents.length === 0}
        <EmptyState title="No free agents available" message="Waived players and unsigned veterans will show up here." surface="none" />
      {:else if visibleFreeAgents.length === 0}
        <EmptyState title="No free agents match" message="Try a different name search." surface="none" />
      {:else}
        <ul class="fa-list">
          {#each visibleFreeAgents.slice(0, 20) as player (player.playerId)}
            <li>
              <span class="min-w-0 flex-1">
                <span class="font-semibold">{player.displayName}</span>
                <span class="block text-sm text-muted-foreground">
                  {player.positions.primary} · {player.age} yrs · {overallOf(player)} OVR
                </span>
              </span>
              <Button
                size="sm"
                variant="chip"
                disabled={controller.isBusy}
                onclick={() =>
                  void controller.dispatch(
                    {
                      type: 'sign-hot-seat-free-agent',
                      playerId: player.playerId,
                      contractKind: faKind,
                      ...(faKind === 'standard-minimum' ? { years: Number(faYears) } : {}),
                    },
                    'Signing free agent',
                  )}
              >
                Sign
              </Button>
            </li>
          {/each}
        </ul>
        {#if visibleFreeAgents.length > 20}
          <p class="mt-2 text-sm text-muted-foreground">Showing the top 20 of {visibleFreeAgents.length} — search to narrow the list.</p>
        {/if}
      {/if}
    </Panel>
  </div>

  <DialogShell
    bind:open={waiveOpen}
    title={waivePlayer === null ? 'Waive player' : `Waive ${waivePlayer.displayName}?`}
    size="md"
    onOpenChange={(open) => {
      if (!open) waivePlayerId = null;
    }}
  >
    {#if waivePlayer !== null && waiveRow !== null && run !== null}
      {@const straight = waivePreviewFor(waivePlayer, run, false)}
      {@const negotiated = waivePreviewFor(waivePlayer, run, true)}
      {@const chosen = negotiatedWaive ? negotiated : straight}
      <p class="text-sm text-muted-foreground">
        {waivePlayer.displayName} ({waiveRow.overall} OVR) earns {formatDollars(waiveRow.salaryDollars)} × {waiveRow.yearsRemaining}y ({formatDollars(
          straight.remainingGuaranteedDollars,
        )}
        guaranteed still to pay). Waiving is permanent: he leaves the roster and becomes an unsigned free agent any team can sign.
      </p>
      <dl class="mt-3 grid gap-2 text-sm">
        <div>
          <dt class="font-semibold">Straight waive</dt>
          <dd>
            {formatDollars(straight.buyoutDollars)} dead money · {formatDollars(straight.dueThisSeasonDollars)} counts against this season's payroll.
          </dd>
        </div>
        <div>
          <dt class="font-semibold">Negotiated buyout (15% discount)</dt>
          <dd>
            {formatDollars(negotiated.buyoutDollars)} dead money · {formatDollars(negotiated.dueThisSeasonDollars)} counts against this season's
            payroll — saves {formatDollars(straight.buyoutDollars - negotiated.buyoutDollars)}.
          </dd>
        </div>
      </dl>
      <label class="mt-3 inline-flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" bind:checked={negotiatedWaive} /> Use a negotiated buyout
      </label>
      <p class="mt-2 text-sm">
        You chose: <strong>{negotiatedWaive ? 'negotiated buyout' : 'straight waive'}</strong> — {formatDollars(chosen.buyoutDollars)} dead money
        ({formatDollars(chosen.dueThisSeasonDollars)} this season).
      </p>
      {#if controller.error !== null}
        <div class="mt-3"><Alert tone="danger" title="Waive did not go through">{controller.error}</Alert></div>
      {/if}
    {:else}
      <p class="text-sm text-muted-foreground">This player is no longer on the roster.</p>
    {/if}
    {#snippet footer()}
      <Button variant="surface" disabled={controller.isBusy} onclick={() => (waiveOpen = false)}>Cancel</Button>
      <Button
        tone="danger"
        loading={controller.isBusy}
        disabled={controller.isBusy || waivePlayer === null}
        onclick={() => void confirmWaive()}
      >
        {negotiatedWaive ? 'Buy out player' : 'Waive player'}
      </Button>
    {/snippet}
  </DialogShell>
{/if}

<style>
  .num-input {
    width: 4.5rem;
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
  .fa-list {
    display: grid;
    gap: 0.375rem;
    list-style: none;
    margin: 0.75rem 0 0;
    padding: 0;
  }
  .fa-list li {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-control-radius-sm);
    padding: 0.5rem 0.75rem;
  }
  tr[data-starter] td {
    background: color-mix(in oklab, var(--color-primary) 8%, transparent);
  }
</style>
