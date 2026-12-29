<script lang="ts">
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import {
    ArrowLeft,
    Award,
    CheckCircle2,
    CircleSlash,
    History,
    RotateCcw,
    Sparkles,
    Trophy,
    XCircle,
  } from '@lucide/svelte';
  import BroadcastStatTile from '#lib/components/screens/BroadcastStatTile.svelte';
  import ChampionshipClothBanner from '#lib/components/screens/ChampionshipClothBanner.svelte';
  import ComparisonTable from '#lib/components/screens/ComparisonTable.svelte';
  import StoryMomentsList from '#lib/components/screens/StoryMomentsList.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import RewriteAwardsCeremony from './RewriteAwardsCeremony.svelte';
  import RewriteBracket from './RewriteBracket.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import {
    REWRITE_FIDELITY_COPY,
    playoffFinishLabel,
    rewriteFidelity,
    rewriteRealVsSim,
    rewriteStoryMoments,
    systemName,
    themeVars,
    userTeamOf,
  } from './rewrite-presentation.js';

  let {
    scenario,
    run,
    backLabel = 'Back to scenario shelf',
    onBack,
    onReplay = undefined,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
    backLabel?: string;
    onBack: () => void;
    onReplay?: () => void;
  } = $props();

  const team = $derived(userTeamOf(scenario));
  const fidelity = $derived(rewriteFidelity(run, scenario));
  const comparison = $derived(rewriteRealVsSim(run, scenario));
  const moments = $derived([...rewriteStoryMoments(run, scenario)].reverse());
  const gradeCopy = $derived(REWRITE_FIDELITY_COPY[fidelity.grade]);
  const isRevisionist = $derived(fidelity.revisionist);
  const stampState = $derived(
    fidelity.grade === 'rewrote'
      ? 'rewrote'
      : fidelity.grade === 'matched'
        ? 'matched'
        : 'fell-short',
  );
  const bannerYear = $derived(scenario.seasonKey);
</script>

<div class="rw-report-page" style={themeVars(scenario)}>
  <header class="rw-report-hero">
    <div class="rw-report-hero-main">
      <p class="bcast-kicker">Rewrite season report · {scenario.seasonKey}</p>
      <div class="rw-report-team-row">
        <TeamLogo {team} seasonKey={scenario.seasonKey} size="hero" eager className="rw-logo" />
        <div>
          <h1 class="rw-report-title">{team.displayName}</h1>
          <p class="rw-report-subtitle">
            {scenario.coachName} · {systemName(run.coaching.systemId)}
            {#if run.coaching.systemId !== scenario.nativeSystem}
              <span class="rw-report-system-tag">non-native system</span>
            {/if}
          </p>
        </div>
      </div>
      <p class="rw-report-verdict">{fidelity.explanation}</p>
    </div>
    <div class="rw-report-hero-grade">
      <div class="rw-grade-seal" data-grade={fidelity.grade}>
        <span class="rw-grade-seal-kicker">Fidelity grade</span>
        <strong>{gradeCopy.label}</strong>
        <span class="rw-grade-seal-blurb">{gradeCopy.blurb}</span>
      </div>
      <div class="rw-report-hero-actions">
        <Button tone="secondary" onclick={onBack}>
          <ArrowLeft size={15} aria-hidden="true" />
          {backLabel}
        </Button>
        {#if onReplay}
          <Button tone="primary" onclick={onReplay}>
            <RotateCcw size={15} aria-hidden="true" /> Replay scenario
          </Button>
        {/if}
      </div>
    </div>
  </header>

  <section class="rw-banner-section" aria-label="Championship banner">
    <ChampionshipClothBanner
      raised={fidelity.banner}
      year={bannerYear}
      teamName={team.displayName}
      recordLine={`${fidelity.wins}–${fidelity.losses} · ${fidelity.playoffWins}–${fidelity.playoffLosses} playoffs`}
      emptyTitle="No banner raised this season"
      emptyCopy={scenario.realChampion
        ? `The real ${scenario.seasonKey} ${team.displayName} raised the banner. This run finished ${playoffFinishLabel(fidelity.playoffFinish).toLowerCase()} at ${fidelity.wins}–${fidelity.losses}.`
        : `The real ${scenario.seasonKey} ${team.displayName} did not win the title. ${fidelity.directiveMet ? 'The directive was met.' : 'The directive remains open.'} Replay the scenario to chase a different ending.`}
    >
      {#snippet logo()}
        <TeamLogo {team} seasonKey={scenario.seasonKey} size="lg" eager className="rw-logo" />
      {/snippet}
      {#snippet note()}
        {#if fidelity.banner && isRevisionist}
          <div class="rw-banner-revisionist">
            <Sparkles size={18} aria-hidden="true" />
            <div>
              <p class="rw-banner-revisionist-title">Revisionist championship</p>
              <p class="rw-banner-revisionist-copy">
                Won it running {systemName(run.coaching.systemId)} instead of {scenario.coachName}’s
                native {systemName(scenario.nativeSystem)}. A different system, a different ending.
              </p>
            </div>
          </div>
        {/if}
      {/snippet}
      {#snippet emptyIcon()}
        <CircleSlash size={20} aria-hidden="true" />
      {/snippet}
    </ChampionshipClothBanner>
  </section>

  <section class="rw-report-tiles" aria-label="Season outcome">
    <BroadcastStatTile label="Your record" value={`${fidelity.wins}–${fidelity.losses}`}>
      {#snippet note()}
        Real: <b class="bcast-real">{fidelity.realWins}–{fidelity.realLosses}</b>
      {/snippet}
    </BroadcastStatTile>
    <BroadcastStatTile label="Playoff finish" value={playoffFinishLabel(fidelity.playoffFinish)}>
      {#snippet note()}
        <span class="bcast-sim">{fidelity.playoffWins}–{fidelity.playoffLosses}</span>
        · Real: <b class="bcast-real">{playoffFinishLabel(scenario.realPlayoffFinish)}</b>
      {/snippet}
    </BroadcastStatTile>
    <BroadcastStatTile label="Directive" valueTone={fidelity.directiveMet ? 'met' : 'open'}>
      {#if fidelity.directiveMet}
        <CheckCircle2 size={20} aria-hidden="true" /> Met
      {:else}
        <XCircle size={20} aria-hidden="true" /> Open
      {/if}
      {#snippet note()}
        {scenario.directiveTitle}
      {/snippet}
    </BroadcastStatTile>
    <BroadcastStatTile label="Scenario stamp">
      <span class="rw-report-stamp" data-stamp={stampState}>
        {fidelity.stamp === 'rewrote'
          ? 'Rewrote history'
          : fidelity.stamp === 'matched'
            ? 'Matched history'
            : 'No stamp'}
      </span>
      {#snippet note()}
        {#if isRevisionist}
          <b class="bcast-revisionist">Revisionist badge earned</b>
        {:else if fidelity.stamp === null}
          Fell short — replay to stamp the card
        {:else}
          Saved to the scenario shelf
        {/if}
      {/snippet}
    </BroadcastStatTile>
  </section>

  <Panel as="section" padding="md" aria-labelledby="rw-comparison-title">
    <div class="bcast-panel-head">
      <div>
        <p class="bcast-kicker">Real vs Sim</p>
        <h2 id="rw-comparison-title" class="bcast-panel-title">
          What happened vs what you made happen
        </h2>
      </div>
      <div class="rw-legend">
        <span class="rw-legend-real"><i></i>Real history</span>
        <span class="rw-legend-sim"><i></i>Your simulation</span>
      </div>
    </div>
    <p class="rw-card-desc">
      Gold is what actually happened in {scenario.seasonKey}. White is your simulated season. Rows
      that differ are marked.
    </p>
    <div class="bcast-comparison-wrap">
      <ComparisonTable
        leftLabel={`Real ${scenario.seasonKey}`}
        rightLabel="Your season"
        rows={comparison.rows.map((row) => ({
          label: row.label,
          left: row.real,
          right: row.sim,
          note: row.highlight ? 'diff' : null,
        }))}
      />
    </div>
    <div class="rw-comparison-foot">
      <p class="rw-comparison-explanation">
        <Award size={15} aria-hidden="true" />
        <span><strong>{gradeCopy.label}:</strong> {fidelity.explanation}</span>
      </p>
      {#if fidelity.dominantPostseason}
        <p class="rw-comparison-explanation" data-postseason="true">
          <Trophy size={15} aria-hidden="true" />
          <span>
            Dominant postseason: {fidelity.playoffWins} playoff wins and a {fidelity.playoffPointDifferential >
            0
              ? '+'
              : ''}{fidelity.playoffPointDifferential} point differential.
          </span>
        </p>
      {/if}
    </div>
  </Panel>

  <Panel as="section" padding="md" aria-label="Awards ceremony">
    <RewriteAwardsCeremony {scenario} {run} />
  </Panel>

  <div class="rw-report-lower">
    <Panel as="section" padding="md" aria-labelledby="rw-report-bracket-title">
      <div class="bcast-panel-head">
        <div>
          <p class="bcast-kicker">Postseason</p>
          <h2 id="rw-report-bracket-title" class="bcast-panel-title">The bracket</h2>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><Trophy size={16} /></span>
      </div>
      {#if run.playoffs.series.length === 0}
        <p class="bcast-empty">The playoffs were not reached in this season.</p>
      {:else}
        <RewriteBracket
          {scenario}
          series={run.playoffs.series}
          championTeamId={run.playoffs.championTeamId}
        />
      {/if}
    </Panel>

    <Panel as="section" padding="md" aria-labelledby="rw-report-story-title">
      <div class="bcast-panel-head">
        <div>
          <p class="bcast-kicker">Season story</p>
          <h2 id="rw-report-story-title" class="bcast-panel-title">Moments that made it</h2>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><History size={16} /></span>
      </div>
      <StoryMomentsList
        moments={moments.slice(0, 8).map((moment) => ({
          when: moment.gameLabel,
          title: moment.title,
          detail: moment.detail,
        }))}
      />
    </Panel>
  </div>

  <footer class="rw-report-footer">
    <Button tone="secondary" onclick={onBack}>
      <ArrowLeft size={15} aria-hidden="true" />
      {backLabel}
    </Button>
    {#if onReplay}
      <Button tone="primary" onclick={onReplay}>
        <RotateCcw size={15} aria-hidden="true" /> Replay {team.displayName}
        {scenario.seasonKey}
      </Button>
    {/if}
  </footer>
</div>

<style>
  .rw-report-page {
    display: grid;
    gap: 1.1rem;
    color: #f8f9fb;
  }

  .rw-report-hero {
    display: grid;
    gap: 1.2rem;
    padding: 1.25rem 1.3rem;
    border: 1px solid color-mix(in oklab, var(--rw-accent) 32%, rgba(255, 255, 255, 0.11));
    border-radius: 0.35rem;
    background:
      radial-gradient(
        80% 120% at 100% 0%,
        color-mix(in oklab, var(--rw-accent) 20%, transparent) 0%,
        transparent 52%
      ),
      linear-gradient(160deg, #191b23 0%, #111218 100%);
  }

  @media (min-width: 900px) {
    .rw-report-hero {
      grid-template-columns: minmax(0, 1.45fr) minmax(16rem, 0.75fr);
      align-items: center;
    }
  }

  .rw-report-team-row {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    margin-top: 0.65rem;
  }

  .rw-report-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(2rem, 4.5vw, 3.3rem);
    font-weight: 800;
    letter-spacing: 0.008em;
    line-height: 0.92;
    text-transform: uppercase;
  }

  .rw-report-subtitle {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.5rem;
    margin: 0.35rem 0 0;
    color: #b2b8c4;
    font-size: 0.8rem;
  }

  .rw-report-system-tag {
    padding: 0.12rem 0.35rem;
    border: 1px solid color-mix(in oklab, var(--rw-accent) 60%, rgba(255, 255, 255, 0.15));
    border-radius: 999px;
    color: #fff;
    background: color-mix(in oklab, var(--rw-accent) 24%, #1d1f28);
    font-family: var(--font-mono);
    font-size: 0.53rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .rw-report-verdict {
    max-width: 42rem;
    margin: 0.8rem 0 0;
    color: #c4c9d4;
    font-size: 0.84rem;
    line-height: 1.55;
  }

  .rw-report-hero-grade {
    display: grid;
    gap: 0.75rem;
    justify-items: stretch;
  }

  .rw-grade-seal {
    display: grid;
    gap: 0.2rem;
    padding: 0.85rem 0.9rem;
    border: 2px solid rgba(255, 255, 255, 0.24);
    border-radius: 0.2rem;
    background: rgb(10 11 15 / 0.65);
    transform: rotate(-1.2deg);
  }

  .rw-grade-seal[data-grade='rewrote'] {
    border-color: #d4f536;
    box-shadow:
      0 0 0 3px #16171d,
      0 0 0 4px #d4f536;
  }

  .rw-grade-seal[data-grade='matched'] {
    border-color: #f5b82e;
  }

  .rw-grade-seal[data-grade='fell-short'] {
    border-color: #596877;
  }

  .rw-grade-seal-kicker {
    color: #959ca9;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .rw-grade-seal strong {
    color: #f8f9fb;
    font-family: var(--font-display);
    font-size: clamp(1.65rem, 3vw, 2.15rem);
    font-weight: 800;
    letter-spacing: 0.015em;
    line-height: 0.98;
    text-transform: uppercase;
  }

  .rw-grade-seal[data-grade='matched'] strong {
    color: #fde047;
  }

  .rw-grade-seal-blurb {
    color: #9ca3b0;
    font-size: 0.73rem;
    line-height: 1.4;
  }

  .rw-report-hero-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .rw-banner-section {
    min-width: 0;
  }

  .rw-banner-revisionist {
    display: flex;
    flex: 1 1 16rem;
    align-items: flex-start;
    gap: 0.55rem;
    padding: 0.8rem 0.85rem;
    border: 1px solid rgb(245 184 46 / 0.4);
    border-radius: 0.2rem;
    background: rgb(245 184 46 / 0.08);
    color: #fde047;
  }

  .rw-banner-revisionist :global(svg) {
    flex: none;
    margin-top: 0.15rem;
  }

  .rw-banner-revisionist-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 800;
    letter-spacing: 0.025em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-banner-revisionist-copy {
    margin: 0.3rem 0 0;
    color: #d5c7ad;
    font-size: 0.76rem;
    line-height: 1.5;
  }

  .rw-report-tiles {
    display: grid;
    gap: 0.65rem;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @media (min-width: 900px) {
    .rw-report-tiles {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  .rw-report-stamp {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    justify-self: start;
    min-height: 1.8rem;
    padding: 0.22rem 0.55rem;
    border: 2px solid #596877;
    border-radius: 0.28rem;
    color: #a9b4bf;
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    transform: rotate(-1.5deg);
  }

  .rw-report-stamp[data-stamp='matched'],
  .rw-report-stamp[data-stamp='rewrote'] {
    border-color: #f8f9fb;
    color: #f8f9fb;
    background: rgb(212 245 54 / 0.1);
  }

  .rw-report-stamp[data-stamp='rewrote'] {
    box-shadow:
      0 0 0 2px #16171d,
      0 0 0 3px #f8f9fb;
  }

  .rw-card-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 0.18rem;
    color: #9ca3b0;
    background: #111218;
  }

  .rw-card-desc {
    margin: 0 0 0.75rem;
    color: #959ca9;
    font-size: 0.78rem;
    line-height: 1.5;
  }

  .rw-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem 0.9rem;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .rw-legend span {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }

  .rw-legend i {
    width: 0.95rem;
    height: 0.18rem;
    border-radius: 999px;
    background: currentColor;
  }

  .rw-legend-real {
    color: #f5b82e;
  }

  .rw-legend-sim {
    color: #f8f9fb;
  }

  .rw-comparison-foot {
    display: grid;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }

  .rw-comparison-explanation {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    margin: 0;
    color: #b2b8c4;
    font-size: 0.78rem;
    line-height: 1.5;
  }

  .rw-comparison-explanation :global(svg) {
    flex: none;
    margin-top: 0.16rem;
    color: #f5b82e;
  }

  .rw-comparison-explanation strong {
    color: #f8f9fb;
  }

  .rw-report-lower {
    display: grid;
    gap: 1rem;
  }

  @media (min-width: 1100px) {
    .rw-report-lower {
      grid-template-columns: minmax(0, 1.2fr) minmax(0, 0.8fr);
      align-items: start;
    }
  }

  .rw-report-footer {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.5rem;
    padding-top: 0.35rem;
  }
</style>
