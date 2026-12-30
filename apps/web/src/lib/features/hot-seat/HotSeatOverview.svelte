<script lang="ts">
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import { AlertTriangle, ArrowRight, CheckCircle2, XCircle } from '@lucide/svelte';
  import CapBar from '#lib/components/CapBar.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import { formatMillions } from '#lib/format.js';
  import HotSeatGameDay from './HotSeatGameDay.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import HotSeatSeatGauge from './HotSeatSeatGauge.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    capThresholdsForScenario,
    capTierLabel,
    capTierTone,
    displayDollarsOf,
    formatMoneyForScenario,
    isGoldGrade,
    mandateProgressOf,
    moodDotColor,
    patienceBandLabel,
    patienceBandTone,
    phaseLabel,
    scenarioCoreCards,
    seatStatusLabel,
    seatStatusTone,
    seasonIndexOf,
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
  const progress = $derived(mandateProgressOf(run));
  const core = $derived(scenarioCoreCards(run));
  const outlook = $derived(controller.seatOutlook);
  const cap = $derived(controller.capSummary);
  const patience = $derived(controller.patienceBoard);
  const thresholds = $derived(capThresholdsForScenario(scenarioId));
  const payrollDisplay = $derived(
    cap === null ? 0 : displayDollarsOf(cap.payrollDollars, scenarioId),
  );
  const isGamePhase = $derived(run.phase === 'regular-season' || run.phase === 'playoffs');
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

<div class="hs-grid-safe grid w-full min-w-0 max-w-full gap-5">
  <div class="hs-overview-grid">
    <div class="hs-overview-main min-w-0">
      {#if isGamePhase}
        <HotSeatGameDay {controller} {run} />
      {:else}
        <section
          class="hs-glass hs-glass-rim grid gap-5 p-5 sm:p-6"
          aria-label={`${phaseLabel(run.phase)} command desk`}
        >
          <div class="grid gap-1.5">
            <p class="hs-label text-[var(--hs-rim-text)]">
              {run.seasonKey} · Year {seasonIndexOf(run)} of {run.header.clockYears}
            </p>
            <h2 class="hs-title text-[var(--hs-ink)]">{phaseLabel(run.phase)}</h2>
          </div>

          {#if draftCompletePending}
            <p class="hs-body max-w-[60ch]">
              Every draft pick is complete. Advance directly into the offseason desk to decide team
              options, pitch extensions, and bid in free agency.
            </p>
            <div class="flex flex-wrap gap-2.5">
              <Button
                tone="primary"
                disabled={controller.busy}
                onclick={() =>
                  void controller.dispatch(
                    { type: 'run-hot-seat-draft' },
                    { busyLabel: 'Opening offseason…' },
                  )}
              >
                Start offseason <ArrowRight size={15} aria-hidden="true" />
              </Button>
            </div>
          {:else if run.phase === 'lottery-and-draft'}
            <p class="hs-body max-w-[60ch]">
              Reveal the draft lottery, spend up to 3 private workouts on prospects, and draft the
              next cornerstone piece for {team.displayName}.
            </p>
            <div class="flex flex-wrap gap-2.5">
              <Button tone="primary" onclick={() => controller.openFrontOffice('draft')}>
                Open Lottery &amp; Draft <ArrowRight size={15} aria-hidden="true" />
              </Button>
            </div>
          {:else if run.phase === 'options-extensions-fa'}
            <p class="hs-body max-w-[60ch]">
              Decide team options, pitch early extensions, work trades, and compete across three
              free agency waves.
            </p>
            <div class="flex flex-wrap gap-2.5">
              <Button tone="primary" onclick={() => controller.openFrontOffice('offseason')}>
                Open Offseason <ArrowRight size={15} aria-hidden="true" />
              </Button>
              <Button tone="secondary" onclick={() => controller.openFrontOffice('trade')}>
                Trade desk
              </Button>
            </div>
          {:else if run.phase === 'progression-and-retirements'}
            <p class="hs-body max-w-[60ch]">
              Process player growth, aging curves, and league retirements before rolling the
              calendar into the next season.
            </p>
            <div class="flex flex-wrap gap-2.5">
              <Button
                tone="primary"
                disabled={controller.busy}
                onclick={() =>
                  void controller.dispatch(
                    { type: 'advance-hot-seat-progression' },
                    { busyLabel: 'Running progression…' },
                  )}
              >
                Run progression <ArrowRight size={15} aria-hidden="true" />
              </Button>
            </div>
          {:else}
            <p class="hs-body max-w-[60ch]">
              Roll the calendar forward to lock this season into the franchise archive and trigger
              the annual ownership review.
            </p>
            <div class="flex flex-wrap gap-2.5">
              <Button
                tone="primary"
                disabled={controller.busy}
                onclick={() =>
                  void controller.dispatch(
                    { type: 'advance-hot-seat-next-season' },
                    { busyLabel: 'Rolling to next season…' },
                  )}
              >
                Start next season <ArrowRight size={15} aria-hidden="true" />
              </Button>
            </div>
          {/if}
        </section>
      {/if}
    </div>

    <aside class="hs-overview-rail hs-deck" aria-label="Franchise mandate, core, and payroll">
      <section class="hs-rail-section hs-rail-mandate">
        <div class="flex items-start justify-between gap-2">
          <div class="grid min-w-0 gap-1">
            <p class="hs-label text-[var(--hs-rim-text)]">
              Owner mandate · Year {seasonIndexOf(run)} of {run.header.clockYears}
              {#if run.status === 'continued'}
                · Ungraded
              {/if}
            </p>
            <h2 class="hs-heading text-[var(--hs-ink)]">{run.header.ownerMandate.label}</h2>
          </div>
          {#if standingsRow !== null}
            <Badge tone="neutral">{confLabel} #{standingsRow.seed}</Badge>
          {/if}
        </div>

        <p class="m-0 text-[0.8125rem] leading-relaxed text-[var(--hs-muted)]">
          {run.header.ownerMandate.description}
        </p>

        <div class="grid gap-1.5">
          <div class="flex items-baseline justify-between gap-2">
            <span class="text-[0.75rem] font-medium text-[var(--hs-muted)]">{progress.label}</span>
            <strong class="hs-score-lg text-[var(--hs-ink)]">
              {progress.current}<span class="text-base font-bold text-[var(--hs-muted)]">
                / {progress.target}
                {progress.unit}
              </span>
            </strong>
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

        <HotSeatSeatGauge
          status={outlook?.seatStatus ?? 'safe'}
          ungraded={run.status === 'continued'}
          expectation={outlook?.expectationLabel ?? null}
          variant="panel"
        />

        {#if outlook !== null && outlook.requirements.length > 0}
          <Disclosure summary="Annual seat checklist">
            <ul class="m-0 grid list-none gap-2 p-0">
              {#each outlook.requirements as req (req.id)}
                <li class="flex items-start gap-2 text-[0.8125rem]">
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
      </section>

      <section class="hs-rail-section hs-deck-band" aria-label={core.label}>
        <p class="hs-label">{core.label}</p>
        <div class="grid gap-2">
          {#each core.cards as member (member.name)}
            <div
              class={[
                'flex min-w-0 items-center gap-3 rounded-[0.3rem] border px-3 py-2',
                member.onTeam || !core.mandatory
                  ? 'border-[var(--hs-line-soft)] bg-[var(--hs-surface-well)]'
                  : 'border-[rgb(239_77_77/0.55)] bg-[rgb(239_77_77/0.12)]',
              ]}
            >
              <div
                class="h-11 w-11 shrink-0 overflow-hidden rounded-full border-2 bg-[var(--hs-surface-2)]"
                style:border-color={member.onTeam
                  ? 'color-mix(in oklab, var(--hs-rim) 55%, transparent)'
                  : core.mandatory
                    ? 'var(--hs-bad)'
                    : 'var(--hs-line)'}
              >
                <HotSeatPortrait
                  playerId={member.player?.playerId ?? ''}
                  displayName={member.name}
                  variant="circle"
                />
              </div>
              <div class="min-w-0 flex-1">
                <strong class="block truncate text-[0.875rem] font-bold text-[var(--hs-ink)]">
                  {member.name.split(' ').at(-1)}
                </strong>
                {#if member.onTeam && member.player !== null}
                  <span
                    class="hs-mono-num inline-flex items-center gap-1.5 text-[0.75rem] text-[var(--hs-muted)]"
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
                      'block text-[0.75rem] font-semibold',
                      core.mandatory ? 'text-[var(--hs-bad)]' : 'text-[var(--hs-muted)]',
                    ]}
                  >
                    {core.mandatory ? 'Off roster' : 'Departed'}
                  </span>
                {/if}
              </div>
              {#if member.onTeam}
                <CheckCircle2 size={16} class="shrink-0 text-[var(--hs-good)]" aria-hidden="true" />
              {:else if core.mandatory}
                <XCircle size={16} class="shrink-0 text-[var(--hs-bad)]" aria-hidden="true" />
              {/if}
            </div>
          {/each}
        </div>
      </section>

      {#if cap !== null}
        <section class="hs-rail-section hs-deck-band" aria-label="Payroll snapshot">
          <div class="flex items-center justify-between gap-2">
            <span class="hs-label">Payroll snapshot</span>
            <Badge tone={capTierTone(cap.tier)}>{capTierLabel(cap.tier)}</Badge>
          </div>
          <div class="flex items-baseline justify-between gap-2">
            <strong class="hs-score-xl text-[var(--hs-ink)]">
              {formatMoneyForScenario(cap.payrollDollars, scenarioId)}
            </strong>
            <span class="hs-mono-num text-[0.78rem] text-[var(--hs-muted)]">
              Cap {formatMillions(thresholds.capLineDisplay)}
            </span>
          </div>
          <div class="hs-cap-bar">
            <CapBar
              payrollDollars={payrollDisplay}
              hardLimitDollars={thresholds.secondApronDisplay}
              capLineDollars={thresholds.capLineDisplay}
              firstApronDollars={thresholds.firstApronDisplay}
              ariaLabel={`${team.displayName} payroll vs aprons`}
              size="md"
            />
          </div>
        </section>
      {/if}
    </aside>
  </div>

  {#if riskyPlayers.length > 0}
    <Alert tone="warning" title="Locker-room patience watch">
      <div class="flex flex-wrap gap-3">
        {#each riskyPlayers as player (player.playerId)}
          <span class="inline-flex items-center gap-2 text-[0.8125rem]">
            <span
              class="hs-mood-dot"
              style:background={moodDotColor(player.patience)}
              aria-hidden="true"
            ></span>
            <strong class="text-[var(--hs-ink)]">{player.displayName}</strong>
            <Badge tone={patienceBandTone(player.band)}>
              {patienceBandLabel(player.band)} · {player.patience}
            </Badge>
          </span>
        {/each}
      </div>
    </Alert>
  {/if}

  {#if run.seatAssessments.length > 0}
    <section class="hs-deck grid gap-4 p-4 sm:p-5" aria-label="Annual ownership reviews">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="hs-label">Ownership reviews</p>
          <h3 class="hs-heading mt-0.5 text-[var(--hs-ink)]">Annual seat log</h3>
        </div>
        {#if run.frozenOutcome !== null}
          <Button tone="secondary" size="sm" onclick={() => controller.openFrozenReport()}>
            View frozen report
          </Button>
        {/if}
      </div>
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {#each run.seatAssessments as assessment (assessment.assessmentId)}
          <article
            class={[
              'rounded-[0.3rem] border p-3.5',
              isGoldGrade(assessment.grade)
                ? 'hs-gold-seal'
                : 'border-[var(--hs-line-soft)] bg-[var(--hs-surface-well)]',
            ]}
          >
            <div class="flex items-center justify-between gap-2">
              <span class="hs-mono-num text-[0.75rem] font-medium text-[var(--hs-muted)]">
                {assessment.seasonKey}
              </span>
              <Badge tone={seatStatusTone(assessment.seatStatus)}>
                {seatStatusLabel(assessment.seatStatus)}
              </Badge>
            </div>
            <strong
              class={[
                'hs-score-xl mt-2 block',
                isGoldGrade(assessment.grade) ? 'hs-gold-text' : 'text-[var(--hs-ink)]',
              ]}
            >
              {assessment.grade}
            </strong>
            <p class="mt-1 mb-0 text-[0.8125rem] text-[var(--hs-muted)]">
              {assessment.expectationLabel}
            </p>
          </article>
        {/each}
      </div>
    </section>
  {/if}
</div>

<style>
  .hs-overview-grid {
    display: grid;
    min-width: 0;
    gap: 1.25rem;
    align-items: start;
    grid-template-columns: minmax(0, 1fr);
  }

  @media (min-width: 1200px) {
    .hs-overview-grid {
      grid-template-columns: minmax(0, 1fr) 21rem;
      gap: 1.35rem;
    }
  }

  .hs-overview-rail {
    display: grid;
    min-width: 0;
    overflow: hidden;
  }

  .hs-rail-section {
    display: grid;
    gap: 0.75rem;
    padding: 1.05rem 1.15rem;
  }

  .hs-rail-mandate {
    border-top: 2px solid color-mix(in oklab, var(--hs-rim) 85%, #f3f1eb);
    background:
      radial-gradient(
        85% 75% at 8% 0%,
        color-mix(in oklab, var(--hs-rim) 15%, transparent) 0%,
        transparent 68%
      ),
      var(--hs-surface-1);
  }

  @media (min-width: 760px) and (max-width: 1199px) {
    .hs-overview-rail {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .hs-rail-mandate {
      grid-column: 1 / -1;
    }

    .hs-rail-section + .hs-rail-section {
      border-top: 1px solid var(--hs-line-soft);
    }

    .hs-rail-section:nth-child(3) {
      border-left: 1px solid var(--hs-line-soft);
    }
  }
</style>
