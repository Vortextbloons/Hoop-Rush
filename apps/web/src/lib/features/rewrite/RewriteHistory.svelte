<script lang="ts">
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import {
    Archive,
    Clock3,
    Crown,
    Flame,
    History,
    RotateCcw,
    Sparkles,
    Trophy,
  } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import {
    gradeTone,
    playoffFinishLabel,
    rewriteFidelity,
    rewriteStoryMoments,
    scenarioYearParts,
    systemName,
    userTeamOf,
  } from './rewrite-presentation.js';

  let {
    scenario,
    run,
    runs,
    onOpenReport,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
    runs: readonly RewriteRunState[];
    onOpenReport: (runId: string) => void;
  } = $props();

  const team = $derived(userTeamOf(scenario));
  const moments = $derived([...rewriteStoryMoments(run, scenario)].reverse());
  const otherRuns = $derived(
    runs
      .filter((entry) => entry.scenarioId === scenario.id && entry.runId !== run.runId)
      .sort((left, right) => right.updatedAtIso.localeCompare(left.updatedAtIso)),
  );
  const completedAttempts = $derived(otherRuns.filter((entry) => entry.status === 'completed'));

  function recordOf(entry: RewriteRunState): string {
    const fidelity = rewriteFidelity(entry, scenario);
    return `${String(fidelity.wins)}–${String(fidelity.losses)}`;
  }

  function momentLabel(kind: string): string {
    switch (kind) {
      case 'comeback':
        return 'Comeback';
      case 'injury-crisis':
        return 'Next man up';
      case 'breakout':
        return 'Breakout';
      case 'record-chase':
        return 'Record chase';
      case 'streak':
        return 'Streak';
      case 'shootout':
        return 'Shootout';
      case 'playoff':
        return 'Playoffs';
      default:
        return 'Championship';
    }
  }
</script>

<div class="rw-history">
  <section class="rw-history-main" aria-labelledby="rw-history-story-title">
    <div class="rw-card-head">
      <div>
        <p class="rw-kicker">Season story · {scenario.seasonKey}</p>
        <h2 id="rw-history-story-title" class="rw-card-title">The season, in facts</h2>
      </div>
      <span class="rw-card-icon" aria-hidden="true"><Sparkles size={16} /></span>
    </div>
    <p class="rw-card-desc">
      Only what happened on the floor: comebacks, breakouts, streaks, record-chase nights, and
      playoff moments. No scripted storylines.
    </p>
    {#if moments.length === 0}
      <div class="rw-history-empty">
        <History size={22} aria-hidden="true" />
        <p>
          Story moments collect as you play. Sim a game or a ten-game block to start the ledger.
        </p>
      </div>
    {:else}
      <ol class="rw-timeline">
        {#each moments as moment, index (moment.gameId + moment.kind + moment.title + index)}
          <li class="rw-timeline-item" data-kind={moment.kind}>
            <span class="rw-timeline-dot" aria-hidden="true"></span>
            <div class="rw-timeline-copy">
              <div class="rw-timeline-head">
                <span class="rw-timeline-kind">{momentLabel(moment.kind)}</span>
                <span class="rw-timeline-when">{moment.gameLabel}</span>
              </div>
              <p class="rw-timeline-title">{moment.title}</p>
              <p class="rw-timeline-detail">{moment.detail}</p>
            </div>
          </li>
        {/each}
      </ol>
    {/if}
  </section>

  <aside class="rw-history-side">
    <section class="rw-history-card" aria-labelledby="rw-attempts-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">Completed attempts</p>
          <h2 id="rw-attempts-title" class="rw-card-title">This scenario’s record book</h2>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><Trophy size={16} /></span>
      </div>
      {#if completedAttempts.length === 0}
        <p class="rw-history-copy">
          No completed seasons for {team.displayName}
          {scenario.seasonKey} yet. Finish this run to stamp the scenario card and unlock its report here.
        </p>
      {:else}
        <ul class="rw-attempt-list">
          {#each completedAttempts as entry (entry.runId)}
            {@const fidelity = rewriteFidelity(entry, scenario)}
            <li class="rw-attempt">
              <div class="rw-attempt-top">
                <span class="rw-attempt-record">{recordOf(entry)}</span>
                <span class="rw-attempt-grade" data-tone={gradeTone(fidelity.grade)}>
                  {fidelity.grade === 'rewrote'
                    ? 'Rewrote'
                    : fidelity.grade === 'matched'
                      ? 'Matched'
                      : 'Fell short'}
                </span>
              </div>
              <p class="rw-attempt-meta">
                {playoffFinishLabel(fidelity.playoffFinish)}
                {#if fidelity.champion}
                  · <Crown size={11} aria-hidden="true" /> Champion{/if}
                {#if fidelity.revisionist}
                  · Revisionist{/if}
              </p>
              <p class="rw-attempt-meta">
                {systemName(entry.coaching.systemId)} · {new Date(
                  entry.updatedAtIso,
                ).toLocaleDateString()}
              </p>
              <Button tone="secondary" size="sm" onclick={() => onOpenReport(entry.runId)}>
                <Archive size={14} aria-hidden="true" /> Open report
              </Button>
            </li>
          {/each}
        </ul>
      {/if}
      {#if otherRuns.some((entry) => entry.status === 'active')}
        <p class="rw-history-note">
          <Clock3 size={13} aria-hidden="true" />
          {otherRuns.filter((entry) => entry.status === 'active').length} other season(s) for this scenario
          are saved on the shelf.
        </p>
      {/if}
    </section>

    <section class="rw-history-card rw-history-archive" aria-labelledby="rw-archive-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">Real {scenario.seasonKey}</p>
          <h2 id="rw-archive-title" class="rw-card-title">The history on the wall</h2>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><Flame size={16} /></span>
      </div>
      <dl class="rw-archive-facts">
        <div>
          <dt>Real record</dt>
          <dd class="rw-real-ink">{scenario.realWins}–{scenario.realLosses}</dd>
        </div>
        <div>
          <dt>Playoff finish</dt>
          <dd class="rw-real-ink">{playoffFinishLabel(scenario.realPlayoffFinish)}</dd>
        </div>
        <div>
          <dt>Playoff record</dt>
          <dd class="rw-real-ink">{scenario.realPlayoffWins}–{scenario.realPlayoffLosses}</dd>
        </div>
        <div>
          <dt>First round</dt>
          <dd>Best of {scenario.firstRoundBestOf}</dd>
        </div>
        <div>
          <dt>Real star</dt>
          <dd>{scenario.realStar.displayName}</dd>
        </div>
        <div>
          <dt>Star line</dt>
          <dd class="rw-real-ink">
            {scenario.realStar.ppg.toFixed(1)} / {scenario.realStar.rpg.toFixed(1)} / {scenario.realStar.apg.toFixed(
              1,
            )}
          </dd>
        </div>
      </dl>
      <p class="rw-history-copy">
        {scenario.benchmarkSummary}. Beat the win total or the playoff finish to rewrite history.
        {#if scenario.realChampion}
          Winning the title with a more dominant postseason also counts.
        {/if}
      </p>
      <div class="rw-history-callout">
        <RotateCcw size={15} aria-hidden="true" />
        <p>
          <strong>{scenario.directiveTitle}.</strong>
          {scenario.directiveDescription}
        </p>
      </div>
    </section>
  </aside>
</div>

<style>
  .rw-kicker {
    margin: 0;
    color: #93a2b1;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.11em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .rw-real-ink {
    color: #e7b04b !important;
  }

  .rw-history {
    display: grid;
    gap: 1rem;
    color: #f3efe6;
  }

  @media (min-width: 1000px) {
    .rw-history {
      grid-template-columns: minmax(0, 1.4fr) minmax(18rem, 0.85fr);
      align-items: start;
    }
  }

  .rw-history-main,
  .rw-history-side {
    display: grid;
    gap: 1rem;
    min-width: 0;
  }

  .rw-history-main,
  .rw-history-card {
    padding: 1.05rem 1.1rem;
    border: 1px solid #26323e;
    border-radius: 0.8rem;
    background: #10161d;
  }

  .rw-card-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 0.6rem;
  }

  .rw-card-title {
    margin: 0.2rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.4rem, 2.6vw, 1.85rem);
    font-weight: 800;
    letter-spacing: 0.015em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-card-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border: 1px solid #2a3845;
    border-radius: 0.45rem;
    color: #9eacba;
    background: #0d141b;
  }

  .rw-card-desc {
    margin: 0 0 0.85rem;
    color: #93a2b1;
    font-size: 0.78rem;
    line-height: 1.5;
  }

  .rw-history-empty {
    display: grid;
    justify-items: center;
    gap: 0.5rem;
    padding: 1.5rem 1rem;
    border: 1px dashed #2b3946;
    border-radius: 0.6rem;
    color: #8f9eac;
    text-align: center;
  }

  .rw-history-empty p {
    max-width: 24rem;
    margin: 0;
    font-size: 0.8rem;
    line-height: 1.55;
  }

  .rw-timeline {
    display: grid;
    gap: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-timeline-item {
    position: relative;
    display: grid;
    grid-template-columns: 1.1rem minmax(0, 1fr);
    gap: 0.65rem;
    padding-bottom: 1rem;
  }

  .rw-timeline-item:last-child {
    padding-bottom: 0;
  }

  .rw-timeline-item::before {
    content: '';
    position: absolute;
    top: 0.55rem;
    bottom: -0.2rem;
    left: 0.32rem;
    width: 1px;
    background: #263440;
  }

  .rw-timeline-item:last-child::before {
    display: none;
  }

  .rw-timeline-dot {
    position: relative;
    z-index: 1;
    width: 0.7rem;
    height: 0.7rem;
    margin-top: 0.25rem;
    border: 2px solid #10161d;
    border-radius: 999px;
    background: #7e92a5;
    box-shadow: 0 0 0 1px #3a4a59;
  }

  .rw-timeline-item[data-kind='championship'] .rw-timeline-dot {
    background: #e7b04b;
    box-shadow: 0 0 0 1px rgb(231 176 75 / 0.6);
  }

  .rw-timeline-item[data-kind='comeback'] .rw-timeline-dot,
  .rw-timeline-item[data-kind='record-chase'] .rw-timeline-dot {
    background: var(--rw-accent);
    box-shadow: 0 0 0 1px color-mix(in oklab, var(--rw-accent) 60%, transparent);
  }

  .rw-timeline-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.35rem 0.6rem;
  }

  .rw-timeline-kind {
    color: #e7b04b;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .rw-timeline-when {
    color: #7f90a0;
    font-family: var(--font-mono);
    font-size: 0.58rem;
  }

  .rw-timeline-title {
    margin: 0.25rem 0 0;
    color: #f3efe6;
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .rw-timeline-detail {
    margin: 0.22rem 0 0;
    color: #a3b1be;
    font-size: 0.78rem;
    line-height: 1.5;
  }

  .rw-history-copy {
    margin: 0;
    color: #93a2b1;
    font-size: 0.78rem;
    line-height: 1.55;
  }

  .rw-attempt-list {
    display: grid;
    gap: 0.65rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-attempt {
    display: grid;
    gap: 0.35rem;
    padding: 0.7rem 0.75rem;
    border: 1px solid #22303c;
    border-radius: 0.55rem;
    background: #0d141b;
  }

  .rw-attempt-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .rw-attempt-record {
    color: #f5f1e8;
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .rw-attempt-grade {
    padding: 0.15rem 0.4rem;
    border: 1px solid #2f3f4d;
    border-radius: 999px;
    color: #a9b7c4;
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .rw-attempt-grade[data-tone='accent'] {
    border-color: rgb(231 176 75 / 0.45);
    color: #f0cf91;
  }

  .rw-attempt-grade[data-tone='positive'] {
    border-color: rgb(139 216 180 / 0.45);
    color: #a8d8bf;
  }

  .rw-attempt-grade[data-tone='negative'] {
    border-color: rgb(217 155 151 / 0.4);
    color: #d99b97;
  }

  .rw-attempt-meta {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    margin: 0;
    color: #8f9eac;
    font-size: 0.72rem;
  }

  .rw-attempt :global(.ui-btn) {
    justify-self: start;
    margin-top: 0.2rem;
  }

  .rw-history-note {
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
    margin: 0.75rem 0 0;
    padding-top: 0.65rem;
    border-top: 1px solid #1f2b36;
    color: #8f9eac;
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .rw-archive-facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem 0.85rem;
    margin: 0 0 0.8rem;
  }

  .rw-archive-facts dt {
    color: #8b9baa;
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .rw-archive-facts dd {
    margin: 0.15rem 0 0;
    color: #f3efe6;
    font-family: var(--font-display);
    font-size: 1.08rem;
    font-weight: 700;
    line-height: 1.1;
  }

  .rw-history-callout {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    margin-top: 0.8rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid color-mix(in oklab, var(--rw-accent) 40%, #26323e);
    border-radius: 0.55rem;
    background: color-mix(in oklab, var(--rw-accent) 9%, #0d141b);
    color: #c9d4de;
  }

  .rw-history-callout :global(svg) {
    flex: none;
    margin-top: 0.15rem;
    color: #f3efe6;
  }

  .rw-history-callout p {
    margin: 0;
    font-size: 0.75rem;
    line-height: 1.5;
  }

  .rw-history-callout strong {
    color: #f3efe6;
  }
</style>
