<script lang="ts">
  import { appearanceWithTeamJersey } from './universe-presentation.js';
  import type { UniversePlayer, UniverseState, StarPatienceBand, StarPatienceEventKind } from '@hoop-rush/data-contracts';
  import { ClipboardList, Dumbbell, RefreshCw, Sparkles } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import FranchiseUniverseHealthControls from './FranchiseUniverseHealthControls.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import { useUniverseController } from './universe-context.js';
  import {
    moodDotColor,
    patienceBandLabel,
    patienceBandTone,
    appearanceByPlayerIdOf,
    trainingIntensityHint,
    trainingIntensityLabel,
    userRosterOf,
    userTeamOf,
  } from './universe-presentation.js';
  import { lockerPressureForRun, type LockerPressureItem, type LockerPressureSeverity } from './universe-locker-pressure.ts';
  import { promiseTrackerForRun } from './universe-promise-tracker.ts';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();

  type MeterTone = 'positive' | 'warning' | 'negative';

  const team = $derived(userTeamOf(run));
  const roster = $derived(userRosterOf(run));
  const appearanceByPlayerId = $derived(appearanceByPlayerIdOf(run));
  const pressureItems = $derived(lockerPressureForRun(run));
  const promiseRows = $derived(promiseTrackerForRun(run));

  function pressureTone(severity: LockerPressureSeverity): 'info' | 'warning' | 'danger' {
    if (severity === 'danger') return 'danger';
    if (severity === 'warning') return 'warning';
    return 'info';
  }

  function patienceMeterTone(value: number): MeterTone {
    if (value >= 65) return 'positive';
    if (value >= 45) return 'warning';
    return 'negative';
  }

  function alertTone(band: StarPatienceBand): 'info' | 'warning' | 'danger' {
    if (band === 'restless') return 'warning';
    if (band === 'extension-refusal' || band === 'trade-demand') return 'danger';
    return 'info';
  }

  function patienceEventKindLabel(kind: StarPatienceEventKind): string {
    switch (kind) {
      case 'leak-rumor':
        return 'Locker-room leak';
      case 'extension-refusal':
        return 'Extension refused';
      case 'trade-demand':
        return 'Trade demand';
    }
  }

  // --- Group pressure items by the player they concern ---------------------
  // locker-pressure sometimes sets playerId explicitly; other items encode
  // it as the `kind:playerId` suffix, and team-wide items have neither.
  function playerOfItem(item: LockerPressureItem): UniversePlayer | null {
    if (item.playerId) {
      const byId = roster.find((player) => player.playerId === item.playerId);
      if (byId !== undefined) return byId;
    }
    const suffix = item.id.includes(':') ? item.id.slice(item.id.lastIndexOf(':') + 1) : null;
    if (suffix !== null) {
      const bySuffix = roster.find((player) => player.playerId === suffix);
      if (bySuffix !== undefined) return bySuffix;
    }
    return roster.find((player) => item.title.includes(player.displayName)) ?? null;
  }

  interface ConcernGroup {
    readonly key: string;
    readonly player: UniversePlayer | null;
    readonly items: LockerPressureItem[];
  }

  const concernGroups = $derived.by(() => {
    const groups = new Map<string, ConcernGroup>();
    for (const item of pressureItems) {
      const player = playerOfItem(item);
      const key = player === null ? `team:${item.id}` : `player:${player.playerId}`;
      const existing = groups.get(key);
      if (existing === undefined) {
        groups.set(key, { key, player, items: [item] });
      } else {
        groups.set(key, { ...existing, items: [...existing.items, item] });
      }
    }
    return [...groups.values()];
  });
  const urgentGroups = $derived(
    concernGroups.filter((group) => group.items.some((item) => item.severity === 'danger' || item.severity === 'warning')),
  );
  const calmGroups = $derived(
    concernGroups.filter((group) => !group.items.some((item) => item.severity === 'danger' || item.severity === 'warning')),
  );
  const urgentCount = $derived(urgentGroups.length);
  const atRiskPromises = $derived(promiseRows.filter((row) => row.status === 'at-risk' || row.status === 'falling-behind').length);

  // --- Team morale (persisted mood/chemistry only — nothing invented) -----
  const chemistry = $derived(run.persistedMorale?.teamChemistry?.[run.userTeamId] ?? null);
  const moodRows = $derived(
    roster
      .filter((player) => player.persistedMood !== undefined && player.persistedMood !== null)
      .map((player) => ({ player, mood: player.persistedMood as number }))
      .sort((left, right) => right.mood - left.mood),
  );
  const happiest = $derived(moodRows[0] ?? null);
  const unhappiest = $derived(moodRows.length > 0 ? moodRows[moodRows.length - 1] : null);
  const avgMood = $derived(moodRows.length === 0 ? null : Math.round(moodRows.reduce((sum, row) => sum + row.mood, 0) / moodRows.length));

  const patienceBoard = $derived(controller.patienceBoard);
  const patienceLoading = $derived(controller.queryLoading['patienceBoard'] === true);
  const patienceError = $derived(controller.queryErrors['patienceBoard'] ?? null);
  const userPatience = $derived(
    (patienceBoard?.players.filter((player) => player.teamId === run.userTeamId) ?? []).sort(
      (left, right) => left.patience - right.patience,
    ),
  );
  const userAlerts = $derived(patienceBoard?.alerts.filter((alert) => alert.teamId === run.userTeamId) ?? []);

  const trainingIntensity = $derived(run.coaching.trainingIntensity ?? 'standard');
  const intensityLevel = $derived(trainingIntensity === 'light' ? 1 : trainingIntensity === 'heavy' ? 3 : 2);
  const developmentPlayerId = $derived(run.coaching.developmentPlayerId ?? null);
  const developmentPlayer = $derived(
    developmentPlayerId === null ? null : (roster.find((player) => player.playerId === developmentPlayerId) ?? null),
  );

  function isTradeItem(item: LockerPressureItem): boolean {
    return item.frontOfficeSection === 'trade' || item.id.startsWith('formal-demand') || item.id.startsWith('press-leak');
  }
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <!-- Single heading + at-a-glance room summary -->
  <header class="min-w-0">
    <h2 class="hs-title m-0">Locker Room</h2>
    <div class="hs-room-strip" aria-label={`${team.displayName} room summary`}>
      <span class="hs-room-strip-item">
        <strong data-tone={urgentCount > 0 ? 'negative' : 'positive'}>{urgentCount}</strong>
        need attention
      </span>
      {#if atRiskPromises > 0}
        <span class="hs-room-strip-item">
          <strong data-tone="negative">{atRiskPromises}</strong>
          promise{atRiskPromises === 1 ? '' : 's'} at risk
        </span>
      {/if}
      {#if chemistry !== null}
        <span class="hs-room-strip-item">
          <strong>{Math.round(chemistry)}</strong>
          chemistry
        </span>
      {:else if avgMood !== null}
        <span class="hs-room-strip-item">
          <strong>{avgMood}</strong>
          avg mood
        </span>
      {/if}
      {#if userPatience.length > 0}
        <span class="hs-room-strip-item">
          <strong>{userPatience.length}</strong>
          star{userPatience.length === 1 ? '' : 's'} tracked
        </span>
      {/if}
    </div>
  </header>

  <div class="hs-room-layout">
    <div class="hs-room-main grid min-w-0 gap-4">
      <!-- Needs attention: one card per player, worst concern first -->
      <section aria-labelledby="hs-locker-attention-heading" class="grid min-w-0 gap-2.5">
        <h3 id="hs-locker-attention-heading" class="hs-section-title m-0">Needs attention</h3>
        {#if urgentGroups.length === 0}
          <Panel as="section" padding="md" class="hs-glass">
            <p class="m-0 text-sm leading-relaxed text-[var(--hs-muted)]">
              No grievances, leaks, or demands right now. The basketball is the only storyline.
            </p>
          </Panel>
        {:else}
          {#each urgentGroups as group (group.key)}
            {@const primary = group.items[0]}
            {@const player = group.player}
            <article class="hs-concern-card" data-severity={primary.severity}>
              {#if player !== null}
                <div class="hs-concern-head">
                  <span class="hs-concern-portrait">
                    <PlayerPortrait
                      playerId={player.playerId}
                      displayName={player.displayName}
                      appearance={appearanceWithTeamJersey(player)}
                      variant="circle"
                    />
                  </span>
                  <span class="min-w-0 flex-1">
                    <strong class="hs-concern-name">{player.displayName}</strong>
                    <span class="hs-concern-meta">
                      {formatPositions(player.positions.playable)} · Age {player.age}
                      {#if player.demandStage === 'formal-demand'}
                        · Trade requested{/if}
                      {#if player.demandStage === 'press-leak'}
                        · Camp talking to media{/if}
                      {#if player.demandStage === 'role-pushback'}
                        · Wants a bigger role{/if}
                      {#if player.demandStage === 'grumbling'}
                        · Grumbling{/if}
                    </span>
                  </span>
                  <span class="hs-concern-ovr">
                    <RatingRing overall={Math.max(0, Math.min(100, Math.round(player.summaryRatings.overallRating)))} size="sm" />
                  </span>
                </div>
                <div class="hs-concern-meters">
                  <span class="hs-concern-meter">
                    <span class="hs-concern-meter-label">Patience <strong>{player.starPatience}</strong></span>
                    <Meter
                      value={player.starPatience}
                      min={0}
                      max={100}
                      size="sm"
                      tone={patienceMeterTone(player.starPatience)}
                      ariaLabel={`Patience for ${player.displayName}`}
                      valueText={`${player.starPatience} out of 100`}
                    />
                  </span>
                  {#if player.persistedMood !== undefined && player.persistedMood !== null}
                    <span class="hs-concern-meter">
                      <span class="hs-concern-meter-label">Mood <strong>{player.persistedMood}</strong></span>
                      <Meter
                        value={player.persistedMood}
                        min={0}
                        max={100}
                        size="sm"
                        tone={patienceMeterTone(player.persistedMood)}
                        ariaLabel={`Mood for ${player.displayName}`}
                        valueText={`${player.persistedMood} out of 100`}
                      />
                    </span>
                  {/if}
                </div>
              {/if}
              <strong class="hs-concern-title">{primary.title}</strong>
              <p class="hs-concern-detail">{primary.detail}</p>
              {#if group.items.length > 1}
                <ul class="hs-concern-more">
                  {#each group.items.slice(1) as extra (extra.id)}
                    <li><strong>{extra.title}.</strong> {extra.detail}</li>
                  {/each}
                </ul>
              {/if}
              <div class="hs-concern-actions">
                {#each group.items as item (item.id)}
                  {#if item.raiseMinutesTo !== null && item.raiseMinutesTo !== undefined && item.playerId}
                    <Button
                      size="sm"
                      tone="primary"
                      disabled={controller.busy}
                      onclick={() => void controller.adjustPlayerMinuteTarget(item.playerId!, item.raiseMinutesTo!)}
                    >
                      {item.actionLabel ?? 'Raise minutes'}
                    </Button>
                  {:else if item.teamSection !== null}
                    <Button size="sm" tone="secondary" onclick={() => controller.setTeamSection(item.teamSection!)}>
                      {item.actionLabel ?? 'Open'}
                    </Button>
                  {:else if item.frontOfficeSection !== null}
                    <Button size="sm" tone="secondary" onclick={() => controller.openFrontOffice(item.frontOfficeSection!)}>
                      {item.actionLabel ?? 'Open'}
                    </Button>
                  {/if}
                {/each}
                {#if player !== null}
                  {#if isTradeItem(primary)}
                    <Button
                      size="sm"
                      tone="primary"
                      disabled={controller.busy}
                      onclick={() => controller.openShopTarget({ kind: 'player', playerId: player.playerId })}
                    >
                      Find offers
                    </Button>
                  {/if}
                  <Button size="sm" tone="ghost" onclick={() => controller.openPlayerProfile(player.playerId)}>Profile</Button>
                  <Button size="sm" tone="ghost" onclick={() => controller.setTeamSection('rotation')}>View role</Button>
                {/if}
              </div>
            </article>
          {/each}
        {/if}

        {#if calmGroups.length > 0}
          <details class="hs-room-calm">
            <summary>
              Good news ({calmGroups.length})
              <span class="hs-room-calm-hint">Mentorship, earners, next-man-up notes</span>
            </summary>
            <div class="grid gap-2.5 pt-2.5">
              {#each calmGroups as group (group.key)}
                {@const primary = group.items[0]}
                {@const player = group.player}
                <article class="hs-concern-card" data-severity={primary.severity}>
                  {#if player !== null}
                    <div class="hs-concern-head">
                      <span class="hs-concern-portrait">
                        <PlayerPortrait
                          playerId={player.playerId}
                          displayName={player.displayName}
                          appearance={appearanceWithTeamJersey(player)}
                          variant="circle"
                        />
                      </span>
                      <span class="min-w-0 flex-1">
                        <strong class="hs-concern-name">{player.displayName}</strong>
                        <span class="hs-concern-meta">{formatPositions(player.positions.playable)} · Age {player.age}</span>
                      </span>
                      {#if player !== null}
                        <Button size="sm" tone="ghost" onclick={() => controller.openPlayerProfile(player.playerId)}>Profile</Button>
                      {/if}
                    </div>
                  {/if}
                  <strong class="hs-concern-title">{primary.title}</strong>
                  <p class="hs-concern-detail">{primary.detail}</p>
                  {#if group.items.length > 1}
                    <ul class="hs-concern-more">
                      {#each group.items.slice(1) as extra (extra.id)}
                        <li><strong>{extra.title}.</strong> {extra.detail}</li>
                      {/each}
                    </ul>
                  {/if}
                </article>
              {/each}
            </div>
          </details>
        {/if}
      </section>

      <!-- Star patience: compact rows under the concerns they explain -->
      <Panel as="section" padding="md" class="hs-glass grid gap-3" aria-labelledby="hs-locker-patience-heading">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <h3 id="hs-locker-patience-heading" class="hs-section-title m-0">Star patience</h3>
          <div class="flex shrink-0 items-center gap-2">
            {#if patienceBoard !== null && userPatience.length > 0}
              <Badge tone="neutral">{userPatience.length} tracked</Badge>
            {/if}
            {#if patienceLoading}
              <span class="text-xs text-[var(--hs-muted)]" role="status">Refreshing…</span>
            {/if}
          </div>
        </div>

        {#if patienceError !== null}
          <Alert tone="danger" title="Star patience unavailable">
            {patienceError}
            {#snippet actions()}
              <Button size="sm" tone="secondary" onclick={() => void controller.ensurePatience(true)}>
                <RefreshCw size={13} aria-hidden="true" /> Retry
              </Button>
            {/snippet}
          </Alert>
        {:else if patienceBoard === null && patienceLoading}
          <LoadingState variant="skeleton" lines={3} title="Loading star patience" />
        {:else if patienceBoard === null}
          <EmptyState
            surface="none"
            title="Patience board not loaded yet"
            message="Load the patience board to see how your stars are feeling."
          >
            {#snippet actions()}
              <Button size="sm" tone="secondary" onclick={() => void controller.ensurePatience(true)}>
                <RefreshCw size={13} aria-hidden="true" /> Load board
              </Button>
            {/snippet}
          </EmptyState>
        {:else if userPatience.length === 0}
          <p class="m-0 text-sm text-[var(--hs-muted)]">No tracked patience entries for {team.abbreviation} yet.</p>
        {:else}
          <div class="grid gap-2">
            {#each userPatience as player (player.playerId)}
              <article class="hs-patience-row">
                <span class="hs-concern-portrait hs-patience-portrait">
                  <PlayerPortrait
                    playerId={player.playerId}
                    displayName={player.displayName}
                    appearance={appearanceByPlayerId.get(player.playerId)}
                    variant="circle"
                  />
                </span>
                <span class="min-w-0 flex-1">
                  <strong class="hs-patience-name">{player.displayName}</strong>
                  <span class="hs-concern-meta">Age {player.age} · {player.overall} OVR</span>
                  <span class="hs-patience-summary">{player.summary}</span>
                </span>
                <span class="hs-patience-meter">
                  <Meter
                    value={player.patience}
                    min={0}
                    max={100}
                    size="sm"
                    tone={patienceMeterTone(player.patience)}
                    ariaLabel={`Patience for ${player.displayName}`}
                    valueText={`${player.patience} out of 100`}
                  />
                  <Badge tone={patienceBandTone(player.band)}>
                    <span class="hs-mood-dot mr-1" style:background={moodDotColor(player.patience)} aria-hidden="true"></span>
                    {patienceBandLabel(player.band)} · {player.patience}
                  </Badge>
                </span>
                <span class="hs-patience-actions">
                  {#if player.tradeDemanded}
                    <Button
                      size="sm"
                      tone="primary"
                      disabled={controller.busy}
                      onclick={() => controller.openShopTarget({ kind: 'player', playerId: player.playerId })}
                    >
                      Find offers
                    </Button>
                  {/if}
                  <Button size="sm" tone="ghost" onclick={() => controller.openPlayerProfile(player.playerId)}>Profile</Button>
                </span>
              </article>
            {/each}
          </div>
        {/if}

        {#if userAlerts.length > 0}
          <div class="grid gap-2 border-t border-[var(--hs-line-soft)] pt-3" role="group" aria-label="Star patience alerts">
            <p class="ui-label">Patience alerts</p>
            {#each userAlerts as alert, index (`${alert.playerId}-${alert.kind}-${index}`)}
              <Alert tone={alertTone(alert.band)} title={`${alert.playerName} · ${patienceEventKindLabel(alert.kind)}`}>
                <div class="grid gap-1.5">
                  <span>{alert.summary}</span>
                  <span class="inline-flex flex-wrap items-center gap-1.5">
                    <span class="hs-mood-dot" style:background={moodDotColor(alert.patience)} aria-hidden="true"></span>
                    <Badge tone={patienceBandTone(alert.band)}>
                      {patienceBandLabel(alert.band)} · {alert.patience}
                    </Badge>
                    <Button size="sm" tone="secondary" onclick={() => controller.openPlayerProfile(alert.playerId)}>Profile</Button>
                    {#if alert.kind === 'trade-demand'}
                      <Button
                        size="sm"
                        tone="primary"
                        disabled={controller.busy}
                        onclick={() => controller.openShopTarget({ kind: 'player', playerId: alert.playerId })}
                      >
                        Find offers
                      </Button>
                    {/if}
                  </span>
                </div>
              </Alert>
            {/each}
          </div>
        {/if}
      </Panel>

      <FranchiseUniverseHealthControls {run} />
    </div>

    <!-- Right rail: morale, promises, practice -->
    <div class="hs-room-rail grid min-w-0 content-start gap-4">
      <Panel as="section" padding="md" class="hs-glass grid gap-3" aria-labelledby="hs-locker-morale-heading">
        <h3 id="hs-locker-morale-heading" class="hs-section-title m-0">Team morale</h3>
        {#if chemistry !== null}
          <div class="hs-morale-big">
            <strong>{Math.round(chemistry)}</strong>
            <span>chemistry</span>
          </div>
          <Meter
            value={chemistry}
            min={0}
            max={100}
            size="sm"
            tone={patienceMeterTone(chemistry)}
            ariaLabel="Team chemistry"
            valueText={`${Math.round(chemistry)} out of 100`}
          />
        {:else if avgMood !== null}
          <div class="hs-morale-big">
            <strong>{avgMood}</strong>
            <span>average mood</span>
          </div>
          <Meter
            value={avgMood}
            min={0}
            max={100}
            size="sm"
            tone={patienceMeterTone(avgMood)}
            ariaLabel="Average player mood"
            valueText={`${avgMood} out of 100`}
          />
        {:else}
          <p class="m-0 text-sm text-[var(--hs-muted)]">No mood readings recorded yet this season.</p>
        {/if}
        {#if happiest !== null}
          <div class="hs-morale-row">
            <span class="hs-concern-portrait hs-morale-portrait">
              <PlayerPortrait
                playerId={happiest.player.playerId}
                displayName={happiest.player.displayName}
                appearance={appearanceWithTeamJersey(happiest.player)}
                variant="circle"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="hs-morale-label">Happiest</span>
              <strong class="hs-morale-name">{happiest.player.displayName}</strong>
            </span>
            <strong class="hs-morale-score" data-tone="positive">{happiest.mood}</strong>
          </div>
        {/if}
        {#if unhappiest !== null && unhappiest.player.playerId !== happiest?.player.playerId}
          <div class="hs-morale-row">
            <span class="hs-concern-portrait hs-morale-portrait">
              <PlayerPortrait
                playerId={unhappiest.player.playerId}
                displayName={unhappiest.player.displayName}
                appearance={appearanceWithTeamJersey(unhappiest.player)}
                variant="circle"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="hs-morale-label">Unhappiest</span>
              <strong class="hs-morale-name">{unhappiest.player.displayName}</strong>
            </span>
            <strong class="hs-morale-score" data-tone={unhappiest.mood < 45 ? 'negative' : 'warning'}>{unhappiest.mood}</strong>
          </div>
        {/if}
      </Panel>

      {#if promiseRows.length > 0}
        <Panel as="section" padding="md" class="hs-glass grid gap-2.5" aria-labelledby="hs-promise-tracker-heading">
          <h3 id="hs-promise-tracker-heading" class="hs-section-title m-0">Role promises</h3>
          <div class="grid gap-2">
            {#each promiseRows as row (row.playerId)}
              <div class="hs-promise-row">
                <span class="min-w-0">
                  <strong class="hs-promise-name">{row.playerName}</strong>
                  <span class="hs-concern-meta">
                    {row.role} · promised {String(row.promisedMinutes)} MPG · actual {row.actualMinutes?.toFixed(1) ?? '—'} MPG
                  </span>
                </span>
                <span class="flex shrink-0 items-center gap-1.5">
                  <Badge
                    tone={row.status === 'on-track'
                      ? 'positive'
                      : row.status === 'falling-behind' || row.status === 'at-risk'
                        ? 'negative'
                        : 'neutral'}
                  >
                    {row.status === 'on-track'
                      ? 'On track'
                      : row.status === 'falling-behind'
                        ? 'Falling behind'
                        : row.status === 'at-risk'
                          ? 'At risk'
                          : row.status === 'concluding'
                            ? 'Concluding'
                            : 'Pending'}
                  </Badge>
                  {#if row.status === 'at-risk' || row.status === 'falling-behind'}
                    <Button
                      size="sm"
                      tone="secondary"
                      disabled={controller.busy}
                      onclick={() => void controller.adjustPlayerMinuteTarget(row.playerId, row.promisedMinutes)}
                    >
                      Restore minutes
                    </Button>
                  {/if}
                </span>
              </div>
            {/each}
          </div>
        </Panel>
      {/if}

      <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid gap-3" aria-labelledby="hs-locker-practice-heading">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <h3 id="hs-locker-practice-heading" class="hs-section-title m-0">Practice &amp; development</h3>
          <Button size="sm" tone="secondary" onclick={() => controller.setTeamSection('rotation')}>
            <ClipboardList size={14} aria-hidden="true" /> Rotation
          </Button>
        </div>
        <div class="grid gap-2.5">
          <div class="hs-locker-plan-block">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="ui-label">Training intensity</span>
              <span class="hs-locker-pips" aria-hidden="true">
                {#each [1, 2, 3] as const as pip (pip)}
                  <i data-on={pip <= intensityLevel ? 'true' : undefined}></i>
                {/each}
              </span>
            </div>
            <div class="flex items-center gap-2">
              <Dumbbell size={18} class="shrink-0 text-[var(--hs-rim-text)]" aria-hidden="true" />
              <strong class="hs-plan-big">{trainingIntensityLabel(trainingIntensity)}</strong>
            </div>
            <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">{trainingIntensityHint(trainingIntensity)}</p>
          </div>
          <div class="hs-locker-plan-block">
            <span class="ui-label">Development focus</span>
            {#if developmentPlayer !== null}
              {@const overall = Math.round(developmentPlayer.summaryRatings.overallRating)}
              <div class="flex min-w-0 items-center gap-2.5">
                <span class="hs-concern-portrait">
                  <PlayerPortrait
                    playerId={developmentPlayer.playerId}
                    displayName={developmentPlayer.displayName}
                    appearance={appearanceWithTeamJersey(developmentPlayer)}
                    variant="circle"
                  />
                </span>
                <div class="min-w-0">
                  <strong class="hs-plan-name">{developmentPlayer.displayName}</strong>
                  <span class="hs-concern-meta">
                    Age {developmentPlayer.age} · {formatPositions(developmentPlayer.positions.playable)} · {overall} OVR · Pot {Math.round(
                      developmentPlayer.potentialOverall,
                    )}
                  </span>
                </div>
              </div>
              <p class="m-0 flex items-start gap-1.5 text-xs leading-relaxed text-[var(--hs-muted)]">
                <Sparkles size={13} class="mt-0.5 shrink-0 text-[var(--hs-gold-bright)]" aria-hidden="true" />
                <span>Gets extra reps and progression priority on top of the team load.</span>
              </p>
            {:else}
              <div class="flex items-center gap-2">
                <Sparkles size={18} class="shrink-0 text-[var(--hs-muted)]" aria-hidden="true" />
                <strong class="hs-plan-big">Balanced development</strong>
              </div>
              <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
                No single focus selected. Extra reps are spread across the roster’s young players.
              </p>
            {/if}
          </div>
        </div>
      </Panel>
    </div>
  </div>
</div>

<style>
  .hs-section-title {
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--hs-ink);
  }
  .hs-room-layout {
    display: grid;
    gap: 1rem;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
  }
  @media (min-width: 1080px) {
    .hs-room-layout {
      grid-template-columns: minmax(0, 2fr) minmax(17rem, 1fr);
    }
  }
  .hs-room-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 1.1rem;
    margin-top: 0.45rem;
    font-family: var(--hs-font-mono);
    font-size: 0.78rem;
    color: var(--hs-muted);
  }
  .hs-room-strip-item {
    display: inline-flex;
    align-items: baseline;
    gap: 0.35rem;
  }
  .hs-room-strip-item strong {
    font-family: var(--hs-font-display);
    font-size: 1.25rem;
    font-weight: 800;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-room-strip-item strong[data-tone='negative'] {
    color: var(--hs-bad-ink);
  }
  .hs-room-strip-item strong[data-tone='positive'] {
    color: var(--hs-good-ink);
  }
  .hs-concern-card {
    display: grid;
    gap: 0.4rem;
    min-width: 0;
    padding: 0.85rem 0.95rem;
    border: 1px solid var(--hs-line-soft);
    border-left: 3px solid var(--hs-warn);
    border-radius: var(--hs-radius);
    background: radial-gradient(70% 110% at 0% 0%, rgb(243 241 235 / 0.045), transparent 60%), rgb(10 12 17 / 0.55);
  }
  .hs-concern-card[data-severity='danger'] {
    border-left-color: var(--hs-bad);
  }
  .hs-concern-card[data-severity='positive'] {
    border-left-color: var(--hs-good);
  }
  .hs-concern-card[data-severity='note'] {
    border-left-color: var(--hs-rim);
  }
  .hs-concern-head {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
  }
  .hs-concern-portrait {
    display: block;
    flex: none;
    width: 2.75rem;
    height: 2.75rem;
    overflow: hidden;
    border-radius: 999px;
    background: var(--hs-surface-2);
  }
  .hs-concern-name,
  .hs-patience-name,
  .hs-promise-name,
  .hs-plan-name {
    display: block;
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 1.1rem;
    font-weight: 800;
    line-height: 1.05;
    letter-spacing: 0.01em;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--hs-ink);
  }
  .hs-concern-meta {
    display: block;
    margin-top: 0.15rem;
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    color: var(--hs-muted);
  }
  .hs-concern-meters {
    display: grid;
    gap: 0.35rem 1.25rem;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr));
  }
  .hs-concern-meter {
    display: grid;
    gap: 0.2rem;
    min-width: 0;
  }
  .hs-concern-meter-label {
    font-family: var(--hs-font-mono);
    font-size: 0.7rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--hs-muted);
  }
  .hs-concern-meter-label strong {
    color: var(--hs-ink);
  }
  .hs-concern-title {
    font-size: 0.95rem;
    font-weight: 800;
    color: var(--hs-ink);
  }
  .hs-concern-detail {
    margin: 0;
    font-size: 0.85rem;
    line-height: 1.45;
    color: var(--hs-muted);
  }
  .hs-concern-more {
    display: grid;
    gap: 0.25rem;
    margin: 0;
    padding-left: 1.1rem;
    font-size: 0.82rem;
    line-height: 1.4;
    color: var(--hs-muted);
  }
  .hs-concern-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-top: 0.15rem;
  }
  .hs-room-calm {
    min-width: 0;
    padding: 0.7rem 0.9rem;
    border: 1px dashed var(--hs-line-strong);
    border-radius: var(--hs-radius);
  }
  .hs-room-calm summary {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.4rem 0.7rem;
    cursor: pointer;
    font-family: var(--hs-font-display);
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: var(--hs-ink);
  }
  .hs-room-calm-hint {
    font-family: var(--hs-font-body);
    font-size: 0.78rem;
    font-weight: 400;
    letter-spacing: 0;
    text-transform: none;
    color: var(--hs-muted);
  }
  .hs-patience-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(10 12 17 / 0.55);
  }
  .hs-patience-summary {
    display: block;
    margin-top: 0.2rem;
    font-size: 0.8rem;
    line-height: 1.4;
    color: var(--hs-muted);
  }
  .hs-patience-meter {
    display: grid;
    flex: 1 1 9rem;
    gap: 0.3rem;
    min-width: 8rem;
    justify-items: start;
  }
  .hs-patience-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .hs-morale-big {
    display: flex;
    align-items: baseline;
    gap: 0.5rem;
  }
  .hs-morale-big strong {
    font-family: var(--hs-font-display);
    font-size: 2.6rem;
    font-weight: 800;
    line-height: 0.95;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-morale-big span {
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--hs-muted);
  }
  .hs-morale-row {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
    padding-top: 0.6rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  .hs-morale-portrait {
    width: 2.25rem;
    height: 2.25rem;
  }
  .hs-morale-label {
    display: block;
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: var(--hs-muted);
  }
  .hs-morale-name {
    display: block;
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 1rem;
    font-weight: 800;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--hs-ink);
  }
  .hs-morale-score {
    font-family: var(--hs-font-display);
    font-size: 1.5rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .hs-morale-score[data-tone='positive'] {
    color: var(--hs-good-ink);
  }
  .hs-morale-score[data-tone='warning'] {
    color: var(--hs-warn-ink);
  }
  .hs-morale-score[data-tone='negative'] {
    color: var(--hs-bad-ink);
  }
  .hs-promise-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem 0.75rem;
    min-width: 0;
  }
  .hs-locker-plan-block {
    display: grid;
    align-content: start;
    gap: 0.6rem;
    min-width: 0;
    padding: 0.8rem 0.85rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(85% 110% at 0% 0%, color-mix(in oklab, var(--hs-rim) 10%, transparent) 0%, transparent 62%), var(--hs-surface-well);
  }
  .hs-plan-big {
    font-family: var(--hs-font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
    color: var(--hs-ink);
  }
  .hs-locker-pips {
    display: inline-flex;
    align-items: flex-end;
    gap: 0.16rem;
  }
  .hs-locker-pips i {
    display: block;
    width: 0.28rem;
    height: 0.55rem;
    border-radius: 1px;
    background: rgb(243 241 235 / 0.14);
  }
  .hs-locker-pips i:nth-child(2) {
    height: 0.75rem;
  }
  .hs-locker-pips i:nth-child(3) {
    height: 0.95rem;
  }
  .hs-locker-pips i[data-on='true'] {
    background: var(--hs-select);
  }
</style>
