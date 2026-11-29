<script lang="ts">
  import { Play, RefreshCw, RotateCcw } from '@lucide/svelte';
  import SimulationProgress from '#lib/components/screens/SimulationProgress.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import {
    hoopLegacyFinalLabel,
    hoopLegacyWinner,
    type HoopLegacyCareerSummaryView,
    type HoopLegacyFixtureView,
    type HoopLegacyFoundationViewProps,
    type HoopLegacyTeamView,
    type HoopLegacyUniverseView,
    type HoopLegacyViewAction,
  } from './hoop-legacy-view.js';

  let {
    state: screen,
    manifest,
    onSimulate,
    onReloadUniverse,
    onRetry,
    onAbandonRun,
  }: HoopLegacyFoundationViewProps = $props();

  let confirmAbandon = $state(false);
  let failedPortraitSrc = $state<string | null>(null);

  const career = $derived(
    screen.phase === 'ready' || screen.phase === 'simulating' || screen.phase === 'saved'
      ? (screen.universe.career ?? null)
      : null,
  );

  const universe = $derived(
    screen.phase === 'ready' || screen.phase === 'simulating' || screen.phase === 'saved'
      ? screen.universe
      : null,
  );
  const fixture = $derived(
    screen.phase === 'ready' || screen.phase === 'simulating' || screen.phase === 'saved'
      ? screen.fixture
      : null,
  );
  const score = $derived(screen.phase === 'saved' ? screen.score : null);
  const progress = $derived(screen.phase === 'simulating' ? screen.progress : null);
  const winner = $derived(score === null ? null : hoopLegacyWinner(score));
  const finalLabel = $derived(score === null ? null : hoopLegacyFinalLabel(score));
  const resultCopy = $derived.by(() => {
    if (score === null || fixture === null) return null;
    const outcome = hoopLegacyWinner(score);
    if (outcome === 'tie') {
      return `${fixture.home.label} and ${fixture.away.label} finish level, ${String(score.home)}–${String(score.away)}.`;
    }
    const winningTeam = outcome === 'home' ? fixture.home : fixture.away;
    const winningScore = outcome === 'home' ? score.home : score.away;
    const losingScore = outcome === 'home' ? score.away : score.home;
    return `${winningTeam.label} win, ${String(winningScore)}–${String(losingScore)}.`;
  });
  const saveNote = $derived(
    screen.phase === 'saved'
      ? 'This result and the league state are saved on this device.'
      : 'The result saves on this device when the game finishes.',
  );

  const copy = $derived.by(() => {
    switch (screen.phase) {
      case 'loading':
        return {
          title: 'Opening your universe',
          description: 'Checking this device for the saved league and its next fixture.',
        };
      case 'ready':
        return {
          title: 'Your career is live',
          description:
            'The league calendar is scheduled. Simulate the next league game to set the first result and keep the career moving.',
        };
      case 'simulating':
        return {
          title: 'Game in progress',
          description: 'The result saves to this device when the simulation finishes.',
        };
      case 'saved':
        return {
          title: 'Result saved',
          description:
            'The score is part of this universe. Reload at any time to pick up the same league.',
        };
      case 'error':
        return {
          title: 'Universe unavailable',
          description: 'The last read did not finish. Retry or reopen the saved universe.',
        };
    }
  });

  function run(action: HoopLegacyViewAction): void {
    void action();
  }
</script>

{#snippet careerPanel(view: HoopLegacyCareerSummaryView)}
  <Panel as="section" padding="lg" class="hl-career" aria-label="Career home">
    <div class="hl-career-visual">
      <span class="hl-career-court" aria-hidden="true"></span>
      {#if view.portrait.src && view.portrait.src !== failedPortraitSrc}
        <img
          class="hl-career-photo"
          src={view.portrait.src}
          alt={view.portrait.alt ?? `Portrait of ${view.displayName}`}
          loading="eager"
          fetchpriority="high"
          decoding="async"
          onerror={() => (failedPortraitSrc = view.portrait.src ?? null)}
        />
      {:else}
        <span class="hl-career-initials" aria-hidden="true">{view.portrait.initials || 'HL'}</span>
      {/if}
      <span class="hl-career-overall">
        <strong>{view.overall}</strong>
        <span>OVR</span>
      </span>
    </div>

    <div class="hl-career-copy">
      <span class="hl-kicker">Your career · {view.seasonLabel}</span>
      <h2>{view.displayName}</h2>
      <p class="hl-career-meta">
        {view.positionLabel} · Age {view.age} · {view.archetypeLabel}
      </p>

      <div class="hl-career-team">
        {#if manifest && !view.team.neutral && view.team.teamExternalId}
          <TeamLogo
            {manifest}
            franchiseId={view.team.id}
            teamExternalId={view.team.teamExternalId}
            logoCandidates={[...(view.team.logoCandidates ?? [])]}
            className="hl-career-logo"
            eager
          />
        {:else if view.team.neutral}
          <span class="hl-career-neutral" aria-hidden="true">{view.team.abbreviation}</span>
        {/if}
        <span class="hl-career-team-copy">
          <strong>{view.team.label}</strong>
          <span>{view.placementLabel}</span>
        </span>
      </div>

      <dl class="hl-career-facts">
        <div>
          <dt>Role</dt>
          <dd>{view.roleLabel}</dd>
        </div>
        <div>
          <dt>Minutes</dt>
          <dd>{view.minutesLabel}</dd>
        </div>
        <div>
          <dt>Season</dt>
          <dd>{view.seasonLabel}</dd>
        </div>
      </dl>
    </div>
  </Panel>
{/snippet}

{#snippet fixtureSide(team: HoopLegacyTeamView, side: 'away' | 'home', value: number | null)}
  <div class="hl-side" data-winner={winner === side}>
    <span class="hl-role">{side === 'home' ? 'Home' : 'Away'}</span>
    {#if value !== null}
      <span class="hl-score">{value}</span>
    {/if}
    <span class="hl-abbr" aria-hidden="true">{team.abbreviation}</span>
    <span class="hl-name">{team.label}</span>
  </div>
{/snippet}

{#snippet fixtureActions()}
  <div class="hl-actions">
    {#if screen.phase === 'ready'}
      <Button tone="primary" onclick={() => run(onSimulate)}>
        <Play size={16} aria-hidden="true" />
        Simulate game
      </Button>
      <Button tone="secondary" onclick={() => run(onReloadUniverse)}>
        <RefreshCw size={15} aria-hidden="true" />
        Reload saved universe
      </Button>
    {:else if screen.phase === 'simulating'}
      <Button tone="primary" loading>
        <Play size={16} aria-hidden="true" />
        Simulating game…
      </Button>
    {:else if screen.phase === 'saved'}
      {#if screen.nextFixture !== null}
        <Button tone="primary" onclick={() => run(onSimulate)}>
          <Play size={16} aria-hidden="true" />
          Simulate next game
        </Button>
        <Button tone="secondary" onclick={() => run(onReloadUniverse)}>
          <RefreshCw size={15} aria-hidden="true" />
          Reload saved universe
        </Button>
      {:else}
        <Button tone="primary" onclick={() => run(onReloadUniverse)}>
          <RefreshCw size={15} aria-hidden="true" />
          Reload saved universe
        </Button>
      {/if}
    {/if}
  </div>
  {#if screen.phase === 'saved' && screen.nextFixture !== null}
    <p class="hl-next">
      Up next: {screen.nextFixture.away.label} at {screen.nextFixture.home.label} · {screen
        .nextFixture.label}
    </p>
  {/if}
{/snippet}

{#snippet fixturePanel(view: HoopLegacyFixtureView)}
  <Panel
    as="section"
    padding="lg"
    class="hl-fixture"
    data-phase={screen.phase}
    aria-label={score === null ? 'Scheduled fixture' : 'Saved result'}
  >
    <div class="hl-fixture-head">
      <p class="hl-kicker">{score === null ? 'Next league fixture' : 'Latest league result'}</p>
      <p class="hl-fixture-label">{view.label}</p>
    </div>

    <div class="hl-matchup" data-saved={score !== null}>
      {@render fixtureSide(view.away, 'away', score?.away ?? null)}
      <div class="hl-versus" aria-hidden="true">
        <span>{score === null ? 'at' : (finalLabel ?? 'Final')}</span>
      </div>
      {@render fixtureSide(view.home, 'home', score?.home ?? null)}
    </div>

    {#if score !== null && resultCopy !== null}
      <p class="hl-result" role="status">{resultCopy}</p>
    {:else if screen.phase === 'simulating'}
      <div class="hl-simulating">
        <p class="hl-status" role="status">
          Simulating {view.away.label} at {view.home.label}…
        </p>
        <SimulationProgress label="Game simulation progress" {progress} />
      </div>
    {:else}
      <p class="hl-fixture-note">The next tip-off is set; the result appears here when it ends.</p>
    {/if}

    {@render fixtureActions()}
    {#if screen.phase === 'ready' || screen.phase === 'saved'}
      <p class="hl-save-note">{saveNote}</p>
    {/if}
  </Panel>
{/snippet}

{#snippet universePanel(view: HoopLegacyUniverseView)}
  <Panel
    as="section"
    padding="md"
    class="hl-universe"
    aria-label="Universe identity"
    data-universe-id={view.id}
  >
    <p class="hl-kicker">Universe</p>
    <h2 class="hl-universe-name">{view.name}</h2>
    <dl class="hl-facts">
      <div>
        <dt>Era</dt>
        <dd>{view.leagueLabel}</dd>
      </div>
      <div>
        <dt>League</dt>
        <dd>{view.teamCount} teams</dd>
      </div>
      <div>
        <dt>Roster</dt>
        <dd>{view.seasonLabel}</dd>
      </div>
      <div>
        <dt>Save</dt>
        <dd>{view.savedAtLabel ?? 'Local to this device'}</dd>
      </div>
    </dl>
  </Panel>
{/snippet}

<div class="hl-world">
  <PageShell as="section" width="lg" padding="lg" aria-label="Hoop Legacy foundation">
    <PageHeader eyebrow="Hoop Legacy" title={copy.title} description={copy.description}>
      {#snippet actions()}
        {#if universe !== null}
          <Badge
            tone={screen.phase === 'saved'
              ? 'positive'
              : screen.phase === 'simulating'
                ? 'accent'
                : 'primary'}
          >
            {screen.phase === 'saved'
              ? 'Saved locally'
              : screen.phase === 'simulating'
                ? 'Simulating'
                : 'Local universe'}
          </Badge>
        {/if}
      {/snippet}
    </PageHeader>

    <div class="hl-stack">
      {#if screen.phase === 'loading'}
        <Panel as="section" padding="lg" class="hl-loading" aria-label="Opening universe">
          <LoadingState
            variant="skeleton"
            title="Opening your universe"
            message={screen.message ?? 'Loading the 30-team league and its saved schedule.'}
            lines={4}
          />
        </Panel>
      {:else if screen.phase === 'error' && confirmAbandon && onAbandonRun}
        <Alert tone="warning" title="Abandon this run?">
          This permanently deletes your saved Hoop Legacy universe and all its progress from this
          device.
          {#snippet actions()}
            <Button tone="secondary" onclick={() => (confirmAbandon = false)}>Keep run</Button>
            <Button
              tone="danger"
              onclick={() => {
                confirmAbandon = false;
                run(onAbandonRun);
              }}>Abandon run</Button
            >
          {/snippet}
        </Alert>
      {:else if screen.phase === 'error'}
        <EmptyState kind="error" title="Universe unavailable" message={screen.message}>
          {#snippet actions()}
            {#if screen.recoverable}
              <Button tone="primary" onclick={() => run(onRetry)}>
                <RotateCcw size={15} aria-hidden="true" />
                Try again
              </Button>
            {/if}
            <Button tone="secondary" onclick={() => run(onReloadUniverse)}>
              <RefreshCw size={15} aria-hidden="true" />
              Reload saved universe
            </Button>
            {#if onAbandonRun}
              <Button tone="danger" onclick={() => (confirmAbandon = true)}>Abandon run</Button>
            {/if}
          {/snippet}
        </EmptyState>
      {:else if universe !== null && fixture !== null}
        {#if career !== null}
          {@render careerPanel(career)}
        {/if}
        <div class="hl-board">
          {@render fixturePanel(fixture)}
          {@render universePanel(universe)}
        </div>
      {/if}
    </div>
  </PageShell>
</div>

<style>
  .hl-world {
    --hl-navy: #09121c;
    --hl-panel: #12202e;
    --hl-panel-raised: #182a3b;
    --hl-paper: #f5f7fa;
    --hl-muted: #b4c1cf;
    --hl-blue: #1b5fce;
    --hl-focus: #8bc5ff;
    --hl-gold: #e4bc68;
    --hl-line: #26384a;
    --hl-line-strong: #35506a;

    --color-background: var(--hl-navy);
    --color-foreground: var(--hl-paper);
    --color-card: var(--hl-panel);
    --color-surface-1: var(--hl-panel);
    --color-surface-2: var(--hl-panel-raised);
    --color-surface-3: #213447;
    --color-border: var(--hl-line);
    --color-line-soft: #223446;
    --color-line-strong: var(--hl-line-strong);
    --color-muted-foreground: var(--hl-muted);
    --color-primary: var(--hl-blue);
    --color-primary-foreground: #ffffff;
    --color-accent: var(--hl-gold);
    --color-ring: var(--hl-focus);
    --color-positive: #7ed3a3;
    --color-negative: #ff9a8a;

    --ui-focus: var(--hl-focus);
    --ui-panel-bg: var(--hl-panel);
    --ui-panel-line: var(--hl-line);
    --ui-panel-radius: 1rem;
    --ui-control-bg: var(--hl-panel-raised);
    --ui-control-fg: var(--hl-paper);
    --ui-control-border: var(--hl-line-strong);
    --ui-control-font: var(--font-sans);
    --ui-control-size: 0.875rem;
    --ui-control-weight: 700;
    --ui-control-tracking: 0;
    --ui-control-transform: none;
    --ui-control-radius: 0.7rem;
    --ui-control-hover-filter: none;
    --ui-control-hover-transform: translateY(-1px);
    --ui-primary-bg: var(--hl-blue);
    --ui-primary-fg: #ffffff;
    --ui-primary-border: var(--hl-blue);
    --ui-secondary-bg: var(--hl-panel-raised);
    --ui-secondary-fg: var(--hl-paper);
    --ui-secondary-border: var(--hl-line-strong);
    --ui-ghost-fg: var(--hl-muted);
    --ui-badge-bg: var(--hl-panel-raised);
    --ui-badge-border: var(--hl-line-strong);
    --ui-badge-fg: var(--hl-muted);

    min-height: calc(100svh - 4rem);
    color: var(--hl-paper);
    background:
      radial-gradient(
        ellipse 80% 55% at 50% -10%,
        color-mix(in srgb, var(--hl-blue) 18%, transparent),
        transparent 70%
      ),
      var(--hl-navy);
  }

  .hl-world :global(.ui-page-eyebrow) {
    color: var(--hl-focus);
  }

  .hl-stack {
    display: grid;
    gap: 1rem;
    margin-top: 1.75rem;
  }

  .hl-board {
    display: grid;
    grid-template-columns: minmax(0, 1.65fr) minmax(15rem, 0.85fr);
    align-items: start;
    gap: 1rem;
  }

  :global(.hl-career) {
    display: grid;
    grid-template-columns: minmax(11rem, 15rem) minmax(0, 1fr);
    gap: 0;
    overflow: hidden;
    border-color: #2b4560;
    background:
      linear-gradient(120deg, color-mix(in srgb, var(--hl-blue) 12%, transparent), transparent 55%),
      var(--hl-panel);
  }

  .hl-career-visual {
    position: relative;
    display: grid;
    min-height: 13rem;
    place-items: end center;
    overflow: hidden;
    border-right: 1px solid var(--hl-line);
    background:
      radial-gradient(
        ellipse 80% 60% at 50% 8%,
        color-mix(in srgb, var(--hl-blue) 30%, transparent),
        transparent 70%
      ),
      linear-gradient(180deg, var(--hl-surface-3), var(--hl-panel));
  }

  .hl-career-court {
    position: absolute;
    right: -3rem;
    bottom: -3.5rem;
    width: 14rem;
    height: 14rem;
    border: 1px solid color-mix(in srgb, var(--hl-focus) 16%, transparent);
    border-radius: 999px;
    pointer-events: none;
  }

  .hl-career-photo {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 13rem;
    object-fit: cover;
    object-position: top center;
  }

  .hl-career-initials {
    position: relative;
    z-index: 1;
    padding-bottom: 1.1rem;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 4.6rem;
    font-weight: 900;
    letter-spacing: -0.04em;
    line-height: 0.85;
  }

  .hl-career-overall {
    position: absolute;
    right: 0.6rem;
    bottom: 0.6rem;
    z-index: 2;
    display: grid;
    justify-items: center;
    padding: 0.3rem 0.5rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 60%, var(--hl-line));
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--hl-navy) 82%, transparent);
  }

  .hl-career-overall strong {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 900;
    line-height: 0.9;
  }

  .hl-career-overall span {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.48rem;
    letter-spacing: 0.1em;
  }

  .hl-career-copy {
    display: grid;
    align-content: start;
    gap: 0.3rem;
    padding: 1rem 1.15rem;
  }

  .hl-career-copy h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(1.8rem, 4vw, 2.5rem);
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 0.95;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-career-meta {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.8rem;
    line-height: 1.45;
  }

  .hl-career-team {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    margin-top: 0.35rem;
  }

  :global(.hl-career-logo) {
    width: 2.25rem;
    height: 2.25rem;
  }

  .hl-career-neutral {
    display: grid;
    width: 2.25rem;
    height: 2.25rem;
    place-items: center;
    border: 1px dashed color-mix(in srgb, var(--hl-muted) 65%, transparent);
    border-radius: 0.3rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
  }

  .hl-career-team-copy {
    display: grid;
    min-width: 0;
    gap: 0.05rem;
  }

  .hl-career-team-copy strong {
    font-size: 0.9rem;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }

  .hl-career-team-copy span {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hl-career-facts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.4rem;
    margin: 0.5rem 0 0;
    padding-top: 0.65rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-career-facts > div {
    display: grid;
    gap: 0.1rem;
  }

  .hl-career-facts dt {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-career-facts dd {
    margin: 0;
    color: var(--hl-paper);
    font-size: 0.78rem;
    font-weight: 600;
  }

  .hl-kicker {
    color: var(--hl-focus);
    font-family: var(--font-sans);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  :global(.hl-fixture) {
    position: relative;
    overflow: hidden;
    border-color: #2b4560;
    background:
      linear-gradient(135deg, color-mix(in srgb, var(--hl-blue) 12%, transparent), transparent 46%),
      var(--hl-panel);
  }

  :global(.hl-fixture)::before {
    position: absolute;
    right: -6rem;
    bottom: -7rem;
    width: 18rem;
    height: 18rem;
    border: 1px solid color-mix(in srgb, var(--hl-focus) 14%, transparent);
    border-radius: 999px;
    pointer-events: none;
    content: '';
  }

  :global(.hl-fixture[data-phase='saved']) {
    border-top: 3px solid var(--hl-gold);
  }

  .hl-fixture-head {
    position: relative;
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hl-fixture-label {
    color: var(--hl-muted);
    font-size: 0.8rem;
    font-weight: 600;
  }

  .hl-matchup {
    position: relative;
    z-index: 1;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: stretch;
    gap: 0.75rem;
    margin-top: 1.25rem;
  }

  .hl-side {
    display: flex;
    min-width: 0;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.2rem;
    padding: 1.1rem 0.75rem;
    border: 1px solid #2b4560;
    border-radius: 0.8rem;
    background: color-mix(in srgb, var(--hl-blue) 5%, transparent);
    text-align: center;
  }

  .hl-side[data-winner='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 55%, transparent);
    background: color-mix(in srgb, var(--hl-gold) 8%, transparent);
  }

  .hl-role {
    color: var(--hl-muted);
    font-family: var(--font-sans);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .hl-abbr {
    color: var(--hl-focus);
    font-family: var(--font-display);
    font-size: clamp(2.4rem, 6vw, 3.2rem);
    font-weight: 900;
    letter-spacing: 0.01em;
    line-height: 1;
    text-transform: uppercase;
  }

  .hl-matchup[data-saved='true'] .hl-abbr {
    color: var(--hl-muted);
    font-size: 1.4rem;
  }

  .hl-name {
    color: var(--hl-paper);
    font-size: 0.8rem;
    font-weight: 600;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  .hl-score {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: clamp(3.4rem, 9vw, 5rem);
    font-variant-numeric: tabular-nums;
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 0.9;
  }

  .hl-side[data-winner='true'] .hl-score {
    color: var(--hl-gold);
  }

  .hl-versus {
    display: grid;
    min-width: 2.5rem;
    place-items: center;
    color: var(--hl-muted);
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-result {
    position: relative;
    z-index: 1;
    margin-top: 1.1rem;
    padding-top: 1rem;
    border-top: 1px solid var(--hl-line);
    color: var(--hl-paper);
    font-size: 0.9rem;
    font-weight: 600;
    line-height: 1.5;
    text-align: center;
  }

  .hl-simulating {
    position: relative;
    z-index: 1;
    display: grid;
    gap: 0.6rem;
    margin-top: 1.1rem;
  }

  .hl-status {
    color: var(--hl-muted);
    font-size: 0.8rem;
    font-weight: 600;
    line-height: 1.5;
  }

  .hl-fixture-note {
    position: relative;
    z-index: 1;
    margin-top: 1.1rem;
    color: var(--hl-muted);
    font-size: 0.8rem;
    line-height: 1.5;
  }

  .hl-actions {
    position: relative;
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    gap: 0.625rem;
    margin-top: 1.25rem;
  }

  .hl-next {
    position: relative;
    z-index: 1;
    margin-top: 0.9rem;
    padding-top: 0.8rem;
    border-top: 1px solid var(--hl-line);
    color: var(--hl-paper);
    font-size: 0.78rem;
    line-height: 1.45;
  }

  .hl-save-note {
    position: relative;
    z-index: 1;
    margin-top: 0.75rem;
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.5;
  }

  :global(.hl-universe) {
    background: color-mix(in srgb, var(--hl-panel) 88%, var(--hl-navy));
  }

  .hl-universe-name {
    margin-top: 0.35rem;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.65rem;
    font-weight: 800;
    letter-spacing: -0.01em;
    line-height: 1.05;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-facts {
    display: grid;
    gap: 0.55rem;
    margin-top: 1rem;
  }

  .hl-facts > div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 1rem;
    padding-top: 0.55rem;
    border-top: 1px solid #223446;
  }

  .hl-facts > div:first-child {
    padding-top: 0;
    border-top: 0;
  }

  .hl-facts dt {
    color: var(--hl-muted);
    font-family: var(--font-sans);
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .hl-facts dd {
    margin: 0;
    color: var(--hl-paper);
    font-size: 0.8rem;
    font-weight: 600;
    text-align: right;
  }

  @media (max-width: 900px) {
    .hl-board {
      grid-template-columns: 1fr;
    }

    :global(.hl-career) {
      grid-template-columns: minmax(8rem, 11rem) minmax(0, 1fr);
    }

    .hl-career-visual {
      min-height: 11rem;
    }

    .hl-career-photo {
      height: 11rem;
    }
  }

  @media (max-width: 560px) {
    :global(.hl-career) {
      grid-template-columns: 1fr;
    }

    .hl-career-visual {
      min-height: 12rem;
      border-right: 0;
      border-bottom: 1px solid var(--hl-line);
    }

    .hl-career-photo {
      height: 12rem;
    }

    .hl-matchup {
      grid-template-columns: 1fr;
    }

    .hl-side {
      padding: 0.9rem 0.65rem;
    }

    .hl-versus {
      min-height: 1.5rem;
    }

    .hl-score {
      font-size: clamp(3rem, 16vw, 4.5rem);
    }

    .hl-actions > :global(.ui-btn) {
      flex: 1 1 100%;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hl-world :global(.ui-btn) {
      transition: none;
    }

    .hl-world :global(.ui-btn:hover:not(:disabled):not([aria-disabled='true'])) {
      transform: none;
    }
  }
</style>
