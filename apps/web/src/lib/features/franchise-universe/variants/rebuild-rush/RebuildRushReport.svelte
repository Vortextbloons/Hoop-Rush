<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import type { HotSeatScenarioRecord } from '@hoop-rush/application/franchise-universe';
  import { ArrowLeft, ArrowRight, CheckCircle2, RotateCcw, Star, Trophy, XCircle } from '@lucide/svelte';
  import ActionRow from '#lib/components/ui/ActionRow.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { useUniverseController } from '../../universe-context.js';
  import { earnedStarsFor, rebuildRushPersonalRecordFor, rebuildRushPresentationFor } from './rebuild-rush-presentation.js';

  let {
    run,
    onBackToShelf,
    onReplay,
    onReturnToHub,
  }: { run: UniverseState; onBackToShelf: () => void; onReplay: () => void; onReturnToHub: () => void } = $props();

  const controller = useUniverseController();
  const challenge = $derived(run.challenge ?? null);
  const presentation = $derived(rebuildRushPresentationFor(challenge?.scenarioId, challenge?.contentVersion));
  const result = $derived(challenge?.frozenResult ?? null);
  const personal = $derived(rebuildRushPersonalRecordFor(controller.records, challenge?.scenarioId));
  const isContinued = $derived(run.status === 'continued');
  const isNewBest = $derived(result !== null && personal?.bestRunId === run.runId);
  const isFastest = $derived(
    result !== null &&
      personal?.fastest !== null &&
      personal?.fastest !== undefined &&
      personal.fastest.seasonsTaken === result.seasonsTaken &&
      personal.fastest.score === result.score,
  );
  const stars = $derived(earnedStarsFor(personal, challenge?.scenarioId));
  const team = $derived(run.teams.find((entry) => entry.teamId === run.userTeamId) ?? null);
  const frozenAtLabel = $derived(
    result === null
      ? null
      : `Completed ${result.completedSeasonKey} · ${String(result.seasonsTaken)} season${result.seasonsTaken === 1 ? '' : 's'}`,
  );

  const reportStyle = $derived(
    `--rr-primary:${presentation?.definition.theme.primary ?? '#c8102e'};--rr-secondary:${presentation?.definition.theme.secondary ?? '#1d42ba'};--rr-accent:${presentation?.definition.theme.accent ?? '#f4c95d'};--hs-rim:${presentation?.definition.theme.primary ?? '#c8102e'};--hs-rim-2:${presentation?.definition.theme.secondary ?? '#1d42ba'};`,
  );

  async function continueFranchise(): Promise<void> {
    const ok = await controller.dispatch({ type: 'continue-hot-seat-run' }, { busyLabel: 'Continuing franchise…' });
    if (ok) onReturnToHub();
  }

  function bonusFor(id: string) {
    return presentation?.bonuses.find((bonus) => bonus.id === id) ?? null;
  }

  function bonusStatusLabel(status: string): string {
    switch (status) {
      case 'earned':
        return 'Earned';
      case 'on-track':
        return 'On track';
      case 'permanently-missed':
        return 'Missed';
      default:
        return 'Not achieved';
    }
  }
</script>

{#if result !== null && presentation !== null && challenge !== null}
  <div class="rr-report hs-grid-safe grid min-w-0 gap-5" style={reportStyle}>
    <header class="rr-report-hero">
      <div class="rr-report-hero-copy">
        <div class="flex flex-wrap items-center gap-2">
          <Badge tone={presentation.difficultyTone}>{presentation.definition.difficulty}</Badge>
          <Badge tone="neutral">{presentation.definition.team.teamName} · {presentation.definition.season.seasonKey}</Badge>
          {#if isContinued}<Badge tone="neutral">Continued ungraded</Badge>{/if}
        </div>
        <p class="hs-label m-0 text-[var(--rr-accent)]">Rebuild Rush · Completion report</p>
        <h1 class="rr-report-title m-0 font-display font-extrabold text-white uppercase">{presentation.definition.title}</h1>
        <p class="rr-report-sub m-0">{presentation.definition.tagline}</p>
        <p class="m-0 max-w-[58ch] hs-type-body leading-relaxed text-[var(--hs-ink)]/82">
          {result.highlights[0] ?? presentation.definition.premise}
        </p>
        <div class="rr-report-badges">
          {#if isNewBest}<Badge tone="accent"><Trophy size={12} aria-hidden="true" /> New personal best</Badge>{/if}
          {#if isFastest}<Badge tone="accent">Fastest completion</Badge>{/if}
          <span class="rr-report-record">
            Personal best: {personal?.bestResult
              ? `${personal.bestResult.grade} · ${personal.bestResult.score.toFixed(1)}`
              : `${result.grade} · ${result.score.toFixed(1)}`}
          </span>
          <span class="rr-report-record"
            >{personal?.completions ?? 1} completion{(personal?.completions ?? 1) === 1 ? '' : 's'} · {personal?.attempts ?? 1} attempt{(personal?.attempts ??
              1) === 1
              ? ''
              : 's'}</span
          >
        </div>
      </div>

      <div class="rr-grade-card" data-grade={result.grade}>
        <span class="rr-grade-kicker">{isContinued ? 'Frozen final grade' : 'Final grade'}</span>
        <strong class="rr-grade-letter">{result.grade}</strong>
        <span class="rr-grade-score">{result.score.toFixed(1)} / 100</span>
        <span class="rr-grade-title">{result.gradeTitle}</span>
        <div class="rr-grade-stars" aria-label={`${String(stars)} of ${String(presentation.bonuses.length)} bonus stars collected`}>
          {#each presentation.bonuses as bonus, index (bonus.id)}
            <Star size={16} class={index < stars ? 'rr-star-lit' : 'rr-star-dim'} aria-hidden="true" />
          {/each}
        </div>
        <span class="rr-grade-time">{frozenAtLabel}</span>
      </div>
    </header>

    <div class="rr-report-actions">
      {#if isContinued}
        <Button tone="primary" onclick={onReturnToHub}>
          Back to continued franchise <ArrowRight size={15} aria-hidden="true" />
        </Button>
      {:else}
        <Button tone="primary" loading={controller.busy} onclick={() => void continueFranchise()}>
          Continue franchise <ArrowRight size={15} aria-hidden="true" />
        </Button>
      {/if}
      <Button tone="secondary" onclick={onReplay}>
        <RotateCcw size={15} aria-hidden="true" /> Try again
      </Button>
      <Button tone="secondary" onclick={onBackToShelf}>
        <ArrowLeft size={15} aria-hidden="true" /> All challenges
      </Button>
    </div>
    {#if !isContinued}
      <p class="m-0 hs-type-label text-[var(--hs-muted)]">
        Continued franchise play is ungraded. Your frozen result and personal records never change after completion.
      </p>
    {/if}

    <section class="rr-report-section" aria-label="Objective results">
      <div class="rr-section-head">
        <h2><CheckCircle2 size={16} aria-hidden="true" /> Mandatory objectives</h2>
        <span>{result.objectives.filter((objective) => objective.met).length} / {result.objectives.length} cleared</span>
      </div>
      <div class="rr-objective-grid">
        {#each result.objectives as objective (objective.id)}
          {@const definition = presentation.objectives.find((entry) => entry.id === objective.id)}
          <article class="rr-objective-card" data-met={objective.met ? 'true' : undefined}>
            {#if objective.met}
              <CheckCircle2 size={16} class="rr-obj-met" aria-hidden="true" />
            {:else}
              <XCircle size={16} class="rr-obj-bad" aria-hidden="true" />
            {/if}
            <div class="min-w-0">
              <strong>{definition?.label ?? objective.id}</strong>
              <p class="m-0">{objective.detail}</p>
            </div>
          </article>
        {/each}
      </div>
    </section>

    <div class="rr-report-grid">
      <section class="rr-report-section" aria-label="Score breakdown">
        <div class="rr-section-head">
          <h2><Trophy size={16} aria-hidden="true" /> Score breakdown</h2>
          <span>{result.score.toFixed(1)} / 100</span>
        </div>
        <div class="grid gap-2">
          {#each result.categories as category (category.id)}
            <div class="rr-category-row">
              <div class="rr-category-head">
                <strong>{category.label}</strong>
                <span class="hs-mono-num">{category.points.toFixed(1)} / {category.maxPoints}</span>
              </div>
              <div class="rr-category-bar" aria-hidden="true">
                <span style={`width:${Math.max(0, Math.min(100, (category.points / Math.max(1, category.maxPoints)) * 100))}%`}></span>
              </div>
              <p class="m-0">{category.detail}</p>
            </div>
          {/each}
        </div>
      </section>

      <section class="rr-report-section" aria-label="Bonus achievements">
        <div class="rr-section-head">
          <h2><Star size={16} aria-hidden="true" /> Bonus achievements</h2>
          <span>{stars} / {presentation.bonuses.length} stars</span>
        </div>
        <div class="grid gap-2">
          {#each result.bonuses as bonus (bonus.id)}
            {@const definition = bonusFor(bonus.id)}
            <div class="rr-bonus-result" data-earned={bonus.earned ? 'true' : undefined} data-status={bonus.status}>
              <Star size={14} class={bonus.earned ? 'rr-star-lit' : 'rr-star-dim'} aria-hidden="true" />
              <div class="min-w-0 flex-1">
                <div class="flex items-baseline justify-between gap-2">
                  <strong>{bonus.label}</strong>
                  <span class="hs-mono-num">{bonus.earned ? `+${String(bonus.points)} pts` : bonusStatusLabel(bonus.status)}</span>
                </div>
                <p class="m-0">{definition?.description ?? bonus.detail}</p>
                <p class="m-0 rr-evidence">{bonus.detail}</p>
              </div>
            </div>
          {/each}
        </div>
      </section>
    </div>

    <section class="rr-report-section" aria-label="Before and after">
      <div class="rr-section-head">
        <h2><Trophy size={16} aria-hidden="true" /> Before and after</h2>
        <span>{result.before.seasonKey} → {result.after.seasonKey}</span>
      </div>
      <div class="rr-before-after">
        <div class="rr-before-panel">
          <div class="rr-ba-head">
            <TeamLogo
              team={team === null
                ? {
                    teamId: presentation.definition.team.teamId,
                    abbreviation: presentation.definition.team.abbreviation,
                    colors: { primary: presentation.definition.theme.primary, secondary: presentation.definition.theme.secondary },
                  }
                : {
                    teamId: team.teamId,
                    abbreviation: team.abbreviation,
                    colors: { primary: presentation.definition.theme.primary, secondary: presentation.definition.theme.secondary },
                  }}
              seasonKey={result.before.seasonKey}
              size="md"
              eager
            />
            <div>
              <p class="hs-label m-0">Then</p>
              <strong>{result.before.seasonKey}</strong>
            </div>
          </div>
          <dl class="rr-ba-stats">
            <div>
              <dt>Payroll</dt>
              <dd>${(result.before.payrollDollars / 1_000_000).toFixed(1)}M</dd>
            </div>
            <div>
              <dt>Cap space</dt>
              <dd>${(result.before.capSpaceDollars / 1_000_000).toFixed(1)}M</dd>
            </div>
            <div>
              <dt>Average OVR</dt>
              <dd>{result.before.averageOverall.toFixed(1)}</dd>
            </div>
            <div>
              <dt>Future firsts</dt>
              <dd>{result.before.firstRoundPickCount}</dd>
            </div>
          </dl>
          <ul class="rr-ba-roster">
            {#each result.before.roster.slice(0, 6) as player (player.playerId)}
              <li><span>{player.displayName}</span><span>{player.overall} OVR · {player.position}</span></li>
            {/each}
          </ul>
        </div>
        <div class="rr-ba-arrow" aria-hidden="true"><ArrowRight size={22} /></div>
        <div class="rr-after-panel">
          <div class="rr-ba-head">
            <TeamLogo
              team={team === null
                ? {
                    teamId: presentation.definition.team.teamId,
                    abbreviation: presentation.definition.team.abbreviation,
                    colors: { primary: presentation.definition.theme.primary, secondary: presentation.definition.theme.secondary },
                  }
                : {
                    teamId: team.teamId,
                    abbreviation: team.abbreviation,
                    colors: { primary: presentation.definition.theme.primary, secondary: presentation.definition.theme.secondary },
                  }}
              seasonKey={result.after.seasonKey}
              size="md"
              eager
            />
            <div>
              <p class="hs-label m-0">Now</p>
              <strong>{result.after.seasonKey}</strong>
            </div>
          </div>
          <dl class="rr-ba-stats">
            <div>
              <dt>Payroll</dt>
              <dd>${(result.after.payrollDollars / 1_000_000).toFixed(1)}M</dd>
            </div>
            <div>
              <dt>Cap space</dt>
              <dd>${(result.after.capSpaceDollars / 1_000_000).toFixed(1)}M</dd>
            </div>
            <div>
              <dt>Average OVR</dt>
              <dd>{result.after.averageOverall.toFixed(1)}</dd>
            </div>
            <div>
              <dt>Future firsts</dt>
              <dd>{result.after.firstRoundPickCount}</dd>
            </div>
          </dl>
          <ul class="rr-ba-roster">
            {#each result.after.roster.slice(0, 6) as player (player.playerId)}
              <li>
                <span class="flex min-w-0 items-center gap-1.5">
                  <span class="rr-ba-face">
                    <PlayerPortrait
                      playerId={player.playerId}
                      displayName={player.displayName}
                      descriptor={run.players.find((entry) => entry.playerId === player.playerId)?.portrait}
                      variant="circle"
                    />
                  </span>
                  <span class="truncate"
                    >{player.displayName}{#if player.isOriginal}<em>· Original</em>{/if}</span
                  >
                </span>
                <span>{player.overall} OVR · {player.position}</span>
              </li>
            {/each}
          </ul>
        </div>
      </div>
    </section>

    <Disclosure
      summary="Season-by-season rebuild timeline"
      meta={`${String(result.timeline.length)} season${result.timeline.length === 1 ? '' : 's'}`}
      class="rr-report-disclosure"
    >
      <div class="rr-timeline">
        {#each result.timeline as entry, index (entry.seasonKey)}
          <article class="rr-timeline-row">
            <span class="rr-timeline-index">{String(index + 1).padStart(2, '0')}</span>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-baseline justify-between gap-2">
                <strong>{entry.seasonKey}</strong>
                <span class="hs-mono-num">{entry.wins}–{entry.losses} · {entry.headline}</span>
              </div>
              <p class="m-0">
                {entry.playoffFinish.replaceAll('-', ' ')}
                {#if entry.belowTax}· below tax{/if}
                {#if entry.belowCap}· below cap{/if}
                {#if entry.reboundingRank !== null}· rebounding #{entry.reboundingRank}{/if}
                {#if entry.champion}· champion{/if}
              </p>
            </div>
          </article>
        {/each}
      </div>
    </Disclosure>

    {#if result.highlights.length > 0}
      <section class="rr-report-section" aria-label="Highlights">
        <div class="rr-section-head">
          <h2>Scenario highlights</h2>
          <span>{presentation.definition.title}</span>
        </div>
        <ul class="rr-highlights">
          {#each result.highlights as line (line)}
            <li>{line}</li>
          {/each}
        </ul>
      </section>
    {/if}

    <ActionRow>
      {#snippet primary()}
        {#if isContinued}
          <Button tone="primary" onclick={onReturnToHub}>Back to continued franchise <ArrowRight size={15} aria-hidden="true" /></Button>
        {:else}
          <Button tone="primary" loading={controller.busy} onclick={() => void continueFranchise()}>
            Continue franchise <ArrowRight size={15} aria-hidden="true" />
          </Button>
        {/if}
      {/snippet}
      {#snippet secondary()}
        <Button tone="secondary" onclick={onReplay}><RotateCcw size={15} aria-hidden="true" /> Try again</Button>
        <Button tone="secondary" onclick={onBackToShelf}><ArrowLeft size={15} aria-hidden="true" /> All challenges</Button>
      {/snippet}
      {#snippet tertiary()}
        <span class="hs-type-label text-[var(--hs-muted)]">
          Best season: {personal?.bestSeasonRecord
            ? `${String(personal.bestSeasonRecord.wins)}–${String(personal.bestSeasonRecord.losses)} (${personal.bestSeasonRecord.seasonKey})`
            : '—'} · Championships: {personal?.championships ?? 0}
        </span>
      {/snippet}
    </ActionRow>
  </div>
{:else}
  <div class="rr-report hs-grid-safe grid min-w-0 gap-4">
    <p class="m-0 hs-body">This run has no frozen Rebuild Rush result yet.</p>
    <div class="flex gap-2">
      <Button tone="primary" onclick={onReturnToHub}>Back to franchise</Button>
      <Button tone="secondary" onclick={onBackToShelf}>All challenges</Button>
    </div>
  </div>
{/if}

<style>
  .rr-report {
    --rr-primary: #c8102e;
    --rr-secondary: #1d42ba;
    --rr-accent: #f4c95d;
    min-width: 0;
    color: var(--hs-ink);
  }
  .rr-report-hero {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 1rem;
    overflow: hidden;
    padding: clamp(1rem, 2.5vw, 1.6rem);
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-lg);
    background:
      radial-gradient(60% 120% at 88% 0%, color-mix(in oklab, var(--rr-primary) 42%, transparent), transparent 68%),
      linear-gradient(155deg, #171d28, #0a0d13);
    box-shadow: var(--hs-shadow-panel);
  }
  .rr-report-hero::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    height: 3px;
    background: linear-gradient(90deg, var(--rr-primary), var(--rr-accent), transparent);
  }
  .rr-report-hero-copy {
    position: relative;
    z-index: 1;
    display: grid;
    gap: 0.55rem;
    min-width: 0;
  }
  .rr-report-title {
    font-size: clamp(2rem, 4vw, 3.2rem);
    line-height: 0.86;
    letter-spacing: -0.01em;
  }
  .rr-report-sub {
    color: var(--rr-accent);
    font-family: var(--hs-font-body);
    font-size: 0.84rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .rr-report-badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    font-family: var(--hs-font-body);
  }
  .rr-report-record {
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 600;
  }
  .rr-grade-card {
    position: relative;
    z-index: 1;
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 0.22rem;
    min-width: 11rem;
    padding: 1rem 1.15rem;
    border: 2px solid color-mix(in oklab, var(--rr-accent) 60%, var(--hs-line));
    border-radius: 0.45rem;
    background: rgb(9 11 15 / 0.62);
    text-align: center;
    transform: rotate(-1.5deg);
  }
  .rr-grade-card[data-grade='S+'],
  .rr-grade-card[data-grade='S'] {
    border-color: var(--hs-gold);
    background: color-mix(in oklab, var(--hs-gold) 16%, rgb(9 11 15 / 0.7));
  }
  .rr-grade-kicker {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }
  .rr-grade-letter {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(3.6rem, 7vw, 5.2rem);
    font-weight: 800;
    line-height: 0.82;
  }
  .rr-grade-card[data-grade='S+'] .rr-grade-letter,
  .rr-grade-card[data-grade='S'] .rr-grade-letter {
    color: var(--hs-gold-bright);
  }
  .rr-grade-score {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.78rem;
    font-weight: 700;
  }
  .rr-grade-title {
    color: var(--rr-accent);
    font-family: var(--hs-font-body);
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }
  .rr-grade-stars {
    display: inline-flex;
    gap: 0.18rem;
  }
  .rr-star-lit {
    color: var(--hs-gold-bright);
    fill: var(--hs-gold-bright);
  }
  .rr-star-dim {
    color: rgb(243 241 235 / 0.2);
  }
  .rr-grade-time {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.64rem;
  }
  .rr-report-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .rr-report-section {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
  }
  .rr-section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem 0.75rem;
    padding-bottom: 0.45rem;
    border-bottom: 1px solid var(--hs-line);
  }
  .rr-section-head h2 {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }
  .rr-section-head h2 :global(svg) {
    color: var(--hs-gold-bright);
  }
  .rr-section-head > span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.66rem;
    font-weight: 600;
  }
  .rr-objective-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.5rem;
  }
  @media (min-width: 720px) {
    .rr-objective-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .rr-objective-card {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.35rem;
    background: rgb(8 10 14 / 0.34);
  }
  .rr-objective-card[data-met='true'] {
    border-color: color-mix(in oklab, var(--hs-good) 42%, transparent);
    background: color-mix(in oklab, var(--hs-good) 8%, transparent);
  }
  .rr-objective-card strong {
    display: block;
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.78rem;
    font-weight: 700;
  }
  .rr-objective-card p {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.69rem;
    line-height: 1.38;
  }
  .rr-obj-met {
    flex: none;
    margin-top: 0.1rem;
    color: var(--hs-good);
  }
  .rr-obj-bad {
    flex: none;
    margin-top: 0.1rem;
    color: var(--hs-bad);
  }
  .rr-report-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
  }
  @media (min-width: 900px) {
    .rr-report-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .rr-category-row {
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.35rem;
    background: rgb(8 10 14 / 0.3);
  }
  .rr-category-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .rr-category-head strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.78rem;
    font-weight: 700;
  }
  .rr-category-head span {
    color: var(--rr-accent);
    font-size: 0.74rem;
    font-weight: 700;
  }
  .rr-category-bar {
    height: 0.32rem;
    margin: 0.35rem 0;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.12);
  }
  .rr-category-bar span {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, var(--rr-primary), var(--rr-accent));
  }
  .rr-category-row p,
  .rr-bonus-result p {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.68rem;
    line-height: 1.38;
  }
  .rr-bonus-result {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.35rem;
    background: rgb(8 10 14 / 0.3);
    opacity: 0.82;
  }
  .rr-bonus-result[data-earned='true'] {
    border-color: color-mix(in oklab, var(--hs-gold) 48%, transparent);
    background: color-mix(in oklab, var(--hs-gold) 9%, transparent);
    opacity: 1;
  }
  .rr-bonus-result strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.76rem;
    font-weight: 700;
  }
  .rr-bonus-result .hs-mono-num {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.64rem;
    font-weight: 700;
  }
  .rr-evidence {
    margin-top: 0.14rem !important;
    color: var(--hs-dim) !important;
    font-style: italic;
  }
  .rr-before-after {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
    align-items: stretch;
  }
  @media (min-width: 820px) {
    .rr-before-after {
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      align-items: center;
    }
  }
  .rr-before-panel,
  .rr-after-panel {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
    padding: 0.8rem 0.9rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-lg);
    background: linear-gradient(180deg, rgb(23 28 37 / 0.86) 0%, rgb(13 16 22 / 0.96) 100%);
  }
  .rr-after-panel {
    border-color: color-mix(in oklab, var(--rr-accent) 38%, var(--hs-line));
  }
  .rr-ba-head {
    display: flex;
    align-items: center;
    gap: 0.55rem;
  }
  .rr-ba-head strong {
    display: block;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }
  .rr-ba-stats {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.4rem 0.75rem;
    margin: 0;
    padding-top: 0.55rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  .rr-ba-stats dt {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .rr-ba-stats dd {
    margin: 0.12rem 0 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.76rem;
    font-weight: 700;
  }
  .rr-ba-roster {
    display: grid;
    gap: 0.28rem;
    margin: 0;
    padding: 0.5rem 0 0;
    border-top: 1px solid var(--hs-line-soft);
    list-style: none;
    font-family: var(--hs-font-body);
    font-size: 0.68rem;
  }
  .rr-ba-roster li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    color: var(--hs-muted);
  }
  .rr-ba-roster li > span:first-child {
    color: var(--hs-ink);
    font-weight: 600;
  }
  .rr-ba-roster em {
    margin-left: 0.3rem;
    color: var(--rr-accent);
    font-style: normal;
    font-size: 0.6rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .rr-ba-face {
    display: inline-grid;
    place-items: center;
    width: 1.45rem;
    height: 1.45rem;
    flex: none;
    overflow: hidden;
    border-radius: 999px;
    background: var(--hs-surface-2);
  }
  .rr-ba-arrow {
    display: none;
    color: var(--rr-accent);
  }
  @media (min-width: 820px) {
    .rr-ba-arrow {
      display: grid;
      place-items: center;
    }
  }
  .rr-timeline {
    display: grid;
    gap: 0.45rem;
  }
  .rr-timeline-row {
    display: flex;
    align-items: flex-start;
    gap: 0.6rem;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.35rem;
    background: rgb(8 10 14 / 0.3);
  }
  .rr-timeline-index {
    flex: none;
    color: var(--rr-accent);
    font-family: var(--hs-font-mono);
    font-size: 0.66rem;
    font-weight: 700;
  }
  .rr-timeline-row strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.76rem;
    font-weight: 700;
  }
  .rr-timeline-row .hs-mono-num {
    color: var(--hs-muted);
    font-size: 0.68rem;
  }
  .rr-timeline-row p {
    margin-top: 0.12rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-body);
    font-size: 0.66rem;
    text-transform: capitalize;
  }
  .rr-highlights {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding: 0 0 0 1.1rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.76rem;
    line-height: 1.45;
  }
  :global(.rr-report-disclosure) {
    border-top: 1px solid var(--hs-line-soft);
  }
  @media (max-width: 640px) {
    .rr-report-hero {
      grid-template-columns: minmax(0, 1fr);
    }
    .rr-grade-card {
      justify-self: start;
      transform: none;
    }
  }
</style>
