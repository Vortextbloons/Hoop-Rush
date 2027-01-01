<script lang="ts">
  import type { RebuildRushChallengeState, UniverseState } from '@hoop-rush/data-contracts';
  import { buildRebuildRushSnapshot } from '@hoop-rush/engine';
  import { CheckCircle2, ChevronRight, Lock, Star, Target, Trophy, Users, XCircle, Zap } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import { earnedStarsFor, rebuildRushPresentationFor, rebuildRushTrackerFor } from './rebuild-rush-presentation.js';

  let { run, variant = 'panel', class: className = '' }: { run: UniverseState; variant?: 'compact' | 'panel'; class?: string } = $props();

  let detailsOpen = $state(false);
  const challenge = $derived<RebuildRushChallengeState | null>(run.challenge ?? null);
  const presentation = $derived(rebuildRushPresentationFor(challenge?.scenarioId, challenge?.contentVersion));
  const tracker = $derived(rebuildRushTrackerFor(run));
  const currentSnapshot = $derived(challenge === null ? null : buildRebuildRushSnapshot(run, challenge));
  const metCount = $derived(tracker?.objectives.filter((objective) => objective.met).length ?? 0);
  const totalObjectives = $derived(tracker?.objectives.length ?? 0);
  const starsEarned = $derived(tracker?.bonuses.filter((bonus) => bonus.earned).length ?? 0);
  const totalStars = $derived(tracker?.bonuses.length ?? 0);
  const seasonLabel = $derived(tracker === null ? '' : `Year ${String(tracker.seasonsTaken)}`);
  const isFrozen = $derived(tracker?.frozenResult != null);
  const flavor = $derived.by(() => {
    if (presentation === null || challenge === null || tracker === null) return '';
    const frozen = isFrozen;
    if (frozen) return `${presentation.definition.title} is in the books. The trophy case has one more story.`;
    const unfinished = tracker.objectives.find((objective) => !objective.met);
    if (challenge.scenarioId === 'start-with-nothing') {
      if (metCount === 0) return 'The open tryout is going about as expected. Someone just airballed a layup drill.';
      if (metCount < totalObjectives) return 'Progress! Twelve strangers are slowly becoming a basketball team, or at least a group chat.';
      return 'Somehow, the open tryout produced a real team. Do not tell ownership it was an accident.';
    }
    if (challenge.scenarioId === 'generational-debt') {
      if ((currentSnapshot?.payrollDollars ?? 0) > (currentSnapshot?.taxLineDollars ?? 1)) {
        return 'The luxury-tax bill is still larger than the scouting department. Every million counts.';
      }
      if (metCount < totalObjectives) return 'The books are getting cleaner. The basketball is still a work in progress.';
      return 'The accountants are smiling. Somewhere in the Caribbean, your predecessor just felt a chill.';
    }
    if (currentSnapshot !== null && currentSnapshot.roster.every((player) => (player.heightInches ?? 0) < 78)) {
      return 'Still no one over 6’5”. Opposing centers are averaging a double-double and a neck workout.';
    }
    if (metCount < totalObjectives && unfinished !== undefined) return `Next up: ${unfinished.detail}`;
    return 'Small ball is working. The rest of the league is checking the height listings.';
  });
  const speedLabel = $derived(tracker === null ? '' : `${tracker.speedPoints.toFixed(0)} / ${String(tracker.speedMaxPoints)} pts`);
  function bonusStatusLabel(status: string): string {
    switch (status) {
      case 'earned':
        return 'Earned';
      case 'on-track':
        return 'On track';
      case 'permanently-missed':
        return 'No longer possible';
      default:
        return 'Not yet';
    }
  }
  const currentPlayoffLine = $derived.by(() => {
    if (tracker === null || presentation === null) return '';
    const entries = tracker.frozenResult?.timeline ?? challenge?.seasonLog ?? [];
    const last = entries[entries.length - 1];
    return last?.headline ?? 'Season in progress';
  });
</script>

{#if tracker !== null && presentation !== null && challenge !== null}
  {#if variant === 'compact'}
    <button
      type="button"
      class={['rr-compact', className]}
      onclick={() => (detailsOpen = true)}
      aria-label={`Rebuild Rush tracker: ${String(metCount)} of ${String(totalObjectives)} objectives, ${String(starsEarned)} of ${String(totalStars)} stars, ${speedLabel}`}
    >
      <span class="rr-compact-mark" aria-hidden="true"><Target size={14} /></span>
      <span class="rr-compact-copy">
        <span class="rr-compact-title">
          {presentation.definition.title}
          {#if isFrozen}<em>· {tracker.frozenResult?.grade}</em>{/if}
        </span>
        <span class="rr-compact-meta">
          {seasonLabel} · Obj {metCount}/{totalObjectives} · <Star size={11} aria-hidden="true" />
          {starsEarned}/{totalStars} · <Zap size={11} aria-hidden="true" />
          {speedLabel}
        </span>
      </span>
      <ChevronRight size={14} class="rr-compact-chevron" aria-hidden="true" />
    </button>
  {:else}
    <section class={['rr-tracker', className]} aria-label={`${presentation.definition.title} challenge tracker`}>
      <div class="rr-tracker-top">
        <div class="min-w-0">
          <p class="hs-label m-0 text-[var(--hs-rim-text)]">Rebuild Rush · {presentation.definition.difficulty} challenge</p>
          <h2 class="m-0 font-display text-[clamp(1.35rem,1.9vw,1.75rem)] leading-none font-extrabold text-[var(--hs-ink)] uppercase">
            {presentation.definition.title}
          </h2>
        </div>
        <div class="rr-tracker-chips">
          <Badge tone="neutral">{seasonLabel}</Badge>
          {#if isFrozen}
            <Badge tone="accent">Complete · {tracker.frozenResult?.grade}</Badge>
          {/if}
        </div>
      </div>

      <p class="rr-flavor m-0">{flavor}</p>

      <div class="rr-progress-row">
        <div class="rr-progress-cell">
          <div class="rr-progress-head">
            <span><Target size={13} aria-hidden="true" /> Objectives</span>
            <strong>{metCount} / {totalObjectives}</strong>
          </div>
          <Meter
            value={metCount}
            min={0}
            max={Math.max(1, totalObjectives)}
            tone={metCount === totalObjectives ? 'positive' : 'primary'}
            size="sm"
            ariaLabel="Mandatory objective progress"
          />
        </div>
        <div class="rr-progress-cell">
          <div class="rr-progress-head">
            <span><Zap size={13} aria-hidden="true" /> Speed score</span>
            <strong>{speedLabel}</strong>
          </div>
          <Meter
            value={tracker.speedPoints}
            min={0}
            max={Math.max(1, tracker.speedMaxPoints)}
            tone="accent"
            size="sm"
            ariaLabel="Speed score"
          />
        </div>
      </div>

      <ul class="rr-objective-list">
        {#each tracker.objectives as objective (objective.id)}
          {@const definition = presentation.objectives.find((entry) => entry.id === objective.id)}
          <li class="rr-objective-item" data-met={objective.met ? 'true' : undefined}>
            {#if objective.met}
              <CheckCircle2 size={15} class="rr-obj-icon rr-obj-met" aria-hidden="true" />
            {:else}
              <XCircle size={15} class="rr-obj-icon rr-obj-open" aria-hidden="true" />
            {/if}
            <div class="min-w-0 flex-1">
              <div class="rr-objective-head">
                <strong>{definition?.label ?? objective.id}</strong>
                {#if objective.target > 1 && objective.target !== objective.value}
                  <span class="hs-mono-num">{String(objective.value)} / {String(objective.target)}</span>
                {/if}
              </div>
              <p class="m-0">{objective.detail}</p>
            </div>
          </li>
        {/each}
      </ul>

      <div class="rr-bonus-block">
        <div class="rr-bonus-head">
          <span class="hs-label m-0">Bonus achievements</span>
          <span class="rr-stars" aria-label={`${String(starsEarned)} of ${String(totalStars)} bonus stars earned`}>
            {#each tracker.bonuses as bonus (bonus.id)}
              <Star size={13} class={bonus.earned ? 'rr-star-lit' : 'rr-star-dim'} aria-hidden="true" />
            {/each}
          </span>
        </div>
        <div class="rr-bonus-grid">
          {#each tracker.bonuses as bonus (bonus.id)}
            {@const definition = presentation.bonuses.find((entry) => entry.id === bonus.id)}
            <div class="rr-bonus-card" data-earned={bonus.earned ? 'true' : undefined} data-status={bonus.status}>
              <div class="flex items-baseline justify-between gap-2">
                <strong>{definition?.label ?? bonus.id}</strong>
                <span class="hs-mono-num"
                  >{bonus.earned
                    ? `Earned +${String(bonus.points)}`
                    : `${bonusStatusLabel(bonus.status)} · ${String(bonus.points)} pts`}</span
                >
              </div>
              <p class="m-0">{definition?.description ?? bonus.detail}</p>
            </div>
          {/each}
        </div>
      </div>

      <div class="rr-tracker-actions">
        <Button size="sm" tone="secondary" onclick={() => (detailsOpen = true)}>Full challenge details</Button>
        {#if isFrozen}
          <span class="rr-frozen-note">Result frozen at {tracker.frozenResult?.completedSeasonKey}. Continued play never changes it.</span>
        {/if}
      </div>
    </section>
  {/if}

  <DialogShell
    open={detailsOpen}
    onOpenChange={(open) => (detailsOpen = open)}
    size="xl"
    layout="sheet"
    grabHandle
    maxWidth="min(56rem, calc(100vw - 1rem))"
    width="min(56rem, calc(100vw - 1rem))"
    closeLabel="Close challenge details"
    contentClass="hs-theme hs-dialog rr-dialog"
    overlayClass="hs-dialog-overlay"
  >
    {#snippet header()}
      <div class="min-w-0">
        <p class="hs-kicker m-0">Rebuild Rush · {presentation.definition.difficulty} · {presentation.expectedLabel} expected</p>
        <h3 class="m-0 font-display text-2xl leading-none font-extrabold uppercase">{presentation.definition.title}</h3>
        <p class="m-0 mt-1 hs-type-label text-[var(--hs-muted)]">{presentation.definition.premise}</p>
      </div>
    {/snippet}

    <div class="rr-dialog-body grid gap-4">
      <section class="rr-dialog-section grid gap-2">
        <div class="rr-dialog-head">
          <h4><Target size={14} aria-hidden="true" /> Mandatory objectives</h4>
          <span>{metCount} / {totalObjectives} met</span>
        </div>
        <ul class="m-0 grid list-none gap-2 p-0">
          {#each tracker.objectives as objective (objective.id)}
            {@const definition = presentation.objectives.find((entry) => entry.id === objective.id)}
            <li class="rr-dialog-row" data-met={objective.met ? 'true' : undefined}>
              {#if objective.met}
                <CheckCircle2 size={16} class="rr-obj-met" aria-hidden="true" />
              {:else}
                <span class="rr-dialog-dot" aria-hidden="true"></span>
              {/if}
              <div class="min-w-0 flex-1">
                <div class="rr-objective-head">
                  <strong>{definition?.label ?? objective.id}</strong>
                  {#if objective.achievedSeasonKey}
                    <span class="hs-mono-num">Earned {objective.achievedSeasonKey}</span>
                  {/if}
                </div>
                <p class="m-0">{definition?.description}</p>
                <p class="m-0 rr-evidence">{objective.detail}</p>
              </div>
            </li>
          {/each}
        </ul>
      </section>

      <section class="rr-dialog-section grid gap-2">
        <div class="rr-dialog-head">
          <h4><Star size={14} aria-hidden="true" /> Optional bonuses (5 pts each)</h4>
          <span>{starsEarned} / {totalStars} stars collected this attempt</span>
        </div>
        <div class="rr-bonus-grid">
          {#each tracker.bonuses as bonus (bonus.id)}
            {@const definition = presentation.bonuses.find((entry) => entry.id === bonus.id)}
            <div class="rr-bonus-card" data-earned={bonus.earned ? 'true' : undefined} data-status={bonus.status}>
              <div class="flex items-baseline justify-between gap-2">
                <strong>{definition?.label ?? bonus.id}</strong>
                <span class="hs-mono-num"
                  >{bonus.earned
                    ? `Earned +${String(bonus.points)}`
                    : `${bonusStatusLabel(bonus.status)} · ${String(bonus.points)} pts`}</span
                >
              </div>
              <p class="m-0">{definition?.description}</p>
              <p class="m-0 rr-evidence">{bonus.detail}</p>
            </div>
          {/each}
        </div>
      </section>

      <section class="rr-dialog-section grid gap-2">
        <div class="rr-dialog-head">
          <h4><Trophy size={14} aria-hidden="true" /> Scoring breakdown</h4>
          <span>{presentation.gradingCategories.reduce((sum, category) => sum + category.maxPoints, 0)} points total</span>
        </div>
        <div class="grid gap-2">
          {#each presentation.gradingCategories as category (category.id)}
            <div class="rr-scoring-row">
              <div class="flex items-baseline justify-between gap-2">
                <strong>{category.label}</strong>
                <span class="hs-mono-num font-bold text-[var(--hs-rim-text)]">{category.maxPoints} pts</span>
              </div>
              <p class="m-0">{category.description}</p>
            </div>
          {/each}
        </div>
        {#if tracker.frozenResult !== null}
          <div class="rr-frozen-score">
            {#each tracker.frozenResult.categories as category (category.id)}
              <div class="flex items-baseline justify-between gap-2">
                <span><strong>{category.label}</strong> — {category.detail}</span>
                <strong class="hs-mono-num">{category.points.toFixed(1)} / {category.maxPoints}</strong>
              </div>
            {/each}
          </div>
        {/if}
      </section>

      <section class="rr-dialog-section grid gap-2">
        <div class="rr-dialog-head">
          <h4><Lock size={14} aria-hidden="true" /> Locked gameplay modifiers</h4>
          <span>Cannot be changed before or during the challenge</span>
        </div>
        <dl class="rr-modifier-grid">
          {#each presentation.lockedModifiers as modifier (modifier.key)}
            <div>
              <dt>{modifier.label}</dt>
              <dd>{modifier.value}</dd>
            </div>
          {/each}
        </dl>
      </section>

      {#if tracker.baseline !== null && currentSnapshot !== null}
        <section class="rr-dialog-section grid gap-2">
          <div class="rr-dialog-head">
            <h4><Users size={14} aria-hidden="true" /> Starting vs. current franchise</h4>
            <span>{tracker.baseline.seasonKey} → {run.seasonKey}</span>
          </div>
          <div class="rr-compare-table">
            <div class="rr-compare-head"><span>Measure</span><span>Start</span><span>Now</span></div>
            <div>
              <span>Payroll</span><span>${(tracker.baseline.payrollDollars / 1_000_000).toFixed(1)}M</span><span
                >${(currentSnapshot.payrollDollars / 1_000_000).toFixed(1)}M</span
              >
            </div>
            <div>
              <span>Cap space</span><span>${(tracker.baseline.capSpaceDollars / 1_000_000).toFixed(1)}M</span><span
                >${(currentSnapshot.capSpaceDollars / 1_000_000).toFixed(1)}M</span
              >
            </div>
            <div>
              <span>Average OVR</span><span>{tracker.baseline.averageOverall.toFixed(1)}</span><span
                >{currentSnapshot.averageOverall.toFixed(1)}</span
              >
            </div>
            <div>
              <span>Future firsts owned</span><span>{tracker.baseline.firstRoundPickCount}</span><span
                >{currentSnapshot.firstRoundPickCount}</span
              >
            </div>
            <div><span>Record / stage</span><span>{tracker.baseline.seasonKey}</span><span>{currentPlayoffLine}</span></div>
          </div>
          <p class="m-0 rr-evidence">{flavor}</p>
        </section>
      {/if}
    </div>
  </DialogShell>
{/if}

<style>
  .rr-compact {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    padding: 0.32rem 0.55rem;
    border: 1px solid color-mix(in oklab, var(--hs-rim) 45%, var(--hs-line));
    border-radius: 0.32rem;
    background: linear-gradient(180deg, color-mix(in oklab, var(--hs-rim) 16%, #141923) 0%, rgb(9 12 17 / 0.9) 100%);
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color 150ms ease,
      transform 150ms ease;
  }
  .rr-compact:hover {
    border-color: var(--hs-rim);
    transform: translateY(-1px);
  }
  .rr-compact:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }
  .rr-compact-mark {
    display: grid;
    place-items: center;
    flex: none;
    width: 1.7rem;
    height: 1.7rem;
    border-radius: 0.3rem;
    background: color-mix(in oklab, var(--hs-rim) 24%, transparent);
    color: var(--hs-rim-text);
  }
  .rr-compact-copy {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
  }
  .rr-compact-title {
    overflow: hidden;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 0.82rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1.05;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .rr-compact-title em {
    color: var(--hs-gold-bright);
    font-style: normal;
  }
  .rr-compact-meta {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.2rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.62rem;
    font-weight: 600;
    line-height: 1.2;
    white-space: nowrap;
  }
  .rr-compact-meta :global(svg) {
    color: var(--hs-gold-bright);
  }
  .rr-compact-chevron {
    flex: none;
    color: var(--hs-muted);
  }
  .rr-tracker {
    display: grid;
    gap: 0.72rem;
    min-width: 0;
    padding: 0.9rem 1rem 1rem;
    border: 1px solid var(--hs-line);
    border-top: 3px solid var(--hs-rim);
    border-radius: var(--hs-radius-lg);
    background:
      radial-gradient(92% 80% at 6% 0%, color-mix(in oklab, var(--hs-rim) 18%, transparent) 0%, transparent 68%),
      linear-gradient(180deg, #141923 0%, var(--hs-surface-1) 100%);
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.05),
      var(--hs-shadow-panel);
  }
  .rr-tracker-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem;
  }
  .rr-tracker-chips {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.35rem;
  }
  .rr-flavor {
    padding: 0.5rem 0.65rem;
    border-left: 3px solid var(--hs-gold-bright);
    background: color-mix(in oklab, var(--hs-gold) 8%, transparent);
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.75rem;
    font-style: italic;
    line-height: 1.4;
  }
  .rr-progress-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem;
  }
  .rr-progress-cell {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }
  .rr-progress-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.7rem;
    font-weight: 600;
  }
  .rr-progress-head span {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }
  .rr-progress-head :global(svg) {
    color: var(--hs-gold-bright);
  }
  .rr-progress-head strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-weight: 700;
    white-space: nowrap;
  }
  .rr-objective-list {
    display: grid;
    gap: 0.45rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .rr-objective-item {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    padding: 0.5rem 0.55rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.35rem;
    background: rgb(8 10 14 / 0.34);
  }
  .rr-objective-item[data-met='true'] {
    border-color: color-mix(in oklab, var(--hs-good) 42%, transparent);
    background: color-mix(in oklab, var(--hs-good) 8%, transparent);
  }
  .rr-obj-icon {
    flex: none;
    margin-top: 0.15rem;
  }
  .rr-obj-met {
    color: var(--hs-good);
  }
  .rr-obj-open {
    color: var(--hs-warn);
  }
  .rr-objective-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.2rem 0.5rem;
  }
  .rr-objective-head strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.76rem;
    font-weight: 700;
  }
  .rr-objective-head span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.65rem;
    font-weight: 600;
  }
  .rr-objective-item p,
  .rr-dialog-row p {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.69rem;
    line-height: 1.38;
  }
  .rr-bonus-block {
    display: grid;
    gap: 0.45rem;
  }
  .rr-bonus-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .rr-stars {
    display: inline-flex;
    align-items: center;
    gap: 0.16rem;
  }
  .rr-star-lit {
    color: var(--hs-gold-bright);
    fill: var(--hs-gold-bright);
  }
  .rr-star-dim {
    color: rgb(243 241 235 / 0.2);
  }
  .rr-bonus-grid {
    display: grid;
    gap: 0.45rem;
    grid-template-columns: minmax(0, 1fr);
  }
  @media (min-width: 620px) {
    .rr-bonus-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .rr-bonus-card {
    min-width: 0;
    padding: 0.45rem 0.55rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.35rem;
    background: rgb(8 10 14 / 0.3);
    opacity: 0.82;
  }
  .rr-bonus-card[data-earned='true'] {
    border-color: color-mix(in oklab, var(--hs-gold) 48%, transparent);
    background: color-mix(in oklab, var(--hs-gold) 10%, transparent);
    opacity: 1;
  }
  .rr-bonus-card strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.72rem;
    font-weight: 700;
  }
  .rr-bonus-card .hs-mono-num {
    flex: none;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.64rem;
    font-weight: 700;
  }
  .rr-bonus-card[data-earned='true'] .hs-mono-num {
    color: var(--hs-gold-bright);
  }
  .rr-bonus-card p {
    margin-top: 0.2rem !important;
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.66rem;
    line-height: 1.35;
  }
  .rr-tracker-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.55rem;
  }
  .rr-frozen-note {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.68rem;
  }
  .rr-dialog-body {
    min-width: 0;
  }
  .rr-dialog-section {
    padding-bottom: 0.85rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .rr-dialog-section:last-child {
    padding-bottom: 0;
    border-bottom: 0;
  }
  .rr-dialog-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.3rem 0.75rem;
  }
  .rr-dialog-head h4 {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 0.95rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }
  .rr-dialog-head h4 :global(svg) {
    color: var(--hs-gold-bright);
  }
  .rr-dialog-head > span {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.68rem;
  }
  .rr-dialog-row {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.35rem;
    background: rgb(8 10 14 / 0.32);
  }
  .rr-dialog-row[data-met='true'] {
    border-color: color-mix(in oklab, var(--hs-good) 40%, transparent);
    background: color-mix(in oklab, var(--hs-good) 8%, transparent);
  }
  .rr-dialog-dot {
    flex: none;
    width: 0.55rem;
    height: 0.55rem;
    margin-top: 0.3rem;
    border-radius: 999px;
    border: 2px solid var(--hs-warn);
  }
  .rr-evidence {
    margin-top: 0.16rem !important;
    color: var(--hs-dim) !important;
    font-style: italic;
  }
  .rr-scoring-row {
    padding: 0.48rem 0.6rem;
    border-left: 2px solid var(--hs-line);
    background: rgb(8 10 14 / 0.28);
  }
  .rr-scoring-row strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.76rem;
    font-weight: 700;
  }
  .rr-scoring-row p {
    margin-top: 0.15rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.68rem;
    line-height: 1.38;
  }
  .rr-frozen-score {
    display: grid;
    gap: 0.35rem;
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.35rem;
    background: rgb(8 10 14 / 0.4);
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.68rem;
  }
  .rr-frozen-score strong {
    color: var(--hs-ink);
  }
  .rr-modifier-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem 0.9rem;
    margin: 0;
  }
  .rr-modifier-grid dt {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.64rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .rr-modifier-grid dd {
    margin: 0.15rem 0 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.74rem;
    font-weight: 700;
  }
  .rr-compare-table {
    display: grid;
    gap: 0.25rem;
    font-family: var(--hs-font-body);
    font-size: 0.72rem;
  }
  .rr-compare-table > div {
    display: grid;
    grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1fr);
    gap: 0.5rem;
    padding: 0.38rem 0.5rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .rr-compare-table > div:last-child {
    border-bottom: 0;
  }
  .rr-compare-table span:nth-child(2),
  .rr-compare-table span:nth-child(3) {
    text-align: right;
  }
  .rr-compare-table .rr-compare-head {
    color: var(--hs-muted);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .rr-compare-table > div:not(.rr-compare-head) span:first-child {
    color: var(--hs-muted);
  }
  .rr-compare-table > div:not(.rr-compare-head) span:last-child {
    color: var(--hs-ink);
    font-weight: 700;
  }
  @media (max-width: 520px) {
    .rr-progress-row {
      grid-template-columns: minmax(0, 1fr);
    }
    .rr-tracker-top {
      flex-direction: column;
    }
    .rr-tracker-chips {
      justify-content: flex-start;
    }
  }
</style>
