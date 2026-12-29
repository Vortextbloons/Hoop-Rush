<script lang="ts">
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import {
    ArrowLeft,
    Award,
    CheckCircle2,
    CircleSlash,
    Crown,
    History,
    RotateCcw,
    Sparkles,
    Trophy,
    XCircle,
  } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import RewriteAwardsCeremony from './RewriteAwardsCeremony.svelte';
  import RewriteBracket from './RewriteBracket.svelte';
  import RewriteTeamLogo from './RewriteTeamLogo.svelte';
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
      <p class="rw-kicker">Rewrite season report · {scenario.seasonKey}</p>
      <div class="rw-report-team-row">
        <RewriteTeamLogo {team} seasonKey={scenario.seasonKey} size="hero" eager />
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
    {#if fidelity.banner}
      <div class="rw-championship-banner" data-revisionist={isRevisionist ? 'true' : undefined}>
        <div class="rw-banner-ropes" aria-hidden="true"><span></span><span></span></div>
        <div class="rw-banner-cloth">
          <RewriteTeamLogo {team} seasonKey={scenario.seasonKey} size="lg" eager />
          <span class="rw-banner-year">{bannerYear}</span>
          <span class="rw-banner-eyebrow">World Champions</span>
          <strong class="rw-banner-team">{team.displayName}</strong>
          <span class="rw-banner-line"></span>
          <span class="rw-banner-record">
            {fidelity.wins}–{fidelity.losses} · {fidelity.playoffWins}–{fidelity.playoffLosses} playoffs
          </span>
        </div>
        {#if isRevisionist}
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
      </div>
    {:else}
      <div class="rw-no-banner">
        <CircleSlash size={20} aria-hidden="true" />
        <div>
          <p class="rw-no-banner-title">No banner raised this season</p>
          <p class="rw-no-banner-copy">
            {scenario.realChampion
              ? `The real ${scenario.seasonKey} ${team.displayName} raised the banner. This run finished ${playoffFinishLabel(fidelity.playoffFinish).toLowerCase()} at ${fidelity.wins}–${fidelity.losses}.`
              : `The real ${scenario.seasonKey} ${team.displayName} did not win the title. ${fidelity.directiveMet ? 'The directive was met.' : 'The directive remains open.'} Replay the scenario to chase a different ending.`}
          </p>
        </div>
      </div>
    {/if}
  </section>

  <section class="rw-report-tiles" aria-label="Season outcome">
    <div class="rw-outcome-tile">
      <span class="rw-tile-label">Your record</span>
      <strong class="rw-tile-value rw-sim-ink">{fidelity.wins}–{fidelity.losses}</strong>
      <span class="rw-tile-note"
        >Real: <b class="rw-real-ink">{fidelity.realWins}–{fidelity.realLosses}</b></span
      >
    </div>
    <div class="rw-outcome-tile">
      <span class="rw-tile-label">Playoff finish</span>
      <strong class="rw-tile-value">{playoffFinishLabel(fidelity.playoffFinish)}</strong>
      <span class="rw-tile-note">
        <span class="rw-sim-ink">{fidelity.playoffWins}–{fidelity.playoffLosses}</span>
        · Real: <b class="rw-real-ink">{playoffFinishLabel(scenario.realPlayoffFinish)}</b>
      </span>
    </div>
    <div class="rw-outcome-tile">
      <span class="rw-tile-label">Directive</span>
      <strong class="rw-tile-value" data-met={fidelity.directiveMet ? 'true' : 'false'}>
        {#if fidelity.directiveMet}
          <CheckCircle2 size={20} aria-hidden="true" /> Met
        {:else}
          <XCircle size={20} aria-hidden="true" /> Open
        {/if}
      </strong>
      <span class="rw-tile-note">{scenario.directiveTitle}</span>
    </div>
    <div class="rw-outcome-tile rw-outcome-stamp">
      <span class="rw-tile-label">Scenario stamp</span>
      <span class="rw-report-stamp" data-stamp={stampState}>
        {fidelity.stamp === 'rewrote'
          ? 'Rewrote history'
          : fidelity.stamp === 'matched'
            ? 'Matched history'
            : 'No stamp'}
      </span>
      <span class="rw-tile-note">
        {#if isRevisionist}
          <b class="rw-revisionist-ink">Revisionist badge earned</b>
        {:else if fidelity.stamp === null}
          Fell short — replay to stamp the card
        {:else}
          Saved to the scenario shelf
        {/if}
      </span>
    </div>
  </section>

  <section class="rw-card rw-comparison-card" aria-labelledby="rw-comparison-title">
    <div class="rw-card-head">
      <div>
        <p class="rw-kicker">Real vs Sim</p>
        <h2 id="rw-comparison-title" class="rw-card-title">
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
    <div class="rw-comparison-wrap">
      <table class="rw-comparison-table">
        <thead>
          <tr>
            <th scope="col">Real {scenario.seasonKey}</th>
            <th scope="col" class="rw-center">Measure</th>
            <th scope="col" class="rw-right">Your season</th>
          </tr>
        </thead>
        <tbody>
          {#each comparison.rows as row, index (row.label + String(index))}
            <tr data-highlight={row.highlight ? 'true' : undefined}>
              <td class="rw-comp-real">{row.real}</td>
              <th scope="row" class="rw-comp-label">
                {row.label}
                {#if row.highlight}<span class="rw-comp-diff">diff</span>{/if}
              </th>
              <td class="rw-comp-sim">{row.sim}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="rw-comparison-foot">
      <p class="rw-comparison-explanation">
        <Award size={15} aria-hidden="true" />
        <span><strong>{gradeCopy.label}:</strong> {fidelity.explanation}</span>
      </p>
      {#if fidelity.dominantPostseason}
        <p class="rw-comparison-explanation" data-postseason="true">
          <Trophy size={15} aria-hidden="true" />
          <span
            >Dominant postseason: {fidelity.playoffWins} playoff wins and a {fidelity.playoffPointDifferential >
            0
              ? '+'
              : ''}{fidelity.playoffPointDifferential} point differential.</span
          >
        </p>
      {/if}
    </div>
  </section>

  <section class="rw-card rw-ceremony-card" aria-label="Awards ceremony">
    <RewriteAwardsCeremony {scenario} {run} />
  </section>

  <div class="rw-report-lower">
    <section class="rw-card" aria-labelledby="rw-report-bracket-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">Postseason</p>
          <h2 id="rw-report-bracket-title" class="rw-card-title">The bracket</h2>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><Trophy size={16} /></span>
      </div>
      {#if run.playoffs.series.length === 0}
        <p class="rw-empty-copy">The playoffs were not reached in this season.</p>
      {:else}
        <RewriteBracket
          {scenario}
          series={run.playoffs.series}
          championTeamId={run.playoffs.championTeamId}
        />
      {/if}
    </section>

    <section class="rw-card" aria-labelledby="rw-report-story-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">Season story</p>
          <h2 id="rw-report-story-title" class="rw-card-title">Moments that made it</h2>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><History size={16} /></span>
      </div>
      {#if moments.length === 0}
        <p class="rw-empty-copy">No notable story moments were recorded.</p>
      {:else}
        <ol class="rw-report-moments">
          {#each moments.slice(0, 8) as moment, index (moment.gameId + moment.kind + index)}
            <li>
              <span class="rw-report-moment-when">{moment.gameLabel}</span>
              <div>
                <p class="rw-report-moment-title">{moment.title}</p>
                <p class="rw-report-moment-detail">{moment.detail}</p>
              </div>
            </li>
          {/each}
        </ol>
      {/if}
    </section>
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
  .rw-kicker {
    margin: 0;
    color: #959ca9;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.11em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .rw-sim-ink {
    color: #f8f9fb;
  }

  .rw-real-ink {
    color: #f5b82e;
  }

  .rw-revisionist-ink {
    color: #fde047;
  }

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

  .rw-championship-banner {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 1rem 1.5rem;
    overflow: hidden;
    padding: 1.5rem 1.25rem 1.35rem;
    border: 1px solid color-mix(in oklab, #f5b82e 45%, rgba(255, 255, 255, 0.11));
    border-radius: 0.3rem;
    background:
      radial-gradient(
        70% 120% at 20% 0%,
        color-mix(in oklab, var(--rw-accent) 34%, transparent) 0%,
        transparent 60%
      ),
      linear-gradient(140deg, #191b23 0%, #0d0e13 100%);
  }

  .rw-banner-ropes {
    position: absolute;
    inset: 0 0 auto 0;
    display: flex;
    justify-content: space-around;
    height: 1rem;
    pointer-events: none;
  }

  .rw-banner-ropes span {
    width: 1px;
    height: 100%;
    background: linear-gradient(#f5b82e, transparent);
    opacity: 0.45;
  }

  .rw-banner-cloth {
    display: grid;
    flex: 1 1 17rem;
    justify-items: center;
    gap: 0.25rem;
    margin: 0.4rem auto 0;
    padding: 1rem 1.5rem 1.1rem;
    border: 1px solid color-mix(in oklab, #f5b82e 55%, #4e4228);
    border-radius: 0.2rem;
    background: linear-gradient(
      180deg,
      color-mix(in oklab, var(--rw-accent) 42%, #191b23) 0%,
      color-mix(in oklab, var(--rw-accent) 18%, #111218) 100%
    );
    box-shadow: 0 14px 28px -16px rgb(0 0 0 / 0.8);
    text-align: center;
    clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 92%, 0 100%);
  }

  .rw-banner-year {
    color: #f8f9fb;
    font-family: var(--font-display);
    font-size: clamp(2.3rem, 5vw, 3.6rem);
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 0.9;
  }

  .rw-banner-eyebrow {
    color: #fde047;
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 800;
    letter-spacing: 0.16em;
    text-transform: uppercase;
  }

  .rw-banner-team {
    color: #fff;
    font-family: var(--font-display);
    font-size: clamp(1.4rem, 3vw, 2.1rem);
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-banner-line {
    width: 3rem;
    height: 2px;
    margin: 0.2rem 0 0.1rem;
    background: #f5b82e;
  }

  .rw-banner-record {
    color: #d9e2ea;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-variant-numeric: tabular-nums;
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

  .rw-no-banner {
    display: flex;
    align-items: flex-start;
    gap: 0.65rem;
    padding: 0.95rem 1rem;
    border: 1px dashed rgba(255, 255, 255, 0.2);
    border-radius: 0.26rem;
    background: #111218;
    color: #8c93a1;
  }

  .rw-no-banner :global(svg) {
    flex: none;
    margin-top: 0.15rem;
    color: #6e7584;
  }

  .rw-no-banner-title {
    margin: 0;
    color: #f1f3f7;
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-no-banner-copy {
    margin: 0.3rem 0 0;
    color: #959ca9;
    font-size: 0.78rem;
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

  .rw-outcome-tile {
    display: grid;
    gap: 0.25rem;
    align-content: start;
    min-width: 0;
    padding: 0.85rem 0.9rem;
    border: 1px solid rgba(255, 255, 255, 0.11);
    border-radius: 0.25rem;
    background: #16171d;
  }

  .rw-tile-label {
    color: #858c9b;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }

  .rw-tile-value {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: #f8f9fb;
    font-family: var(--font-display);
    font-size: clamp(1.45rem, 3vw, 2rem);
    font-weight: 800;
    letter-spacing: 0.008em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-tile-value[data-met='true'] {
    color: #4ade80;
  }

  .rw-tile-value[data-met='false'] {
    color: #e1a29d;
  }

  .rw-tile-note {
    color: #8c93a1;
    font-size: 0.72rem;
    line-height: 1.45;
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

  .rw-card {
    min-width: 0;
    padding: 1.05rem 1.1rem;
    border: 1px solid rgba(255, 255, 255, 0.11);
    border-radius: 0.28rem;
    background: #16171d;
  }

  .rw-card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.65rem 1rem;
    margin-bottom: 0.6rem;
  }

  .rw-card-title {
    margin: 0.2rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.5rem, 3vw, 2rem);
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

  .rw-empty-copy {
    margin: 0;
    color: #959ca9;
    font-size: 0.8rem;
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

  .rw-comparison-wrap {
    overflow-x: auto;
    border: 1px solid rgba(255, 255, 255, 0.09);
    border-radius: 0.2rem;
  }

  .rw-comparison-table {
    width: 100%;
    min-width: 34rem;
    border-collapse: collapse;
    font-size: 0.8rem;
  }

  .rw-comparison-table thead th {
    padding: 0.58rem 0.75rem;
    border-bottom: 1px solid rgba(255, 255, 255, 0.1);
    background: #0e0f14;
    font-family: var(--font-display);
    font-size: 0.95rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .rw-comparison-table thead th:first-child {
    color: #f5b82e;
    text-align: left;
  }

  .rw-comparison-table thead th:last-child {
    color: #f8f9fb;
    text-align: right;
  }

  .rw-comparison-table thead th.rw-center {
    color: #7c8494;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    letter-spacing: 0.09em;
    text-align: center;
  }

  .rw-comparison-table tbody td,
  .rw-comparison-table tbody th {
    padding: 0.58rem 0.75rem;
    border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    vertical-align: baseline;
  }

  .rw-comparison-table tbody tr:last-child td,
  .rw-comparison-table tbody tr:last-child th {
    border-bottom: 0;
  }

  .rw-comparison-table tbody tr[data-highlight='true'] {
    background: rgb(255 255 255 / 0.025);
  }

  .rw-comp-real {
    width: 36%;
    color: #f5b82e;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    font-weight: 700;
    line-height: 1.45;
  }

  .rw-comp-label {
    color: #9ca3b0;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-align: center;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .rw-comp-diff {
    display: inline-block;
    margin-left: 0.3rem;
    padding: 0.08rem 0.28rem;
    border-radius: 999px;
    background: #1c2a36;
    color: #c4c9d4;
    font-size: 0.48rem;
    letter-spacing: 0.05em;
  }

  .rw-comp-sim {
    width: 36%;
    color: #f8f9fb;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    font-weight: 700;
    line-height: 1.45;
    text-align: right;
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

  .rw-ceremony-card {
    padding: 1.15rem 1.2rem;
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

  .rw-report-moments {
    display: grid;
    gap: 0.7rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-report-moments li {
    display: grid;
    gap: 0.18rem;
  }

  .rw-report-moment-when {
    color: #7c8494;
    font-family: var(--font-mono);
    font-size: 0.57rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .rw-report-moment-title {
    margin: 0;
    color: #f8f9fb;
    font-family: var(--font-display);
    font-size: 1.08rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .rw-report-moment-detail {
    margin: 0.15rem 0 0;
    color: #959ca9;
    font-size: 0.75rem;
    line-height: 1.5;
  }

  .rw-report-footer {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.5rem;
    padding-top: 0.35rem;
  }
</style>
