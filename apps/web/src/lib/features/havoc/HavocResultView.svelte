<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { resolve } from '$app/paths';
  import { ArrowRight } from '@lucide/svelte';
  import type { HavocResultState } from './havoc-result-state.svelte.js';
  import HavocComparisonView from './HavocComparisonView.svelte';
  import HavocLineupLock from './HavocLineupLock.svelte';
  import HavocSquadReport from './HavocSquadReport.svelte';
  import HavocComparisonChart from './HavocComparisonChart.svelte';
  import HavocGameDetail from './HavocGameDetail.svelte';
  import AchievementReveal from '#lib/features/profile/AchievementReveal.svelte';
  import { havocRecordLabel, havocDeltaTitle, formatSignedPoints } from './havoc-presentation';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import ActionRow from '#lib/components/ui/ActionRow.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import ResultScreen from '#lib/components/screens/ResultScreen.svelte';
  import ResultHero from '#lib/components/screens/ResultHero.svelte';
  import SeasonSimSurface from '#lib/components/basketball/SeasonSimSurface.svelte';
  import { buildHavocCalendar } from './havoc-calendar.js';
  let { state: resultState }: { state: HavocResultState } = $props();
  const run = $derived(resultState.run);
  const comparison = $derived(resultState.comparison);
  let gameDetailsOpen = $state(false);
  let selectedGame = $state<number | null>(null);
  const completed = $derived(
    resultState.progress?.variant === 'normal'
      ? resultState.progress.gamesCompleted
      : resultState.normalGamesCompleted,
  );
  // Comparison results stay hidden until all 82 finish, so pending tiles are
  // marked played without a score or outcome.
  const pendingCalendar = $derived(
    buildHavocCalendar({
      summaries: [],
      throughGame: completed,
      justPlayedGameNumber:
        resultState.progress?.variant === 'normal' ? resultState.progress.latestGameNumber : null,
    }),
  );
</script>

{#snippet promptPanel(title: string, description: string | null, href: string, label: string)}
  <Panel padding="md">
    <SectionHeading {title} {description} level={1} size="lg" align="start" />
    <ActionRow class="mt-6">
      {#snippet primary()}
        <ActionLink {href}>{label}</ActionLink>
      {/snippet}
    </ActionRow>
  </Panel>
{/snippet}

<PageShell as="section" width="xl" padding="lg" data-havoc-result>
  {#if resultState.loading}<p class="text-sm text-muted-foreground" aria-live="polite">
      Opening your season report…
    </p>
  {:else if run === null || run.phase === 'draft'}
    {@render promptPanel('Your story starts here.', null, resolve('havoc/'), 'Draft your squad')}
  {:else if !resultState.havocSeasonComplete}
    {@render promptPanel(
      'Season in progress.',
      'Your report arrives after both 82-game seasons: with powers, then the same schedule without them.',
      resolve('havoc/run/'),
      'Resume season',
    )}
  {:else if !resultState.comparisonComplete && run.comparisonStatus !== 'unsupported'}
    <div data-havoc-comparison-pending aria-busy={resultState.busy}>
      <SectionHeading
        eyebrow="One last thing"
        title="The powers. The proof."
        description="We're playing the same season without powers. Both results will be revealed together."
        level={1}
        size="lg"
        align="start"
      />
      <div class="mt-6">
        <SeasonSimSurface
          eyebrow="Report preparation"
          title="Playing the comparison season"
          metrics={[
            { label: 'With powers', value: havocRecordLabel(run.havocWins, run.havocLosses) },
            { label: 'Comparison pass', value: `${String(completed)} / 82 played` },
          ]}
          statusLabel={completed >= 82
            ? 'Comparison season complete'
            : `Game ${String(completed + 1)} of 82`}
          months={pendingCalendar.months}
          games={pendingCalendar.games}
          label="Comparison season schedule"
          simulating={resultState.busy}
          onStop={resultState.busy ? () => void resultState.cancelComparison() : undefined}
          stopRequested={resultState.cancelling}
          stopLabel="Pause"
        >
          {#snippet simActions()}
            {#if !resultState.busy}
              <Button data-havoc-run-normal onclick={() => void resultState.runNormalSeason()}>
                Finish season report
              </Button>
            {/if}
          {/snippet}
        </SeasonSimSurface>
      </div>
    </div>
  {:else}
    <ResultScreen
      eyebrow="Hoop Havoc · Season report"
      title={comparison !== null && resultState.comparisonComplete
        ? havocDeltaTitle(comparison.winsGained)
        : 'Season complete'}
    >
      {#snippet hero()}
        <ResultHero
          score={havocRecordLabel(run.havocWins, run.havocLosses)}
          caption="With powers"
          meta={comparison !== null && resultState.comparisonComplete
            ? `Without powers ${havocRecordLabel(
                comparison.normal.wins,
                comparison.normal.losses,
              )} · Wins delta ${formatSignedPoints(comparison.winsGained)}`
            : null}
          secondary={run.perfectSeason
            ? '82 wins. Zero losses. Perfect season challenge cleared.'
            : '82 games complete. See how your five finished.'}
          data-havoc-final-record
          data-havoc-result-objective
        />
      {/snippet}

      <AchievementReveal bindingId={`havoc:${run.runId}`} />

      {#if run.comparisonStatus === 'unsupported'}
        <Alert tone="warning" data-havoc-comparison-unsupported>
          This saved season uses older rules. Its results are preserved, but a matching comparison
          is unavailable.
        </Alert>
        {#if resultState.report !== null}<StatGrid class="mt-4" columns={4} mobile={2}>
            <StatTile
              label="Average score margin"
              size="sm"
              valueClass="font-sans text-base font-bold"
              value={(
                resultState.report.havoc.differential / resultState.report.havoc.games
              ).toFixed(1)}
            />
            <StatTile
              label="Direct power points"
              size="sm"
              valueClass="font-sans text-base font-bold"
              value={resultState.report.directMutationPoints}
            />
          </StatGrid>{/if}
      {/if}

      {#if comparison !== null && resultState.comparisonComplete}
        <p class="text-xs text-muted-foreground">
          Same squad, opponents and seeds. Deltas compare the two seasons; individual abilities
          can't be isolated from them.
        </p>
        <StatGrid class="mt-4" columns={4} mobile={2}>
          <StatTile
            label="Scored / game"
            size="sm"
            valueClass="font-sans text-base font-bold"
            value={`${comparison.havoc.averagePointsFor.toFixed(1)} / ${comparison.normal.averagePointsFor.toFixed(1)}`}
          />
          <StatTile
            label="Allowed / game"
            size="sm"
            valueClass="font-sans text-base font-bold"
            value={`${comparison.havoc.averagePointsAgainst.toFixed(1)} / ${comparison.normal.averagePointsAgainst.toFixed(1)}`}
          />
          <StatTile
            label="Margin delta / game"
            size="sm"
            valueClass="font-sans text-base font-bold"
            value={formatSignedPoints(
              Number((comparison.differentialDelta / comparison.havoc.games).toFixed(1)),
            )}
          />
          <StatTile
            label="Direct power points"
            size="sm"
            valueClass="font-sans text-base font-bold"
            value={resultState.report?.directMutationPoints ??
              comparison.mutations.reduce((sum, power) => sum + power.pointsDelta, 0)}
            data-havoc-direct-mutation-points
          />
        </StatGrid>
        <HavocSquadReport {comparison} lineup={run.lineup} />
        <Disclosure summary="Your season, game by game · 82 matched results">
          <HavocComparisonChart
            {comparison}
            {selectedGame}
            onSelect={(gameNumber) => {
              selectedGame = gameNumber;
              gameDetailsOpen = true;
            }}
          />
        </Disclosure>
      {:else}
        <HavocLineupLock slots={run.lineup} />
      {/if}

      <ActionRow class="mt-2">
        {#snippet primary()}
          <ActionLink href={resolve('havoc/')}>
            Draft another squad <ArrowRight size={18} />
          </ActionLink>
        {/snippet}
        {#snippet tertiary()}
          <ActionLink tone="ghost" href={resolve('havoc/history/')}>Run history</ActionLink>
        {/snippet}
      </ActionRow>

      {#if comparison !== null && resultState.comparisonComplete}
        <div class="mt-6">
          <HavocComparisonView {comparison} showChart={false} />
        </div>
      {/if}

      <div>
        <ActionLink tone="ghost" href={resolve('/havoc/history/[runId]', { runId: run.runId })}>
          Open full saved report
        </ActionLink>
      </div>
    </ResultScreen>
  {/if}
  {#if resultState.error !== null}<Alert class="mt-4" tone="danger">{resultState.error}</Alert>{/if}
  {#if resultState.notice !== null}<Alert class="mt-4" tone="info">{resultState.notice}</Alert>{/if}
</PageShell>
<DialogShell
  open={gameDetailsOpen}
  onOpenChange={(value) => (gameDetailsOpen = value)}
  size="lg"
  layout="center"
  zLayer="top"
  closeLabel="Close"
  contentClass="havoc-world"
>
  {#snippet header()}
    <Dialog.Title class="font-display text-xl font-extrabold tracking-tight uppercase">
      Game {selectedGame} comparison
    </Dialog.Title>
    <Dialog.Description class="mt-2 text-xs text-muted-foreground">
      The same matchup, with and without powers.
    </Dialog.Description>
  {/snippet}

  {#if comparison !== null && selectedGame !== null}
    <HavocGameDetail {comparison} gameNumber={selectedGame} />
  {/if}
</DialogShell>
