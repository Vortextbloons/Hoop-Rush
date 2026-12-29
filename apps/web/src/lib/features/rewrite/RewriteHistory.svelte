<script lang="ts">
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import type { RewriteRunSummary } from '@hoop-rush/persistence';
  import {
    Archive,
    Clock3,
    Crown,
    Flame,
    History,
    RotateCcw,
    ShieldAlert,
    Sparkles,
    TrendingUp,
    Trophy,
    Zap,
  } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import {
    findPlayer,
    formatSigned,
    gradeTone,
    playoffFinishLabel,
    rewriteHistoryTracker,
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
    runs: readonly RewriteRunSummary[];
    onOpenReport: (runId: string) => void;
  } = $props();

  const team = $derived(userTeamOf(scenario));
  const year = $derived(scenarioYearParts(scenario.seasonKey));
  const tracker = $derived(rewriteHistoryTracker(run, scenario));
  const realStarPlayer = $derived(findPlayer(scenario, scenario.realStar.playerId)?.player ?? null);
  const allMoments = $derived([...rewriteStoryMoments(run, scenario)].reverse());

  type MomentFilter = 'all' | 'streak' | 'breakout' | 'comeback' | 'record-chase' | 'playoff';
  let momentFilter = $state<MomentFilter>('all');

  const filteredMoments = $derived(
    momentFilter === 'all'
      ? allMoments
      : allMoments.filter((m) =>
          momentFilter === 'playoff'
            ? m.kind === 'playoff' || m.kind === 'championship'
            : m.kind === momentFilter,
        ),
  );

  const otherRuns = $derived(
    runs
      .filter((entry) => entry.scenarioId === scenario.id && entry.runId !== run.runId)
      .sort((left, right) => right.updatedAtIso.localeCompare(left.updatedAtIso)),
  );
  const completedAttempts = $derived(otherRuns.filter((entry) => entry.status === 'completed'));
  const activeOthersCount = $derived(otherRuns.filter((entry) => entry.status === 'active').length);

  function recordOf(entry: RewriteRunSummary): string {
    if (entry.regularWins === null || entry.regularLosses === null) return '—';
    return `${String(entry.regularWins)}–${String(entry.regularLosses)}`;
  }

  function momentLabel(kind: string): string {
    switch (kind) {
      case 'comeback':
        return 'COMEBACK';
      case 'injury-crisis':
        return 'NEXT MAN UP';
      case 'breakout':
        return 'BREAKOUT';
      case 'record-chase':
        return 'RECORD CHASE';
      case 'streak':
        return 'STREAK';
      case 'shootout':
        return 'SHOOTOUT';
      case 'playoff':
        return 'PLAYOFFS';
      default:
        return 'CHAMPIONSHIP';
    }
  }

  function filterCount(filter: MomentFilter): number {
    if (filter === 'all') return allMoments.length;
    if (filter === 'playoff') {
      return allMoments.filter((m) => m.kind === 'playoff' || m.kind === 'championship').length;
    }
    return allMoments.filter((m) => m.kind === filter).length;
  }
</script>

<div class="rw-hist">
  <!-- Dramatic Top Broadcast Banner: Your Run vs Real History -->
  <header class="rw-h-hero">
    <div class="rw-h-hero-left">
      <TeamLogo {team} seasonKey={scenario.seasonKey} size="lg" eager className="rw-logo" />
      <div>
        <p class="rw-kicker">FRANCHISE ARCHIVE &amp; TIMELINE · {scenario.seasonKey}</p>
        <h2 class="rw-h-title">{team.displayName}</h2>
        <p class="rw-h-sub">
          {scenario.directiveTitle} ·
          <span class="rw-gold">
            Benchmark: {scenario.realWins}–{scenario.realLosses} ({playoffFinishLabel(
              scenario.realPlayoffFinish,
            )})
          </span>
        </p>
      </div>
    </div>

    <div class="rw-h-kpis">
      <div class="rw-h-kpi">
        <span>YOU</span>
        <strong>{tracker.wins}–{tracker.losses}</strong>
      </div>
      <div class="rw-h-kpi">
        <span>PACE</span>
        <strong class="rw-lime">
          {tracker.gamesPlayed === 0 ? '—' : `${Math.round(tracker.winPace)}W`}
        </strong>
      </div>
      <div class="rw-h-kpi">
        <span>VS REAL</span>
        <strong data-sign={tracker.delta > 0.5 ? 'up' : tracker.delta < -0.5 ? 'down' : undefined}>
          {tracker.gamesPlayed === 0 ? '—' : formatSigned(tracker.delta)}
        </strong>
      </div>
      <div class="rw-h-kpi">
        <span>MOMENTS</span>
        <strong>{allMoments.length}</strong>
      </div>
    </div>
  </header>

  <div class="rw-h-layout">
    <!-- LEFT: Rich Broadcast Story Ledger -->
    <section class="rw-h-main" aria-labelledby="rw-history-story-title">
      <div class="rw-h-panel-head">
        <div>
          <p class="rw-kicker">SEASON STORY · {scenario.seasonKey}</p>
          <h3 id="rw-history-story-title" class="rw-h-card-title">The Season, In Facts</h3>
        </div>
        <span class="rw-h-count">{filteredMoments.length} ENTRIES</span>
      </div>

      <!-- Filter Chips -->
      {#if allMoments.length > 0}
        <div class="rw-h-filters" role="group" aria-label="Filter season moments">
          {#each [{ id: 'all', label: 'All' }, { id: 'streak', label: 'Streaks' }, { id: 'breakout', label: 'Breakouts' }, { id: 'comeback', label: 'Comebacks' }, { id: 'record-chase', label: 'Records' }, { id: 'playoff', label: 'Playoffs' }] as f (f.id)}
            {@const count = filterCount(f.id as MomentFilter)}
            {#if f.id === 'all' || count > 0}
              <button
                type="button"
                class="rw-h-filter"
                data-active={momentFilter === f.id ? 'true' : undefined}
                onclick={() => (momentFilter = f.id as MomentFilter)}
              >
                {f.label} <em>{count}</em>
              </button>
            {/if}
          {/each}
        </div>
      {/if}

      {#if filteredMoments.length === 0}
        <div class="rw-h-empty">
          <History size={24} aria-hidden="true" />
          <p>
            {allMoments.length === 0
              ? 'Moments collect as you play. Sim a game or stretch on the Calendar to start your franchise ledger.'
              : 'No moments match that filter yet.'}
          </p>
        </div>
      {:else}
        <ol class="rw-tl">
          {#each filteredMoments as moment, index (moment.gameId + moment.kind + moment.title + index)}
            <li class="rw-tl-item" data-kind={moment.kind}>
              <div class="rw-tl-rail" aria-hidden="true">
                <span class="rw-tl-node">
                  {#if moment.kind === 'streak'}
                    <Flame size={12} />
                  {:else if moment.kind === 'breakout'}
                    <Zap size={12} />
                  {:else if moment.kind === 'comeback'}
                    <TrendingUp size={12} />
                  {:else if moment.kind === 'championship' || moment.kind === 'playoff'}
                    <Crown size={12} />
                  {:else if moment.kind === 'injury-crisis'}
                    <ShieldAlert size={12} />
                  {:else}
                    <Trophy size={12} />
                  {/if}
                </span>
              </div>
              <article class="rw-tl-card">
                <div class="rw-tl-top">
                  <span class="rw-tl-badge" data-kind={moment.kind}>
                    {momentLabel(moment.kind)}
                  </span>
                  <span class="rw-tl-when">{moment.gameLabel}</span>
                </div>
                <h4 class="rw-tl-title">{moment.title}</h4>
                <p class="rw-tl-detail">{moment.detail}</p>
              </article>
            </li>
          {/each}
        </ol>
      {/if}
    </section>

    <!-- RIGHT: Dramatic Gold-Lit Benchmark Poster + Record Book -->
    <aside class="rw-h-side">
      <!-- Real History Poster Card (with transparent cutout star!) -->
      <section class="rw-wall" aria-labelledby="rw-archive-title">
        <div class="rw-wall-stage">
          <div class="rw-wall-bg" aria-hidden="true">
            <span class="rw-wall-year-ghost">{year.start}</span>
          </div>
          <div class="rw-wall-copy">
            <span class="rw-wall-kicker">REAL {scenario.seasonKey} BENCHMARK</span>
            <h3 id="rw-archive-title" class="rw-wall-title">History on the Wall</h3>
            <div class="rw-wall-star-name">
              <span>FRANCHISE STAR</span>
              <strong>{scenario.realStar.displayName}</strong>
            </div>
            <div class="rw-wall-pills">
              <span><strong>{scenario.realStar.ppg.toFixed(1)}</strong> <em>PTS</em></span>
              <span><strong>{scenario.realStar.rpg.toFixed(1)}</strong> <em>REB</em></span>
              <span><strong>{scenario.realStar.apg.toFixed(1)}</strong> <em>AST</em></span>
            </div>
          </div>
          {#if realStarPlayer !== null}
            <div class="rw-wall-cutout" aria-hidden="true">
              <PlayerFace
                player={realStarPlayer}
                size="fill"
                variant="cutout"
                eager
                legacyMask
                class="rw-face"
              />
            </div>
          {/if}
        </div>

        <div class="rw-wall-body">
          <dl class="rw-wall-facts">
            <div>
              <dt>REAL RECORD</dt>
              <dd class="rw-gold">{scenario.realWins}–{scenario.realLosses}</dd>
            </div>
            <div>
              <dt>PLAYOFF FINISH</dt>
              <dd class="rw-gold">{playoffFinishLabel(scenario.realPlayoffFinish)}</dd>
            </div>
            <div>
              <dt>PLAYOFF W–L</dt>
              <dd class="rw-gold">{scenario.realPlayoffWins}–{scenario.realPlayoffLosses}</dd>
            </div>
            <div>
              <dt>FIRST ROUND</dt>
              <dd>Best of {scenario.firstRoundBestOf}</dd>
            </div>
          </dl>

          <p class="rw-wall-summary">
            {scenario.benchmarkSummary}. Beat the win total or playoff finish to rewrite history.
            {#if scenario.realChampion}
              A more dominant championship run also counts.
            {/if}
          </p>

          <div class="rw-wall-directive">
            <RotateCcw size={15} aria-hidden="true" />
            <div>
              <span class="rw-wall-dir-kicker">DIRECTIVE</span>
              <p>
                <strong>{scenario.directiveTitle}.</strong>
                {scenario.directiveDescription}
              </p>
            </div>
          </div>
        </div>
      </section>

      <!-- Completed Attempts Record Book -->
      <section class="rw-h-book" aria-labelledby="rw-attempts-title">
        <div class="rw-h-panel-head">
          <div>
            <p class="rw-kicker">SCENARIO RECORD BOOK</p>
            <h3 id="rw-attempts-title" class="rw-h-card-title">Completed Runs</h3>
          </div>
          <span class="rw-h-count">{completedAttempts.length} SAVED</span>
        </div>

        {#if completedAttempts.length === 0}
          <div class="rw-book-empty">
            <Trophy size={20} aria-hidden="true" />
            <p>
              No completed runs for <strong>{team.displayName} {scenario.seasonKey}</strong> yet. Finish
              this season to stamp your card and unlock its full report here.
            </p>
          </div>
        {:else}
          <ul class="rw-attempts">
            {#each completedAttempts as entry (entry.runId)}
              {@const entryGrade = entry.grade ?? 'fell-short'}
              <li class="rw-attempt" data-tone={gradeTone(entryGrade)}>
                <div class="rw-attempt-top">
                  <strong class="rw-attempt-rec">{recordOf(entry)}</strong>
                  <span class="rw-attempt-stamp" data-tone={gradeTone(entryGrade)}>
                    {entryGrade === 'rewrote'
                      ? 'REWROTE'
                      : entryGrade === 'matched'
                        ? 'MATCHED'
                        : 'FELL SHORT'}
                  </span>
                </div>
                <p class="rw-attempt-meta">
                  {entry.playoffFinish === null
                    ? 'Season complete'
                    : playoffFinishLabel(entry.playoffFinish)}
                  {#if entry.champion === true}
                    · <Crown size={11} aria-hidden="true" /> Champion
                  {/if}
                  {#if entry.revisionist === true}
                    · <Sparkles size={11} aria-hidden="true" /> Revisionist
                  {/if}
                </p>
                <p class="rw-attempt-date">
                  {systemName(entry.systemId)} · {new Date(entry.updatedAtIso).toLocaleDateString()}
                </p>
                <Button tone="secondary" size="sm" onclick={() => onOpenReport(entry.runId)}>
                  <Archive size={13} aria-hidden="true" /> Open Report
                </Button>
              </li>
            {/each}
          </ul>
        {/if}

        {#if activeOthersCount > 0}
          <p class="rw-book-note">
            <Clock3 size={13} aria-hidden="true" />
            {activeOthersCount} other active {activeOthersCount === 1 ? 'run' : 'runs'} for this scenario
            saved on the shelf.
          </p>
        {/if}
      </section>
    </aside>
  </div>
</div>

<style>
  .rw-kicker {
    margin: 0;
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .rw-gold {
    color: var(--rw-real) !important;
  }

  .rw-lime {
    color: var(--rw-lime) !important;
  }

  .rw-hist {
    display: grid;
    gap: 0.85rem;
    color: var(--rw-ink);
  }

  /* HERO BANNER */
  .rw-h-hero {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.85rem 1.25rem;
    padding: 0.85rem 1rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.28rem;
    background:
      radial-gradient(
        60% 120% at 8% 0%,
        color-mix(in oklab, var(--rw-accent) 24%, transparent) 0%,
        transparent 65%
      ),
      #14151c;
  }

  .rw-h-hero-left {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    min-width: 0;
  }

  .rw-h-title {
    margin: 0.1rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.5rem, 3vw, 2.2rem);
    font-weight: 800;
    line-height: 0.96;
    text-transform: uppercase;
  }

  .rw-h-sub {
    margin: 0.22rem 0 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
  }

  .rw-h-kpis {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .rw-h-kpi {
    display: grid;
    justify-items: center;
    min-width: 4.3rem;
    padding: 0.42rem 0.65rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.22rem;
    background: #0e0f14;
    line-height: 1;
  }

  .rw-h-kpi span {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-h-kpi strong {
    margin-top: 0.16rem;
    font-family: var(--font-display);
    font-size: 1.3rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .rw-h-kpi strong[data-sign='up'] {
    color: #4ade80;
  }
  .rw-h-kpi strong[data-sign='down'] {
    color: #f87171;
  }

  /* LAYOUT */
  .rw-h-layout {
    display: grid;
    gap: 0.85rem;
  }

  @media (min-width: 1024px) {
    .rw-h-layout {
      grid-template-columns: minmax(0, 1.35fr) minmax(20rem, 0.92fr);
      align-items: start;
    }
  }

  .rw-h-main,
  .rw-h-book {
    min-width: 0;
    padding: 0.95rem 1rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.28rem;
    background: var(--rw-bg-elev);
  }

  .rw-h-side {
    display: grid;
    gap: 0.85rem;
    min-width: 0;
  }

  .rw-h-panel-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 0.7rem;
  }

  .rw-h-card-title {
    margin: 0.12rem 0 0;
    font-family: var(--font-display);
    font-size: 1.38rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-h-count {
    padding: 0.16rem 0.42rem;
    border-radius: 0.14rem;
    background: #232632;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    white-space: nowrap;
  }

  /* Filter Chips */
  .rw-h-filters {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    margin-bottom: 0.85rem;
  }

  .rw-h-filter {
    display: inline-flex;
    align-items: center;
    gap: 0.32rem;
    padding: 0.28rem 0.58rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.2rem;
    background: #101116;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    cursor: pointer;
    transition:
      background-color 120ms ease,
      color 120ms ease,
      border-color 120ms ease;
  }

  .rw-h-filter em {
    font-style: normal;
    opacity: 0.7;
  }

  .rw-h-filter:hover:not([data-active='true']) {
    color: #f8f9fb;
    border-color: var(--rw-line-strong);
  }

  .rw-h-filter[data-active='true'] {
    border-color: #ffffff;
    background: #ffffff;
    color: #0b0d10;
  }

  /* Empty */
  .rw-h-empty,
  .rw-book-empty {
    display: grid;
    justify-items: center;
    gap: 0.5rem;
    padding: 1.5rem 1rem;
    border: 1px dashed var(--rw-line-strong);
    border-radius: 0.24rem;
    background: #101116;
    color: var(--rw-muted);
    text-align: center;
  }

  .rw-h-empty p,
  .rw-book-empty p {
    max-width: 24rem;
    margin: 0;
    font-size: 0.78rem;
    line-height: 1.5;
  }

  /* RICH TIMELINE */
  .rw-tl {
    display: grid;
    gap: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-tl-item {
    display: grid;
    grid-template-columns: 1.85rem minmax(0, 1fr);
    gap: 0.65rem;
    padding-bottom: 0.7rem;
  }

  .rw-tl-item:last-child {
    padding-bottom: 0;
  }

  .rw-tl-rail {
    position: relative;
    display: flex;
    justify-content: center;
  }

  .rw-tl-rail::before {
    content: '';
    position: absolute;
    top: 1.5rem;
    bottom: -0.7rem;
    width: 1.5px;
    background: rgb(255 255 255 / 0.12);
  }

  .rw-tl-item:last-child .rw-tl-rail::before {
    display: none;
  }

  .rw-tl-node {
    position: relative;
    z-index: 1;
    display: grid;
    place-items: center;
    width: 1.65rem;
    height: 1.65rem;
    margin-top: 0.18rem;
    border-radius: 999px;
    border: 1.5px solid #3f4659;
    background: #111218;
    color: #c8cdd8;
  }

  .rw-tl-item[data-kind='streak'] .rw-tl-node {
    border-color: #22c55e;
    color: #4ade80;
    background: rgb(34 197 94 / 0.14);
  }
  .rw-tl-item[data-kind='breakout'] .rw-tl-node {
    border-color: #d4f536;
    color: #d4f536;
    background: rgb(212 245 54 / 0.14);
  }
  .rw-tl-item[data-kind='comeback'] .rw-tl-node {
    border-color: #38bdf8;
    color: #38bdf8;
    background: rgb(56 189 248 / 0.14);
  }
  .rw-tl-item[data-kind='record-chase'] .rw-tl-node,
  .rw-tl-item[data-kind='championship'] .rw-tl-node {
    border-color: #f5b82e;
    color: #f5b82e;
    background: rgb(245 184 46 / 0.14);
  }
  .rw-tl-item[data-kind='injury-crisis'] .rw-tl-node {
    border-color: #ef4444;
    color: #f87171;
    background: rgb(239 68 68 / 0.14);
  }

  .rw-tl-card {
    display: grid;
    gap: 0.24rem;
    padding: 0.62rem 0.78rem;
    border: 1px solid var(--rw-line-soft);
    border-left: 3px solid #3f4659;
    border-radius: 0.22rem;
    background: #111218;
  }

  .rw-tl-item[data-kind='streak'] .rw-tl-card {
    border-left-color: #22c55e;
  }
  .rw-tl-item[data-kind='breakout'] .rw-tl-card {
    border-left-color: #d4f536;
  }
  .rw-tl-item[data-kind='comeback'] .rw-tl-card {
    border-left-color: #38bdf8;
  }
  .rw-tl-item[data-kind='record-chase'] .rw-tl-card,
  .rw-tl-item[data-kind='championship'] .rw-tl-card {
    border-left-color: #f5b82e;
  }
  .rw-tl-item[data-kind='injury-crisis'] .rw-tl-card {
    border-left-color: #ef4444;
  }

  .rw-tl-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem 0.6rem;
  }

  .rw-tl-badge {
    padding: 0.1rem 0.34rem;
    border-radius: 0.14rem;
    background: #232632;
    color: #dcdfe6;
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-tl-badge[data-kind='streak'] {
    background: rgb(34 197 94 / 0.18);
    color: #4ade80;
  }
  .rw-tl-badge[data-kind='breakout'] {
    background: rgb(212 245 54 / 0.2);
    color: #d4f536;
  }
  .rw-tl-badge[data-kind='comeback'] {
    background: rgb(56 189 248 / 0.18);
    color: #7dd3fc;
  }
  .rw-tl-badge[data-kind='record-chase'],
  .rw-tl-badge[data-kind='championship'] {
    background: rgb(245 184 46 / 0.18);
    color: #fde047;
  }

  .rw-tl-when {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 700;
  }

  .rw-tl-title {
    margin: 0.08rem 0 0;
    color: #ffffff;
    font-family: var(--font-display);
    font-size: 1.16rem;
    font-weight: 800;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .rw-tl-detail {
    margin: 0;
    color: var(--rw-muted);
    font-size: 0.76rem;
    line-height: 1.45;
  }

  /* GOLD-LIT HISTORY ON THE WALL POSTER CARD */
  .rw-wall {
    overflow: hidden;
    border: 1px solid rgb(245 184 46 / 0.45);
    border-radius: 0.3rem;
    background: #14151c;
    box-shadow: 0 14px 32px -18px rgb(0 0 0 / 0.85);
  }

  .rw-wall-stage {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 7.5rem;
    align-items: end;
    gap: 0.4rem;
    padding: 0.9rem 0.7rem 0.75rem 0.95rem;
    min-height: 9.8rem;
    overflow: hidden;
    border-bottom: 2px solid #f5b82e;
    background:
      radial-gradient(85% 130% at 88% 100%, rgb(245 184 46 / 0.42) 0%, transparent 66%),
      linear-gradient(125deg, #1b1812 0%, #0f1015 100%);
  }

  .rw-wall-bg {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
  }

  .rw-wall-year-ghost {
    position: absolute;
    left: 0.35rem;
    bottom: -0.22em;
    color: rgb(245 184 46 / 0.08);
    font-family: var(--font-display);
    font-size: 6.2rem;
    font-weight: 800;
    line-height: 0.8;
    user-select: none;
  }

  .rw-wall-copy {
    position: relative;
    z-index: 2;
    display: grid;
    gap: 0.32rem;
    align-self: stretch;
    align-content: start;
  }

  .rw-wall-kicker {
    color: var(--rw-real);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 800;
    letter-spacing: 0.1em;
  }

  .rw-wall-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.55rem;
    font-weight: 800;
    line-height: 0.95;
    text-transform: uppercase;
  }

  .rw-wall-star-name {
    display: grid;
    margin-top: 0.25rem;
  }

  .rw-wall-star-name span {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-wall-star-name strong {
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 800;
    color: #fde047;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .rw-wall-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.28rem;
    margin-top: 0.1rem;
  }

  .rw-wall-pills span {
    display: inline-flex;
    align-items: baseline;
    gap: 0.18rem;
    padding: 0.2rem 0.4rem;
    border: 1px solid rgb(245 184 46 / 0.3);
    border-radius: 0.16rem;
    background: rgb(9 10 14 / 0.72);
    line-height: 1;
  }

  .rw-wall-pills strong {
    color: #ffffff;
    font-family: var(--font-display);
    font-size: 0.98rem;
    font-weight: 800;
  }

  .rw-wall-pills em {
    color: var(--rw-real);
    font-family: var(--font-mono);
    font-size: 0.46rem;
    font-style: normal;
    font-weight: 800;
  }

  .rw-wall-cutout {
    position: relative;
    z-index: 1;
    height: 8.6rem;
    margin-bottom: -0.75rem;
    display: flex;
    align-items: flex-end;
    justify-content: center;
  }

  .rw-wall-body {
    display: grid;
    gap: 0.75rem;
    padding: 0.85rem 0.95rem;
  }

  .rw-wall-facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem;
    margin: 0;
  }

  .rw-wall-facts div {
    padding: 0.45rem 0.55rem;
    border: 1px solid var(--rw-line-soft);
    border-radius: 0.18rem;
    background: #101116;
  }

  .rw-wall-facts dt {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-wall-facts dd {
    margin: 0.12rem 0 0;
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1.05;
  }

  .rw-wall-summary {
    margin: 0;
    color: var(--rw-muted);
    font-size: 0.75rem;
    line-height: 1.5;
  }

  .rw-wall-directive {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    padding: 0.62rem 0.72rem;
    border-left: 3px solid var(--rw-lime);
    border-radius: 0.18rem;
    background: rgb(212 245 54 / 0.08);
    color: #e4e7ee;
  }

  .rw-wall-directive :global(svg) {
    flex: none;
    margin-top: 0.15rem;
    color: var(--rw-lime);
  }

  .rw-wall-dir-kicker {
    display: block;
    color: var(--rw-lime);
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-wall-directive p {
    margin: 0.12rem 0 0;
    font-size: 0.74rem;
    line-height: 1.45;
  }

  /* RECORD BOOK ATTEMPTS */
  .rw-attempts {
    display: grid;
    gap: 0.55rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-attempt {
    display: grid;
    gap: 0.28rem;
    padding: 0.7rem 0.78rem;
    border: 1px solid var(--rw-line);
    border-left: 3px solid #6e7584;
    border-radius: 0.22rem;
    background: #101116;
  }

  .rw-attempt[data-tone='positive'] {
    border-left-color: #d4f536;
  }
  .rw-attempt[data-tone='accent'] {
    border-left-color: #f5b82e;
  }

  .rw-attempt-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .rw-attempt-rec {
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 800;
    line-height: 1;
  }

  .rw-attempt-stamp {
    padding: 0.14rem 0.38rem;
    border-radius: 0.14rem;
    background: #232632;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-attempt-stamp[data-tone='positive'] {
    background: #d4f536;
    color: #0b0d10;
  }
  .rw-attempt-stamp[data-tone='accent'] {
    background: #f5b82e;
    color: #0b0d10;
  }

  .rw-attempt-meta {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
    margin: 0;
    color: #dcdfe6;
    font-size: 0.74rem;
    font-weight: 600;
  }

  .rw-attempt-date {
    margin: 0 0 0.25rem;
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.56rem;
  }

  .rw-book-note {
    display: flex;
    align-items: center;
    gap: 0.38rem;
    margin: 0.65rem 0 0;
    color: var(--rw-muted);
    font-size: 0.7rem;
  }
</style>
