<script lang="ts">
  import { appearanceWithTeamJersey } from './universe-presentation.js';
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import { AlertTriangle, CheckCircle2, Clock3, XCircle } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import HotSeatSeatGauge from './variants/hot-seat/HotSeatSeatGauge.svelte';
  import RebuildRushTracker from './variants/rebuild-rush/RebuildRushTracker.svelte';
  import { useUniverseController } from './universe-context.js';
  import {
    clockLabelForRun,
    mandateProgressOf,
    moodDotColor,
    runBriefing,
    scenarioCoreCards,
    showsOwnerPressure,
    userTeamOf,
    variantOfRun,
  } from './universe-presentation.js';
  import { gamesBehindOf } from './universe-league.ts';
  import { UNIVERSE_WATCHOUT_LIMIT, watchoutsForRun } from './universe-watchouts.js';
  import { stretchStakesFor } from './universe-stretch-stakes.js';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();

  const team = $derived(userTeamOf(run));
  const variant = $derived(variantOfRun(run));
  const ownerPressure = $derived(showsOwnerPressure(variant));
  const rebuildRush = $derived(run.challenge !== undefined);
  const briefing = $derived(runBriefing(variant));
  const progress = $derived(mandateProgressOf(run));
  const core = $derived(scenarioCoreCards(run));
  const outlook = $derived(controller.seatOutlook);
  const requirements = $derived(outlook?.requirements ?? []);
  const metCount = $derived(requirements.filter((requirement) => requirement.met).length);
  const openRequirement = $derived(requirements.find((requirement) => !requirement.met) ?? null);
  const standingsRow = $derived.by(() => {
    const data = controller.standings;
    if (data === null) return null;
    return [...data.west, ...data.east].find((row) => row.teamId === run.userTeamId) ?? null;
  });
  const confLabel = $derived(team.conference === 'east' ? 'East' : 'West');

  const watchouts = $derived(watchoutsForRun(run));
  const stretch = $derived(stretchStakesFor(run, controller.standings));
  const visibleWatchouts = $derived(watchouts.slice(0, UNIVERSE_WATCHOUT_LIMIT));
  const overflowWatchouts = $derived(Math.max(0, watchouts.length - visibleWatchouts.length));
  // Compact last-10 form glyphs kept under the watch-outs (no win-record
  // numerals — the standings tab owns the record); the sequence is still
  // spelled out for assistive tech.
  const formDots = $derived.by(() => {
    const results = run.season.games
      .filter((game) => game.phase === 'regular' && (game.homeTeamId === run.userTeamId || game.awayTeamId === run.userTeamId))
      .sort((left, right) => left.dayOffset - right.dayOffset)
      .slice(-10)
      .map((game) => {
        const home = game.homeTeamId === run.userTeamId;
        const scored = home ? game.homePoints : game.awayPoints;
        const allowed = home ? game.awayPoints : game.homePoints;
        return scored > allowed;
      });
    const wins = results.filter(Boolean).length;
    return { results, wins, losses: results.length - wins, sequenceLabel: results.map((won) => (won ? 'W' : 'L')).join(' ') };
  });

  // Home context line: seed distance, current streak, and last-10 form —
  // the "how are we doing" answer in one breath under the mandate/briefing.
  const homeContextLine = $derived.by(() => {
    if (standingsRow === null || controller.standings === null) return null;
    const rows = standingsRow.conference === 'east' ? controller.standings.east : controller.standings.west;
    const leader = [...rows].sort((a, b) => a.seed - b.seed)[0] ?? null;
    const parts: string[] = [];
    if (leader !== null) {
      const gb = gamesBehindOf(leader, standingsRow);
      parts.push(gb <= 0 ? 'Top of the conference' : `${gb.toFixed(1)} GB`);
    }
    if (standingsRow.streak > 0) parts.push(`Won ${standingsRow.streak} straight`);
    else if (standingsRow.streak < 0) parts.push(`Lost ${-standingsRow.streak} straight`);
    if (formDots.results.length > 0) parts.push(`Last 10: ${String(formDots.wins)}–${String(formDots.losses)}`);
    return parts.length > 0 ? parts.join(' · ') : null;
  });
</script>

<aside
  class="hs-stakes hs-deck"
  aria-label={ownerPressure ? 'Franchise mandate, core, and watch-outs' : 'Run briefing, core, and watch-outs'}
>
  {#if rebuildRush}
    <section class="hs-stakes-section hs-stakes-rr">
      <RebuildRushTracker {run} variant="panel" />
    </section>
  {:else if ownerPressure}
    <section class="hs-stakes-section hs-stakes-mandate">
      <div class="hs-stakes-mandate-head">
        <div class="hs-stakes-mandate-copy">
          <p class="hs-label text-[var(--hs-rim-text)]">
            Owner mandate · {clockLabelForRun(run, variant)}
            {#if run.status === 'continued'}
              · Ungraded
            {/if}
          </p>
          <h2 class="hs-stakes-mandate-title m-0 text-[var(--hs-ink)] font-display font-extrabold">
            {run.header.ownerMandate.label}
          </h2>
        </div>
        {#if standingsRow !== null}
          <Badge tone="neutral" class="shrink-0">{confLabel} #{standingsRow.seed}</Badge>
        {/if}
      </div>

      <p class="hs-stakes-desc m-0 text-[var(--hs-muted)] hs-type-ui">
        {run.header.ownerMandate.description}
      </p>
      {#if homeContextLine !== null}
        <p class="m-0 text-[var(--hs-muted)] hs-type-label font-semibold">{homeContextLine}</p>
      {/if}

      <div class="hs-stakes-progress">
        <div class="hs-stakes-progress-head flex items-baseline justify-between gap-2 text-[var(--hs-muted)] hs-type-label font-semibold">
          <span>{progress.label}</span>
          <strong class="hs-score-lg text-[var(--hs-ink)]">
            {progress.current}<small> / {progress.target} {progress.unit}</small>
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

      {#if openRequirement !== null}
        <div class="hs-stakes-callout" role="note">
          <AlertTriangle size={15} class="mt-0.5 shrink-0" aria-hidden="true" />
          <div class="min-w-0">
            <strong>{openRequirement.label}</strong>
            <span>{openRequirement.detail}</span>
          </div>
        </div>
      {:else if requirements.length > 0}
        <div class="hs-stakes-callout" data-met="true" role="note">
          <CheckCircle2 size={15} class="mt-0.5 shrink-0" aria-hidden="true" />
          <div class="min-w-0">
            <strong>Seat checklist clear</strong>
            <span>Every annual ownership requirement is met.</span>
          </div>
        </div>
      {/if}

      {#if requirements.length > 0}
        <Disclosure summary="Annual seat checklist" meta={`${metCount}/${requirements.length} met`} class="hs-stakes-disclosure">
          <ul class="m-0 grid list-none gap-2 p-0">
            {#each requirements as req (req.id)}
              <li class="flex items-start gap-2 hs-type-ui leading-snug">
                {#if req.met}
                  <CheckCircle2 size={14} class="mt-0.5 shrink-0 text-[var(--hs-good)]" aria-hidden="true" />
                {:else}
                  <AlertTriangle size={14} class="mt-0.5 shrink-0 text-[var(--hs-warn)]" aria-hidden="true" />
                {/if}
                <div class="min-w-0">
                  <strong class="text-[var(--hs-ink)]">{req.label}:</strong>
                  <span class="text-[var(--hs-muted)]"> {req.detail}</span>
                </div>
              </li>
            {/each}
          </ul>
        </Disclosure>
      {/if}
    </section>
  {:else}
    <section class="hs-stakes-section hs-stakes-mandate" aria-label={briefing.title}>
      <div class="hs-stakes-mandate-head">
        <div class="hs-stakes-mandate-copy">
          <p class="hs-label text-[var(--hs-rim-text)]">
            {team.displayName} · {clockLabelForRun(run, variant)}
          </p>
          <h2 class="hs-stakes-mandate-title m-0 text-[var(--hs-ink)] font-display font-extrabold">
            {briefing.title}
          </h2>
        </div>
        {#if standingsRow !== null}
          <Badge tone="neutral" class="shrink-0">{confLabel} #{standingsRow.seed}</Badge>
        {/if}
      </div>
      <p class="hs-stakes-desc m-0 text-[var(--hs-muted)] hs-type-ui">{briefing.copy}</p>
      {#if homeContextLine !== null}
        <p class="m-0 text-[var(--hs-muted)] hs-type-label font-semibold">{homeContextLine}</p>
      {/if}
    </section>
  {/if}

  <section class="hs-stakes-section hs-stakes-core hs-deck-band" aria-label={core.label}>
    <div class="hs-stakes-section-head flex items-center justify-between gap-2">
      <p class="hs-label">{core.label}</p>
      <span class="hs-stakes-section-tag text-[var(--hs-muted)] hs-type-label font-semibold leading-none">{core.cards.length} key</span>
    </div>
    <div class="grid gap-2">
      {#each core.cards as member (member.name)}
        <div class={['hs-stakes-core-card', member.onTeam || !core.mandatory ? 'is-on-team' : 'is-missing']}>
          <div
            class="hs-stakes-portrait"
            style:border-color={member.onTeam
              ? 'color-mix(in oklab, var(--hs-rim) 58%, transparent)'
              : core.mandatory
                ? 'var(--hs-bad)'
                : 'var(--hs-line)'}
          >
            <PlayerPortrait
              playerId={member.player?.playerId ?? ''}
              displayName={member.name}
              appearance={appearanceWithTeamJersey(member.player)}
              variant="circle"
            />
          </div>
          <div class="min-w-0 flex-1">
            <strong class="hs-stakes-player-name min-w-0 text-[var(--hs-ink)] hs-type-body font-bold truncate" title={member.name}
              >{member.name}</strong
            >
            {#if member.onTeam && member.player !== null}
              <span class="hs-stakes-player-meta inline-flex items-center text-[var(--hs-muted)] hs-type-label tabular-nums">
                <span class="hs-mood-dot" style:background={moodDotColor(member.player.starPatience)} aria-hidden="true"></span>
                <RatingRing overall={member.player.summaryRatings.overallRating} size="xs" />
                <span>Patience {member.player.starPatience}</span>
              </span>
            {:else}
              <span class={['block hs-type-label font-semibold', core.mandatory ? 'text-[var(--hs-bad)]' : 'text-[var(--hs-muted)]']}>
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

  {#if stretch !== null}
    <section class="hs-stakes-section hs-stakes-watchouts hs-deck-band" aria-label="Late-season stakes">
      <div class="hs-stakes-section-head flex items-center justify-between gap-2">
        <span class="hs-label">Stretch run</span>
        <span class="hs-stakes-section-tag text-[var(--hs-muted)] hs-type-label font-semibold leading-none">
          {stretch.headline} · {stretch.gamesRemaining} left
        </span>
      </div>
      <ul class="m-0 grid list-none gap-1.5 p-0">
        {#each stretch.lines as line (line)}
          <li class="hs-type-ui leading-snug text-[var(--hs-muted)]">{line}</li>
        {/each}
      </ul>
    </section>
  {/if}

  <section class="hs-stakes-section hs-stakes-watchouts hs-deck-band" aria-label="Watch-outs">
    <div class="hs-stakes-section-head flex items-center justify-between gap-2">
      <span class="hs-label">Watch-outs</span>
      <span class="hs-stakes-section-tag text-[var(--hs-muted)] hs-type-label font-semibold leading-none">
        {watchouts.length === 0 ? 'All clear' : `${String(watchouts.length)} flagged`}
      </span>
    </div>

    {#if watchouts.length === 0}
      <div class="hs-stakes-callout" data-met="true" role="note">
        <CheckCircle2 size={15} class="mt-0.5 shrink-0" aria-hidden="true" />
        <div class="min-w-0">
          <strong>All quiet</strong>
          <span>No patience, health, cap, contract, offer, or deadline fires right now.</span>
        </div>
      </div>
    {:else}
      {#each visibleWatchouts as watchout (watchout.id)}
        <div class="hs-stakes-callout" data-severity={watchout.severity} role="note">
          {#if watchout.severity === 'danger'}
            <XCircle size={15} class="mt-0.5 shrink-0" aria-hidden="true" />
          {:else if watchout.severity === 'warning'}
            <AlertTriangle size={15} class="mt-0.5 shrink-0" aria-hidden="true" />
          {:else}
            <Clock3 size={15} class="mt-0.5 shrink-0" aria-hidden="true" />
          {/if}
          <div class="min-w-0">
            <strong>{watchout.title}</strong>
            <span>{watchout.detail}</span>
          </div>
        </div>
      {/each}
      {#if overflowWatchouts > 0}
        <p class="hs-watchouts-more m-0 text-[var(--hs-muted)] hs-type-label">
          +{overflowWatchouts} more — see the Locker Room, Staff, Front Office, and Trade Room.
        </p>
      {/if}
    {/if}

    {#if formDots.results.length > 0}
      <div
        class="hs-form-dots"
        role="img"
        aria-label={`Last ${String(formDots.results.length)} regular-season results (${String(formDots.wins)} wins, ${String(formDots.losses)} losses), oldest first: ${formDots.sequenceLabel}`}
      >
        {#each formDots.results as won, index (index)}
          <span
            data-won={won ? 'true' : undefined}
            data-latest={index === formDots.results.length - 1 ? 'true' : undefined}
            aria-hidden="true"
          >
            {won ? 'W' : 'L'}
          </span>
        {/each}
      </div>
    {/if}
  </section>
</aside>

<style>
  .hs-stakes {
    display: grid;
    min-width: 0;
    overflow: hidden;
    border-color: var(--hs-line);
    border-radius: var(--hs-radius-lg);
    background: var(--hs-surface-1);
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.05),
      var(--hs-shadow-panel);
  }

  .hs-stakes-section {
    display: grid;
    min-width: 0;
    gap: 0.72rem;
    padding: 1rem 1.05rem;
  }

  .hs-stakes-rr {
    padding: 0;
    background: transparent;
  }
  .hs-stakes-rr :global(.rr-tracker) {
    border: 0;
    border-top: 3px solid var(--hs-rim);
    border-radius: 0;
    box-shadow: none;
  }
  .hs-stakes-mandate {
    border-top: 3px solid var(--hs-rim);
    background:
      radial-gradient(92% 80% at 6% 0%, color-mix(in oklab, var(--hs-rim) 18%, transparent) 0%, transparent 68%),
      linear-gradient(180deg, #141923 0%, var(--hs-surface-1) 100%);
  }

  .hs-stakes-mandate-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.55rem;
  }

  .hs-stakes-mandate-copy {
    display: grid;
    min-width: 0;
    gap: 0.22rem;
  }

  .hs-stakes-mandate-title {
    font-size: clamp(1.35rem, 1.75vw, 1.68rem);
    line-height: 0.94;
    letter-spacing: 0.005em;
    text-wrap: balance;
  }

  .hs-stakes-desc {
    line-height: 1.5;
  }

  .hs-stakes-progress {
    display: grid;
    gap: 0.42rem;
    padding: 0.15rem 0.1rem;
  }

  .hs-stakes-progress-head {
    line-height: 1.2;
  }

  .hs-stakes-progress-head small {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.72rem;
    font-weight: 600;
    letter-spacing: 0;
  }

  .hs-stakes-callout {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    padding: 0.2rem 0.1rem 0.2rem 0.65rem;
    border-left: 3px solid var(--hs-warn);
    color: var(--hs-warn);
    font-size: 0.74rem;
    line-height: 1.35;
  }

  .hs-stakes-callout strong {
    display: block;
    color: var(--hs-ink);
    font-weight: 700;
  }

  .hs-stakes-callout span {
    display: block;
    color: var(--hs-muted);
  }

  .hs-stakes-callout[data-met='true'] {
    border-color: color-mix(in oklab, var(--hs-good) 42%, transparent);
    background: color-mix(in oklab, var(--hs-good) 10%, transparent);
    color: var(--hs-good);
  }

  .hs-stakes-callout[data-severity='danger'] {
    border-color: rgb(239 77 77 / 0.55);
    background: color-mix(in oklab, var(--hs-bad) 12%, transparent);
    color: var(--hs-bad);
  }

  .hs-stakes-callout[data-severity='note'] {
    border-color: var(--hs-line-soft);
    background: rgb(8 10 14 / 0.38);
    color: var(--hs-muted);
  }

  .hs-watchouts-more {
    line-height: 1.4;
  }

  .hs-stakes :global(.hs-stakes-disclosure) {
    border-color: var(--hs-line-soft);
    background: rgb(8 10 14 / 0.38);
  }

  .hs-stakes :global(.hs-stakes-disclosure summary) {
    padding: 0.48rem 0.62rem;
  }

  .hs-stakes :global(.hs-stakes-disclosure .ui-disclosure-body) {
    padding: 0 0.62rem 0.62rem;
  }

  .hs-stakes-core-card {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.65rem;
    padding: 0.2rem 0.1rem 0.2rem 0.4rem;
    border-left: 3px solid var(--hs-line-soft);
  }

  .hs-stakes-core-card.is-on-team {
    border-left-color: color-mix(in oklab, var(--hs-rim) 68%, transparent);
  }

  .hs-stakes-core-card.is-missing {
    border-color: rgb(239 77 77 / 0.55);
    border-left-color: var(--hs-bad);
    background: color-mix(in oklab, var(--hs-bad) 10%, transparent);
  }

  .hs-stakes-portrait {
    width: 2.55rem;
    height: 2.55rem;
    flex: none;
    overflow: hidden;
    border: 2px solid var(--hs-line);
    border-radius: 999px;
    background: var(--hs-surface-2);
  }

  .hs-stakes-player-name {
    display: block;
    line-height: 1.2;
  }

  .hs-stakes-player-meta {
    gap: 0.35rem;
    margin-top: 0.12rem;
    font-weight: 500;
    line-height: 1.2;
  }

  .hs-stakes-watchouts {
    gap: 0.6rem;
  }

  .hs-form-dots {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }

  .hs-form-dots > span {
    display: grid;
    flex: 1 0 1.6rem;
    place-items: center;
    max-width: 2.1rem;
    height: 1.9rem;
    border: 1px solid color-mix(in oklab, var(--hs-bad) 45%, transparent);
    border-radius: 999px;
    background: color-mix(in oklab, var(--hs-bad) 12%, transparent);
    color: var(--hs-bad-ink);
    font-family: var(--hs-font-display);
    font-size: 0.95rem;
    font-weight: 800;
    line-height: 1;
  }

  .hs-form-dots > span[data-won='true'] {
    border-color: color-mix(in oklab, var(--hs-good) 50%, transparent);
    background: rgb(46 201 113 / 0.14);
    color: var(--hs-good-ink);
  }

  .hs-form-dots > span[data-latest='true'] {
    box-shadow:
      0 0 0 2px var(--hs-surface-1),
      0 0 0 3.5px var(--hs-select);
  }

  /* Phones: ten form dots in two even rows of five (no ragged last row),
     slightly tighter section padding to match other decks. */
  @media (max-width: 639px) {
    .hs-stakes-section {
      padding: 0.85rem 0.9rem;
    }
    .hs-form-dots {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
    .hs-form-dots > span {
      max-width: none;
    }
  }

  @media (min-width: 760px) and (max-width: 1099px) {
    .hs-stakes {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .hs-stakes-mandate {
      grid-column: 1 / -1;
    }

    .hs-stakes-core {
      border-top: 1px solid var(--hs-line-soft);
    }

    .hs-stakes-watchouts {
      border-left: 1px solid var(--hs-line-soft);
    }
  }
</style>
