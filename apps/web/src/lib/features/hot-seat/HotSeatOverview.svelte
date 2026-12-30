<script lang="ts">
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import {
    AlertTriangle,
    ArrowRight,
    CheckCircle2,
    FastForward,
    Play,
    Trophy,
    XCircle,
  } from '@lucide/svelte';
  import CapBar from '#lib/components/CapBar.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import { formatMillions } from '#lib/format.js';
  import HotSeatBracket from './HotSeatBracket.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    capThresholdsForScenario,
    capTierLabel,
    capTierTone,
    deadlineStatusOf,
    displayDollarsOf,
    formatMoneyForScenario,
    mandateProgressOf,
    moodDotColor,
    patienceBandLabel,
    patienceBandTone,
    phaseLabel,
    playoffFinishLabel,
    regularSeasonPacingOf,
    scenarioCoreCards,
    seatStatusLabel,
    seatStatusTone,
    seasonIndexOf,
    userRecordOf,
    userTeamOf,
  } from './hot-seat-presentation.js';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  const team = $derived(userTeamOf(run));
  const scenarioId = $derived(run.header.scenarioId ?? 'okc-2012');
  const record = $derived(userRecordOf(run));
  const progress = $derived(mandateProgressOf(run));
  const core = $derived(scenarioCoreCards(run));
  const deadline = $derived(deadlineStatusOf(run));
  const outlook = $derived(controller.seatOutlook);
  const cap = $derived(controller.capSummary);
  const patience = $derived(controller.patienceBoard);
  const thresholds = $derived(capThresholdsForScenario(scenarioId));
  const payrollDisplay = $derived(
    cap === null ? 0 : displayDollarsOf(cap.payrollDollars, scenarioId),
  );
  const pacing = $derived(regularSeasonPacingOf(run));
  const standingsRow = $derived.by(() => {
    const data = controller.standings;
    if (data === null) return null;
    return [...data.west, ...data.east].find((row) => row.teamId === run.userTeamId) ?? null;
  });
  const riskyPlayers = $derived(
    patience === null
      ? []
      : patience.players.filter(
          (player) => player.teamId === run.userTeamId && player.patience < 65,
        ),
  );
  const draftCompletePending = $derived(
    run.phase === 'lottery-and-draft' && run.draft?.completed === true,
  );
  const confLabel = $derived(team.conference === 'east' ? 'East' : 'West');
</script>

<div class="hs-grid-safe grid w-full min-w-0 max-w-full gap-4">
  <div class="hs-grid-safe grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(19rem,0.85fr)]">
    <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid min-w-0 gap-4">
      <div class="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <div class="grid min-w-0 gap-0.5">
          <p class="hs-kicker">
            Owner mandate · Year {seasonIndexOf(run)} of {run.header.clockYears}
            {#if run.status === 'continued'}
              · Continued (ungraded)
            {/if}
          </p>
          <h2
            class="m-0 font-display text-[1.7rem] leading-none font-extrabold uppercase sm:text-3xl"
          >
            {run.header.ownerMandate.label}
          </h2>
          <p class="m-0 mt-1 max-w-132 text-xs leading-relaxed text-[var(--hs-muted)]">
            {run.header.ownerMandate.description}
          </p>
        </div>
      </div>

      <div class="grid gap-2">
        <div class="flex items-center justify-between text-xs">
          <span class="font-medium text-[var(--hs-muted)]">{progress.label}</span>
          <span class="hs-mono-num font-bold text-[var(--hs-ink)]">
            {progress.current} / {progress.target}
            {progress.unit}
          </span>
        </div>
        <Meter
          value={progress.current}
          min={0}
          max={Math.max(1, progress.target)}
          tone={progress.current >= progress.target ? 'positive' : 'primary'}
          size="md"
          ariaLabel={progress.label}
        />
      </div>

      <div class="grid gap-2">
        <span class="hs-kicker">{core.label}</span>
        <div
          class={['grid gap-2', core.cards.length === 1 ? 'grid-cols-1' : 'sm:grid-cols-3']}
          aria-label={core.label}
        >
          {#each core.cards as member (member.name)}
            <div
              class={[
                'flex min-w-0 items-center gap-2.5 rounded-[0.35rem] border px-2.5 py-2',
                member.onTeam || !core.mandatory
                  ? 'border-[var(--hs-line)] bg-[rgb(10_12_16/0.55)]'
                  : 'border-[rgb(239_68_68/0.55)] bg-[rgb(239_68_68/0.12)]',
              ]}
            >
              <div class="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]">
                <HotSeatPortrait
                  playerId={member.player?.playerId ?? ''}
                  displayName={member.name}
                  variant="circle"
                />
              </div>
              <div class="min-w-0 flex-1">
                <strong class="block truncate text-xs font-bold">
                  {member.name.split(' ').at(-1)}
                </strong>
                {#if member.onTeam && member.player !== null}
                  <span
                    class="hs-mono-num inline-flex items-center gap-1.5 text-[0.6875rem] text-[var(--hs-muted)]"
                  >
                    <span
                      class="hs-mood-dot"
                      style:background={moodDotColor(member.player.starPatience)}
                      aria-hidden="true"
                    ></span>
                    {Math.round(member.player.summaryRatings.overallRating)} OVR · Patience {member
                      .player.starPatience}
                  </span>
                {:else}
                  <span
                    class={[
                      'block text-[0.6875rem] font-semibold',
                      core.mandatory ? 'text-[var(--hs-bad)]' : 'text-[var(--hs-muted)]',
                    ]}
                  >
                    {core.mandatory ? 'Off roster' : 'Departed'}
                  </span>
                {/if}
              </div>
              {#if member.onTeam}
                <CheckCircle2 size={15} class="shrink-0 text-[var(--hs-good)]" aria-hidden="true" />
              {:else if core.mandatory}
                <XCircle size={15} class="shrink-0 text-[var(--hs-bad)]" aria-hidden="true" />
              {/if}
            </div>
          {/each}
        </div>
      </div>

      {#if outlook !== null && outlook.requirements.length > 0}
        <Disclosure summary="Annual seat checklist" meta={outlook.expectationLabel}>
          <ul class="m-0 grid list-none gap-2 p-0">
            {#each outlook.requirements as req (req.id)}
              <li class="flex items-start gap-2 text-xs">
                {#if req.met}
                  <CheckCircle2
                    size={14}
                    class="mt-0.5 shrink-0 text-[var(--hs-good)]"
                    aria-hidden="true"
                  />
                {:else}
                  <AlertTriangle
                    size={14}
                    class="mt-0.5 shrink-0 text-[var(--hs-warn)]"
                    aria-hidden="true"
                  />
                {/if}
                <div>
                  <strong class="text-[var(--hs-ink)]">{req.label}:</strong>
                  <span class="text-[var(--hs-muted)]"> {req.detail}</span>
                </div>
              </li>
            {/each}
          </ul>
        </Disclosure>
      {/if}
    </Panel>

    <Panel as="section" padding="md" class="hs-glass grid min-w-0 content-between gap-4">
      <div class="grid min-w-0 gap-3">
        <div class="flex items-center justify-between gap-2">
          <p class="hs-kicker">{phaseLabel(run.phase)} · {run.seasonKey}</p>
          {#if standingsRow !== null}
            <Badge tone="neutral">{confLabel} #{standingsRow.seed}</Badge>
          {/if}
        </div>

        <StatGrid columns={3} mobile={3} class="min-w-0">
          <StatTile
            label="Record"
            size="lg"
            surface="tile"
            value={`${record.wins}–${record.losses}`}
          />
          <StatTile
            label="Games"
            size="lg"
            surface="tile"
            value={run.phase === 'regular-season'
              ? `${pacing.gamesPlayed}/${pacing.totalGames}`
              : phaseLabel(run.phase).slice(0, 6)}
          />
          <StatTile
            label={deadline.label}
            size="lg"
            surface="tile"
            tone={deadline.urgent ? 'negative' : 'default'}
            value={deadline.value}
          />
        </StatGrid>

        {#if run.phase === 'regular-season'}
          {#if pacing.atLastChance}
            <div
              class="grid gap-2.5 rounded-[0.35rem] border border-[rgb(245_158_11/0.55)] bg-[rgb(245_158_11/0.12)] p-3"
              role="status"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <strong
                  class="flex items-center gap-1.5 text-xs font-extrabold text-[#fcd34d] uppercase"
                >
                  <AlertTriangle size={14} aria-hidden="true" />
                  Last chance to trade
                </strong>
                <span class="font-mono text-[0.6875rem] text-[#fde68a]">
                  Game {pacing.gamesPlayed}/{pacing.totalGames} · Deadline locks next game
                </span>
              </div>
              <p class="m-0 text-xs leading-relaxed text-[var(--hs-ink)]/90">
                Make your final moves in the Trade Room before the deadline closes at game {pacing.deadlineGame}.
              </p>
              <div class="flex flex-wrap gap-2">
                <Button
                  tone="primary"
                  size="sm"
                  disabled={controller.busy}
                  onclick={() => controller.openFrontOffice('trade')}
                >
                  Open Trade Room <ArrowRight size={13} aria-hidden="true" />
                </Button>
                <Button
                  tone="secondary"
                  size="sm"
                  disabled={controller.busy}
                  onclick={() => void controller.closeDeadlineAndSim()}
                >
                  <FastForward size={14} aria-hidden="true" /> Close deadline &amp; sim
                </Button>
              </div>
            </div>
          {:else}
            <div class="grid gap-2">
              <div class="flex flex-wrap gap-2">
                <Button
                  tone="secondary"
                  size="sm"
                  disabled={controller.busy || pacing.gamesLeftToSeasonEnd === 0}
                  onclick={() => void controller.advanceRegularGames(1)}
                >
                  <Play size={14} aria-hidden="true" /> Sim 1
                </Button>
                {#if pacing.simTenStep > 1}
                  <Button
                    tone="secondary"
                    size="sm"
                    disabled={controller.busy}
                    onclick={() => void controller.advanceRegularGames(pacing.simTenStep)}
                  >
                    <FastForward size={14} aria-hidden="true" /> Sim {pacing.simTenStep}
                  </Button>
                {/if}
                {#if pacing.beforeDeadline}
                  <Button
                    tone="secondary"
                    size="sm"
                    disabled={controller.busy}
                    onclick={() => void controller.simToDeadline()}
                  >
                    Sim to deadline ({pacing.gamesLeftToLastChance})
                  </Button>
                {:else if pacing.gamesLeftToSeasonEnd > 0}
                  <Button
                    tone="secondary"
                    size="sm"
                    disabled={controller.busy}
                    onclick={() => void controller.finishRegularSeason()}
                  >
                    <FastForward size={14} aria-hidden="true" /> Finish regular season
                  </Button>
                {/if}
                {#if deadline.open}
                  <Button
                    tone="ghost"
                    size="sm"
                    onclick={() => controller.openFrontOffice('trade')}
                  >
                    Trade desk <ArrowRight size={13} aria-hidden="true" />
                  </Button>
                {/if}
              </div>
              <p class="m-0 text-xs text-[var(--hs-muted)]">
                {#if pacing.beforeDeadline}
                  Trades lock at game {pacing.deadlineGame}. Sim to deadline stops at game {pacing.lastOpenTradeGame}
                  for your last chance.
                {:else}
                  Trade deadline passed after game {pacing.lastOpenTradeGame}.
                {/if}
              </p>
            </div>
          {/if}
        {:else if run.phase === 'playoffs'}
          <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
            {run.playoffs?.userFinish
              ? `${team.displayName} finished: ${playoffFinishLabel(run.playoffs.userFinish)}.`
              : 'Play one game per active series, or finish the entire postseason in a single sim.'}
          </p>
          <div class="flex flex-wrap gap-2">
            <Button
              tone="secondary"
              size="sm"
              disabled={controller.busy}
              onclick={() =>
                void controller.dispatch(
                  { type: 'advance-hot-seat-playoffs' },
                  { busyLabel: 'Simulating game (active series)…' },
                )}
            >
              <Play size={14} aria-hidden="true" /> 1 game / series
            </Button>
            <Button
              tone="secondary"
              size="sm"
              disabled={controller.busy}
              onclick={() =>
                void controller.dispatch(
                  { type: 'advance-hot-seat-playoffs', finish: true },
                  { busyLabel: 'Finishing playoffs…' },
                )}
            >
              <FastForward size={14} aria-hidden="true" /> Finish playoffs
            </Button>
          </div>
        {:else if draftCompletePending}
          <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
            Every draft pick is complete. Advance directly into the offseason desk.
          </p>
          <Button
            tone="secondary"
            size="sm"
            disabled={controller.busy}
            onclick={() =>
              void controller.dispatch(
                { type: 'run-hot-seat-draft' },
                { busyLabel: 'Opening offseason…' },
              )}
          >
            Start offseason <ArrowRight size={14} aria-hidden="true" />
          </Button>
        {:else if run.phase === 'lottery-and-draft'}
          <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
            Reveal the lottery, spend up to 3 private workouts, and draft your next core piece.
          </p>
          <Button tone="secondary" size="sm" onclick={() => controller.openFrontOffice('draft')}>
            Open Lottery &amp; Draft <ArrowRight size={14} aria-hidden="true" />
          </Button>
        {:else if run.phase === 'options-extensions-fa'}
          <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
            Decide team options, pitch early extensions, work trades, and bid in free agency waves.
          </p>
          <div class="flex flex-wrap gap-2">
            <Button
              tone="secondary"
              size="sm"
              onclick={() => controller.openFrontOffice('offseason')}
            >
              Open Offseason <ArrowRight size={14} aria-hidden="true" />
            </Button>
            <Button tone="ghost" size="sm" onclick={() => controller.openFrontOffice('trade')}>
              Trade desk
            </Button>
          </div>
        {:else if run.phase === 'progression-and-retirements'}
          <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
            Process player growth, aging curves, and league retirements before rolling the year.
          </p>
          <Button
            tone="secondary"
            size="sm"
            disabled={controller.busy}
            onclick={() =>
              void controller.dispatch(
                { type: 'advance-hot-seat-progression' },
                { busyLabel: 'Running progression…' },
              )}
          >
            Run progression <ArrowRight size={14} aria-hidden="true" />
          </Button>
        {:else}
          <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
            Roll the calendar forward to lock the season archive and run the annual owner review.
          </p>
          <Button
            tone="secondary"
            size="sm"
            disabled={controller.busy}
            onclick={() =>
              void controller.dispatch(
                { type: 'advance-hot-seat-next-season' },
                { busyLabel: 'Rolling to next season…' },
              )}
          >
            Start next season <ArrowRight size={14} aria-hidden="true" />
          </Button>
        {/if}
      </div>

      {#if cap !== null}
        <div class="grid gap-2 border-t border-[var(--hs-line-soft)] pt-3">
          <div class="flex items-center justify-between gap-2">
            <span class="hs-kicker">Payroll snapshot</span>
            <Badge tone={capTierTone(cap.tier)}>{capTierLabel(cap.tier)}</Badge>
          </div>
          <div class="flex items-baseline justify-between gap-2">
            <strong class="hs-num text-2xl font-extrabold">
              {formatMoneyForScenario(cap.payrollDollars, scenarioId)}
            </strong>
            <span class="hs-mono-num text-xs text-[var(--hs-muted)]">
              Cap {formatMillions(thresholds.capLineDisplay)}
            </span>
          </div>
          <CapBar
            payrollDollars={payrollDisplay}
            hardLimitDollars={thresholds.secondApronDisplay}
            capLineDollars={thresholds.capLineDisplay}
            firstApronDollars={thresholds.firstApronDisplay}
            ariaLabel={`${team.displayName} payroll vs aprons`}
            size="md"
          />
        </div>
      {/if}
    </Panel>
  </div>

  {#if riskyPlayers.length > 0}
    <Alert tone="warning" title="Locker-room patience watch">
      <div class="flex flex-wrap gap-2">
        {#each riskyPlayers as player (player.playerId)}
          <span class="inline-flex items-center gap-1.5 text-xs">
            <span
              class="hs-mood-dot"
              style:background={moodDotColor(player.patience)}
              aria-hidden="true"
            ></span>
            <strong>{player.displayName}</strong>
            <Badge tone={patienceBandTone(player.band)}>
              {patienceBandLabel(player.band)} · {player.patience}
            </Badge>
          </span>
        {/each}
      </div>
    </Alert>
  {/if}

  {#if run.playoffs !== null && run.playoffs.series.length > 0}
    <Panel as="section" padding="md" class="hs-glass grid gap-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="hs-kicker">Postseason</p>
          <h3 class="m-0 font-display text-2xl font-extrabold uppercase">Playoff bracket</h3>
        </div>
        {#if run.playoffs.championTeamId === run.userTeamId}
          <span
            class="hs-gold-seal inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-mono text-xs font-bold uppercase"
          >
            <Trophy size={14} class="hs-gold-text" aria-hidden="true" /> Champion
          </span>
        {/if}
      </div>
      <HotSeatBracket
        teams={run.teams}
        seasonKey={run.seasonKey}
        userTeamId={run.userTeamId}
        playoffs={run.playoffs}
      />
    </Panel>
  {/if}

  {#if run.seatAssessments.length > 0}
    <Panel as="section" padding="md" class="hs-glass grid gap-3">
      <div class="flex items-center justify-between gap-2">
        <div>
          <p class="hs-kicker">Ownership reviews</p>
          <h3 class="m-0 font-display text-xl font-extrabold uppercase">Annual seat log</h3>
        </div>
        {#if run.frozenOutcome !== null}
          <Button tone="secondary" size="sm" onclick={() => controller.openFrozenReport()}>
            View frozen report
          </Button>
        {/if}
      </div>
      <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {#each run.seatAssessments as assessment (assessment.assessmentId)}
          <article
            class="rounded-[0.35rem] border border-[var(--hs-line)] bg-[rgb(10_12_16/0.55)] p-3"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-mono text-[0.6875rem] text-[var(--hs-muted)]">
                {assessment.seasonKey}
              </span>
              <Badge tone={seatStatusTone(assessment.seatStatus)}>
                {seatStatusLabel(assessment.seatStatus)}
              </Badge>
            </div>
            <strong class="hs-num mt-1 block text-3xl font-extrabold">
              {assessment.grade}
            </strong>
            <p class="m-0 text-xs text-[var(--hs-muted)]">{assessment.expectationLabel}</p>
          </article>
        {/each}
      </div>
    </Panel>
  {/if}
</div>
