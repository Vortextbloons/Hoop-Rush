<script lang="ts">
  import type { RebuildRushChallengeState, UniverseState } from '@hoop-rush/data-contracts';
  import { buildRebuildRushSnapshot } from '@hoop-rush/engine';
  import { CheckCircle2, ChevronRight, Lock, Star, Target, Trophy, Users, XCircle, Zap } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import { rebuildRushPresentationFor, rebuildRushTrackerFor } from './rebuild-rush-presentation.js';
  import RebuildRushStars from './RebuildRushStars.svelte';
  import '../../styles/rebuild-tracker.css';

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
  const houseRules = $derived(tracker?.houseRules ?? []);
  const spotlight = $derived(tracker?.spotlight ?? null);
  const bonusPointsAvailable = $derived(presentation?.bonusPointsTotal ?? 0);
  const houseRulesMet = $derived(houseRules.filter((rule) => rule.satisfied).length);
  function formatObjectiveValue(value: number, target: number): string {
    if (target >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M / $${(target / 1_000_000).toFixed(1)}M`;
    return `${String(value)} / ${String(target)}`;
  }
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
    <Button
      variant="surface"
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
    </Button>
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
              <CheckCircle2 size={15} class="rr-obj-icon text-[var(--hs-good)]" aria-hidden="true" />
            {:else}
              <XCircle size={15} class="rr-obj-icon rr-obj-open" aria-hidden="true" />
            {/if}
            <div class="min-w-0 flex-1">
              <div class="rr-objective-head">
                <strong>{definition?.label ?? objective.id}</strong>
                {#if objective.target > 1 && objective.target !== objective.value}
                  <span class="hs-mono-num">{formatObjectiveValue(objective.value, objective.target)}</span>
                {/if}
              </div>
              <p class="m-0">{objective.detail}</p>
            </div>
          </li>
        {/each}
      </ul>

      {#if houseRules.length > 0}
        <div class="rr-rules-block">
          <div class="rr-bonus-head">
            <span class="hs-label m-0">House rules</span>
            <span class="hs-mono-num hs-type-label font-bold text-[var(--hs-muted)]">{houseRulesMet} / {houseRules.length} satisfied</span>
          </div>
          <ul class="rr-rules-list">
            {#each houseRules as rule (rule.id)}
              <li class="rr-rule-item" data-satisfied={rule.satisfied ? 'true' : undefined}>
                {#if rule.satisfied}
                  <CheckCircle2 size={14} class="rr-obj-icon text-[var(--hs-good)]" aria-hidden="true" />
                {:else}
                  <XCircle size={14} class="rr-obj-icon text-[var(--hs-bad-ink)]" aria-hidden="true" />
                {/if}
                <div class="min-w-0">
                  <strong>{rule.label}</strong>
                  <p class="m-0">{rule.detail}</p>
                </div>
              </li>
            {/each}
          </ul>
        </div>
      {/if}

      {#if spotlight !== null}
        <div class="rr-spotlight-block" data-kind={spotlight.kind}>
          <div class="rr-bonus-head">
            <span class="hs-label m-0">{spotlight.title}</span>
            <span class="hs-type-label text-[var(--hs-muted)]">{spotlight.subtitle}</span>
          </div>
          <div class="rr-spotlight-stats">
            {#each spotlight.stats as stat (stat.label)}
              <div class="rr-spotlight-stat">
                <span>{stat.label}</span>
                <strong>{stat.value}</strong>
              </div>
            {/each}
          </div>
          {#if spotlight.rows.length > 0}
            <ul class="rr-spotlight-rows">
              {#each spotlight.rows as row (row.label)}
                <li data-tone={row.tone ?? 'muted'}>
                  <span class="min-w-0">
                    <strong>{row.label}</strong>
                    {#if row.detail !== undefined}<em>{row.detail}</em>{/if}
                  </span>
                  <span class="hs-mono-num">{row.value}</span>
                </li>
              {/each}
            </ul>
          {/if}
          {#if spotlight.note !== undefined}
            <p class="rr-evidence m-0">{spotlight.note}</p>
          {/if}
        </div>
      {/if}

      <div class="rr-bonus-block">
        <div class="rr-bonus-head">
          <span class="hs-label m-0">Bonus achievements</span>
          <RebuildRushStars earned={starsEarned} total={totalStars} size={13} />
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
                <CheckCircle2 size={16} class="text-[var(--hs-good)]" aria-hidden="true" />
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

      {#if houseRules.length > 0}
        <section class="rr-dialog-section grid gap-2">
          <div class="rr-dialog-head">
            <h4><Lock size={14} aria-hidden="true" /> House rules</h4>
            <span>{houseRulesMet} / {houseRules.length} satisfied</span>
          </div>
          <ul class="m-0 grid list-none gap-2 p-0">
            {#each houseRules as rule (rule.id)}
              <li class="rr-dialog-row" data-met={rule.satisfied ? 'true' : undefined}>
                {#if rule.satisfied}
                  <CheckCircle2 size={16} class="text-[var(--hs-good)]" aria-hidden="true" />
                {:else}
                  <XCircle size={16} class="text-[var(--hs-bad-ink)]" aria-hidden="true" />
                {/if}
                <div class="min-w-0 flex-1">
                  <div class="rr-objective-head">
                    <strong>{rule.label}</strong>
                    <span class="hs-mono-num">{rule.satisfied ? 'Satisfied' : 'Action required'}</span>
                  </div>
                  <p class="m-0 rr-evidence">{rule.detail}</p>
                </div>
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      {#if spotlight !== null}
        <section class="rr-dialog-section grid gap-2">
          <div class="rr-dialog-head">
            <h4><Trophy size={14} aria-hidden="true" /> {spotlight.title}</h4>
            <span>{spotlight.subtitle}</span>
          </div>
          <div class="rr-spotlight-stats">
            {#each spotlight.stats as stat (stat.label)}
              <div class="rr-spotlight-stat">
                <span>{stat.label}</span>
                <strong>{stat.value}</strong>
              </div>
            {/each}
          </div>
          {#if spotlight.rows.length > 0}
            <ul class="rr-spotlight-rows">
              {#each spotlight.rows as row (row.label)}
                <li data-tone={row.tone ?? 'muted'}>
                  <span class="min-w-0">
                    <strong>{row.label}</strong>
                    {#if row.detail !== undefined}<em>{row.detail}</em>{/if}
                  </span>
                  <span class="hs-mono-num">{row.value}</span>
                </li>
              {/each}
            </ul>
          {/if}
          {#if spotlight.note !== undefined}
            <p class="rr-evidence m-0">{spotlight.note}</p>
          {/if}
        </section>
      {/if}

      <section class="rr-dialog-section grid gap-2">
        <div class="rr-dialog-head">
          <h4><Star size={14} aria-hidden="true" /> Optional bonuses ({bonusPointsAvailable} pts available)</h4>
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
        <StatGrid class="rr-modifier-grid" columns={2} mobile={2} gap="sm">
          {#each presentation.lockedModifiers as modifier (modifier.key)}
            <StatTile label={modifier.label} value={modifier.value} size="sm" variant="compact" />
          {/each}
        </StatGrid>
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
