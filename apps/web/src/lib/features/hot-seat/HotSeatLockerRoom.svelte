<script lang="ts">
  import type {
    HotSeatPlayer,
    HotSeatPlayerHealth,
    HotSeatState,
    StarPatienceBand,
    StarPatienceEventKind,
  } from '@hoop-rush/data-contracts';
  import { ClipboardList, Dumbbell, RefreshCw, Sparkles } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    moodDotColor,
    patienceBandLabel,
    patienceBandTone,
    trainingIntensityHint,
    trainingIntensityLabel,
    userRosterOf,
    userTeamOf,
  } from './hot-seat-presentation.js';

  const FATIGUE_ALERT_THRESHOLD = 60;
  const RECENT_INCIDENT_LIMIT = 8;

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  type AlertTone = 'info' | 'warning' | 'danger';
  type MeterTone = 'positive' | 'warning' | 'negative';
  type StatTone = 'default' | 'muted' | 'accent' | 'negative';

  interface WorkloadRow {
    readonly player: HotSeatPlayer;
    readonly health: HotSeatPlayerHealth | null;
    readonly injured: boolean;
    readonly fatigue: number;
  }

  const team = $derived(userTeamOf(run));
  const roster = $derived(userRosterOf(run));
  const teamHealth = $derived(run.season.health[run.userTeamId]);
  const healthPlayers = $derived(teamHealth?.players ?? {});

  const patienceBoard = $derived(controller.patienceBoard);
  const patienceLoading = $derived(controller.queryLoading['patience'] === true);
  const patienceError = $derived(controller.queryErrors['patience'] ?? null);
  const userPatience = $derived(
    (patienceBoard?.players.filter((player) => player.teamId === run.userTeamId) ?? []).sort(
      (left, right) => left.patience - right.patience,
    ),
  );
  const userAlerts = $derived(
    patienceBoard?.alerts.filter((alert) => alert.teamId === run.userTeamId) ?? [],
  );

  const trainingIntensity = $derived(run.coaching.trainingIntensity ?? 'standard');
  const intensityLevel = $derived(
    trainingIntensity === 'light' ? 1 : trainingIntensity === 'heavy' ? 3 : 2,
  );
  const developmentPlayerId = $derived(run.coaching.developmentPlayerId ?? null);
  const developmentPlayer = $derived(
    developmentPlayerId === null
      ? null
      : (roster.find((player) => player.playerId === developmentPlayerId) ?? null),
  );

  const injuredCount = $derived(
    roster.filter((player) => (healthPlayers[player.playerId]?.injuryGamesRemaining ?? 0) > 0)
      .length,
  );
  const highFatigueCount = $derived(
    roster.filter(
      (player) => (healthPlayers[player.playerId]?.fatigue ?? 0) >= FATIGUE_ALERT_THRESHOLD,
    ).length,
  );
  const trainingLoad = $derived(teamHealth?.trainingLoad ?? null);
  const trainingLoadTone = $derived.by((): StatTone => {
    if (trainingLoad === null) return 'muted';
    if (trainingLoad >= 70) return 'negative';
    if (trainingLoad >= 45) return 'accent';
    return 'default';
  });

  const workloadRows = $derived.by((): WorkloadRow[] => {
    const rows = roster.map((player) => {
      const health = healthPlayers[player.playerId] ?? null;
      return {
        player,
        health,
        injured: (health?.injuryGamesRemaining ?? 0) > 0,
        fatigue: health?.fatigue ?? 0,
      };
    });
    return rows.sort(
      (left, right) =>
        right.fatigue - left.fatigue ||
        Number(right.injured) - Number(left.injured) ||
        left.player.displayName.localeCompare(right.player.displayName),
    );
  });

  const recentEvents = $derived([...run.patienceEvents].reverse().slice(0, RECENT_INCIDENT_LIMIT));

  function fatigueTone(fatigue: number): MeterTone {
    if (fatigue >= 70) return 'negative';
    if (fatigue >= 45) return 'warning';
    return 'positive';
  }

  function patienceMeterTone(patience: number): MeterTone {
    if (patience >= 65) return 'positive';
    if (patience >= 45) return 'warning';
    return 'negative';
  }

  function alertTone(band: StarPatienceBand): AlertTone {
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

  function injuryBadgeText(gamesRemaining: number, label: string | null): string {
    return label === null ? `Out ${gamesRemaining}G` : `Out ${gamesRemaining}G · ${label}`;
  }
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <header class="min-w-0">
    <p class="hs-kicker">Team culture · conditioning &amp; morale</p>
    <h2 class="hs-title m-0 mt-0.5">Locker room</h2>
    <p class="m-0 mt-1 max-w-prose text-sm text-[var(--hs-muted)]">
      Track star patience, workload, and practice load for {team.displayName}. Keep your stars happy
      and your rotation fresh before the next tip-off.
    </p>
  </header>

  <Panel as="section" padding="md" class="hs-glass" aria-labelledby="hs-locker-summary-heading">
    <h3 id="hs-locker-summary-heading" class="sr-only">Locker room summary</h3>
    <div class="hs-locker-summary">
      <StatGrid columns={5} mobile={2}>
        <StatTile
          label="Roster"
          size="lg"
          surface="tile"
          value={String(roster.length)}
          note="Players under contract"
        />
        <StatTile
          label="Out injured"
          size="lg"
          surface="tile"
          tone={injuredCount > 0 ? 'negative' : 'default'}
          value={String(injuredCount)}
          note={injuredCount === 0 ? 'Everyone available' : `${injuredCount} sidelined`}
        />
        <StatTile
          label={`Fatigue ≥ ${FATIGUE_ALERT_THRESHOLD}`}
          size="lg"
          surface="tile"
          tone={highFatigueCount > 0 ? 'accent' : 'default'}
          value={String(highFatigueCount)}
          note={highFatigueCount === 0 ? 'No heavy legs' : 'Flagged for rest'}
        />
        <StatTile
          label="Training load"
          size="lg"
          surface="tile"
          tone={trainingLoadTone}
          value={trainingLoad === null ? '—' : String(Math.round(trainingLoad))}
          note={trainingLoad === null ? 'No workload data yet' : 'Team load (0–100)'}
        />
        <StatTile
          label="Practice intensity"
          size="lg"
          surface="tile"
          value={trainingIntensityLabel(trainingIntensity)}
          note="Weekly team setting"
        />
      </StatGrid>
    </div>
  </Panel>

  <Panel
    as="section"
    padding="md"
    class="hs-glass hs-glass-rim grid gap-4"
    aria-labelledby="hs-locker-practice-heading"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="hs-kicker">Coaching plan</p>
        <h3
          id="hs-locker-practice-heading"
          class="m-0 mt-0.5 font-display text-2xl leading-none font-extrabold uppercase"
        >
          Practice &amp; development
        </h3>
        <p class="m-0 mt-1 max-w-prose text-xs leading-relaxed text-[var(--hs-muted)]">
          Saved practice load and development focus applied from your next game.
        </p>
      </div>
      <Button size="sm" tone="secondary" onclick={() => controller.setTeamSection('rotation')}>
        <ClipboardList size={14} aria-hidden="true" /> Set rotation &amp; development
      </Button>
    </div>

    <div class="grid gap-3 md:grid-cols-2">
      <div class="hs-locker-plan-block">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="hs-kicker">Training intensity</span>
          <span class="hs-locker-pips" aria-hidden="true">
            {#each [1, 2, 3] as const as pip (pip)}
              <i data-on={pip <= intensityLevel ? 'true' : undefined}></i>
            {/each}
          </span>
        </div>
        <div class="flex items-center gap-2">
          <Dumbbell size={18} class="shrink-0 text-[var(--hs-rim-text)]" aria-hidden="true" />
          <strong class="font-display text-2xl leading-none font-extrabold uppercase">
            {trainingIntensityLabel(trainingIntensity)}
          </strong>
        </div>
        <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
          {trainingIntensityHint(trainingIntensity)}
        </p>
      </div>

      <div class="hs-locker-plan-block">
        <span class="hs-kicker">Development focus</span>
        {#if developmentPlayer !== null}
          {@const overall = Math.round(developmentPlayer.summaryRatings.overallRating)}
          <div class="flex min-w-0 items-center gap-2.5">
            <span class="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]">
              <HotSeatPortrait
                playerId={developmentPlayer.playerId}
                displayName={developmentPlayer.displayName}
                variant="circle"
              />
            </span>
            <div class="min-w-0">
              <strong
                class="block truncate font-display text-xl leading-none font-extrabold uppercase"
              >
                {developmentPlayer.displayName}
              </strong>
              <span class="mt-0.5 block truncate font-mono text-[0.625rem] text-[var(--hs-muted)]">
                Age {developmentPlayer.age} · {formatPositions(
                  developmentPlayer.positions.playable,
                )} · {overall} OVR · Pot {Math.round(developmentPlayer.potentialOverall)}
              </span>
            </div>
          </div>
          <p class="m-0 flex items-start gap-1.5 text-xs leading-relaxed text-[var(--hs-muted)]">
            <Sparkles
              size={13}
              class="mt-0.5 shrink-0 text-[var(--hs-gold-bright)]"
              aria-hidden="true"
            />
            <span>Gets extra reps and progression priority on top of the team load.</span>
          </p>
        {:else}
          <div class="flex items-center gap-2">
            <Sparkles size={18} class="shrink-0 text-[var(--hs-muted)]" aria-hidden="true" />
            <strong class="font-display text-2xl leading-none font-extrabold uppercase">
              Balanced development
            </strong>
          </div>
          <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
            No single focus selected. Extra reps are spread across the roster’s young players.
          </p>
        {/if}
      </div>
    </div>
  </Panel>

  <Panel
    as="section"
    padding="md"
    class="hs-glass grid gap-3"
    aria-labelledby="hs-locker-patience-heading"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="hs-kicker">Morale watch</p>
        <h3
          id="hs-locker-patience-heading"
          class="m-0 mt-0.5 font-display text-xl leading-none font-extrabold uppercase"
        >
          Star patience
        </h3>
        <p class="m-0 mt-1 max-w-prose text-xs leading-relaxed text-[var(--hs-muted)]">
          How close your stars are to losing patience — winning and playing them buys time.
        </p>
      </div>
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
      <EmptyState
        surface="none"
        title={`No tracked patience entries for ${team.abbreviation} yet`}
        message="Star patience appears once your high-profile players have a reason to react."
      />
    {:else}
      <div class="grid gap-2 sm:grid-cols-2">
        {#each userPatience as player (player.playerId)}
          <article class="hs-locker-card">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="inline-flex min-w-0 items-center gap-2">
                <span
                  class="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]"
                >
                  <HotSeatPortrait
                    playerId={player.playerId}
                    displayName={player.displayName}
                    variant="circle"
                  />
                </span>
                <span class="min-w-0">
                  <strong
                    class="block truncate font-display text-lg leading-none font-extrabold uppercase"
                  >
                    {player.displayName}
                  </strong>
                  <span class="mt-0.5 block font-mono text-[0.625rem] text-[var(--hs-muted)]">
                    Age {player.age} · {player.overall} OVR
                  </span>
                </span>
              </span>
              <Badge tone={patienceBandTone(player.band)}>
                <span
                  class="hs-mood-dot mr-1"
                  style:background={moodDotColor(player.patience)}
                  aria-hidden="true"
                ></span>
                {patienceBandLabel(player.band)} · {player.patience}
              </Badge>
            </div>
            <div class="mt-2.5 flex items-center gap-2">
              <Meter
                value={player.patience}
                min={0}
                max={100}
                size="sm"
                tone={patienceMeterTone(player.patience)}
                ariaLabel={`Patience for ${player.displayName}`}
                valueText={`${player.patience} out of 100`}
              />
              <span
                class="w-7 shrink-0 text-right font-mono text-[0.6875rem] font-bold text-[var(--hs-ink)]"
              >
                {player.patience}
              </span>
            </div>
            <p class="m-0 mt-1.5 text-xs leading-relaxed text-[var(--hs-muted)]">
              {player.summary}
            </p>
            {#if player.tradeDemanded || player.extensionRefused}
              <div class="mt-2 flex flex-wrap gap-1.5">
                {#if player.tradeDemanded}
                  <Badge tone="negative">Trade demanded</Badge>
                {/if}
                {#if player.extensionRefused}
                  <Badge tone="negative">Extension refused</Badge>
                {/if}
              </div>
            {/if}
          </article>
        {/each}
      </div>
    {/if}

    {#if userAlerts.length > 0}
      <div
        class="grid gap-2 border-t border-[var(--hs-line-soft)] pt-3"
        role="group"
        aria-label="Star patience alerts"
      >
        <p class="hs-kicker">Patience alerts</p>
        {#each userAlerts as alert, index (`${alert.playerId}-${alert.kind}-${index}`)}
          <Alert
            tone={alertTone(alert.band)}
            title={`${alert.playerName} · ${patienceEventKindLabel(alert.kind)}`}
          >
            <div class="grid gap-1.5">
              <span>{alert.summary}</span>
              <span class="inline-flex items-center gap-1.5">
                <span
                  class="hs-mood-dot"
                  style:background={moodDotColor(alert.patience)}
                  aria-hidden="true"
                ></span>
                <Badge tone={patienceBandTone(alert.band)}>
                  {patienceBandLabel(alert.band)} · {alert.patience}
                </Badge>
              </span>
            </div>
          </Alert>
        {/each}
      </div>
    {/if}
  </Panel>

  <Panel
    as="section"
    padding="md"
    class="hs-glass grid gap-3"
    aria-labelledby="hs-locker-workload-heading"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="hs-kicker">Conditioning &amp; availability</p>
        <h3
          id="hs-locker-workload-heading"
          class="m-0 mt-0.5 font-display text-xl leading-none font-extrabold uppercase"
        >
          Workload &amp; injury report
        </h3>
        <p class="m-0 mt-1 max-w-prose text-xs leading-relaxed text-[var(--hs-muted)]">
          Fatigue, minutes, and availability across the roster. Players at {FATIGUE_ALERT_THRESHOLD}+
          fatigue are flagged for rest.
        </p>
      </div>
      <Badge tone={injuredCount > 0 ? 'negative' : 'positive'}>
        {injuredCount > 0 ? `${injuredCount} out` : 'Full strength'}
      </Badge>
    </div>

    {#if teamHealth === undefined}
      <EmptyState
        surface="none"
        title="No workload data yet"
        message="Fatigue, injuries, and minutes appear here after your team plays its first game."
      />
    {:else}
      <ul
        class="m-0 grid list-none gap-2 p-0"
        aria-label={`${team.displayName} workload and injury report`}
      >
        {#each workloadRows as row (row.player.playerId)}
          {@const health = row.health}
          <li class="hs-locker-workload-row" data-injured={row.injured ? 'true' : undefined}>
            <div class="flex min-w-0 items-center gap-2.5">
              <span class="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]">
                <HotSeatPortrait
                  playerId={row.player.playerId}
                  displayName={row.player.displayName}
                  variant="circle"
                />
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                  <strong class="truncate text-[0.8125rem] leading-tight font-bold">
                    {row.player.displayName}
                  </strong>
                  {#if row.injured && health !== null}
                    <Badge tone="negative">
                      {injuryBadgeText(health.injuryGamesRemaining, health.injuryLabel)}
                    </Badge>
                  {:else if health !== null && health.fatigue >= FATIGUE_ALERT_THRESHOLD}
                    <Badge tone="accent">Load watch</Badge>
                  {/if}
                </div>
                <span
                  class="mt-0.5 block truncate font-mono text-[0.625rem] text-[var(--hs-muted)]"
                >
                  {formatPositions(row.player.positions.playable)} · Age {row.player.age}
                </span>
              </div>
            </div>

            <div class="min-w-0">
              {#if health !== null}
                <div
                  class="flex items-center justify-between gap-2 font-mono text-[0.625rem] text-[var(--hs-muted)]"
                >
                  <span>Fatigue</span>
                  <span class="font-bold text-[var(--hs-ink)]">
                    {Math.round(health.fatigue)}/100
                  </span>
                </div>
                <Meter
                  value={health.fatigue}
                  min={0}
                  max={100}
                  size="sm"
                  tone={fatigueTone(health.fatigue)}
                  ariaLabel={`Fatigue for ${row.player.displayName}`}
                  valueText={`${Math.round(health.fatigue)} out of 100`}
                  class="mt-1"
                />
              {:else}
                <span class="font-mono text-[0.625rem] text-[var(--hs-muted)]">
                  No workload data yet
                </span>
              {/if}
            </div>

            <dl class="hs-locker-workload-stats">
              <div>
                <dt>GP</dt>
                <dd>{health?.gamesPlayed ?? '—'}</dd>
              </div>
              <div>
                <dt>Minutes</dt>
                <dd>{health !== null ? Math.round(health.totalMinutes) : '—'}</dd>
              </div>
              <div>
                <dt>Missed</dt>
                <dd>{health?.gamesMissed ?? '—'}</dd>
              </div>
            </dl>
          </li>
        {/each}
      </ul>
    {/if}
  </Panel>

  <Panel
    as="section"
    padding="md"
    class="hs-glass grid gap-3"
    aria-labelledby="hs-locker-timeline-heading"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="hs-kicker">Patience timeline</p>
        <h3
          id="hs-locker-timeline-heading"
          class="m-0 mt-0.5 font-display text-xl leading-none font-extrabold uppercase"
        >
          Recent locker-room incidents
        </h3>
        <p class="m-0 mt-1 max-w-prose text-xs leading-relaxed text-[var(--hs-muted)]">
          The latest mood swings, extension refusals, and trade chatter from around the league.
        </p>
      </div>
      {#if run.patienceEvents.length > 0}
        <Badge tone="neutral">{run.patienceEvents.length} logged</Badge>
      {/if}
    </div>

    {#if recentEvents.length === 0}
      <EmptyState
        surface="none"
        title="Quiet locker room"
        message="No patience incidents logged yet. Mood swings show up here after games and offseason decisions."
      />
    {:else}
      <ol class="hs-locker-timeline" aria-label="Recent locker-room incidents">
        {#each recentEvents as event (event.eventId)}
          <li class="hs-locker-timeline-item">
            <span
              class="hs-locker-timeline-dot"
              style:background={moodDotColor(event.patience)}
              aria-hidden="true"
            ></span>
            <article class="hs-locker-card">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <strong class="font-display text-base leading-none font-extrabold uppercase">
                    {event.playerName}
                  </strong>
                  <span class="font-mono text-[0.625rem] text-[var(--hs-muted)]">
                    {event.teamName} · {event.seasonYear}
                  </span>
                </span>
                <span class="inline-flex flex-wrap items-center gap-1.5">
                  <span class="hs-locker-kind">{patienceEventKindLabel(event.kind)}</span>
                  <Badge tone={patienceBandTone(event.band)}>
                    {patienceBandLabel(event.band)} · {event.patience}
                  </Badge>
                </span>
              </div>
              <p class="m-0 mt-1.5 text-xs leading-relaxed text-[var(--hs-muted)]">
                {event.summary}
              </p>
            </article>
          </li>
        {/each}
      </ol>
    {/if}
  </Panel>
</div>

<style>
  .hs-locker-card {
    display: grid;
    min-width: 0;
    gap: 0.1rem;
    padding: 0.7rem 0.8rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(10 12 17 / 0.55);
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
      radial-gradient(
        85% 110% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 10%, transparent) 0%,
        transparent 62%
      ),
      var(--hs-surface-well);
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

  .hs-locker-workload-row {
    display: grid;
    min-width: 0;
    gap: 0.6rem 0.9rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(10 12 17 / 0.55);
  }

  .hs-locker-workload-row[data-injured='true'] {
    border-color: rgb(239 77 77 / 0.32);
    background: rgb(239 77 77 / 0.07);
  }

  .hs-locker-workload-stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(2.75rem, auto));
    gap: 0.55rem;
    justify-content: start;
    margin: 0;
  }

  .hs-locker-workload-stats > div {
    display: grid;
    gap: 0.1rem;
    min-width: 0;
  }

  .hs-locker-workload-stats dt {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .hs-locker-workload-stats dd {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .hs-locker-timeline {
    display: grid;
    gap: 0.55rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-locker-timeline-item {
    position: relative;
    display: grid;
    grid-template-columns: 0.65rem minmax(0, 1fr);
    gap: 0.55rem;
    align-items: start;
  }

  .hs-locker-timeline-item::before {
    content: '';
    position: absolute;
    top: 1rem;
    bottom: -0.95rem;
    left: 0.31rem;
    width: 1px;
    background: var(--hs-line-soft);
  }

  .hs-locker-timeline-item:last-child::before {
    display: none;
  }

  .hs-locker-timeline-dot {
    width: 0.55rem;
    height: 0.55rem;
    margin-top: 0.9rem;
    justify-self: center;
    border-radius: 999px;
    box-shadow: 0 0 0 2px var(--hs-surface-1);
  }

  .hs-locker-kind {
    display: inline-flex;
    align-items: center;
    padding: 0.14rem 0.42rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.22rem;
    background: rgb(243 241 235 / 0.04);
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.625rem;
    font-weight: 600;
    line-height: 1.25;
  }

  @media (min-width: 720px) {
    .hs-locker-workload-row {
      grid-template-columns: minmax(0, 1fr) minmax(8.5rem, 13rem) auto;
      align-items: center;
    }

    .hs-locker-workload-stats {
      justify-content: end;
      text-align: right;
    }
  }

  @media (max-width: 639px) {
    .hs-locker-summary :global(.ui-stat:last-child) {
      grid-column: 1 / -1;
    }
  }
</style>
