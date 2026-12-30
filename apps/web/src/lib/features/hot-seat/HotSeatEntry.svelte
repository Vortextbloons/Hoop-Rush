<script lang="ts">
  import type { HotSeatScenarioRecord } from '@hoop-rush/application/hot-seat';
  import type { HotSeatScenarioId, HotSeatState } from '@hoop-rush/data-contracts';
  import { ArrowRight, Clock3, RotateCcw, ShieldAlert, Trophy } from '@lucide/svelte';
  import { staticAsset } from '#lib/asset-url.js';
  import ScenarioShelf from '#lib/components/screens/ScenarioShelf.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import {
    HOT_SEAT_SCENARIO_UI_LIST,
    isDarkLogoTeam,
    isGoldGrade,
    phaseLabel,
    scenarioMetaOf,
    seasonIndexOf,
    teamIdentityOf,
    themeVarsForScenario,
    titlesWonByUser,
    userRecordOf,
    userTeamOf,
    type HotSeatScenarioUiMeta,
  } from './hot-seat-presentation.js';

  let {
    activeRun,
    selectedId,
    records,
    busy,
    onSelect,
    onStart,
    onResume,
    onOpenFrozenReport,
  }: {
    activeRun: HotSeatState | null;
    selectedId: HotSeatScenarioId;
    records: readonly HotSeatScenarioRecord[];
    busy: boolean;
    onSelect: (scenarioId: HotSeatScenarioId) => void;
    onStart: (scenarioId: HotSeatScenarioId, replace: boolean) => void;
    onResume: () => void;
    onOpenFrozenReport: () => void;
  } = $props();

  let pendingStart = $state<HotSeatScenarioUiMeta | null>(null);

  const heroArtUrl = staticAsset('images/modes/hot-seat.png');
  const scenario = $derived(scenarioMetaOf(selectedId));
  const activeScenarioId = $derived(activeRun?.header.scenarioId ?? null);
  const activeIsFinished = $derived(
    activeRun !== null && (activeRun.status === 'completed' || activeRun.status === 'fired'),
  );
  const activeRecord = $derived(activeRun === null ? null : userRecordOf(activeRun));
  const activeTeam = $derived(activeRun === null ? null : userTeamOf(activeRun));
  const activeIsSelected = $derived(activeRun !== null && activeScenarioId === scenario.id);

  function recordFor(id: HotSeatScenarioId): HotSeatScenarioRecord | null {
    return records.find((entry) => entry.scenarioId === id) ?? null;
  }

  const selectedRecord = $derived(recordFor(scenario.id));
  const selectedBest = $derived(selectedRecord?.best ?? null);
  const selectedFinal = $derived(selectedRecord?.final ?? null);

  function difficultyTone(
    difficulty: HotSeatScenarioUiMeta['difficulty'],
  ): 'positive' | 'accent' | 'negative' {
    if (difficulty === 'Moderate') return 'positive';
    if (difficulty === 'High') return 'accent';
    return 'negative';
  }

  function requestStart(target: HotSeatScenarioUiMeta): void {
    if (busy) return;
    if (activeRun !== null) {
      pendingStart = target;
      return;
    }
    onStart(target.id, false);
  }

  function confirmReplace(): void {
    const target = pendingStart;
    pendingStart = null;
    if (target !== null) onStart(target.id, true);
  }
</script>

<div class="hs-grid-safe grid min-w-0 gap-5" style={themeVarsForScenario(scenario.id)}>
  <header class="flex scroll-mt-20 flex-wrap items-end justify-between gap-4 pt-1">
    <div class="grid gap-1.5">
      <div class="flex flex-wrap items-center gap-2.5">
        <span class="font-display text-[2rem] leading-none font-extrabold tracking-tight uppercase">
          Hot Seat
        </span>
        <span
          class="rounded-[0.2rem] border border-[rgb(255_255_255/0.2)] bg-[rgb(255_255_255/0.07)] px-2 py-0.5 font-mono text-[0.6875rem] font-bold tracking-[0.08em] text-[var(--hs-ink)] uppercase"
        >
          4-Year GM Clock
        </span>
      </div>
      <p class="m-0 max-w-148 text-sm leading-relaxed text-[var(--hs-muted)]">
        Four pressure-cooker eras. Manage the cap, work the trade deadline, draft your future, and
        survive four annual ownership reviews.
      </p>
    </div>

    {#if selectedBest !== null}
      <div
        class={[
          'inline-flex items-center gap-2.5 rounded-[0.35rem] px-3 py-2',
          isGoldGrade(selectedBest.grade)
            ? 'hs-gold-seal'
            : 'border border-[var(--hs-line)] bg-[rgb(255_255_255/0.04)]',
        ]}
      >
        <Trophy
          size={15}
          class={isGoldGrade(selectedBest.grade) ? 'hs-gold-text' : 'text-[var(--hs-muted)]'}
          aria-hidden="true"
        />
        <div class="leading-tight">
          <span class="block font-mono text-[0.6875rem] text-[var(--hs-muted)]">
            Best {scenario.shortName} grade
          </span>
          <strong class="hs-num text-xl font-extrabold">
            {selectedBest.grade} · {selectedBest.score.toFixed(0)}
          </strong>
        </div>
      </div>
    {/if}
  </header>

  {#if activeRun !== null && activeTeam !== null && activeRecord !== null}
    <section
      class="hs-glass hs-glass-rim relative flex flex-wrap items-center gap-4 px-4 py-3.5 sm:px-5"
      style={themeVarsForScenario(activeScenarioId ?? 'okc-2012')}
      aria-label="Saved Hot Seat run"
    >
      <TeamLogo team={teamIdentityOf(activeTeam)} seasonKey={activeRun.seasonKey} size="md" eager />
      <div class="min-w-0 flex-[1_1_14rem]">
        <p class="hs-kicker text-[var(--hs-ink)]">
          {activeIsFinished
            ? activeRun.status === 'fired'
              ? 'Run ended — fired'
              : 'Run complete'
            : activeRun.status === 'continued'
              ? 'Continued play (ungraded)'
              : 'Active franchise'}
          · {activeRun.seasonKey}
        </p>
        <h2 class="mt-0.5 mb-0 font-display text-2xl leading-none font-extrabold uppercase">
          {activeTeam.displayName}
        </h2>
        <p class="hs-mono-num mt-1 mb-0 text-xs text-[var(--hs-muted)]">
          Year {seasonIndexOf(activeRun)} of {activeRun.header.clockYears} · {phaseLabel(
            activeRun.phase,
          )} · {activeRecord.wins}–{activeRecord.losses} · {titlesWonByUser(activeRun)} title{titlesWonByUser(
            activeRun,
          ) === 1
            ? ''
            : 's'}
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        {#if activeRun.frozenOutcome !== null}
          <Button tone="secondary" size="sm" onclick={onOpenFrozenReport}>Frozen report</Button>
        {/if}
        <Button tone="primary" size="sm" loading={busy} onclick={onResume}>
          {activeIsFinished ? 'Open report' : 'Continue run'}
          <ArrowRight size={15} aria-hidden="true" />
        </Button>
      </div>
    </section>
  {/if}

  <ScenarioShelf
    items={HOT_SEAT_SCENARIO_UI_LIST}
    selectedId={scenario.id}
    getId={(item) => item.id}
    onSelect={(id) => onSelect(id as HotSeatScenarioId)}
    class="hs-quad-shelf"
    featuredStyle={`${themeVarsForScenario(scenario.id)}--scenario-accent:${scenario.rim};--scenario-accent-2:${scenario.rimSecondary};--scenario-lime:#f4f5f8;`}
    featuredLabel={`Featured Hot Seat: ${scenario.seasonKey} ${scenario.teamName}`}
    featuredGhost={scenario.startYear}
    stripTitle="Select your seat · 4 scenarios"
    stripHint="Use arrows or tap any era"
    stripLabel="Hot Seat scenarios"
    headingId="hs-scenario-strip-heading"
    itemStyle={(item) => `--scenario-accent:${item.rim};--scenario-accent-2:${item.rimSecondary};`}
  >
    {#snippet featured(item)}
      {@const itemIdentity = {
        teamId: item.teamId,
        abbreviation: item.abbreviation,
        colors: { primary: item.rim, secondary: item.rimSecondary },
      }}
      <div
        class="pointer-events-none absolute inset-0 bg-cover bg-center opacity-[0.22]"
        style:background-image={`url("${heroArtUrl}")`}
        aria-hidden="true"
      ></div>
      <div
        class="pointer-events-none absolute inset-0"
        style="background: linear-gradient(92deg, rgb(9 11 16 / 0.92) 0%, rgb(9 11 16 / 0.72) 56%, rgb(9 11 16 / 0.36) 100%);"
        aria-hidden="true"
      ></div>
      <div
        class="relative z-[1] grid gap-6 p-[clamp(1.25rem,3.2vw,2.5rem)] min-[860px]:min-h-[25.5rem] min-[860px]:grid-cols-[minmax(0,1.22fr)_minmax(18rem,0.9fr)] min-[860px]:items-center"
      >
        <div class="grid min-w-0 content-center gap-4">
          <div class="flex flex-wrap items-center gap-2">
            <Badge tone={difficultyTone(item.difficulty)}>{item.difficulty} pressure</Badge>
            {#if selectedBest !== null}
              <Badge
                class={isGoldGrade(selectedBest.grade) ? 'hs-gold-seal' : undefined}
                tone="neutral"
              >
                Best {selectedBest.grade}
              </Badge>
            {/if}
            <span
              class="font-mono text-[0.6875rem] font-bold tracking-[0.06em] text-white/75 uppercase"
            >
              {item.conference === 'west' ? 'Western' : 'Eastern'} · {item.seasonKey}
            </span>
          </div>

          <div class="grid gap-1">
            <div class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span
                class="hs-num text-[clamp(3.1rem,7.8vw,5.2rem)] leading-[0.82] font-extrabold text-white/95"
              >
                {item.startYear}
              </span>
              <span class="font-mono text-xs font-bold tracking-[0.06em] text-white/70 uppercase">
                {item.subtitle}
              </span>
            </div>
            <h1
              class="m-0 font-display text-[clamp(2.2rem,5.2vw,3.75rem)] leading-[0.9] font-extrabold tracking-[-0.015em] text-white uppercase"
            >
              {item.teamName}
            </h1>
            <p
              class="m-0 font-display text-[clamp(1.1rem,2.3vw,1.5rem)] leading-tight font-bold"
              style:color={`color-mix(in oklab, ${item.rim} 65%, white)`}
            >
              {item.title} · {item.stakes}
            </p>
          </div>

          <p class="m-0 max-w-136 text-sm leading-relaxed text-white/82">
            {item.premise}
          </p>

          <div class="grid max-w-140 grid-cols-3 gap-2 max-[540px]:grid-cols-1">
            <div class="hs-glass px-3 py-2.5">
              <span class="block font-mono text-[0.6875rem] text-white/60 uppercase">Clock</span>
              <strong class="hs-num mt-0.5 block text-xl font-extrabold text-white">
                4 Seasons
              </strong>
            </div>
            <div class="hs-glass px-3 py-2.5">
              <span class="block font-mono text-[0.6875rem] text-white/60 uppercase">
                {item.keyPressureLabel}
              </span>
              <strong class="hs-num mt-0.5 block text-xl font-extrabold text-white">
                {item.keyPressureValue}
              </strong>
            </div>
            <div class="hs-glass px-3 py-2.5">
              <span class="block font-mono text-[0.6875rem] text-white/60 uppercase">Rule</span>
              <strong class="hs-num mt-0.5 block text-xl font-extrabold text-white">
                {item.ruleTag}
              </strong>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2.5 pt-1">
            {#if activeIsSelected}
              <Button tone="primary" loading={busy} onclick={onResume}>
                {activeIsFinished ? 'Open saved report' : `Resume ${item.shortName}`}
                <ArrowRight size={17} aria-hidden="true" />
              </Button>
              <Button tone="secondary" disabled={busy} onclick={() => requestStart(item)}>
                <RotateCcw size={15} aria-hidden="true" /> New run
              </Button>
            {:else}
              <Button tone="primary" loading={busy} onclick={() => requestStart(item)}>
                Take the seat
                <ArrowRight size={17} aria-hidden="true" />
              </Button>
            {/if}
            {#if selectedFinal !== null && !activeIsSelected}
              <span class="font-mono text-xs text-white/75">
                Last grade: <strong>{selectedFinal.frozenOutcome.reportCard.grade}</strong>
              </span>
            {/if}
          </div>
        </div>

        <div class="relative flex flex-col items-center justify-end gap-3 min-[860px]:min-h-88">
          <div
            class={[
              'absolute top-0 right-1 opacity-90 drop-shadow-[0_14px_30px_rgb(0_0_0/0.75)]',
              isDarkLogoTeam(item.teamId) && 'hs-logo-plate-hero',
            ]}
            aria-hidden="true"
          >
            <TeamLogo team={itemIdentity} seasonKey={item.seasonKey} size="hero" eager />
          </div>

          <div
            class="relative z-[1] flex h-60 w-64 items-end justify-center sm:h-72 sm:w-72"
            aria-hidden="true"
          >
            <HotSeatPortrait displayName={item.heroStarName} variant="cutout" eager />
          </div>

          <div
            class="hs-glass relative z-[2] flex w-full max-w-92 flex-wrap items-center justify-between gap-2.5 px-3 py-2"
          >
            <div class="flex items-center -space-x-2" aria-hidden="true">
              {#each item.featuredPlayerNames.slice(0, 4) as starName (starName)}
                <span
                  class="h-9 w-9 overflow-hidden rounded-full border-2 border-[#0e1118] bg-[var(--hs-surface-2)] shadow-md"
                >
                  <HotSeatPortrait displayName={starName} variant="circle" eager />
                </span>
              {/each}
            </div>
            <div class="min-w-0 flex-1 text-right">
              <strong
                class="block truncate font-display text-base leading-none font-extrabold uppercase"
              >
                {item.heroStarName}
              </strong>
              <span
                class="font-mono text-[0.6875rem]"
                style:color={`color-mix(in oklab, ${item.rim} 65%, white)`}
              >
                {item.mandateShort}
              </span>
            </div>
          </div>
        </div>
      </div>
    {/snippet}

    {#snippet card(item)}
      {@const itemIdentity = {
        teamId: item.teamId,
        abbreviation: item.abbreviation,
        colors: { primary: item.rim, secondary: item.rimSecondary },
      }}
      {@const itemBest = recordFor(item.id)?.best ?? null}
      <div
        class="relative flex h-24 items-end justify-between overflow-hidden px-2.5 pt-2"
        style={`background: radial-gradient(95% 110% at 50% 100%, color-mix(in oklab, ${item.rim} 48%, #141720) 0%, #0e1017 86%);`}
      >
        <div class="flex flex-col justify-between self-stretch py-1">
          <span class={['shrink-0', isDarkLogoTeam(item.teamId) && 'hs-logo-plate']}>
            <TeamLogo team={itemIdentity} seasonKey={item.seasonKey} size="sm" eager />
          </span>
          {#if itemBest !== null}
            <Badge class={isGoldGrade(itemBest.grade) ? 'hs-gold-seal' : undefined} tone="neutral">
              {itemBest.grade}
            </Badge>
          {/if}
        </div>
        <div class="h-22 w-22" aria-hidden="true">
          <HotSeatPortrait displayName={item.heroStarName} variant="cutout" eager />
        </div>
      </div>
      <div class="grid gap-0.5 bg-[#0f1117] px-2.5 py-2">
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-[0.6875rem] text-[var(--hs-muted)]">{item.seasonKey}</span>
          <span class="font-mono text-[0.625rem] text-[var(--hs-muted)] uppercase">
            {item.difficulty}
          </span>
        </div>
        <strong class="truncate font-display text-base leading-none font-extrabold uppercase">
          {item.teamName}
        </strong>
        <span class="truncate text-[0.6875rem] text-[var(--hs-muted)]">{item.mandateShort}</span>
      </div>
    {/snippet}

    <div
      class="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--hs-line-soft)] pt-3 text-xs text-[var(--hs-muted)]"
    >
      <span class="inline-flex items-center gap-1.5">
        <Clock3 size={14} aria-hidden="true" />
        4-season scored window with postseason owner reviews
      </span>
      <span class="inline-flex items-center gap-1.5">
        <ShieldAlert size={14} aria-hidden="true" />
        Local-first saves resume right where you left off across reloads
      </span>
    </div>
  </ScenarioShelf>
</div>

<ConfirmDialog
  open={pendingStart !== null}
  onOpenChange={(open) => {
    if (!open) pendingStart = null;
  }}
  title={`Replace your saved ${activeTeam?.displayName ?? 'Hot Seat'} run?`}
  description={pendingStart === null
    ? ''
    : `Your active save will be replaced with a fresh ${pendingStart.seasonKey} ${pendingStart.teamName} run. Your best recorded grades and frozen reports stay preserved.`}
  confirmLabel="Start fresh run"
  cancelLabel="Keep current save"
  tone="danger"
  {busy}
  onConfirm={confirmReplace}
/>
