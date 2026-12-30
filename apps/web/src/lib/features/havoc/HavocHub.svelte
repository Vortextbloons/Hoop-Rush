<script lang="ts">
  import { resolve } from '$app/paths';
  import { HAVOC_GAME_COUNT } from '@hoop-rush/data-contracts';
  import type { HavocHubState } from './havoc-hub-state.svelte.js';
  import HavocLineupLock from './HavocLineupLock.svelte';
  import { buildHavocCalendar } from './havoc-calendar.js';
  import { havocRecordLabel } from './havoc-presentation.js';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import ActionRow from '#lib/components/ui/ActionRow.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import SeasonSimSurface from '#lib/components/basketball/SeasonSimSurface.svelte';
  let {
    hub,
    onOpenResult,
    onAbandoned,
  }: { hub: HavocHubState; onOpenResult: () => void; onAbandoned: () => void } = $props();
  let abandonOpen = $state(false);
  const run = $derived(hub.run);
  const baseline = $derived((run?.havocCursor ?? 0) >= HAVOC_GAME_COUNT);
  const finalizing = $derived(
    baseline &&
      (run?.normalCursor ?? 0) >= HAVOC_GAME_COUNT &&
      run?.comparisonStatus !== 'complete',
  );
  const comparisonSeason = $derived(
    baseline && !finalizing && ((run?.normalCursor ?? 0) > 0 || hub.progress?.variant === 'normal'),
  );
  const normalPass = $derived(comparisonSeason || finalizing);
  const through = $derived(normalPass ? (run?.normalCursor ?? 0) : (run?.havocCursor ?? 0));
  const activeSummaries = $derived(normalPass ? hub.normalGames : hub.games);
  const calendar = $derived(
    buildHavocCalendar({
      summaries: activeSummaries,
      throughGame: through,
      nextOpponentDisplayName: normalPass ? null : (run?.nextOpponentDisplayName ?? null),
      nextHumanHome: normalPass ? null : (run?.nextHumanHome ?? null),
      justPlayedGameNumber:
        hub.progress !== null &&
        ((normalPass && hub.progress.variant === 'normal') ||
          (!normalPass && hub.progress.variant === 'havoc'))
          ? hub.progress.latestGameNumber
          : null,
    }),
  );
  const latestSummary = $derived(activeSummaries.at(-1) ?? null);
  const latestResult = $derived(
    latestSummary === null
      ? null
      : {
          won: latestSummary.outcome === 'win',
          label: `Game ${String(latestSummary.gameNumber)}`,
          scoreLabel: `${String(latestSummary.humanScore)}–${String(latestSummary.opponentScore)}`,
        },
  );
  const statusLabel = $derived(
    through >= HAVOC_GAME_COUNT
      ? normalPass
        ? 'Comparison season complete'
        : 'Havoc season complete'
      : `Game ${String(through + 1)} of ${String(HAVOC_GAME_COUNT)}`,
  );
  const recordLabel = $derived(
    run === null
      ? null
      : normalPass
        ? havocRecordLabel(run.normalWins, run.normalLosses)
        : havocRecordLabel(run.havocWins, run.havocLosses),
  );
  async function resume() {
    if (await hub.playSeason()) onOpenResult();
  }
  async function abandon() {
    if (await hub.abandon()) onAbandoned();
  }
  async function discardStale() {
    if (await hub.discardStaleRun()) onAbandoned();
  }
</script>

<PageShell as="section" width="xl" padding="lg" data-havoc-hub>
  {#if hub.loading && run === null}<p class="text-sm text-muted-foreground" aria-live="polite">
      Getting your squad ready…
    </p>
  {:else if run === null && hub.error !== null}
    <EmptyState kind="error" title="Havoc run unavailable" message={hub.error}>
      {#snippet actions()}
        <Button size="sm" tone="secondary" onclick={() => void hub.load()}>Try again</Button>
        {#if hub.isUnsupportedVersionError()}
          <Button size="sm" tone="secondary" onclick={() => void discardStale()}>
            Discard outdated run
          </Button>
        {/if}
        <ActionLink href={resolve('havoc/')} tone="secondary">Back to Havoc</ActionLink>
      {/snippet}
    </EmptyState>
  {:else if run === null || run.phase === 'draft'}<Panel padding="md">
      <SectionHeading title="Your squad awaits." level={1} size="lg" align="start" />
      <ActionRow class="mt-6">
        {#snippet primary()}
          <ActionLink href={resolve('havoc/')}>Continue to draft</ActionLink>
        {/snippet}
      </ActionRow>
    </Panel>
  {:else}
    <PageHeader
      eyebrow={`Hoop Havoc · ${
        finalizing
          ? 'Preparing your report'
          : comparisonSeason
            ? 'Comparison season'
            : baseline
              ? 'Havoc season complete'
              : 'Season in motion'
      }`}
      title={baseline ? 'What did the powers change?' : 'Let the freaks cook.'}
      description={finalizing
        ? 'Preparing your comparison and MVP.'
        : comparisonSeason
          ? 'Replaying the season without powers.'
          : baseline
            ? 'Replay the schedule without powers to see the comparison.'
            : '82 games with powers, then the same 82 without.'}
    />
    <div class="mt-6" aria-busy={hub.busy}>
      <SeasonSimSurface
        eyebrow={normalPass ? 'Without powers' : 'With powers'}
        title={finalizing
          ? 'Finishing your report'
          : normalPass
            ? 'Playing the comparison season'
            : 'Playing your season'}
        metrics={[
          {
            label: 'With powers',
            value: havocRecordLabel(run.havocWins, run.havocLosses),
          },
          {
            label: 'Without powers',
            value:
              run.comparisonStatus === 'complete' || run.normalCursor > 0
                ? havocRecordLabel(run.normalWins, run.normalLosses)
                : 'Not started',
          },
          {
            label: 'Comparison',
            value:
              through >= HAVOC_GAME_COUNT && normalPass
                ? 'In the books'
                : `${String(through)} / ${String(HAVOC_GAME_COUNT)} this pass`,
          },
        ]}
        {statusLabel}
        {recordLabel}
        months={calendar.months}
        games={calendar.games}
        label={normalPass ? 'Comparison season schedule' : 'Havoc season schedule'}
        simulating={hub.busy}
        onStop={hub.busy ? () => void hub.cancel() : undefined}
        stopRequested={hub.cancelling}
        stopLabel="Pause"
        {latestResult}
      >
        {#snippet simActions()}
          {#if !hub.busy}
            {#if run.comparisonStatus === 'complete' || run.comparisonStatus === 'unsupported'}
              <Button data-havoc-open-result onclick={onOpenResult}>Reveal season report</Button>
            {:else}
              <Button data-havoc-resume onclick={() => void resume()}>Resume season</Button>
            {/if}
          {/if}
        {/snippet}
        <Disclosure summary="Your locked squad" class="mt-2">
          <HavocLineupLock slots={run.lineup} />
        </Disclosure>
      </SeasonSimSurface>
    </div>
    {#if hub.error !== null}<Alert class="mt-4" tone="danger">{hub.error}</Alert>{/if}
    {#if hub.error !== null && hub.isUnsupportedVersionError()}<Button
        class="mt-4"
        data-havoc-discard-stale
        onclick={() => void discardStale()}
      >
        Discard outdated run and start fresh
      </Button>{/if}
    {#if hub.notice !== null}<Alert class="mt-4" tone="info">{hub.notice}</Alert>{/if}
    {#if !hub.busy}
      <ActionRow class="mt-6">
        {#snippet tertiary()}
          <Button tone="ghost" data-havoc-abandon onclick={() => (abandonOpen = true)}>
            Retire this squad
          </Button>
        {/snippet}
      </ActionRow>
    {/if}

    {#if abandonOpen}
      <Panel padding="md" class="mt-4" role="group" aria-label="Retire squad confirmation">
        <SectionHeading title="Retire this squad?" level={2} size="md" />
        <p class="mt-2 text-sm leading-relaxed text-muted-foreground">
          This ends the run. The games you've played stay in the Hall of Freaks.
        </p>
        <ActionRow class="mt-4">
          {#snippet primary()}
            <Button onclick={() => void abandon()}>Retire squad</Button>
          {/snippet}
          {#snippet secondary()}
            <Button tone="secondary" onclick={() => (abandonOpen = false)}>Keep playing</Button>
          {/snippet}
        </ActionRow>
      </Panel>{/if}
  {/if}
</PageShell>
