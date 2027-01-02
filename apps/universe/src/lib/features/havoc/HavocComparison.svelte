<script lang="ts">
  import type { HavocMutationDefinition } from '@hoop-rush/data-contracts';
  import Badge from '../../components/ui/Badge.svelte';
  import Button from '../../components/ui/Button.svelte';
  import Panel from '../../components/ui/Panel.svelte';
  import EmptyState from '../../components/ui/EmptyState.svelte';
  import type { HavocController } from './havoc-controller.svelte.ts';
  import { comparisonToView, havocComparisonSource, mutatedFiveFromState } from './havoc-view-models.ts';

  let { controller, definitions = [] }: { controller: HavocController; definitions?: readonly HavocMutationDefinition[] } = $props();

  const state = $derived(controller.state);
  const view = $derived(comparisonToView(havocComparisonSource(state, controller.summary), state, definitions));
  const five = $derived(mutatedFiveFromState(state, definitions));
  const regularDone = $derived((state?.revealedThroughRound ?? 0) >= 82);
</script>

<Panel as="section" padding="md" aria-label="Power-off comparison" class="comparison-panel">
  <div class="head">
    <div>
      <h3 class="font-display text-xl font-bold uppercase">Power-off comparison</h3>
      <p class="muted">
        Replay all 82 of your games with the same opponents, schedule, and seeds — but with your five playing as their unmutated selves. The
        baseline never touches your league standings, stats, or box scores; it only answers one question: what did the powers actually buy
        you?
      </p>
    </div>
    <Badge tone={view.isComplete ? 'positive' : 'neutral'}>{view.statusLabel}</Badge>
  </div>

  {#if five.length > 0}
    <h4 class="font-display subhead">Your mutated five</h4>
    <ul class="five">
      {#each five as entry (entry.slotIndex)}
        <li>
          <span class="five-slot">{entry.slot}</span>
          <span class="five-name">{entry.displayName}</span>
          <span class="five-mutations">{entry.mutationNames.join(' · ') || 'No mutations'}</span>
        </li>
      {/each}
    </ul>
  {/if}

  {#if view.isComplete}
    <dl class="facts" aria-label="Mutated versus baseline summary">
      <div>
        <dt>Mutated record</dt>
        <dd>{view.mutatedRecord}</dd>
      </div>
      <div>
        <dt>Baseline record</dt>
        <dd>{view.baselineRecord}</dd>
      </div>
      <div>
        <dt>Wins delta</dt>
        <dd>{view.winsDeltaLabel}</dd>
      </div>
      <div>
        <dt>Point differential delta</dt>
        <dd>{view.differentialDeltaLabel}</dd>
      </div>
      <div>
        <dt>Matched games</dt>
        <dd>{view.gamesCount}</dd>
      </div>
      <div>
        <dt>Flips</dt>
        <dd>{view.mutatedWinBaselineLoss} won only mutated · {view.baselineWinMutatedLoss} won only baseline</dd>
      </div>
    </dl>

    <div class="table-scroll">
      <table class="compare-table">
        <caption class="sr-only">Per-player mutated versus baseline production over 82 games</caption>
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col">Mutations</th>
            <th scope="col" class="num">PPG mut</th>
            <th scope="col" class="num">PPG base</th>
            <th scope="col" class="num">Δ</th>
            <th scope="col" class="num">RPG mut</th>
            <th scope="col" class="num">RPG base</th>
            <th scope="col" class="num">Δ</th>
            <th scope="col" class="num">APG mut</th>
            <th scope="col" class="num">APG base</th>
            <th scope="col" class="num">Δ</th>
          </tr>
        </thead>
        <tbody>
          {#each view.participants as p (p.slotIndex)}
            <tr>
              <td class="player-name">{p.displayName} <span class="muted">({p.slot})</span></td>
              <td>{p.mutationNames.join(' · ') || '—'}</td>
              <td class="num">{p.ppgMutated}</td>
              <td class="num">{p.ppgBaseline}</td>
              <td class="num delta">{p.deltaPpg}</td>
              <td class="num">{p.rpgMutated}</td>
              <td class="num">{p.rpgBaseline}</td>
              <td class="num delta">{p.deltaRpg}</td>
              <td class="num">{p.apgMutated}</td>
              <td class="num">{p.apgBaseline}</td>
              <td class="num delta">{p.deltaApg}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else if view.status === 'unavailable'}
    <EmptyState
      title="No power-off comparison for this run"
      message="This run was created with the comparison baseline disabled, so there is no unmutated replay to compare against."
    />
  {:else}
    <div class="run-row">
      {#if regularDone}
        <p class="muted">The regular season is complete. Run the same 82 games power-off to see what the mutations were worth.</p>
      {:else}
        <p class="muted">
          Available once the regular season is complete ({state?.revealedThroughRound ?? 0} of 82 rounds revealed). It never runs on its own.
        </p>
      {/if}
      <Button
        tone="primary"
        size="sm"
        loading={controller.busy}
        disabled={!view.canRun || controller.busy}
        onclick={() => controller.runPowerOffComparison()}
        aria-label="Run power-off comparison"
      >
        Run power-off comparison
      </Button>
    </div>
  {/if}
</Panel>

<style>
  .head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.75rem;
    align-items: start;
  }
  .muted {
    color: var(--color-muted-foreground);
    margin: 0.25rem 0 0;
    max-width: 46rem;
  }
  .subhead {
    margin: 1rem 0 0.5rem;
    font-size: 1rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .five {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }
  .five li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.75rem;
    align-items: baseline;
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-panel-radius);
    padding: 0.5rem 0.75rem;
    background: var(--color-surface-1);
  }
  .five-slot {
    font-family: var(--font-display);
    font-weight: 800;
    color: var(--mode-accent, var(--color-primary));
  }
  .five-name {
    font-weight: 700;
  }
  .five-mutations {
    color: var(--color-muted-foreground);
    font-size: 0.875rem;
  }
  .facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0.75rem;
    margin: 1rem 0;
  }
  .facts dt {
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .facts dd {
    margin: 0.125rem 0 0;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .table-scroll {
    overflow-x: auto;
  }
  .compare-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9375rem;
    font-variant-numeric: tabular-nums;
  }
  .compare-table th {
    padding: 0.5rem 0.75rem;
    border-bottom: 1px solid var(--color-line-strong);
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-align: left;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .compare-table td {
    padding: 0.5rem 0.75rem;
    border-bottom: 1px solid var(--color-line-soft);
    white-space: nowrap;
  }
  .compare-table .num {
    text-align: right;
  }
  .compare-table .delta {
    font-weight: 700;
    color: var(--mode-accent, var(--color-primary));
  }
  .player-name {
    font-weight: 600;
  }
  .run-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem 1.25rem;
    margin-top: 1rem;
  }
  .run-row p {
    flex: 1 1 16rem;
    margin: 0;
  }
</style>
