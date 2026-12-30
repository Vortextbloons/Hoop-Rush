<script lang="ts">
  import { onMount } from 'svelte';
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import {
    historicalChallengeOf,
    historicalResultFor,
    HISTORICAL_PLAYOFF_FINISH_LABELS,
    type HistoricalChallengeDefinition,
    type HistoricalFidelityGrade,
  } from '@hoop-rush/engine';
  import { ArrowLeft, ArrowRight, CheckCircle2, RotateCcw, Trophy, XCircle } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import BroadcastStatTile from '#lib/components/screens/BroadcastStatTile.svelte';
  import ComparisonTable from '#lib/components/screens/ComparisonTable.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import { loadHistoricalCatalog } from './historical-catalog.js';

  let {
    state: runState,
    challenge = undefined,
    onBack = undefined,
    onReplayScenario = undefined,
    onContinue = undefined,
    continueBusy = false,
  }: {
    state: HotSeatState;
    challenge?: HistoricalChallengeDefinition | null;
    onBack?: () => void;
    onReplayScenario?: (scenarioId: string) => void;
    /** Continue the same franchise ungraded into the next season (grade stays frozen). */
    onContinue?: () => void;
    continueBusy?: boolean;
  } = $props();

  let resolved = $state<HistoricalChallengeDefinition | null>(challenge ?? null);
  let loading = $state(challenge === undefined);
  let loadError = $state<string | null>(null);

  const GRADE_COPY: Readonly<
    Record<HistoricalFidelityGrade, { readonly label: string; readonly blurb: string }>
  > = {
    'fell-short': {
      label: 'Fell short of history',
      blurb: "Below the real team's regular-season pace or playoff finish.",
    },
    matched: {
      label: 'Matched history',
      blurb: "Within the real team's win margin or same playoff tier.",
    },
    rewrote: {
      label: 'Rewrote history',
      blurb: 'Beat the real benchmark through a valid path.',
    },
  };

  const result = $derived(resolved === null ? null : historicalResultFor(runState, resolved));
  const gradeCopy = $derived(result === null ? null : GRADE_COPY[result.grade]);
  const archive = $derived(runState.history[0] ?? null);
  const playoffs = $derived(archive?.playoffs ?? runState.playoffs);
  const theme = $derived(
    resolved === null
      ? undefined
      : `--hist-accent:${resolved.colors.primary};--hist-accent-2:${resolved.colors.secondary};`,
  );

  async function loadChallenge(): Promise<void> {
    if (challenge !== undefined) {
      resolved = challenge;
      loading = false;
      return;
    }
    loading = true;
    loadError = null;
    try {
      const catalog = await loadHistoricalCatalog();
      resolved = historicalChallengeOf(catalog, runState.header.scenarioId ?? '');
    } catch (cause) {
      loadError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    void loadChallenge();
  });

  // The shell may supply the challenge asynchronously; adopt it when it lands.
  $effect(() => {
    if (challenge !== undefined) {
      resolved = challenge;
      loading = false;
    }
  });

  function seriesLine(series: NonNullable<typeof playoffs>['series'][number]): string {
    let highWins = 0;
    let lowWins = 0;
    for (const game of series.games) {
      const winner = game.homePoints > game.awayPoints ? game.homeTeamId : game.awayTeamId;
      if (winner === series.highTeamId) highWins += 1;
      else lowWins += 1;
    }
    const round =
      series.round === 1
        ? 'First round'
        : series.round === 2
          ? 'Semifinals'
          : series.round === 3
            ? 'Conference finals'
            : 'NBA Finals';
    const nameOf = (teamId: string): string =>
      runState.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
    return `${round}: ${nameOf(series.highTeamId)} ${String(highWins)}–${String(lowWins)} ${nameOf(series.lowTeamId)}`;
  }
</script>

{#if loading}
  <LoadingState variant="skeleton" lines={4} title="Loading historical result" />
{:else if loadError !== null}
  <EmptyState kind="error" title="Historical result unavailable" message={loadError}>
    {#snippet actions()}
      <Button tone="secondary" onclick={() => void loadChallenge()}>Try again</Button>
      {#if onBack}
        <Button tone="ghost" onclick={onBack}>Back</Button>
      {/if}
    {/snippet}
  </EmptyState>
{:else if resolved === null || result === null || gradeCopy === null}
  <EmptyState
    title="Historical result not found"
    message="This run references a historical season that is no longer packaged, so it cannot be compared with the real outcome."
  >
    {#snippet actions()}
      {#if onBack}
        <Button tone="secondary" onclick={onBack}>
          <ArrowLeft size={15} aria-hidden="true" /> Back
        </Button>
      {/if}
    {/snippet}
  </EmptyState>
{:else}
  <div class="hist-result" style={theme}>
    <header class="hist-result-hero">
      <div class="min-w-0">
        <p class="hs-label m-0">Historical result · {resolved.seasonKey}</p>
        <div class="mt-2.5 flex flex-wrap items-center gap-3.5">
          <TeamLogo
            franchiseId={runState.userTeamId}
            seasonKey={resolved.seasonKey}
            size="hero"
            eager
          />
          <div class="min-w-0">
            <h2 class="hist-result-team">
              {runState.teams.find((team) => team.teamId === runState.userTeamId)?.displayName ??
                resolved.teamName}
            </h2>
            <p class="hist-result-sub">
              {resolved.coachName} · {runState.header.ownerMandate.label}
            </p>
          </div>
        </div>
        <p class="hist-result-explain">{result.explanation}</p>
      </div>
      <div class="grid gap-3">
        <div class="hist-grade" data-grade={result.grade}>
          <span>Fidelity grade</span>
          <strong>{gradeCopy.label}</strong>
          <em>{gradeCopy.blurb}</em>
        </div>
        <div class="flex flex-wrap gap-1.5">
          {#if onBack}
            <Button tone="secondary" onclick={onBack}>
              <ArrowLeft size={15} aria-hidden="true" /> Back
            </Button>
          {/if}
          {#if onContinue}
            <Button
              tone="primary"
              loading={continueBusy}
              disabled={continueBusy}
              onclick={onContinue}
            >
              Continue ungraded <ArrowRight size={15} aria-hidden="true" />
            </Button>
          {/if}
          {#if onReplayScenario}
            <Button
              tone={onContinue ? 'secondary' : 'primary'}
              onclick={() => onReplayScenario(resolved!.scenarioId)}
            >
              <RotateCcw size={15} aria-hidden="true" /> Replay scenario
            </Button>
          {/if}
        </div>
      </div>
    </header>

    {#if result.champion}
      <section class="hist-banner" aria-label="Championship banner raised">
        <Trophy size={22} aria-hidden="true" />
        <div>
          <strong>Banner raised</strong>
          <span>
            {resolved.seasonKey} · {result.wins}–{result.losses} · {result.playoffWins}–{result.playoffLosses}
            playoffs
          </span>
        </div>
        {#if resolved.realChampion}
          <Badge tone="positive">matched the real title run</Badge>
        {/if}
      </section>
    {:else if resolved.realChampion}
      <section class="hist-banner hist-banner-empty" aria-label="Championship banner not raised">
        <strong>No banner raised this season</strong>
        <span>
          The real {resolved.seasonKey} team raised the banner. This run finished {HISTORICAL_PLAYOFF_FINISH_LABELS[
            result.playoffFinish
          ].toLowerCase()} at {result.wins}–{result.losses}.
        </span>
      </section>
    {/if}

    <section class="grid grid-cols-2 gap-2.5 min-[900px]:grid-cols-4" aria-label="Season outcome">
      <BroadcastStatTile
        label="Your record"
        value={`${String(result.wins)}–${String(result.losses)}`}
      >
        {#snippet note()}
          Real: <b>{result.realWins}–{result.realLosses}</b>
        {/snippet}
      </BroadcastStatTile>
      <BroadcastStatTile
        label="Playoff finish"
        value={HISTORICAL_PLAYOFF_FINISH_LABELS[result.playoffFinish]}
      >
        {#snippet note()}
          {result.playoffWins}–{result.playoffLosses} · Real:
          <b>{HISTORICAL_PLAYOFF_FINISH_LABELS[result.realPlayoffFinish]}</b>
        {/snippet}
      </BroadcastStatTile>
      <BroadcastStatTile label="Directive" valueTone={result.directiveMet ? 'met' : 'open'}>
        {#if result.directiveMet}
          <CheckCircle2 size={20} aria-hidden="true" /> Met
        {:else}
          <XCircle size={20} aria-hidden="true" /> Open
        {/if}
        {#snippet note()}
          {resolved!.directiveTitle}
        {/snippet}
      </BroadcastStatTile>
      <BroadcastStatTile label="Real star" value={resolved.realStar.displayName}>
        {#snippet note()}
          Real {result.starRealLine} · You {result.starSimLine}
        {/snippet}
      </BroadcastStatTile>
    </section>

    <Panel as="section" padding="md" aria-labelledby="hist-comparison-title">
      <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5">
        <div>
          <p class="hs-label m-0">Real vs Sim</p>
          <h3 id="hist-comparison-title" class="hs-heading mt-1 mb-0">
            What happened vs what you made happen
          </h3>
        </div>
        <span
          class="font-mono text-[0.6875rem] font-bold tracking-[0.06em] uppercase text-[var(--hs-muted)]"
        >
          Rows that differ are marked
        </span>
      </div>
      <div class="mt-3 overflow-x-auto">
        <ComparisonTable
          leftLabel={`Real ${resolved.seasonKey}`}
          rightLabel="Your season"
          rows={result.rows.map((row) => ({
            label: row.label,
            left: row.real,
            right: row.sim,
            note: row.highlight ? 'diff' : null,
          }))}
        />
      </div>
      <p class="hist-result-explain mt-3">{result.explanation}</p>
    </Panel>

    {#if playoffs !== null && playoffs.series.length > 0}
      <Panel as="section" padding="md" aria-label="Postseason series">
        <p class="hs-label m-0">Postseason</p>
        <h3 class="hs-heading mt-1 mb-3">The bracket path</h3>
        <ul class="hist-series-list">
          {#each playoffs.series as series (series.seriesId)}
            <li>{seriesLine(series)}</li>
          {/each}
        </ul>
      </Panel>
    {/if}

    {#if archive !== null && archive.awards.length > 0}
      <Panel as="section" padding="md" aria-label="Season awards">
        <p class="hs-label m-0">Awards</p>
        <h3 class="hs-heading mt-1 mb-3">Season honors</h3>
        <ul class="hist-series-list">
          {#each archive.awards as award (award.awardId)}
            <li>
              <strong>{award.title}:</strong>
              {award.displayName ?? '—'} · {award.statLine}
            </li>
          {/each}
        </ul>
      </Panel>
    {/if}

    <footer class="flex flex-wrap gap-2">
      {#if onBack}
        <Button tone="secondary" onclick={onBack}>
          <ArrowLeft size={15} aria-hidden="true" /> Back
        </Button>
      {/if}
      {#if onContinue}
        <Button tone="primary" loading={continueBusy} disabled={continueBusy} onclick={onContinue}>
          Continue ungraded — next season <ArrowRight size={15} aria-hidden="true" />
        </Button>
      {/if}
      {#if onReplayScenario}
        <Button
          tone={onContinue ? 'secondary' : 'primary'}
          onclick={() => onReplayScenario(resolved!.scenarioId)}
        >
          <RotateCcw size={15} aria-hidden="true" /> Replay {resolved!.seasonKey}
        </Button>
      {/if}
    </footer>
  </div>
{/if}

<style>
  .hist-result {
    display: grid;
    gap: 1rem;
    color: var(--hs-ink, #f8f9fb);
  }

  .hist-result-hero {
    display: grid;
    gap: 1.25rem;
    border: 1px solid color-mix(in oklab, var(--hist-accent, #f5b82e) 32%, rgb(255 255 255 / 0.11));
    border-radius: 0.35rem;
    background:
      radial-gradient(
        80% 120% at 100% 0%,
        color-mix(in oklab, var(--hist-accent, #f5b82e) 20%, transparent) 0%,
        transparent 52%
      ),
      linear-gradient(160deg, #191b23 0%, #111218 100%);
    padding: 1.25rem;
  }

  @media (min-width: 900px) {
    .hist-result-hero {
      grid-template-columns: minmax(0, 1.45fr) minmax(16rem, 0.75fr);
      align-items: center;
    }
  }

  .hist-result-team {
    margin: 0;
    font-family: var(--font-display, inherit);
    font-size: clamp(1.8rem, 4vw, 2.9rem);
    font-weight: 800;
    line-height: 0.92;
    text-transform: uppercase;
  }

  .hist-result-sub {
    margin: 0.375rem 0 0;
    font-size: 0.8rem;
    color: #b2b8c4;
  }

  .hist-result-explain {
    margin: 0.75rem 0 0;
    max-width: 42rem;
    font-size: 0.84rem;
    line-height: 1.55;
    color: #c4c9d4;
  }

  .hist-grade {
    display: grid;
    gap: 0.125rem;
    transform: rotate(-1.2deg);
    border: 2px solid rgb(255 255 255 / 0.25);
    border-radius: 0.2rem;
    background: rgb(10 11 15 / 0.65);
    padding: 0.75rem 0.875rem;
  }

  .hist-grade[data-grade='matched'] {
    border-color: #f5b82e;
  }

  .hist-grade[data-grade='rewrote'] {
    border-color: #d4f536;
    box-shadow:
      0 0 0 3px #16171d,
      0 0 0 4px #d4f536;
  }

  .hist-grade[data-grade='fell-short'] {
    border-color: #596877;
  }

  .hist-grade span {
    font-family: var(--font-mono, monospace);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #959ca9;
  }

  .hist-grade strong {
    font-family: var(--font-display, inherit);
    font-size: clamp(1.5rem, 2.6vw, 2rem);
    font-weight: 800;
    line-height: 0.98;
    text-transform: uppercase;
    color: #f8f9fb;
  }

  .hist-grade[data-grade='matched'] strong {
    color: #fde047;
  }

  .hist-grade em {
    font-size: 0.73rem;
    font-style: normal;
    color: #9ca3b0;
  }

  .hist-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
    border: 1px solid rgb(212 245 54 / 0.4);
    border-radius: 0.25rem;
    background: linear-gradient(95deg, rgb(212 245 54 / 0.14), rgb(22 23 29 / 0.9));
    padding: 0.875rem 1rem;
    color: #e9f9b8;
  }

  .hist-banner strong {
    font-family: var(--font-display, inherit);
    font-size: 1.15rem;
    font-weight: 800;
    text-transform: uppercase;
  }

  .hist-banner span {
    font-size: 0.78rem;
    color: #d5c7ad;
  }

  .hist-banner-empty {
    border-color: rgb(255 255 255 / 0.14);
    background: rgb(22 23 29 / 0.9);
    color: #c4c9d4;
  }

  .hist-series-list {
    display: grid;
    gap: 0.375rem;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 0.82rem;
    color: #c4c9d4;
  }

  .hist-series-list strong {
    color: #f8f9fb;
  }
</style>
