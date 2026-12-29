<script lang="ts">
  import type { RewriteCatalog, RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import {
    Archive,
    ArrowRight,
    ChevronLeft,
    ChevronRight,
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
  let selectedId = $state<string | null>(null);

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

  const featuredScenario = $derived(
    (selectedId !== null ? catalog.scenarios.find((s) => s.id === selectedId) : null) ??
      activeScenario ??
      catalog.scenarios[1] ??
      catalog.scenarios[0]!,
  );
  const featuredIndex = $derived(
    Math.max(
      0,
      catalog.scenarios.findIndex((s) => s.id === featuredScenario.id),
    ),
  );
  const featuredTeam = $derived(teamOf(featuredScenario, featuredScenario.teamId));
  const featuredYear = $derived(scenarioYearParts(featuredScenario.seasonKey));
  const featuredStamp = $derived(scenarioStampSummary(runs, featuredScenario));
  const featuredStar = $derived(
    findPlayer(featuredScenario, featuredScenario.realStar.playerId)?.player ?? null,
  );
  const featuredActiveRun = $derived(
    runs.find((run) => run.scenarioId === featuredScenario.id && run.status === 'active') ?? null,
  );

  function selectEra(scenarioId: string): void {
    selectedId = scenarioId;
  }

  function stepEra(delta: -1 | 1): void {
    const count = catalog.scenarios.length;
    if (count === 0) return;
    const next = (featuredIndex + delta + count) % count;
    const target = catalog.scenarios[next];
    if (target) selectedId = target.id;
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      stepEra(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      stepEra(-1);
    }
  }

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
    if (status === 'matched') return 'MATCHED';
    if (status === 'rewrote') return 'REWROTE';
    if (status === 'fell-short') return 'FELL SHORT';
    if (status === 'in-progress') return 'IN PROGRESS';
    return 'OPEN ERA';
  }

  function activeProgress(run: RewriteRunState): string {
    if (run.status === 'completed') return 'SEASON COMPLETE';
    if (run.completedRegularSlots >= 82) return 'POSTSEASON';
    return `GAME ${String(run.completedRegularSlots + 1)} OF 82`;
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

  function eraLabel(scenario: RewriteScenario): string {
    const last = scenario.teamName.split(' ').at(-1) ?? scenario.teamName;
    return `${scenarioYearParts(scenario.seasonKey).start} ${last}`;
  }
</script>

<div class="rw-shelf" style={themeVars(featuredScenario)}>
  <!-- Top Broadcast Wordmark Bar (MyNBA ERAS vibe) -->
  <header class="rw-eras-topbar">
    <div class="rw-eras-brand">
      <span class="rw-eras-emblem">
        <em>REWRITE</em>
        <b>ERAS</b>
      </span>
      <p class="rw-eras-tagline">
        Take over a real NBA franchise in an iconic season. Fixed roster. Real league. Different
        ending.
      </p>
    </div>
    <div class="rw-eras-key" aria-label="Color key">
      <span class="rw-key-pill" data-tone="real"><i></i>REAL HISTORY</span>
      <span class="rw-key-pill" data-tone="sim"><i></i>YOUR SIM</span>
    </div>
  </header>

  <!-- Active Season Quick-Resume Banner -->
  {#if activeRun !== null && activeScenario !== null}
    {@const team = teamOf(activeScenario, activeScenario.teamId)}
    <section
      class="rw-continue"
      style={themeVars(activeScenario)}
      aria-label="Active Rewrite season"
    >
      <div class="rw-continue-accent" aria-hidden="true"></div>
      <RewriteTeamLogo {team} seasonKey={activeScenario.seasonKey} size="md" eager />
      <div class="rw-continue-copy">
        <p class="rw-continue-kicker">
          {activeRun.status === 'completed' ? 'REPORT READY' : 'ACTIVE FRANCHISE'} · {activeScenario.seasonKey}
        </p>
        <h2 class="rw-continue-title">{team.displayName}</h2>
        <p class="rw-continue-meta">
          {activeScenario.coachName} · {systemName(activeRun.coaching.systemId)} · {activeProgress(
            activeRun,
          )}
          {#if activeRun.completedRegularSlots > 0 && activeRun.status === 'active'}
            · <strong>{recordOf(activeRun, activeScenario)}</strong>
          {/if}
        </p>
      </div>
      <Button tone="primary" size="sm" loading={busy} onclick={() => onresume(activeRun.runId)}>
        {activeRun.status === 'completed' ? 'Open Report' : 'Continue'}
        <ArrowRight size={15} aria-hidden="true" />
      </Button>
    </section>
  {/if}

  <!-- Featured Era Cinematic Stage (Screenshot 2 centerpiece) -->
  <section
    class="rw-stage"
    style={themeVars(featuredScenario)}
    aria-label={`Featured era: ${featuredScenario.seasonKey} ${featuredTeam.displayName}`}
  >
    <div class="rw-stage-bg" aria-hidden="true">
      <span class="rw-stage-mesh"></span>
      <span class="rw-stage-glow"></span>
      <span class="rw-stage-year-ghost">{featuredYear.start}</span>
    </div>

    <div class="rw-stage-inner">
      <div class="rw-stage-copy">
        <div class="rw-stage-badges">
          <span class="rw-stage-stamp" data-stamp={featuredStamp.state}>
            {stampLabel(featuredStamp.state)}
          </span>
          {#if featuredStamp.revisionist}
            <span class="rw-stage-rev"><Sparkles size={11} aria-hidden="true" /> REVISIONIST</span>
          {/if}
          <span class="rw-stage-conf">
            {featuredScenario.conference === 'east' ? 'EASTERN' : 'WESTERN'} · {featuredScenario.seasonKey}
          </span>
        </div>

        <h1 class="rw-stage-title">{featuredTeam.displayName}</h1>
        <p class="rw-stage-directive">{featuredScenario.directiveTitle}</p>
        <p class="rw-stage-desc">
          {featuredScenario.directiveDescription} Led by
          <strong>{featuredScenario.characterName}</strong>
          — {featuredScenario.characterNote}
        </p>

        <div class="rw-stage-stats">
          <div class="rw-stage-stat">
            <span>REAL BENCHMARK</span>
            <strong class="rw-gold">
              {featuredScenario.realWins}–{featuredScenario.realLosses}
            </strong>
            <em>{playoffFinishLabel(featuredScenario.realPlayoffFinish)}</em>
          </div>
          <div class="rw-stage-stat">
            <span>HEAD COACH</span>
            <strong>{featuredScenario.coachName}</strong>
            <em>{systemName(featuredScenario.nativeSystem)}</em>
          </div>
          <div class="rw-stage-stat">
            <span>FRANCHISE STAR</span>
            <strong>{featuredScenario.realStar.displayName}</strong>
            <em>
              {featuredScenario.realStar.ppg.toFixed(1)} / {featuredScenario.realStar.rpg.toFixed(
                1,
              )}
              / {featuredScenario.realStar.apg.toFixed(1)}
            </em>
          </div>
        </div>

        <div class="rw-stage-actions">
          {#if featuredActiveRun !== null}
            <Button tone="primary" loading={busy} onclick={() => onresume(featuredActiveRun.runId)}>
              Resume {featuredTeam.displayName.split(' ').at(-1)}
              <ArrowRight size={17} aria-hidden="true" />
            </Button>
            <Button tone="secondary" disabled={busy} onclick={() => requestStart(featuredScenario)}>
              <RotateCcw size={15} aria-hidden="true" /> New Run
            </Button>
          {:else if featuredStamp.best !== null && featuredStamp.state !== 'in-progress'}
            <Button tone="primary" loading={busy} onclick={() => requestStart(featuredScenario)}>
              Replay Era
              <RotateCcw size={16} aria-hidden="true" />
            </Button>
            <Button tone="secondary" onclick={() => onresume(featuredStamp.best!.runId)}>
              <Trophy size={15} aria-hidden="true" /> Best Report
            </Button>
          {:else}
            <Button
              tone="primary"
              loading={busy && pendingScenario?.id === featuredScenario.id}
              disabled={busy}
              onclick={() => requestStart(featuredScenario)}
            >
              Continue · Play Era
              <ArrowRight size={17} aria-hidden="true" />
            </Button>
          {/if}
        </div>
      </div>

      <div class="rw-stage-visual" aria-hidden="true">
        <div class="rw-stage-logo-bg">
          <RewriteTeamLogo
            team={featuredTeam}
            seasonKey={featuredScenario.seasonKey}
            size="hero"
            eager
          />
        </div>
        {#if featuredStar !== null}
          <div class="rw-stage-cutout">
            <RewritePlayerFace player={featuredStar} size="fill" variant="cutout" eager />
          </div>
        {/if}
        <div class="rw-stage-star-plate">
          <strong>{featuredScenario.realStar.displayName}</strong>
          <span>{featuredScenario.realStar.ppg.toFixed(1)} PPG · {featuredScenario.seasonKey}</span>
        </div>
      </div>
    </div>

    <div class="rw-stage-arrows" aria-hidden="true">
      <button type="button" class="rw-stage-arrow" tabindex="-1" onclick={() => stepEra(-1)}>
        <ChevronLeft size={20} />
      </button>
      <button type="button" class="rw-stage-arrow" tabindex="-1" onclick={() => stepEra(1)}>
        <ChevronRight size={20} />
      </button>
    </div>
  </section>

  <!-- Horizontal Era Selector Strip (Screenshot 2 bottom thumbnails) -->
  <section aria-labelledby="rw-strip-heading" class="rw-strip-section">
    <div class="rw-strip-head">
      <h2 id="rw-strip-heading" class="rw-strip-title">
        Select Era · {catalog.scenarios.length} Open
      </h2>
      <span class="rw-strip-hint">Tap or use ← / → arrows</span>
    </div>

    <div
      class="rw-era-strip"
      role="listbox"
      aria-label="Choose a Rewrite era"
      tabindex="0"
      onkeydown={handleKeydown}
    >
      {#each catalog.scenarios as scenario, index (scenario.id)}
        {@const team = teamOf(scenario, scenario.teamId)}
        {@const stamp = scenarioStampSummary(runs, scenario)}
        {@const star = findPlayer(scenario, scenario.realStar.playerId)?.player ?? null}
        {@const selected = scenario.id === featuredScenario.id}
        <button
          type="button"
          role="option"
          aria-selected={selected}
          class="rw-era-card"
          data-selected={selected ? 'true' : undefined}
          data-stamp={stamp.state}
          style={themeVars(scenario)}
          onclick={() => selectEra(scenario.id)}
        >
          <div class="rw-era-card-media" aria-hidden="true">
            {#if star !== null}
              <RewritePlayerFace player={star} size="fill" variant="cutout" eager={index < 3} />
            {/if}
            <span class="rw-era-card-logo">
              <RewriteTeamLogo {team} seasonKey={scenario.seasonKey} size="sm" />
            </span>
            {#if stamp.state !== 'unplayed'}
              <span class="rw-era-card-dot" data-stamp={stamp.state}></span>
            {/if}
          </div>
          <div class="rw-era-card-caption">
            <span class="rw-era-card-year">{scenario.seasonKey}</span>
            <strong>{eraLabel(scenario)}</strong>
          </div>
        </button>
      {/each}
    </div>
  </section>

  <!-- Compact Compare Matrix (All 6 Eras at a Glance) -->
  <section class="rw-matrix-section" aria-labelledby="rw-matrix-heading">
    <div class="rw-strip-head">
      <h2 id="rw-matrix-heading" class="rw-strip-title">All Scenarios at a Glance</h2>
      <span class="rw-strip-hint">Every era unlocked from day one</span>
    </div>
    <div class="rw-matrix-grid">
      {#each catalog.scenarios as scenario (scenario.id)}
        {@const team = teamOf(scenario, scenario.teamId)}
        {@const stamp = scenarioStampSummary(runs, scenario)}
        {@const selected = scenario.id === featuredScenario.id}
        <article
          class="rw-matrix-card"
          data-selected={selected ? 'true' : undefined}
          style={themeVars(scenario)}
        >
          <div class="rw-matrix-top">
            <RewriteTeamLogo {team} seasonKey={scenario.seasonKey} size="md" />
            <div class="rw-matrix-copy">
              <span class="rw-matrix-year">{scenario.seasonKey}</span>
              <h3>{team.displayName}</h3>
            </div>
            <span class="rw-matrix-stamp" data-stamp={stamp.state}>
              {stampLabel(stamp.state)}
            </span>
          </div>
          <p class="rw-matrix-directive">{scenario.directiveTitle}</p>
          <div class="rw-matrix-facts">
            <span
              ><Archive size={12} aria-hidden="true" /> Real
              <b class="rw-gold">{scenario.realWins}–{scenario.realLosses}</b></span
            >
            <span>{playoffFinishLabel(scenario.realPlayoffFinish)}</span>
            {#if stamp.attemptCount > 0}
              <span><Clock3 size={12} aria-hidden="true" /> {stamp.attemptCount}x</span>
            {/if}
          </div>
          <div class="rw-matrix-actions">
            <button
              type="button"
              class="rw-matrix-btn"
              onclick={() => {
                selectEra(scenario.id);
                requestStart(scenario);
              }}
              disabled={busy}
            >
              {stamp.best && stamp.state !== 'in-progress' ? 'Replay' : 'Play Era'}
              <ArrowRight size={13} aria-hidden="true" />
            </button>
            {#if stamp.best && stamp.state !== 'in-progress'}
              <button
                type="button"
                class="rw-matrix-btn rw-matrix-btn-ghost"
                onclick={() => onresume(stamp.best!.runId)}
              >
                <Trophy size={13} aria-hidden="true" /> Report
              </button>
            {/if}
          </div>
        </article>
      {/each}
    </div>
  </section>

  <!-- Saved Completed Record Book -->
  {#if completedRuns.length > 0}
    <section class="rw-history-section" aria-labelledby="rw-shelf-history-title">
      <div class="rw-strip-head">
        <h2 id="rw-shelf-history-title" class="rw-strip-title">Your Rewritten Record Book</h2>
        <span class="rw-strip-hint">Tap any run to open full report</span>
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
                <strong>{team.displayName}</strong>
                <span>
                  {recordOf(run, scenario)} · {stamp.grade?.grade === 'rewrote'
                    ? 'REWROTE'
                    : stamp.grade?.grade === 'matched'
                      ? 'MATCHED'
                      : 'FELL SHORT'}
                  {#if stamp.grade?.revisionist}
                    · REV{/if}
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
    No drafts, signings, trades, or scripted injuries. Real rosters, real schedules, health driven by
    minutes, back-to-backs, and rest.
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
    display: grid;
    gap: 1.25rem;
    padding-bottom: 1rem;
    color: var(--rw-ink);
  }

  .rw-gold {
    color: var(--rw-real);
  }

  /* Top Brand Bar */
  .rw-eras-topbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem 1.25rem;
  }

  .rw-eras-brand {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.65rem 1.1rem;
  }

  .rw-eras-emblem {
    display: inline-flex;
    flex-direction: column;
    align-items: flex-start;
    line-height: 0.85;
  }

  .rw-eras-emblem em {
    color: #ef4444;
    font-family: var(--font-display);
    font-size: 1.55rem;
    font-style: italic;
    font-weight: 800;
    letter-spacing: 0.02em;
  }

  .rw-eras-emblem b {
    margin-top: 0.08rem;
    padding: 0.12rem 0.45rem;
    background: #1968b8;
    color: #ffffff;
    font-family: var(--font-display);
    font-size: 0.92rem;
    font-weight: 800;
    letter-spacing: 0.14em;
    transform: skewX(-10deg);
  }

  .rw-eras-tagline {
    max-width: 34rem;
    margin: 0;
    color: var(--rw-muted);
    font-size: 0.84rem;
    font-weight: 500;
    line-height: 1.45;
  }

  .rw-eras-key {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 0.9rem;
  }

  .rw-key-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-key-pill i {
    width: 0.75rem;
    height: 0.2rem;
    border-radius: 1px;
    background: currentColor;
  }

  .rw-key-pill[data-tone='real'] {
    color: var(--rw-real);
  }
  .rw-key-pill[data-tone='sim'] {
    color: var(--rw-sim);
  }

  /* Resume Banner */
  .rw-continue {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem 1rem;
    padding: 0.75rem 0.95rem 0.75rem 1.2rem;
    border: 1px solid color-mix(in oklab, var(--rw-accent) 55%, rgb(255 255 255 / 0.14));
    border-radius: 0.3rem;
    background: linear-gradient(
      95deg,
      color-mix(in oklab, var(--rw-accent) 26%, #14161e) 0%,
      #16171d 55%
    );
    overflow: hidden;
  }

  .rw-continue-accent {
    position: absolute;
    inset: 0 auto 0 0;
    width: 4px;
    background: var(--rw-lime);
  }

  .rw-continue-copy {
    flex: 1 1 13rem;
    min-width: 0;
  }

  .rw-continue-kicker {
    margin: 0;
    color: var(--rw-lime);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    letter-spacing: 0.1em;
  }

  .rw-continue-title {
    margin: 0.1rem 0 0;
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-continue-meta {
    margin: 0.22rem 0 0;
    color: var(--rw-muted);
    font-size: 0.74rem;
  }

  .rw-continue-meta strong {
    color: var(--rw-ink);
  }

  /* Cinematic Featured Era Stage */
  .rw-stage {
    position: relative;
    overflow: hidden;
    border: 1px solid rgb(255 255 255 / 0.14);
    border-radius: 0.35rem;
    background: #10121c;
    box-shadow: 0 24px 60px -24px rgb(0 0 0 / 0.9);
  }

  .rw-stage-bg {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
  }

  .rw-stage-mesh {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(
        70% 110% at 78% 42%,
        color-mix(in oklab, var(--rw-accent) 62%, transparent) 0%,
        color-mix(in oklab, var(--rw-accent-2) 28%, transparent) 48%,
        transparent 80%
      ),
      linear-gradient(
        115deg,
        #0b0e1e 0%,
        #101630 42%,
        color-mix(in oklab, var(--rw-accent) 28%, #0e1018) 100%
      );
  }

  .rw-stage-glow {
    position: absolute;
    inset: -30% -10% auto auto;
    width: 65%;
    height: 160%;
    background: repeating-linear-gradient(
      -28deg,
      rgb(255 255 255 / 0.03) 0 18px,
      transparent 18px 46px
    );
    mask-image: radial-gradient(circle at 70% 50%, black 15%, transparent 72%);
    -webkit-mask-image: radial-gradient(circle at 70% 50%, black 15%, transparent 72%);
  }

  .rw-stage-year-ghost {
    position: absolute;
    right: 2%;
    bottom: -0.22em;
    color: rgb(255 255 255 / 0.045);
    font-family: var(--font-display);
    font-size: clamp(8rem, 22vw, 17rem);
    font-weight: 800;
    line-height: 0.78;
    letter-spacing: -0.04em;
    user-select: none;
  }

  .rw-stage-inner {
    position: relative;
    z-index: 1;
    display: grid;
    gap: 1.25rem;
    padding: clamp(1.15rem, 3vw, 2.35rem);
  }

  @media (min-width: 860px) {
    .rw-stage-inner {
      grid-template-columns: minmax(0, 1.15fr) minmax(18rem, 0.95fr);
      align-items: center;
      min-height: 23.5rem;
      padding-bottom: 1.8rem;
    }
  }

  .rw-stage-copy {
    display: grid;
    gap: 0.85rem;
    align-content: center;
    min-width: 0;
  }

  .rw-stage-badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
  }

  .rw-stage-stamp {
    padding: 0.2rem 0.5rem;
    border-radius: 0.16rem;
    background: rgb(255 255 255 / 0.14);
    color: #f8f9fb;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 800;
    letter-spacing: 0.1em;
  }

  .rw-stage-stamp[data-stamp='rewrote'] {
    background: var(--rw-lime);
    color: #0b0d10;
  }

  .rw-stage-stamp[data-stamp='matched'] {
    background: var(--rw-real);
    color: #0b0d10;
  }

  .rw-stage-stamp[data-stamp='in-progress'] {
    background: #1968b8;
    color: #ffffff;
  }

  .rw-stage-rev {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
    padding: 0.2rem 0.48rem;
    border-radius: 0.16rem;
    background: #d4f536;
    color: #0b0d10;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-stage-conf {
    color: rgb(255 255 255 / 0.72);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.08em;
  }

  .rw-stage-title {
    margin: 0;
    color: #e8f532;
    font-family: var(--font-display);
    font-size: clamp(2.6rem, 6.2vw, 4.4rem);
    font-weight: 800;
    letter-spacing: -0.015em;
    line-height: 0.88;
    text-transform: uppercase;
    text-shadow: 0 4px 24px rgb(0 0 0 / 0.45);
  }

  .rw-stage-directive {
    margin: -0.25rem 0 0;
    color: #ffffff;
    font-family: var(--font-display);
    font-size: clamp(1.25rem, 2.6vw, 1.7rem);
    font-weight: 800;
    letter-spacing: 0.03em;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .rw-stage-desc {
    max-width: 34rem;
    margin: 0;
    color: rgb(248 249 251 / 0.84);
    font-size: 0.9rem;
    line-height: 1.55;
  }

  .rw-stage-desc strong {
    color: #ffffff;
  }

  .rw-stage-stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.55rem;
    max-width: 34rem;
  }

  @media (max-width: 520px) {
    .rw-stage-stats {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .rw-stage-stat {
    display: grid;
    gap: 0.12rem;
    padding: 0.52rem 0.65rem;
    border: 1px solid rgb(255 255 255 / 0.14);
    border-radius: 0.22rem;
    background: rgb(11 13 18 / 0.56);
    backdrop-filter: blur(6px);
  }

  .rw-stage-stat span {
    color: rgb(255 255 255 / 0.58);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 700;
    letter-spacing: 0.08em;
  }

  .rw-stage-stat strong {
    font-family: var(--font-display);
    font-size: 1.1rem;
    font-weight: 800;
    line-height: 1.05;
    text-transform: uppercase;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .rw-stage-stat em {
    color: rgb(255 255 255 / 0.72);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-style: normal;
  }

  .rw-stage-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.55rem;
    margin-top: 0.2rem;
  }

  /* Visual hero right side — transparent cutout + floating logo */
  .rw-stage-visual {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    min-height: 15.5rem;
  }

  @media (min-width: 860px) {
    .rw-stage-visual {
      min-height: 21rem;
      margin-bottom: -1.8rem;
    }
  }

  .rw-stage-logo-bg {
    position: absolute;
    top: 0.25rem;
    right: 0.5rem;
    opacity: 0.92;
    transform: scale(1.15);
    filter: drop-shadow(0 10px 28px rgb(0 0 0 / 0.65));
  }

  .rw-stage-cutout {
    position: relative;
    z-index: 1;
    width: min(19rem, 78%);
    height: clamp(14.5rem, 30vw, 21.5rem);
    display: flex;
    align-items: flex-end;
    justify-content: center;
  }

  .rw-stage-star-plate {
    position: absolute;
    z-index: 2;
    left: 50%;
    bottom: 0.65rem;
    display: grid;
    justify-items: center;
    padding: 0.35rem 0.8rem;
    border: 1px solid rgb(255 255 255 / 0.2);
    border-radius: 0.2rem;
    background: rgb(11 13 18 / 0.86);
    transform: translateX(-50%);
    white-space: nowrap;
    backdrop-filter: blur(6px);
  }

  .rw-stage-star-plate strong {
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-stage-star-plate span {
    margin-top: 0.12rem;
    color: var(--rw-lime);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
  }

  .rw-stage-arrows {
    display: none;
  }

  @media (min-width: 860px) {
    .rw-stage-arrows {
      position: absolute;
      inset: 50% 0.65rem auto 0.65rem;
      z-index: 3;
      display: flex;
      justify-content: space-between;
      transform: translateY(-50%);
      pointer-events: none;
    }
  }

  .rw-stage-arrow {
    display: grid;
    place-items: center;
    width: 2.3rem;
    height: 2.3rem;
    border: 1px solid rgb(255 255 255 / 0.24);
    border-radius: 999px;
    background: rgb(11 13 18 / 0.65);
    color: #ffffff;
    cursor: pointer;
    pointer-events: auto;
    transition: background-color 140ms ease;
  }

  .rw-stage-arrow:hover {
    background: #ffffff;
    color: #0b0d10;
  }

  /* Horizontal Era Selector Strip */
  .rw-strip-section,
  .rw-matrix-section,
  .rw-history-section {
    display: grid;
    gap: 0.65rem;
  }

  .rw-strip-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.4rem 1rem;
  }

  .rw-strip-title {
    margin: 0;
    color: var(--rw-ink);
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .rw-strip-hint {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .rw-era-strip {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(9.5rem, 1fr);
    gap: 0.6rem;
    overflow-x: auto;
    padding: 0.25rem 0.15rem 0.45rem;
    scroll-snap-type: x proximity;
    outline: none;
  }

  .rw-era-strip:focus-visible {
    outline: 2px solid var(--rw-lime);
    outline-offset: 2px;
    border-radius: 0.25rem;
  }

  .rw-era-card {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding: 0;
    border: 2px solid rgb(255 255 255 / 0.12);
    border-radius: 0.22rem;
    background: #14151c;
    color: #9ca3b0;
    text-align: left;
    cursor: pointer;
    scroll-snap-align: start;
    filter: grayscale(0.92) brightness(0.72);
    transition:
      filter 180ms ease,
      border-color 180ms ease,
      transform 180ms ease;
  }

  .rw-era-card:hover {
    filter: grayscale(0.25) brightness(0.95);
    border-color: rgb(255 255 255 / 0.45);
  }

  .rw-era-card[data-selected='true'] {
    border: 3px solid #ffffff;
    color: #ffffff;
    filter: none;
    transform: translateY(-3px);
    box-shadow: 0 12px 24px -10px rgb(0 0 0 / 0.85);
  }

  .rw-era-card-media {
    position: relative;
    height: 6.2rem;
    overflow: hidden;
    background: radial-gradient(
      85% 95% at 50% 100%,
      color-mix(in oklab, var(--rw-accent) 62%, #181a24) 0%,
      #10121a 88%
    );
  }

  .rw-era-card-logo {
    position: absolute;
    top: 0.35rem;
    left: 0.35rem;
    z-index: 2;
  }

  .rw-era-card-dot {
    position: absolute;
    top: 0.45rem;
    right: 0.45rem;
    z-index: 2;
    width: 0.55rem;
    height: 0.55rem;
    border-radius: 999px;
    border: 1px solid #0b0d10;
    background: var(--rw-dim);
  }

  .rw-era-card-dot[data-stamp='rewrote'] {
    background: var(--rw-lime);
  }
  .rw-era-card-dot[data-stamp='matched'] {
    background: var(--rw-real);
  }
  .rw-era-card-dot[data-stamp='in-progress'] {
    background: #38bdf8;
  }

  .rw-era-card-caption {
    display: grid;
    gap: 0.08rem;
    padding: 0.42rem 0.5rem;
    background: #0d0e13;
  }

  .rw-era-card-year {
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 700;
    color: var(--rw-muted);
  }

  .rw-era-card-caption strong {
    font-family: var(--font-display);
    font-size: 0.94rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.02em;
    text-transform: uppercase;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Matrix Cards */
  .rw-matrix-grid {
    display: grid;
    gap: 0.65rem;
  }

  @media (min-width: 680px) {
    .rw-matrix-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (min-width: 1060px) {
    .rw-matrix-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  .rw-matrix-card {
    display: grid;
    gap: 0.55rem;
    padding: 0.85rem;
    border: 1px solid var(--rw-line);
    border-top: 3px solid var(--rw-accent);
    border-radius: 0.25rem;
    background: var(--rw-bg-elev);
  }

  .rw-matrix-card[data-selected='true'] {
    border-color: rgb(255 255 255 / 0.35);
    border-top-color: var(--rw-lime);
    background: #1c1e27;
  }

  .rw-matrix-top {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }

  .rw-matrix-copy {
    flex: 1;
    min-width: 0;
  }

  .rw-matrix-year {
    display: block;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 700;
  }

  .rw-matrix-copy h3 {
    margin: 0.06rem 0 0;
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .rw-matrix-stamp {
    padding: 0.16rem 0.36rem;
    border-radius: 0.15rem;
    background: rgb(255 255 255 / 0.08);
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    white-space: nowrap;
  }

  .rw-matrix-stamp[data-stamp='rewrote'] {
    background: var(--rw-lime);
    color: #0b0d10;
  }
  .rw-matrix-stamp[data-stamp='matched'] {
    background: var(--rw-real);
    color: #0b0d10;
  }
  .rw-matrix-stamp[data-stamp='in-progress'] {
    background: #1968b8;
    color: #ffffff;
  }

  .rw-matrix-directive {
    margin: 0;
    color: #d6dae3;
    font-size: 0.78rem;
    font-weight: 600;
    line-height: 1.35;
  }

  .rw-matrix-facts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.7rem;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 700;
  }

  .rw-matrix-facts span {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
  }

  .rw-matrix-actions {
    display: flex;
    gap: 0.45rem;
    margin-top: 0.15rem;
  }

  .rw-matrix-btn {
    display: inline-flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    gap: 0.3rem;
    min-height: 2.15rem;
    padding: 0.35rem 0.65rem;
    border: 1px solid rgb(255 255 255 / 0.18);
    border-radius: 0.2rem;
    background: #242733;
    color: #ffffff;
    font-family: var(--font-display);
    font-size: 0.84rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    cursor: pointer;
    transition:
      background-color 140ms ease,
      color 140ms ease;
  }

  .rw-matrix-btn:hover:not(:disabled) {
    background: var(--rw-lime);
    border-color: var(--rw-lime);
    color: #0b0d10;
  }

  .rw-matrix-btn-ghost {
    flex: 0 0 auto;
    background: transparent;
  }

  /* Saved History Strip */
  .rw-history-strip {
    display: grid;
    gap: 0.55rem;
  }

  @media (min-width: 700px) {
    .rw-history-strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .rw-history-chip {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    padding: 0.65rem 0.8rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.25rem;
    background: var(--rw-bg-elev);
    color: var(--rw-ink);
    text-align: left;
    cursor: pointer;
    transition:
      border-color 140ms ease,
      background-color 140ms ease;
  }

  .rw-history-chip:hover {
    border-color: var(--rw-lime);
    background: var(--rw-bg-hover);
  }

  .rw-history-chip-year {
    color: var(--rw-real);
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 800;
    line-height: 1;
  }

  .rw-history-chip-copy {
    display: grid;
    flex: 1;
    min-width: 0;
  }

  .rw-history-chip-copy strong {
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 800;
    text-transform: uppercase;
  }

  .rw-history-chip-copy span {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 700;
  }

  .rw-shelf-footnote {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    margin: 0;
    padding-top: 0.8rem;
    border-top: 1px solid var(--rw-line-soft);
    color: var(--rw-dim);
    font-size: 0.74rem;
    line-height: 1.45;
  }
</style>
