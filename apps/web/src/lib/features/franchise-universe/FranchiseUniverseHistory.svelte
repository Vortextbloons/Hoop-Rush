<script lang="ts">
  import { tick } from 'svelte';
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import FranchiseUniverseAwards from './FranchiseUniverseAwards.svelte';
  import FranchiseUniverseLegacy from './FranchiseUniverseLegacy.svelte';
  import { revealTabPanel } from './universe-motion.js';
  import { defaultHistorySection, type HistorySection } from './universe-league.ts';
  import { useUniverseController } from './universe-context.js';

  /**
   * The single History tab: past winners (archived award seasons) plus the
   * franchise ledger (archive, honors, moves timeline inside Legacy).
   * Controlled via `section`/`onSectionChange` when the shell deep-links;
   * uncontrolled (internal state) otherwise.
   */
  let {
    run,
    section: sectionProp = null,
    onSectionChange = null,
  }: { run: UniverseState; section?: HistorySection | null; onSectionChange?: ((section: HistorySection) => void) | null } = $props();

  const controller = useUniverseController();

  let internalSection = $state<HistorySection>(defaultHistorySection(run));
  const section = $derived(sectionProp ?? internalSection);

  let lastSection = section;
  $effect(() => {
    if (section === lastSection) return;
    lastSection = section;
    void tick().then(() => revealTabPanel(`hs-history-panel-${section}`));
  });

  function setSection(next: HistorySection): void {
    internalSection = next;
    onSectionChange?.(next);
  }

  const hasArchives = $derived(run.history.length > 0);
  const historyTabOptions = $derived([
    { value: 'awards' as const, label: hasArchives ? 'Past Winners' : 'Awards', badge: null },
    { value: 'legacy' as const, label: 'Legacy', badge: null },
  ]);

  // Dynasty strip: the franchise story so far, all from archived seasons.
  const championships = $derived(run.history.filter((archive) => archive.championTeamId === run.userTeamId).length);
  const playoffAppearances = $derived(run.history.filter((archive) => archive.userPlayoffFinish !== 'missed').length);
  const allTimeWins = $derived(run.history.reduce((sum, archive) => sum + archive.userRegularWins, 0));
  const allTimeLosses = $derived(run.history.reduce((sum, archive) => sum + archive.userRegularLosses, 0));
  const careerWinPct = $derived(allTimeWins + allTimeLosses > 0 ? allTimeWins / (allTimeWins + allTimeLosses) : null);
  const bestSeason = $derived.by(() => {
    let best: (typeof run.history)[number] | null = null;
    for (const archive of run.history) {
      if (best === null) {
        best = archive;
        continue;
      }
      const pct = (entry: typeof archive): number => {
        const games = entry.userRegularWins + entry.userRegularLosses;
        return games === 0 ? 0 : entry.userRegularWins / games;
      };
      if (pct(archive) > pct(best) || (pct(archive) === pct(best) && archive.userRegularWins > best.userRegularWins)) {
        best = archive;
      }
    }
    return best;
  });
  const currentStar = $derived.by(() => {
    const mine = run.players.filter((player) => player.teamId === run.userTeamId);
    mine.sort((left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating);
    return mine[0] ?? null;
  });
</script>

<div class="hs-grid-safe grid w-full min-w-0 max-w-full gap-4">
  <header class="min-w-0">
    <h2 class="hs-title m-0">History</h2>
    {#if hasArchives}
      <div class="hs-dynasty-strip" aria-label="Franchise history summary">
        <span class="hs-dynasty-item">
          <strong>{run.history.length}</strong>
          season{run.history.length === 1 ? '' : 's'} complete
        </span>
        <span class="hs-dynasty-item" data-gold={championships > 0 ? 'true' : undefined}>
          <strong>{championships}</strong>
          championship{championships === 1 ? '' : 's'}
        </span>
        <span class="hs-dynasty-item">
          <strong>{playoffAppearances}</strong>
          playoff appearance{playoffAppearances === 1 ? '' : 's'}
        </span>
        {#if careerWinPct !== null}
          <span class="hs-dynasty-item">
            <strong>{careerWinPct.toFixed(3).replace(/^0/, '')}</strong>
            career win %
          </span>
        {/if}
        {#if bestSeason !== null}
          <span class="hs-dynasty-item">
            Best: <strong>{bestSeason.seasonKey} · {bestSeason.userRegularWins}–{bestSeason.userRegularLosses}</strong>
          </span>
        {/if}
        {#if currentStar !== null}
          <button
            type="button"
            class="hs-dynasty-star"
            aria-label={`View ${currentStar.displayName} profile, current franchise star at ${Math.round(currentStar.summaryRatings.overallRating)} overall`}
            onclick={() => controller.openPlayerProfile(currentStar.playerId)}
          >
            Star today: <strong>{currentStar.displayName} · {Math.round(currentStar.summaryRatings.overallRating)}</strong>
          </button>
        {/if}
      </div>
    {:else}
      <p class="hs-dynasty-empty m-0">
        Season {run.seasonKey} is the first chapter. Finish it to start the archive — banners, award winners, and season timelines will collect
        here.
      </p>
    {/if}
  </header>

  <div class="hs-history-tabs">
    <Tabs
      label="History view"
      value={section}
      onchange={setSection}
      variant="underline"
      fullWidth
      idPrefix="hs-history"
      options={historyTabOptions}
    />
  </div>

  <div role="tabpanel" id={`hs-history-panel-${section}`} aria-labelledby={`hs-history-tab-${section}`} class="hs-tab-panel min-w-0">
    {#key section}
      <div class="hs-enter min-w-0">
        {#if section === 'awards'}
          <FranchiseUniverseAwards {run} preferArchived />
        {:else}
          <FranchiseUniverseLegacy {run} />
        {/if}
      </div>
    {/key}
  </div>
</div>

<style>
  .hs-history-tabs {
    min-width: 0;
    max-width: 100%;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-dynasty-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 1.2rem;
    align-items: baseline;
    margin-top: 0.5rem;
    font-family: var(--hs-font-mono);
    font-size: 0.8rem;
    color: var(--hs-muted);
  }
  .hs-dynasty-item strong {
    font-family: var(--hs-font-display);
    font-size: 1.15rem;
    font-weight: 800;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-dynasty-item[data-gold='true'] strong {
    color: var(--hs-gold-bright, #f0c75e);
  }
  .hs-dynasty-star {
    border: 0;
    background: transparent;
    color: var(--hs-muted);
    font: inherit;
    cursor: pointer;
    padding: 0.1rem 0;
  }
  .hs-dynasty-star strong {
    color: var(--hs-ink);
  }
  .hs-dynasty-star:hover strong {
    text-decoration: underline;
  }
  .hs-dynasty-empty {
    margin-top: 0.45rem;
    max-width: 62ch;
    font-size: 0.88rem;
    line-height: 1.45;
    color: var(--hs-muted);
  }

  @media (max-width: 480px) {
    .hs-history-tabs :global(.ui-tab) {
      padding-inline: 0.4rem;
    }
  }
</style>
