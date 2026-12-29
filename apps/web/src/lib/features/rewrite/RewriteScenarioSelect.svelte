<script lang="ts">
  import type { RewriteCatalog, RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import {
    Archive,
    ArrowRight,
    Clock3,
    RotateCcw,
    ShieldCheck,
    Sparkles,
    Trophy,
  } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import RewritePlayerFace from './RewritePlayerFace.svelte';
  import RewriteTeamLogo from './RewriteTeamLogo.svelte';
  import {
    findPlayer,
    playoffFinishLabel,
    scenarioStampSummary,
    scenarioYearParts,
    systemName,
    teamOf,
    themeVars,
  } from './rewrite-presentation.js';

  let {
    catalog,
    runs,
    activeRunId,
    busy,
    onstart,
    onresume,
  }: {
    catalog: RewriteCatalog;
    runs: readonly RewriteRunState[];
    activeRunId: string | null;
    busy: boolean;
    onstart: (scenarioId: string) => void;
    onresume: (runId: string) => void;
  } = $props();

  let pendingScenario = $state<RewriteScenario | null>(null);

  const activeRun = $derived(
    activeRunId === null ? null : (runs.find((run) => run.runId === activeRunId) ?? null),
  );
  const activeScenario = $derived(
    activeRun === null
      ? null
      : (catalog.scenarios.find((scenario) => scenario.id === activeRun.scenarioId) ?? null),
  );
  const activeInProgress = $derived(activeRun?.status === 'active');
  const completedRuns = $derived(runs.filter((run) => run.status === 'completed'));

  function requestStart(scenario: RewriteScenario): void {
    if (busy) return;
    if (activeInProgress) {
      pendingScenario = scenario;
      return;
    }
    onstart(scenario.id);
  }

  function confirmStart(): void {
    const scenario = pendingScenario;
    pendingScenario = null;
    if (scenario !== null) onstart(scenario.id);
  }

  function stampLabel(status: ReturnType<typeof scenarioStampSummary>['state']): string {
    if (status === 'matched') return 'Matched history';
    if (status === 'rewrote') return 'Rewrote history';
    if (status === 'fell-short') return 'Fell short';
    if (status === 'in-progress') return 'In progress';
    return 'Unplayed';
  }

  function activeProgress(run: RewriteRunState): string {
    if (run.status === 'completed') return 'Season complete';
    if (run.completedRegularSlots >= 82) return 'Postseason';
    return `Game ${String(run.completedRegularSlots + 1)} of 82`;
  }

  function recordOf(run: RewriteRunState, scenario: RewriteScenario): string {
    let wins = 0;
    let losses = 0;
    for (const game of run.games) {
      if (game.phase !== 'regular') continue;
      if (game.homeTeamId !== scenario.teamId && game.awayTeamId !== scenario.teamId) continue;
      const own = game.homeTeamId === scenario.teamId ? game.homePoints : game.awayPoints;
      const opp = game.homeTeamId === scenario.teamId ? game.awayPoints : game.homePoints;
      if (own > opp) wins += 1;
      else losses += 1;
    }
    return `${String(wins)}–${String(losses)}`;
  }
</script>

<div class="rw-shelf" style="--rw-real: #e7b04b; --rw-sim: #f5f1e8">
  <header class="rw-shelf-hero">
    <div class="rw-shelf-hero-copy">
      <p class="rw-kicker"><span>Rewrite</span> · Solo coaching mode</p>
      <h1 class="rw-shelf-title">
        Same team.<br />Same season.<br /><span class="rw-title-sim">Different ending.</span>
      </h1>
      <p class="rw-shelf-lede">
        Take over a real NBA team in a real season. The roster is fixed. The league is real. Coach
        them through 82 games and the playoffs, then see how your season measures up to what
        actually happened.
      </p>
      <div class="rw-shelf-legend" aria-label="Color key">
        <span class="rw-legend-item rw-legend-real"><i></i>Gold is real history</span>
        <span class="rw-legend-item rw-legend-sim"><i></i>White is your simulation</span>
      </div>
    </div>
    <div class="rw-shelf-hero-mark" aria-hidden="true">
      <span class="rw-hero-year">82</span>
      <span class="rw-hero-year-label">games<br />plus<br />playoffs</span>
    </div>
  </header>

  {#if activeRun !== null && activeScenario !== null}
    {@const team = teamOf(activeScenario, activeScenario.teamId)}
    {@const year = scenarioYearParts(activeScenario.seasonKey)}
    <section
      class="rw-continue"
      style={themeVars(activeScenario)}
      aria-label="Active Rewrite season"
    >
      <div class="rw-continue-stripe" aria-hidden="true"></div>
      <div class="rw-continue-year" aria-hidden="true">{year.start}<span>–{year.end}</span></div>
      <RewriteTeamLogo {team} seasonKey={activeScenario.seasonKey} size="lg" eager />
      <div class="rw-continue-copy">
        <p class="rw-kicker">
          {activeRun.status === 'completed' ? 'Season report ready' : 'Run in progress'}
        </p>
        <h2 class="rw-continue-title">{team.displayName}</h2>
        <p class="rw-continue-meta">
          {activeScenario.coachName} · {systemName(activeRun.coaching.systemId)} · {activeProgress(
            activeRun,
          )}
          {#if activeRun.completedRegularSlots > 0 && activeRun.status === 'active'}
            · <span class="rw-sim-ink">{recordOf(activeRun, activeScenario)}</span>
          {/if}
        </p>
      </div>
      <div class="rw-continue-actions">
        <Button tone="primary" loading={busy} onclick={() => onresume(activeRun.runId)}>
          {activeRun.status === 'completed' ? 'Open season report' : 'Resume season'}
          <ArrowRight size={16} aria-hidden="true" />
        </Button>
      </div>
    </section>
  {/if}

  <section aria-labelledby="rw-scenario-heading" class="rw-shelf-section">
    <div class="rw-section-head">
      <div>
        <p class="rw-kicker">The shelf · six open scenarios</p>
        <h2 id="rw-scenario-heading" class="rw-section-title">
          Pick the history you want to rewrite
        </h2>
      </div>
      <p class="rw-section-note">
        Every scenario is open from day one. Stamps mark your best finish; replays never erase them.
      </p>
    </div>

    <div class="rw-scenario-grid">
      {#each catalog.scenarios as scenario, index (scenario.id)}
        {@const team = teamOf(scenario, scenario.teamId)}
        {@const year = scenarioYearParts(scenario.seasonKey)}
        {@const stamp = scenarioStampSummary(runs, scenario)}
        {@const activeHere = activeRun?.scenarioId === scenario.id && activeRun.status === 'active'}
        {@const starPlayer = findPlayer(scenario, scenario.realStar.playerId)?.player ?? null}
        <article
          class="rw-ticket"
          data-stamp={stamp.state}
          style="{themeVars(scenario)}; --rw-ticket-index: {index}"
        >
          <div class="rw-ticket-rail" aria-hidden="true"></div>
          <div class="rw-ticket-top">
            <div class="rw-ticket-year" aria-label={`${scenario.seasonKey} season`}>
              <span class="rw-ticket-year-main">{year.start}</span>
              <span class="rw-ticket-year-end">–{year.end}</span>
            </div>
            <div class="rw-ticket-stamp-wrap">
              <span class="rw-stamp" data-stamp={stamp.state}>
                {stampLabel(stamp.state)}
              </span>
              {#if stamp.revisionist}
                <span class="rw-revisionist">Revisionist</span>
              {/if}
            </div>
          </div>

          <div class="rw-ticket-team">
            <RewriteTeamLogo {team} seasonKey={scenario.seasonKey} size="lg" eager={index < 2} />
            <div class="rw-ticket-team-copy">
              <p class="rw-ticket-conference">
                {scenario.conference === 'east' ? 'Eastern Conference' : 'Western Conference'}
              </p>
              <h3 class="rw-ticket-team-name">{team.displayName}</h3>
              <p class="rw-ticket-character">
                <strong>{scenario.characterName}</strong> · {scenario.characterNote}
              </p>
            </div>
            {#if starPlayer !== null}
              <div class="rw-ticket-face" aria-hidden="true">
                <RewritePlayerFace player={starPlayer} size="fill" eager={index < 2} />
                <span>{scenario.realStar.ppg.toFixed(1)} PPG</span>
              </div>
            {/if}
          </div>

          <div class="rw-ticket-directive">
            <p class="rw-kicker">Directive</p>
            <p class="rw-directive-title">{scenario.directiveTitle}</p>
            <p class="rw-directive-desc">{scenario.directiveDescription}</p>
          </div>

          <dl class="rw-ticket-facts">
            <div>
              <dt>Head coach</dt>
              <dd>{scenario.coachName}</dd>
            </div>
            <div>
              <dt>System</dt>
              <dd>{systemName(scenario.nativeSystem)}</dd>
            </div>
          </dl>

          <div class="rw-ticket-benchmark">
            <span class="rw-benchmark-icon" aria-hidden="true"><Archive size={14} /></span>
            <div>
              <p class="rw-benchmark-label">Real {scenario.seasonKey} benchmark</p>
              <p class="rw-benchmark-line">
                <span class="rw-real-ink">{scenario.realWins}–{scenario.realLosses}</span>
                <span class="rw-benchmark-sep">·</span>
                <span class="rw-real-ink">{playoffFinishLabel(scenario.realPlayoffFinish)}</span>
              </p>
              <p class="rw-benchmark-summary">{scenario.benchmarkSummary}</p>
            </div>
          </div>

          <div class="rw-ticket-perforation" aria-hidden="true"></div>

          <div class="rw-ticket-actions">
            {#if stamp.best !== null && stamp.state !== 'in-progress'}
              <div class="rw-ticket-action-row">
                <Button tone="secondary" onclick={() => onresume(stamp.best!.runId)}>
                  <Trophy size={15} aria-hidden="true" /> Open best report
                </Button>
                <Button
                  tone={activeHere ? 'primary' : 'ghost'}
                  disabled={busy}
                  onclick={() => requestStart(scenario)}
                >
                  <RotateCcw size={15} aria-hidden="true" /> Replay
                </Button>
              </div>
              {#if stamp.attemptCount > 1}
                <p class="rw-ticket-attempts">{stamp.attemptCount} completed attempts</p>
              {/if}
            {:else if activeHere}
              <Button tone="primary" loading={busy} onclick={() => onresume(activeRun!.runId)}>
                Resume season <ArrowRight size={16} aria-hidden="true" />
              </Button>
            {:else}
              <Button
                tone="primary"
                loading={busy && pendingScenario?.id === scenario.id}
                disabled={busy}
                onclick={() => requestStart(scenario)}
              >
                Take over the {team.displayName.split(' ').at(-1)}
                <ArrowRight size={16} aria-hidden="true" />
              </Button>
              {#if stamp.attemptCount > 0}
                <p class="rw-ticket-attempts">
                  <Clock3 size={12} aria-hidden="true" />
                  {stamp.attemptCount} previous {stamp.attemptCount === 1 ? 'attempt' : 'attempts'}
                </p>
              {/if}
            {/if}
          </div>
        </article>
      {/each}
    </div>
  </section>

  {#if completedRuns.length > 0}
    <section class="rw-shelf-history" aria-labelledby="rw-shelf-history-title">
      <div class="rw-section-head">
        <div>
          <p class="rw-kicker">Completed seasons</p>
          <h2 id="rw-shelf-history-title" class="rw-section-title">Your rewritten record book</h2>
        </div>
        <p class="rw-section-note">Every finished season stays here and reopens its full report.</p>
      </div>
      <div class="rw-history-strip">
        {#each completedRuns.slice(0, 6) as run (run.runId)}
          {@const scenario = catalog.scenarios.find((entry) => entry.id === run.scenarioId)}
          {#if scenario}
            {@const team = teamOf(scenario, scenario.teamId)}
            {@const stamp = scenarioStampSummary([run], scenario)}
            <button
              type="button"
              class="rw-history-chip"
              style={themeVars(scenario)}
              onclick={() => onresume(run.runId)}
            >
              <RewriteTeamLogo {team} seasonKey={scenario.seasonKey} size="sm" />
              <span class="rw-history-chip-year">{scenarioYearParts(scenario.seasonKey).start}</span
              >
              <span class="rw-history-chip-copy">
                <span class="rw-history-chip-team">{team.displayName}</span>
                <span class="rw-history-chip-meta">
                  {recordOf(run, scenario)} · {stamp.grade?.grade === 'rewrote'
                    ? 'Rewrote'
                    : stamp.grade?.grade === 'matched'
                      ? 'Matched'
                      : 'Fell short'}
                  {#if stamp.grade?.revisionist}
                    · Revisionist{/if}
                </span>
              </span>
              <Sparkles size={14} aria-hidden="true" />
            </button>
          {/if}
        {/each}
      </div>
    </section>
  {/if}

  <p class="rw-shelf-footnote">
    <ShieldCheck size={14} aria-hidden="true" />
    No drafts, signings, or trades. No scripted injuries. Health comes from minutes, back-to-backs, and
    rest.
  </p>
</div>

<ConfirmDialog
  open={pendingScenario !== null}
  onOpenChange={(open) => {
    if (!open) pendingScenario = null;
  }}
  title="Start a new Rewrite season?"
  description={activeScenario === null
    ? 'Your current season stays saved and can be resumed from the shelf.'
    : `${activeScenario.teamName} ${activeScenario.seasonKey} is still in progress. It stays saved on the shelf; this starts a new run for ${pendingScenario?.teamName ?? 'another team'}.`}
  confirmLabel="Start new season"
  cancelLabel="Keep current run"
  tone="primary"
  {busy}
  onConfirm={confirmStart}
/>

<style>
  .rw-shelf {
    --rw-panel: #10161d;
    --rw-panel-2: #151d26;
    --rw-line: #26323e;
    --rw-line-soft: #1c2732;
    --rw-paper: #f3efe6;
    --rw-muted: #9ba8b5;
    display: grid;
    gap: 2.5rem;
    padding-bottom: 2rem;
    color: var(--rw-paper);
  }

  .rw-kicker {
    margin: 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .rw-shelf-hero {
    position: relative;
    display: grid;
    gap: 1.5rem;
    overflow: hidden;
    padding: 0.5rem 0 0.25rem;
  }

  @media (min-width: 900px) {
    .rw-shelf-hero {
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: end;
      padding-top: 1.25rem;
    }
  }

  .rw-shelf-hero-copy {
    max-width: 46rem;
  }

  .rw-shelf-title {
    margin: 0.85rem 0 0;
    color: var(--rw-paper);
    font-family: var(--font-display);
    font-size: clamp(3rem, 8vw, 6.2rem);
    font-weight: 800;
    letter-spacing: -0.015em;
    line-height: 0.84;
    text-transform: uppercase;
  }

  .rw-title-sim {
    color: var(--rw-sim);
    -webkit-text-stroke: 1px color-mix(in oklab, var(--rw-sim) 70%, transparent);
    text-shadow: 0 0 32px rgb(245 241 232 / 0.12);
  }

  .rw-shelf-lede {
    max-width: 38rem;
    margin: 1.35rem 0 0;
    color: #c6d0da;
    font-size: 0.98rem;
    line-height: 1.65;
  }

  .rw-shelf-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.25rem;
    margin-top: 1.25rem;
    font-family: var(--font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .rw-legend-item {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
  }

  .rw-legend-item i {
    width: 1.2rem;
    height: 0.2rem;
    border-radius: 999px;
    background: currentColor;
  }

  .rw-legend-real {
    color: var(--rw-real);
  }

  .rw-legend-sim {
    color: var(--rw-sim);
  }

  .rw-shelf-hero-mark {
    display: flex;
    align-items: flex-end;
    gap: 0.6rem;
    padding-bottom: 0.35rem;
    color: #66788a;
    user-select: none;
  }

  .rw-hero-year {
    font-family: var(--font-display);
    font-size: clamp(5rem, 12vw, 9.5rem);
    font-weight: 800;
    letter-spacing: -0.04em;
    line-height: 0.75;
    color: transparent;
    -webkit-text-stroke: 1px #3c4b5b;
  }

  .rw-hero-year-label {
    padding-bottom: 0.35rem;
    font-family: var(--font-mono);
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    line-height: 1.5;
    text-transform: uppercase;
  }

  .rw-continue {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 1rem 1.5rem;
    overflow: hidden;
    padding: 1.1rem 1.25rem 1.1rem 1.5rem;
    border: 1px solid color-mix(in oklab, var(--rw-accent) 38%, var(--rw-line));
    border-radius: 0.75rem;
    background: linear-gradient(
      100deg,
      color-mix(in oklab, var(--rw-accent) 18%, #0e151c) 0%,
      #101820 54%,
      #0e151c 100%
    );
  }

  .rw-continue-stripe {
    position: absolute;
    inset: 0 auto 0 0;
    width: 0.35rem;
    background: linear-gradient(
      180deg,
      var(--rw-accent),
      color-mix(in oklab, var(--rw-accent-2) 80%, black)
    );
  }

  .rw-continue-year {
    font-family: var(--font-display);
    font-size: 2.6rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 0.9;
    color: var(--rw-paper);
  }

  .rw-continue-year span {
    color: var(--rw-muted);
    font-size: 0.55em;
  }

  .rw-continue-copy {
    flex: 1 1 16rem;
    min-width: 0;
  }

  .rw-continue-title {
    margin: 0.15rem 0 0;
    font-family: var(--font-display);
    font-size: 1.9rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-continue-meta {
    margin: 0.35rem 0 0;
    color: #c4ced8;
    font-size: 0.82rem;
  }

  .rw-sim-ink {
    color: var(--rw-sim);
    font-weight: 700;
  }

  .rw-real-ink {
    color: var(--rw-real);
    font-weight: 700;
  }

  .rw-continue-actions {
    display: flex;
    flex: none;
    gap: 0.5rem;
  }

  .rw-shelf-section {
    display: grid;
    gap: 1.25rem;
  }

  .rw-section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    justify-content: space-between;
    gap: 0.75rem 2rem;
  }

  .rw-section-title {
    margin: 0.3rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.85rem, 3vw, 2.5rem);
    font-weight: 800;
    letter-spacing: 0.005em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-section-note {
    max-width: 24rem;
    margin: 0;
    color: var(--rw-muted);
    font-size: 0.82rem;
    line-height: 1.55;
  }

  .rw-scenario-grid {
    display: grid;
    gap: 1.15rem;
  }

  @media (min-width: 760px) {
    .rw-scenario-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .rw-ticket {
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow: hidden;
    padding: 1.35rem 1.35rem 1.2rem 1.65rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.85rem;
    background:
      radial-gradient(
        120% 80% at 0% 0%,
        color-mix(in oklab, var(--rw-accent) 13%, transparent) 0%,
        transparent 52%
      ),
      linear-gradient(180deg, #121a22 0%, #0f151c 100%);
    box-shadow: 0 18px 40px -30px rgb(0 0 0 / 0.7);
    animation: rw-ticket-in 420ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)) both;
    animation-delay: calc(var(--rw-ticket-index, 0) * 55ms);
  }

  @keyframes rw-ticket-in {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .rw-ticket {
      animation: none;
    }
  }

  .rw-ticket-rail {
    position: absolute;
    inset: 0 auto 0 0;
    width: 0.42rem;
    background: linear-gradient(
      180deg,
      var(--rw-accent) 0%,
      color-mix(in oklab, var(--rw-accent) 62%, #000) 62%,
      var(--rw-accent-2) 100%
    );
  }

  .rw-ticket-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .rw-ticket-year {
    display: flex;
    align-items: flex-start;
    color: var(--rw-paper);
    font-family: var(--font-display);
    font-variant-numeric: tabular-nums;
    line-height: 0.8;
  }

  .rw-ticket-year-main {
    font-size: clamp(3.7rem, 7vw, 5rem);
    font-weight: 800;
    letter-spacing: -0.035em;
  }

  .rw-ticket-year-end {
    margin-top: 0.12em;
    color: var(--rw-muted);
    font-size: clamp(1.7rem, 3vw, 2.2rem);
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .rw-ticket-stamp-wrap {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.4rem;
    padding-top: 0.15rem;
  }

  .rw-stamp {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 1.8rem;
    padding: 0.25rem 0.65rem;
    border: 2px solid #435263;
    border-radius: 0.28rem;
    color: #7d8e9f;
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-align: center;
    text-transform: uppercase;
    transform: rotate(-2.5deg);
  }

  .rw-stamp[data-stamp='matched'],
  .rw-stamp[data-stamp='rewrote'] {
    border-color: var(--rw-sim);
    color: var(--rw-sim);
    background: rgb(245 241 232 / 0.06);
  }

  .rw-stamp[data-stamp='rewrote'] {
    box-shadow:
      0 0 0 2px #0f151c,
      0 0 0 3px var(--rw-sim);
  }

  .rw-stamp[data-stamp='in-progress'] {
    border-style: dashed;
    border-color: var(--rw-accent);
    color: var(--rw-paper);
  }

  .rw-stamp[data-stamp='fell-short'] {
    border-color: #5b6673;
    color: #a9b4bf;
  }

  .rw-revisionist {
    padding: 0.2rem 0.45rem;
    border: 1px solid color-mix(in oklab, var(--rw-accent) 70%, white);
    border-radius: 999px;
    color: #fff;
    background: color-mix(in oklab, var(--rw-accent) 52%, #0b1016);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .rw-ticket-team {
    display: flex;
    align-items: center;
    gap: 0.9rem;
    margin-top: 1.15rem;
  }

  .rw-ticket-team-copy {
    flex: 1;
    min-width: 0;
  }

  .rw-ticket-face {
    position: relative;
    flex: none;
    width: 4.4rem;
    height: 5rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--rw-accent) 55%, #33424f);
    border-radius: 0.55rem;
    background: radial-gradient(
      90% 90% at 50% 0%,
      color-mix(in oklab, var(--rw-accent) 45%, #1a2631) 0%,
      #0d141b 80%
    );
    box-shadow: 0 8px 18px -10px rgb(0 0 0 / 0.75);
  }

  .rw-ticket-face :global(.rw-face) {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border: 0;
    border-radius: 0;
    background: transparent;
  }

  .rw-ticket-face :global(.rw-face > div) {
    border-radius: 0;
    background: transparent;
  }

  .rw-ticket-face :global(.rw-face img) {
    object-position: center 10%;
    background: linear-gradient(180deg, #e3eaf0 0%, #bcc9d4 100%);
    transform: scale(1.12);
  }

  .rw-ticket-face :global(.rw-face-fallback),
  .rw-ticket-face :global(.rw-face span.absolute) {
    background: transparent;
    color: #fff;
    font-size: 1.2rem;
  }

  .rw-ticket-face > span {
    position: absolute;
    right: 0.25rem;
    bottom: 0.25rem;
    left: 0.25rem;
    z-index: 2;
    padding: 0.12rem 0.2rem;
    border-radius: 0.22rem;
    background: rgb(8 13 18 / 0.82);
    color: #f5f1e8;
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-align: center;
    text-transform: uppercase;
  }

  .rw-ticket-conference {
    margin: 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .rw-ticket-team-name {
    margin: 0.1rem 0 0;
    color: var(--rw-paper);
    font-family: var(--font-display);
    font-size: 1.85rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-ticket-character {
    margin: 0.35rem 0 0;
    color: #c5cfd9;
    font-size: 0.8rem;
    line-height: 1.4;
  }

  .rw-ticket-character strong {
    color: var(--rw-paper);
    font-weight: 700;
  }

  .rw-ticket-directive {
    margin-top: 1.05rem;
    padding: 0.85rem 0.95rem;
    border-left: 2px solid color-mix(in oklab, var(--rw-accent) 80%, white 10%);
    background: linear-gradient(90deg, rgb(255 255 255 / 0.045), transparent 85%);
  }

  .rw-directive-title {
    margin: 0.25rem 0 0;
    color: var(--rw-paper);
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 800;
    letter-spacing: 0.015em;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .rw-directive-desc {
    margin: 0.35rem 0 0;
    color: #b7c3cf;
    font-size: 0.8rem;
    line-height: 1.5;
  }

  .rw-ticket-facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
    margin: 0.95rem 0 0;
  }

  .rw-ticket-facts dt {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .rw-ticket-facts dd {
    margin: 0.15rem 0 0;
    color: var(--rw-paper);
    font-family: var(--font-display);
    font-size: 1.08rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    line-height: 1.15;
    text-transform: uppercase;
  }

  .rw-ticket-benchmark {
    display: flex;
    gap: 0.65rem;
    margin-top: 1rem;
    padding-top: 0.85rem;
    border-top: 1px solid var(--rw-line-soft);
  }

  .rw-benchmark-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: 1.75rem;
    height: 1.75rem;
    border-radius: 0.35rem;
    color: var(--rw-real);
    background: rgb(231 176 75 / 0.09);
    border: 1px solid rgb(231 176 75 / 0.24);
  }

  .rw-benchmark-label {
    margin: 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .rw-benchmark-line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.35rem;
    margin: 0.2rem 0 0;
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-benchmark-sep {
    color: #5f6d7b;
  }

  .rw-benchmark-summary {
    margin: 0.3rem 0 0;
    color: #aeb9c4;
    font-size: 0.76rem;
    line-height: 1.45;
  }

  .rw-ticket-perforation {
    position: relative;
    height: 1px;
    margin: 1.15rem -1.35rem 0 -1.65rem;
    border-top: 1px dashed #2c3946;
  }

  .rw-ticket-perforation::before,
  .rw-ticket-perforation::after {
    content: '';
    position: absolute;
    top: -0.55rem;
    width: 1rem;
    height: 1rem;
    border: 1px solid var(--rw-line);
    border-radius: 999px;
    background: var(--color-background, #0b0f14);
  }

  .rw-ticket-perforation::before {
    left: -0.5rem;
  }

  .rw-ticket-perforation::after {
    right: -0.5rem;
  }

  .rw-ticket-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    margin-top: 0.95rem;
  }

  .rw-ticket-action-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .rw-ticket-attempts {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    margin: 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .rw-shelf-history {
    display: grid;
    gap: 1rem;
  }

  .rw-history-strip {
    display: grid;
    gap: 0.65rem;
  }

  @media (min-width: 700px) {
    .rw-history-strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .rw-history-chip {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    padding: 0.75rem 0.9rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.65rem;
    background: var(--rw-panel);
    color: var(--rw-paper);
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      border-color 150ms ease,
      background-color 150ms ease;
  }

  .rw-history-chip:hover {
    border-color: color-mix(in oklab, var(--rw-accent) 65%, var(--rw-line));
    background: var(--rw-panel-2);
  }

  .rw-history-chip:focus-visible {
    outline: 2px solid var(--color-ring);
    outline-offset: 2px;
  }

  .rw-history-chip-year {
    color: var(--rw-accent);
    font-family: var(--font-display);
    font-size: 1.65rem;
    font-weight: 800;
    line-height: 1;
  }

  .rw-history-chip-copy {
    display: grid;
    flex: 1;
    min-width: 0;
    gap: 0.1rem;
  }

  .rw-history-chip-team {
    overflow: hidden;
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .rw-history-chip-meta {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .rw-shelf-footnote {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    margin: 0;
    padding-top: 1.1rem;
    border-top: 1px solid var(--rw-line-soft);
    color: var(--rw-muted);
    font-size: 0.78rem;
    line-height: 1.5;
  }

  .rw-shelf-footnote :global(svg) {
    flex: none;
    margin-top: 0.15rem;
    color: #73879b;
  }
</style>
