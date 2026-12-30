<script lang="ts">
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import { AlertTriangle, CheckCircle2, Flame, XCircle } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import HotSeatSeatGauge from './HotSeatSeatGauge.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import {
    clockLabelForRun,
    mandateProgressOf,
    moodDotColor,
    runBriefing,
    scenarioCoreCards,
    showsOwnerPressure,
    userTeamOf,
    variantOfRun,
  } from './hot-seat-presentation.js';

  let {
    run,
  }: {
    run: HotSeatState;
  } = $props();

  const controller = useHotSeatController();

  const team = $derived(userTeamOf(run));
  const variant = $derived(variantOfRun(run));
  const ownerPressure = $derived(showsOwnerPressure(variant));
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

  const form = $derived.by(() => {
    const results = run.season.games
      .filter(
        (game) =>
          game.phase === 'regular' &&
          (game.homeTeamId === run.userTeamId || game.awayTeamId === run.userTeamId),
      )
      .sort((left, right) => left.dayOffset - right.dayOffset)
      .slice(-10)
      .map((game) => {
        const home = game.homeTeamId === run.userTeamId;
        const scored = home ? game.homePoints : game.awayPoints;
        const allowed = home ? game.awayPoints : game.homePoints;
        return { won: scored > allowed, margin: scored - allowed, home };
      });
    const wins = results.filter((result) => result.won).length;
    const losses = results.length - wins;
    const avgMargin =
      results.length > 0
        ? results.reduce((sum, result) => sum + result.margin, 0) / results.length
        : 0;
    let streak = 0;
    const last = results.at(-1);
    if (last !== undefined) {
      for (let index = results.length - 1; index >= 0; index -= 1) {
        if (results[index]?.won !== last.won) break;
        streak += 1;
      }
    }
    const homeResults = results.filter((result) => result.home);
    const awayResults = results.filter((result) => !result.home);
    const splitOf = (rows: typeof results): string =>
      rows.length === 0
        ? '—'
        : `${String(rows.filter((r) => r.won).length)}–${String(rows.length - rows.filter((r) => r.won).length)}`;
    return {
      results,
      wins,
      losses,
      avgMargin,
      streak: last === undefined ? 0 : last.won ? streak : -streak,
      homeSplit: splitOf(homeResults),
      awaySplit: splitOf(awayResults),
      sequenceLabel: results.map((result) => (result.won ? 'W' : 'L')).join(' '),
    };
  });
</script>

<aside
  class="hs-stakes hs-deck"
  aria-label={ownerPressure
    ? 'Franchise mandate, core, and recent form'
    : 'Run briefing, core, and recent form'}
>
  {#if ownerPressure}
    <section class="hs-stakes-section hs-stakes-mandate">
      <div class="hs-stakes-mandate-head">
        <div class="hs-stakes-mandate-copy">
          <p class="hs-label text-[var(--hs-rim-text)]">
            Owner mandate · {clockLabelForRun(run, variant)}
            {#if run.status === 'continued'}
              · Ungraded
            {/if}
          </p>
          <h2 class="hs-stakes-mandate-title">{run.header.ownerMandate.label}</h2>
        </div>
        {#if standingsRow !== null}
          <Badge tone="neutral" class="shrink-0">{confLabel} #{standingsRow.seed}</Badge>
        {/if}
      </div>

      <p class="hs-stakes-desc">{run.header.ownerMandate.description}</p>

      <div class="hs-stakes-progress">
        <div class="hs-stakes-progress-head">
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
        <Disclosure
          summary="Annual seat checklist"
          meta={`${metCount}/${requirements.length} met`}
          class="hs-stakes-disclosure"
        >
          <ul class="m-0 grid list-none gap-2 p-0">
            {#each requirements as req (req.id)}
              <li class="flex items-start gap-2 text-[0.78rem] leading-snug">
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
          <h2 class="hs-stakes-mandate-title">{briefing.title}</h2>
        </div>
        {#if standingsRow !== null}
          <Badge tone="neutral" class="shrink-0">{confLabel} #{standingsRow.seed}</Badge>
        {/if}
      </div>
      <p class="hs-stakes-desc">{briefing.copy}</p>
      {#if variant === 'historical'}
        <div class="hs-stakes-callout" role="note">
          <AlertTriangle size={15} class="mt-0.5 shrink-0" aria-hidden="true" />
          <div class="min-w-0">
            <strong>Directive · {run.header.ownerMandate.label}</strong>
            <span>{run.header.ownerMandate.description}</span>
          </div>
        </div>
      {/if}
    </section>
  {/if}

  <section class="hs-stakes-section hs-stakes-core hs-deck-band" aria-label={core.label}>
    <div class="hs-stakes-section-head">
      <p class="hs-label">{core.label}</p>
      <span class="hs-stakes-section-tag">{core.cards.length} key</span>
    </div>
    <div class="grid gap-2">
      {#each core.cards as member (member.name)}
        <div
          class={[
            'hs-stakes-core-card',
            member.onTeam || !core.mandatory ? 'is-on-team' : 'is-missing',
          ]}
        >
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
              variant="circle"
            />
          </div>
          <div class="min-w-0 flex-1">
            <strong class="hs-stakes-player-name" title={member.name}>{member.name}</strong>
            {#if member.onTeam && member.player !== null}
              <span class="hs-stakes-player-meta">
                <span
                  class="hs-mood-dot"
                  style:background={moodDotColor(member.player.starPatience)}
                  aria-hidden="true"
                ></span>
                <RatingRing overall={member.player.summaryRatings.overallRating} size="xs" />
                <span>Patience {member.player.starPatience}</span>
              </span>
            {:else}
              <span
                class={[
                  'block text-[0.72rem] font-semibold',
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

  <section class="hs-stakes-section hs-stakes-form hs-deck-band" aria-label="Recent form">
    <div class="hs-stakes-section-head">
      <span class="hs-label">Form · Last {form.results.length}</span>
      {#if form.streak >= 3}
        <Badge tone="positive">
          <Flame size={12} aria-hidden="true" />
          {form.streak}-game win streak
        </Badge>
      {:else if form.streak <= -3}
        <Badge tone="negative">{Math.abs(form.streak)}-game skid</Badge>
      {/if}
    </div>

    {#if form.results.length === 0}
      <p class="hs-form-empty">No regular-season games yet — form appears after tip-off.</p>
    {:else}
      <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <strong class="hs-score-xl text-[var(--hs-ink)]">
          {form.wins}–{form.losses}
          <small class="hs-form-record-note">last {form.results.length}</small>
        </strong>
        <span class="hs-form-margin" data-negative={form.avgMargin < 0 ? 'true' : undefined}>
          {form.avgMargin >= 0 ? '+' : '−'}{Math.abs(form.avgMargin).toFixed(1)} avg margin
        </span>
      </div>
      <div
        class="hs-form-dots"
        role="img"
        aria-label={`Last ${String(form.results.length)} regular-season results (${String(form.wins)} wins, ${String(form.losses)} losses), oldest first: ${form.sequenceLabel}`}
      >
        {#each form.results as result, index (index)}
          <span
            data-won={result.won ? 'true' : undefined}
            data-latest={index === form.results.length - 1 ? 'true' : undefined}
            aria-hidden="true"
          >
            {result.won ? 'W' : 'L'}
          </span>
        {/each}
      </div>
      <p class="hs-form-splits">
        Home <strong>{form.homeSplit}</strong>
        <span aria-hidden="true">·</span>
        Away <strong>{form.awaySplit}</strong>
      </p>
    {/if}
  </section>
</aside>

<style>
  .hs-stakes {
    display: grid;
    min-width: 0;
    overflow: hidden;
    border-color: var(--hs-line);
    border-radius: 0.5rem;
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

  .hs-stakes-mandate {
    border-top: 3px solid var(--hs-rim);
    background:
      radial-gradient(
        92% 80% at 6% 0%,
        color-mix(in oklab, var(--hs-rim) 18%, transparent) 0%,
        transparent 68%
      ),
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
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.35rem, 1.75vw, 1.68rem);
    font-weight: 800;
    line-height: 0.94;
    letter-spacing: 0.005em;
    text-wrap: balance;
  }

  .hs-stakes-desc {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.79rem;
    line-height: 1.5;
  }

  .hs-stakes-progress {
    display: grid;
    gap: 0.42rem;
    padding: 0.62rem 0.68rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.34rem;
    background: rgb(8 10 14 / 0.48);
  }

  .hs-stakes-progress-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    color: var(--hs-muted);
    font-size: 0.72rem;
    font-weight: 600;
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
    padding: 0.55rem 0.65rem;
    border: 1px solid rgb(240 168 58 / 0.45);
    border-radius: 0.32rem;
    background: rgb(240 168 58 / 0.1);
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

  .hs-stakes-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hs-stakes-section-tag {
    color: var(--hs-muted);
    font-size: 0.7rem;
    font-weight: 600;
    line-height: 1;
  }

  .hs-stakes-core-card {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.65rem;
    padding: 0.48rem 0.6rem;
    border: 1px solid var(--hs-line-soft);
    border-left-width: 3px;
    border-radius: 0.32rem;
    background: rgb(8 10 14 / 0.5);
  }

  .hs-stakes-core-card.is-on-team {
    border-left-color: color-mix(in oklab, var(--hs-rim) 68%, transparent);
  }

  .hs-stakes-core-card.is-missing {
    border-color: rgb(239 77 77 / 0.55);
    border-left-color: var(--hs-bad);
    background: rgb(239 77 77 / 0.1);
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
    min-width: 0;
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 0.85rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-stakes-player-meta {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    margin-top: 0.12rem;
    color: var(--hs-muted);
    font-size: 0.7rem;
    font-weight: 500;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
  }

  .hs-stakes-form {
    gap: 0.6rem;
  }

  .hs-form-empty {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.8rem;
    line-height: 1.45;
  }

  .hs-form-record-note {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0;
  }

  .hs-form-margin {
    color: var(--hs-rim-text);
    font-family: var(--hs-font-mono);
    font-size: 0.78rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .hs-form-margin[data-negative='true'] {
    color: #fca5a5;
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
    background: rgb(239 77 77 / 0.12);
    color: #fca5a5;
    font-family: var(--hs-font-display);
    font-size: 0.95rem;
    font-weight: 800;
    line-height: 1;
  }

  .hs-form-dots > span[data-won='true'] {
    border-color: color-mix(in oklab, var(--hs-good) 50%, transparent);
    background: rgb(46 201 113 / 0.14);
    color: #86efac;
  }

  .hs-form-dots > span[data-latest='true'] {
    box-shadow:
      0 0 0 2px var(--hs-surface-1),
      0 0 0 3.5px var(--hs-select);
  }

  .hs-form-splits {
    margin: 0;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
  }

  .hs-form-splits strong {
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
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

    .hs-stakes-form {
      border-left: 1px solid var(--hs-line-soft);
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-stakes-section {
      gap: 0.8784rem;
      padding: 1.22rem 1.281rem;
    }
    .hs-stakes-mandate-head {
      gap: 0.671rem;
    }
    .hs-stakes-mandate-copy {
      gap: 0.2684rem;
    }
    .hs-stakes-desc {
      font-size: 0.9638rem;
    }
    .hs-stakes-progress {
      gap: 0.5124rem;
      padding: 0.7564rem 0.8296rem;
    }
    .hs-stakes-progress-head {
      gap: 0.61rem;
      font-size: 0.9144rem;
    }
    .hs-stakes-progress-head small {
      font-size: 0.9144rem;
    }
    .hs-stakes-callout {
      gap: 0.61rem;
      padding: 0.671rem 0.793rem;
      font-size: 0.9398rem;
    }
    .hs-stakes :global(.hs-stakes-disclosure summary) {
      padding: 0.5856rem 0.7564rem;
    }
    .hs-stakes :global(.hs-stakes-disclosure .ui-disclosure-body) {
      padding: 0 0.7564rem 0.7564rem;
    }
    .hs-stakes-section-head {
      gap: 0.61rem;
    }
    .hs-stakes-section-tag {
      font-size: 0.889rem;
    }
    .hs-stakes-core-card {
      gap: 0.793rem;
      padding: 0.5856rem 0.732rem;
    }
    .hs-stakes-portrait {
      width: 3.162rem;
      height: 3.162rem;
    }
    .hs-stakes-player-name {
      font-size: 1.037rem;
    }
    .hs-stakes-player-meta {
      gap: 0.427rem;
      font-size: 0.889rem;
    }
    .hs-stakes-form {
      gap: 0.732rem;
    }
    .hs-form-dots > span {
      height: 2.2rem;
      font-size: 1.1rem;
    }
  }
</style>
