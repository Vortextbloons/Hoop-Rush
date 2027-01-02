<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import { buildRebuildRushTracker, rebuildRushDefinitionForState } from '@hoop-rush/engine';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { FranchiseController } from '#lib/franchise/app-controller.svelte.ts';
  import { formatDollars, rebuildTrackerRows } from '#lib/features/franchise/view-models.ts';

  let { controller, run }: { controller: FranchiseController; run: UniverseState } = $props();

  const definition = $derived(rebuildRushDefinitionForState(run));
  const tracker = $derived(definition === null ? null : buildRebuildRushTracker(run, definition));
  const rows = $derived(tracker === null ? null : rebuildTrackerRows(tracker, definition));
  const frozen = $derived(run.challenge?.frozenResult ?? null);
  const canContinue = $derived(run.status === 'completed' && frozen !== null);

  function bonusTone(status: string, earned: boolean): 'positive' | 'accent' | 'neutral' | 'negative' {
    if (earned) return 'positive';
    if (status === 'permanently-missed') return 'negative';
    if (status === 'on-track') return 'accent';
    return 'neutral';
  }
</script>

{#if run.challenge !== undefined}
  <div class="grid gap-4">
    <Panel as="section" padding="md" aria-label="Rebuild Rush tracker">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h3 class="font-display text-2xl font-bold tracking-tight uppercase">
            {definition?.title ?? 'Rebuild Rush'}
          </h3>
          <p class="mt-1 max-w-2xl text-sm text-muted-foreground">
            {definition?.tagline ?? ''}
            No season deadline — the clock is open-ended. Your grade freezes the moment every objective is met at once.
          </p>
        </div>
        <div class="flex flex-wrap gap-1.5">
          <Badge tone="accent">Season {rows?.seasonsTaken ?? 1} elapsed</Badge>
          {#if rows !== null}
            <Badge tone="neutral">Speed {rows.speedPoints}/{rows.speedMaxPoints}</Badge>
            <Badge tone={rows.objectivesMet === rows.objectives.length ? 'positive' : 'neutral'}>
              Objectives {rows.objectivesMet}/{rows.objectives.length}
            </Badge>
            <Badge tone="neutral">Bonuses {rows.bonusesEarned} (+{rows.bonusPointsEarned} pts)</Badge>
          {/if}
        </div>
      </div>
      <p class="mt-2 text-sm text-muted-foreground">
        Rules are locked by this scenario — every Universe setting holds its challenge value for the whole rebuild.
      </p>

      {#if tracker?.spotlight !== null && tracker?.spotlight !== undefined}
        <div class="spotlight mt-3">
          <p class="font-semibold">{tracker.spotlight.title}</p>
          <p class="text-sm text-muted-foreground">{tracker.spotlight.subtitle}</p>
          <dl class="spotlight-stats">
            {#each tracker.spotlight.stats as stat (stat.label)}
              <div>
                <dt>{stat.label}</dt>
                <dd>{stat.value}</dd>
              </div>
            {/each}
          </dl>
          <ul class="spotlight-rows">
            {#each tracker.spotlight.rows as row (row.label + row.value)}
              <li data-tone={row.tone ?? 'muted'}>
                <span class="font-semibold">{row.label}: {row.value}</span>
                {#if row.detail !== undefined}<span class="block text-sm text-muted-foreground">{row.detail}</span>{/if}
              </li>
            {/each}
          </ul>
        </div>
      {/if}

      {#if rows === null}
        <p class="mt-3 text-sm text-muted-foreground">
          Tracker details are unavailable for this attempt's content version. Objective progress still lives in your save.
        </p>
      {:else}
        <div class="tracker-grid mt-4">
          <div>
            <h4 class="font-display text-lg font-bold tracking-tight uppercase">Objectives</h4>
            <ul class="tracker-list">
              {#each rows.objectives as objective (objective.id)}
                <li data-met={objective.met || undefined}>
                  <span class="min-w-0 flex-1">
                    <span class="font-semibold">{objective.label}</span>
                    <span class="block text-sm text-muted-foreground">{objective.detail}</span>
                  </span>
                  <Badge tone={objective.met ? 'positive' : 'neutral'}>
                    {objective.met ? 'Met' : `${objective.value}/${objective.target}`}
                  </Badge>
                </li>
              {/each}
            </ul>
          </div>
          <div>
            <h4 class="font-display text-lg font-bold tracking-tight uppercase">Bonuses</h4>
            {#if rows.bonuses.length === 0}
              <p class="mt-2 text-sm text-muted-foreground">This scenario has no bonus objectives.</p>
            {:else}
              <ul class="tracker-list">
                {#each rows.bonuses as bonus (bonus.id)}
                  <li>
                    <span class="min-w-0 flex-1">
                      <span class="font-semibold">{bonus.label}</span> <span class="text-sm text-muted-foreground">(+{bonus.points})</span>
                      <span class="block text-sm text-muted-foreground">{bonus.detail}</span>
                    </span>
                    <Badge tone={bonusTone(bonus.status, bonus.earned)}>
                      {bonus.earned ? 'Earned' : bonus.status.replaceAll('-', ' ')}
                    </Badge>
                  </li>
                {/each}
              </ul>
            {/if}
            <h4 class="font-display mt-4 text-lg font-bold tracking-tight uppercase">House rules</h4>
            {#if rows.houseRules.length === 0}
              <p class="mt-2 text-sm text-muted-foreground">No standing restrictions on this rebuild.</p>
            {:else}
              <ul class="tracker-list">
                {#each rows.houseRules as rule (rule.id)}
                  <li>
                    <span class="min-w-0 flex-1">
                      <span class="font-semibold">{rule.label}</span>
                      <span class="block text-sm text-muted-foreground">{rule.detail}</span>
                    </span>
                    <Badge tone={rule.violated ? 'negative' : 'positive'}>
                      {rule.violated ? 'Violated' : 'Honored'}
                    </Badge>
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        </div>
      {/if}
    </Panel>

    {#if frozen !== null}
      <Panel as="section" padding="md" aria-label="Rebuild Rush report">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="min-w-0">
            <p class="font-display text-5xl font-extrabold tracking-tight">{frozen.grade}</p>
            <h3 class="font-display mt-1 text-2xl font-bold tracking-tight uppercase">
              {frozen.gradeTitle} · {Math.round(frozen.score)}/100
            </h3>
            <p class="mt-1 text-sm text-muted-foreground">
              Completed in {frozen.seasonsTaken}
              {frozen.seasonsTaken === 1 ? 'season' : 'seasons'} ({frozen.completedSeasonKey}). This grade is frozen — it stays on your
              scenario record even if you keep playing.
            </p>
          </div>
          <span class="flex flex-wrap gap-2">
            {#if canContinue}
              <Button
                tone="primary"
                disabled={controller.isBusy}
                onclick={() => void controller.dispatch({ type: 'continue-hot-seat-run' }, 'Continuing ungraded')}
              >
                Continue ungraded
              </Button>
            {/if}
            <Button
              variant="surface"
              disabled={controller.isBusy}
              onclick={() => void controller.startRebuildScenario(run.challenge!.scenarioId, `${frozen.grade} rebuild — take two`)}
            >
              Replay scenario
            </Button>
          </span>
        </div>

        <div class="report-grid mt-4">
          <div>
            <h4 class="font-display text-lg font-bold tracking-tight uppercase">Grading breakdown</h4>
            <ul class="score-list">
              {#each frozen.categories as category (category.id)}
                <li>
                  <span class="flex-1">{category.label}</span>
                  <span class="font-mono">{Math.round(category.points)}/{Math.round(category.maxPoints)}</span>
                </li>
                <li class="score-bar-row">
                  <span
                    class="score-bar"
                    style={`width: ${category.maxPoints > 0 ? Math.min(100, (category.points / category.maxPoints) * 100) : 0}%`}
                  ></span>
                </li>
                <li class="score-detail">{category.detail}</li>
              {/each}
            </ul>
          </div>
          <div>
            <h4 class="font-display text-lg font-bold tracking-tight uppercase">Season timeline</h4>
            <ol class="timeline-list">
              {#each frozen.timeline as entry (entry.seasonKey)}
                <li>
                  <strong>{entry.seasonKey}</strong> — {entry.wins}-{entry.losses} · {entry.playoffFinish.replaceAll('-', ' ')}
                  {#if entry.champion}<Badge tone="positive">Champion</Badge>{/if}
                  <span class="block text-sm text-muted-foreground">{entry.headline}</span>
                </li>
              {/each}
            </ol>
            <p class="mt-3 text-sm text-muted-foreground">
              From {frozen.before.wins}-{frozen.before.losses} on {formatDollars(frozen.before.payrollDollars)} payroll to {frozen.after
                .wins}-{frozen.after.losses} on {formatDollars(frozen.after.payrollDollars)} · {frozen.after.firstRoundPickCount} first-round
              pick{frozen.after.firstRoundPickCount === 1 ? '' : 's'} held at the end.
            </p>
            {#if frozen.highlights.length > 0}
              <ul class="mt-2 grid gap-1">
                {#each frozen.highlights as highlight (highlight)}
                  <li class="text-sm">★ {highlight}</li>
                {/each}
              </ul>
            {/if}
          </div>
        </div>
      </Panel>
    {/if}
  </div>
{/if}

<style>
  .spotlight {
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-panel-radius);
    padding: 0.75rem;
  }
  .spotlight-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.5rem;
    margin: 0.5rem 0 0;
  }
  .spotlight-stats dt {
    font-size: 0.75rem;
    color: var(--color-muted-foreground);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .spotlight-stats dd {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 700;
  }
  .spotlight-rows,
  .tracker-list,
  .timeline-list {
    display: grid;
    gap: 0.375rem;
    list-style: none;
    margin: 0.75rem 0 0;
    padding: 0;
  }
  .spotlight-rows li,
  .tracker-list li,
  .timeline-list li {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-control-radius-sm);
    padding: 0.5rem 0.75rem;
  }
  .timeline-list li {
    display: block;
  }
  .tracker-list li[data-met] {
    border-color: color-mix(in oklab, var(--color-positive) 45%, var(--color-line-soft));
  }
  .tracker-grid,
  .report-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(17rem, 1fr));
    gap: 1rem;
  }
  .score-list {
    display: grid;
    gap: 0.25rem;
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
  }
  .score-list li {
    display: flex;
    align-items: baseline;
    gap: 0.5rem;
    font-size: 0.9375rem;
  }
  .score-list .font-mono {
    font-family: var(--font-mono);
  }
  .score-bar-row {
    height: 0.375rem;
    border-radius: 999px;
    background: var(--color-surface-3);
    overflow: hidden;
  }
  .score-bar {
    display: block;
    height: 100%;
    background: var(--mode-rebuild, var(--color-primary));
  }
  .score-detail {
    color: var(--color-muted-foreground);
    font-size: 0.8125rem;
  }
</style>
