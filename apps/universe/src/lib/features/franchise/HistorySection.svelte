<script lang="ts">
  import { UNIVERSE_MAX_HISTORY_SEASONS } from '@hoop-rush/data-contracts';
  import type { HotSeatOutcomeView } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import type { FranchiseController } from '#lib/franchise/app-controller.svelte.ts';
  import { careerRecordOf, historyRows, recordForTeam, seasonIndexOf } from './view-models.ts';

  let { controller }: { controller: FranchiseController } = $props();

  const run = $derived(controller.state);
  const rows = $derived(run === null ? [] : historyRows(run));
  const career = $derived(run === null ? { wins: 0, losses: 0 } : careerRecordOf(run));
  const titles = $derived((run?.history ?? []).filter((archive) => archive.championTeamId === run?.userTeamId).length);
  const currentRecord = $derived(run === null ? { wins: 0, losses: 0 } : recordForTeam(run.season.games, run.userTeamId));
  const recentTransactions = $derived((run?.leagueTransactions ?? []).slice(-8).reverse());
  const historyCapped = $derived(rows.length >= UNIVERSE_MAX_HISTORY_SEASONS);

  let outcome = $state<HotSeatOutcomeView | null>(null);
  let outcomeError = $state<string | null>(null);

  $effect(() => {
    const revision = controller.state?.revision;
    if (revision === undefined) return;
    void loadOutcome(revision);
  });

  async function loadOutcome(revision: number): Promise<void> {
    outcomeError = null;
    try {
      const view = await controller.query('outcomeView');
      if (controller.state?.revision !== revision) return;
      outcome = view;
    } catch (error) {
      if (controller.state?.revision === revision) {
        outcomeError = error instanceof Error ? error.message : 'Outcome report could not be loaded.';
      }
    }
  }
</script>

{#if run !== null}
  <div class="grid gap-4">
    <dl class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatTile label="Career record" value={`${career.wins}-${career.losses}`} surface="tile" />
      <StatTile label="Championships" value={titles} surface="tile" />
      <StatTile label="Seasons played" value={seasonIndexOf(run) - 1} note={`Now in season ${seasonIndexOf(run)}`} surface="tile" />
      <StatTile label="Current season" value={`${currentRecord.wins}-${currentRecord.losses}`} note={run.seasonKey} surface="tile" />
    </dl>

    {#if outcomeError !== null}
      <Alert tone="warning" title="Outcome report unavailable">{outcomeError}</Alert>
    {:else if outcome !== null && (outcome.frozen || outcome.graded || outcome.finalAssessment !== null)}
      <Panel as="section" padding="md" aria-label="Outcome report">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <h3 class="font-display text-xl font-bold tracking-tight uppercase">
              Grade {outcome.reportCard.grade} · {Math.round(outcome.reportCard.score)}
            </h3>
            <p class="mt-1 font-semibold">{outcome.reportCard.headline}</p>
            <p class="mt-1 max-w-2xl text-sm text-muted-foreground">{outcome.reportCard.summary}</p>
            {#if outcome.reportCard.mandateEvidence}
              <p class="mt-1 max-w-2xl text-sm text-muted-foreground">{outcome.reportCard.mandateEvidence}</p>
            {/if}
            {#if outcome.reportCard.gradeNote}
              <p class="mt-1 max-w-2xl text-sm text-muted-foreground">{outcome.reportCard.gradeNote}</p>
            {/if}
          </div>
          <span class="flex flex-wrap gap-1.5">
            {#if outcome.frozen}<Badge tone="positive">Frozen</Badge>{/if}
            {#if outcome.graded}<Badge tone="accent">Graded</Badge>{/if}
            {#if outcome.reportCard.mandateMet}<Badge tone="positive">Mandate met</Badge>{:else}<Badge tone="neutral">Mandate missed</Badge
              >{/if}
            {#if outcome.finalAssessment !== null}
              <Badge tone="neutral"
                >{outcome.finalAssessment.seatStatus.replaceAll('-', ' ')} · warning {outcome.finalAssessment.warningLevel}/4</Badge
              >
            {/if}
          </span>
        </div>
        {#if outcome.finalAssessment !== null}
          <p class="mt-2 text-sm text-muted-foreground">
            {outcome.finalAssessment.headline} — {outcome.finalAssessment.summary}
          </p>
        {/if}
        {#if outcome.assessments.length > 0}
          <ul class="mt-3 grid gap-1.5">
            {#each outcome.assessments.slice(-4).reverse() as assessment (assessment.assessmentId)}
              <li class="flex flex-wrap items-center gap-2 text-sm">
                <Badge tone="neutral">{assessment.seasonKey}</Badge>
                <span class="font-semibold">Grade {assessment.grade} · {Math.round(assessment.score)}</span>
                <span class="text-muted-foreground">{assessment.headline}</span>
                {#if assessment.mandateMet}<Badge tone="positive">Mandate met</Badge>{/if}
              </li>
            {/each}
          </ul>
        {/if}
        {#if outcome.canContinue}
          <p class="mt-2 text-sm text-muted-foreground">This run can continue ungraded beyond the frozen report.</p>
        {/if}
      </Panel>
    {/if}

    <Panel as="section" padding="md" aria-label="Season history">
      <h3 class="font-display text-xl font-bold tracking-tight uppercase">Season by season</h3>
      <p class="mt-1 text-sm text-muted-foreground">
        Recorded replays appear on Home right after you sim a single game and clear on reload; the stored box scores are the permanent
        record and are never resimulated from current rosters.
      </p>
      {#if historyCapped}
        <p class="mt-1 text-sm text-muted-foreground">
          History keeps the most recent {UNIVERSE_MAX_HISTORY_SEASONS} seasons in full detail; older seasons roll into career totals.
        </p>
      {/if}
      {#if rows.length === 0}
        <EmptyState
          title="First season in progress"
          message="Completed seasons are archived here with their record, finish, and champion."
          surface="none"
        />
      {:else}
        <div class="table-scroll mt-3">
          <table>
            <caption class="sr-only">Completed seasons</caption>
            <thead>
              <tr><th scope="col">Season</th><th scope="col">Record</th><th scope="col">Playoff finish</th><th scope="col">Champion</th></tr
              >
            </thead>
            <tbody>
              {#each rows as row (row.seasonKey)}
                <tr>
                  <td>{row.seasonKey}</td>
                  <td>{row.recordLabel}</td>
                  <td>
                    {row.finishLabel}
                    {#if row.isUserChampion}<Badge tone="positive">You</Badge>{/if}
                  </td>
                  <td>{row.championName ?? '—'}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </Panel>

    {#if recentTransactions.length > 0}
      <Panel as="section" padding="md" aria-label="League transactions">
        <h3 class="font-display text-xl font-bold tracking-tight uppercase">Recent league trades</h3>
        <ul class="tx-list">
          {#each recentTransactions as tx (tx.transactionId)}
            <li>
              <span class="font-semibold">{tx.teamAName} ↔ {tx.teamBName}</span>
              <span class="block text-sm text-muted-foreground">
                {tx.teamAName} sent {tx.teamAOutgoingPlayerNames.join(', ') || 'picks'}
                {#if tx.teamAOutgoingAssetLabels.length > 0}({tx.teamAOutgoingAssetLabels.join(', ')}){/if}
                · {tx.teamBName} sent {tx.teamBOutgoingPlayerNames.join(', ') || 'picks'}
                {#if tx.teamBOutgoingAssetLabels.length > 0}({tx.teamBOutgoingAssetLabels.join(', ')}){/if}
              </span>
            </li>
          {/each}
        </ul>
      </Panel>
    {/if}
  </div>
{/if}

<style>
  .tx-list {
    display: grid;
    gap: 0.375rem;
    list-style: none;
    margin: 0.75rem 0 0;
    padding: 0;
  }
  .tx-list li {
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-control-radius-sm);
    padding: 0.5rem 0.75rem;
  }
</style>
