<script lang="ts">
  import type { HotSeatScenarioRecord } from '@hoop-rush/application/franchise-universe';
  import type { HotSeatScenarioId, UniverseState } from '@hoop-rush/data-contracts';
  import {
    ArrowRight,
    CheckCircle2,
    Clock3,
    RotateCcw,
    ShieldCheck,
    TriangleAlert,
    Trophy,
    X,
  } from '@lucide/svelte';
  import { staticAsset } from '#lib/asset-url.js';
  import ScenarioShelf from '#lib/components/screens/ScenarioShelf.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import type { UniverseNotice } from '../../universe-controller-storage.js';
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
  } from '../../universe-presentation.js';

  let {
    activeRun,
    selectedId,
    records,
    busy,
    onSelect,
    onStart,
    onResume,
    onOpenFrozenReport,
    embedded = false,
    error = null,
    notice = null,
    onDismissError = undefined,
    onDismissNotice = undefined,
  }: {
    activeRun: UniverseState | null;
    selectedId: HotSeatScenarioId;
    records: readonly HotSeatScenarioRecord[];
    busy: boolean;
    onSelect: (scenarioId: HotSeatScenarioId) => void;
    onStart: (scenarioId: HotSeatScenarioId, replace: boolean) => void;
    onResume: () => void;
    onOpenFrozenReport: () => void;
    /** Hide the standalone page header when hosted inside the Franchise Universe setup stage. */
    embedded?: boolean;
    error?: string | null;
    notice?: UniverseNotice | null;
    onDismissError?: () => void;
    onDismissNotice?: () => void;
  } = $props();

  const heroArtUrl = staticAsset('images/modes/franchise-universe.png');
  // Retired scenarios (legacy phi-2013 saves) are not on the shelf: show the
  // first startable scenario's hero; the saved-run banner above still
  // describes and resumes the actual run.
  const scenario = $derived(
    HOT_SEAT_SCENARIO_UI_LIST.find((item) => item.id === selectedId) ??
      scenarioMetaOf(HOT_SEAT_SCENARIO_UI_LIST[0]!.id),
  );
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
    // Every start creates an independent slot — an existing save is never
    // replaced, so no confirmation is needed.
    onStart(target.id, false);
  }
</script>

<div
  class="hs-grid-safe grid min-w-0 gap-5 sm:gap-6"
  data-scenario={scenario.id}
  style={themeVarsForScenario(scenario.id)}
>
  {#if error !== null}
    <Alert tone="danger" title="Hot Seat action failed">
      {error}
      {#snippet actions()}
        {#if onDismissError}
          <Button size="sm" tone="ghost" onclick={onDismissError}>Dismiss</Button>
        {/if}
      {/snippet}
    </Alert>
  {/if}
  {#if notice !== null}
    <div
      role="status"
      class={[
        'flex items-center gap-2.5 rounded-[0.4rem] border px-3 py-2 hs-type-ui leading-snug',
        notice.tone === 'negative'
          ? 'border-[rgb(239_77_77/0.45)] bg-[rgb(239_77_77/0.1)] text-[#fca5a5]'
          : 'border-[var(--hs-line)] bg-[var(--hs-surface-1)] text-[var(--hs-ink)]',
      ]}
    >
      {#if notice.tone === 'negative'}
        <TriangleAlert size={16} class="shrink-0 text-[#f87171]" aria-hidden="true" />
      {:else}
        <CheckCircle2 size={16} class="shrink-0 text-[var(--hs-good)]" aria-hidden="true" />
      {/if}
      <span class="min-w-0 flex-1">{notice.text}</span>
      {#if onDismissNotice}
        <button
          type="button"
          class="grid shrink-0 cursor-pointer place-items-center rounded-[0.35rem] p-1.5 text-[var(--hs-muted)] hover:bg-white/[0.06] hover:text-[var(--hs-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hs-select)]"
          aria-label="Dismiss notification"
          onclick={onDismissNotice}
        >
          <X size={14} aria-hidden="true" />
        </button>
      {/if}
    </div>
  {/if}

  {#if !embedded}
    <header class="flex scroll-mt-20 flex-wrap items-end justify-between gap-4 pt-1">
      <div class="grid gap-1.5">
        <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 class="hs-title text-[clamp(2rem,3.4vw,2.75rem)] leading-none text-[var(--hs-ink)]">
            Hot Seat
          </h1>
          <span
            class="inline-flex items-center rounded-[0.25rem] border border-[var(--hs-line-strong)] bg-[rgb(243_241_235/0.06)] px-2.5 py-0.5 hs-type-label font-semibold text-[var(--hs-muted)]"
          >
            4-season clock
          </span>
        </div>
        <p class="hs-body max-w-[58ch]">
          Four pressure-cooker eras. Manage the cap, work the deadline, draft your future, and
          survive annual ownership reviews.
        </p>
      </div>

      {#if selectedBest !== null}
        <div
          class={[
            'inline-flex items-center gap-3 rounded-[0.35rem] px-3.5 py-2.5',
            isGoldGrade(selectedBest.grade)
              ? 'hs-gold-seal'
              : 'border border-[var(--hs-line)] bg-[var(--hs-surface-1)]',
          ]}
        >
          <Trophy
            size={17}
            class={isGoldGrade(selectedBest.grade) ? 'hs-gold-text' : 'text-[var(--hs-muted)]'}
            aria-hidden="true"
          />
          <div class="leading-tight">
            <span class="block hs-type-label font-medium text-[var(--hs-muted)]">
              Best {scenario.shortName} grade
            </span>
            <strong class="hs-num text-2xl font-extrabold text-[var(--hs-ink)]">
              {selectedBest.grade}
              <span class="text-base font-bold text-[var(--hs-muted)]">
                · {selectedBest.score.toFixed(0)}
              </span>
            </strong>
          </div>
        </div>
      {/if}
    </header>
  {/if}

  {#if activeRun !== null && activeTeam !== null && activeRecord !== null}
    <section
      class="hs-glass hs-glass-rim relative flex flex-wrap items-center gap-4 px-4 py-3.5 sm:px-5"
      data-scenario={activeScenarioId}
      style={themeVarsForScenario(activeScenarioId)}
      aria-label="Saved Hot Seat run"
    >
      <span class={['shrink-0', isDarkLogoTeam(activeTeam.teamId) && 'hs-logo-plate']}>
        <TeamLogo
          team={teamIdentityOf(activeTeam)}
          seasonKey={activeRun.seasonKey}
          size="md"
          eager
        />
      </span>
      <div class="min-w-0 flex-[1_1_14rem]">
        <p class="hs-label text-[var(--hs-rim-text)]">
          {activeIsFinished
            ? activeRun.status === 'fired'
              ? 'Run ended — fired'
              : 'Run complete'
            : activeRun.status === 'continued'
              ? 'Continued play'
              : 'Active franchise'}
        </p>
        <h2 class="hs-heading mt-0.5 text-[var(--hs-ink)]">{activeTeam.displayName}</h2>
        <p class="hs-mono-num mt-0.5 mb-0 hs-type-ui text-[var(--hs-muted)]">
          {activeRun.seasonKey} · Year {seasonIndexOf(activeRun)} of {activeRun.header.clockYears} ·
          {phaseLabel(activeRun.phase)} ·
          <strong class="font-bold text-[var(--hs-ink)]">
            {activeRecord.wins}–{activeRecord.losses}
          </strong>
          {#if titlesWonByUser(activeRun) > 0}
            · {titlesWonByUser(activeRun)} title{titlesWonByUser(activeRun) === 1 ? '' : 's'}
          {/if}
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
    featuredStyle={`${themeVarsForScenario(scenario.id)}--scenario-accent:${scenario.rim};--scenario-accent-2:${scenario.rimSecondary};--scenario-lime:${scenario.rim};`}
    featuredLabel={`Featured Hot Seat: ${scenario.seasonKey} ${scenario.teamName}`}
    featuredGhost={scenario.startYear}
    stripTitle="Select your seat"
    stripHint="Use arrow keys or choose an era"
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
      {#key item.id}
        <div
          class="hs-hero-photo hs-fade-enter pointer-events-none absolute inset-0 bg-cover bg-center"
          style:background-image={`url("${heroArtUrl}")`}
          style:animation-duration="350ms"
          aria-hidden="true"
        ></div>
      {/key}
      <div
        class="pointer-events-none absolute inset-0"
        style="background: linear-gradient(96deg, rgb(8 10 14 / 0.94) 0%, rgb(8 10 14 / 0.78) 48%, rgb(8 10 14 / 0.32) 100%);"
        aria-hidden="true"
      ></div>
      <div
        class="pointer-events-none absolute inset-0"
        style={`background: radial-gradient(58% 92% at 84% 58%, color-mix(in oklab, ${item.rim} 30%, transparent) 0%, transparent 72%);`}
        aria-hidden="true"
      ></div>

      {#key item.id}
        <div
          class="hs-hero-featured hs-enter relative z-[1] grid gap-7 p-[clamp(1.25rem,3.4vw,2.75rem)] min-[900px]:min-h-[28.5rem] min-[900px]:grid-cols-[minmax(0,1.25fr)_minmax(19rem,0.92fr)] min-[900px]:items-center"
        >
          <div class="grid min-w-0 content-center gap-5">
            <div class="flex flex-wrap items-center gap-2.5">
              <Badge tone={difficultyTone(item.difficulty)}>{item.difficulty} pressure</Badge>
              {#if selectedBest !== null}
                <Badge
                  class={isGoldGrade(selectedBest.grade) ? 'hs-gold-seal' : undefined}
                  tone="neutral"
                >
                  Best {selectedBest.grade}
                </Badge>
              {/if}
              <span class="hs-type-ui font-medium text-[var(--hs-ink)]/78">
                {item.conference === 'west' ? 'Western Conference' : 'Eastern Conference'} ·
                {item.seasonKey}
              </span>
            </div>

            <div class="grid gap-1.5">
              <div class="flex flex-wrap items-baseline gap-x-3.5 gap-y-0.5">
                <span class="hs-display-year text-white/95">{item.startYear}</span>
                <span
                  class="font-display text-[clamp(1.1rem,1.9vw,1.45rem)] leading-none font-bold tracking-[0.02em] text-white/78 uppercase"
                >
                  {item.subtitle}
                </span>
              </div>
              <h2 class="hs-display-hero text-white">{item.teamName}</h2>
              <p
                class="m-0 font-display text-[clamp(1.15rem,2.1vw,1.5rem)] leading-tight font-bold"
                style:color="var(--hs-rim-text)"
              >
                {item.title} · {item.stakes}
              </p>
            </div>

            <p class="m-0 max-w-[56ch] hs-type-body leading-relaxed text-[var(--hs-ink)]/84">
              {item.premise}
            </p>

            <dl class="hs-hero-facts">
              <div class="hs-hero-fact">
                <dt>Clock</dt>
                <dd>4 seasons</dd>
              </div>
              <div class="hs-hero-fact">
                <dt>{item.keyPressureLabel}</dt>
                <dd>{item.keyPressureValue}</dd>
              </div>
              <div class="hs-hero-fact">
                <dt>Rule</dt>
                <dd>{item.ruleTag}</dd>
              </div>
              <div class="hs-hero-fact">
                <dt>Picks owed</dt>
                <dd>{item.picksOwed}</dd>
              </div>
              <div class="hs-hero-fact">
                <dt>Core</dt>
                <dd>{item.coreNote}</dd>
              </div>
            </dl>

            <div class="flex flex-wrap items-center gap-3 pt-1">
              {#if activeIsSelected}
                <Button tone="primary" loading={busy} onclick={onResume}>
                  {activeIsFinished ? 'Open saved report' : `Resume ${item.shortName}`}
                  <ArrowRight size={17} aria-hidden="true" />
                </Button>
                <Button tone="secondary" disabled={busy} onclick={() => requestStart(item)}>
                  <RotateCcw size={15} aria-hidden="true" /> New slot
                </Button>
              {:else}
                <Button tone="primary" loading={busy} onclick={() => requestStart(item)}>
                  Take the seat
                  <ArrowRight size={17} aria-hidden="true" />
                </Button>
              {/if}
              {#if selectedFinal !== null && !activeIsSelected}
                <span class="hs-type-ui text-white/75">
                  Last grade:
                  <strong class="font-bold text-white">
                    {selectedFinal.frozenOutcome.reportCard.grade}
                  </strong>
                </span>
              {/if}
            </div>
          </div>

          <div
            class="relative flex flex-col items-center justify-end gap-3.5 min-[900px]:min-h-[23rem]"
          >
            {#key item.id}
              <div
                class={[
                  'absolute top-1 right-2 z-[4]',
                  isDarkLogoTeam(item.teamId) && 'hs-logo-plate-hero',
                ]}
                aria-hidden="true"
              >
                <TeamLogo team={itemIdentity} seasonKey={item.seasonKey} size="lg" eager />
              </div>

              <div
                class="hs-hero-star relative z-[2] flex h-68 w-76 items-end justify-center sm:h-80 sm:w-96"
                aria-hidden="true"
              >
                <PlayerPortrait
                  displayName={item.heroStarName}
                  variant="cutout"
                  frame="hero"
                  eager
                />
              </div>
            {/key}

            <div
              class="hs-glass relative z-[3] flex w-full max-w-[23.5rem] items-center justify-between gap-3 px-3.5 py-2.5"
            >
              <div class="flex shrink-0 items-center -space-x-2" aria-hidden="true">
                {#each item.featuredPlayerNames.slice(0, 4) as starName (starName)}
                  <span
                    class="h-10 w-10 overflow-hidden rounded-full border-2 border-[#0e1118] bg-[var(--hs-surface-2)] shadow-md"
                  >
                    <PlayerPortrait displayName={starName} variant="circle" eager />
                  </span>
                {/each}
              </div>
              <div class="min-w-0 flex-1 text-right">
                <strong
                  class="block truncate font-display hs-type-subhead leading-none font-extrabold text-[var(--hs-ink)] uppercase"
                >
                  {item.heroStarName}
                </strong>
                <span
                  class="mt-0.5 block truncate hs-type-label font-medium"
                  style:color="var(--hs-rim-text)"
                >
                  {item.mandateShort}
                </span>
              </div>
            </div>
          </div>
        </div>
      {/key}
    {/snippet}

    {#snippet card(item)}
      {@const itemIdentity = {
        teamId: item.teamId,
        abbreviation: item.abbreviation,
        colors: { primary: item.rim, secondary: item.rimSecondary },
      }}
      {@const itemBest = recordFor(item.id)?.best ?? null}
      <div
        class="relative flex h-28 items-end justify-between overflow-hidden px-3 pt-2.5"
        style={`background: radial-gradient(95% 118% at 72% 100%, color-mix(in oklab, ${item.rim} 48%, #141820) 0%, #0d1016 86%);`}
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
        <div class="-mr-2 flex h-28 w-36 items-end justify-end" aria-hidden="true">
          <PlayerPortrait displayName={item.heroStarName} variant="cutout" frame="thumb" eager />
        </div>
      </div>
      <div class="grid gap-1 border-t border-[var(--hs-line-soft)] bg-[#0e1117] px-3 py-2.5">
        <div class="flex items-center justify-between gap-2">
          <span class="hs-mono-num hs-type-label font-medium text-[var(--hs-muted)]">
            {item.seasonKey}
          </span>
          <span class="hs-type-label font-semibold text-[var(--hs-dim)]">{item.difficulty}</span>
        </div>
        <strong
          class="truncate font-display hs-type-heading leading-none font-extrabold text-[var(--hs-ink)] uppercase"
        >
          {item.teamName}
        </strong>
        <span class="truncate hs-type-ui text-[var(--hs-muted)]">{item.mandateShort}</span>
        {#if item.picksOwed !== 'No picks owed'}
          <span class="truncate hs-type-label font-semibold text-[var(--hs-warn)]">
            Owes {item.picksOwed}
          </span>
        {/if}
      </div>
    {/snippet}

    <div
      class="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[var(--hs-line-soft)] pt-3.5 hs-type-ui text-[var(--hs-muted)]"
    >
      <span class="inline-flex items-center gap-2">
        <Clock3 size={15} class="text-[var(--hs-dim)]" aria-hidden="true" />
        4-season scored window with annual owner reviews
      </span>
      <span class="inline-flex items-center gap-2">
        <ShieldCheck size={15} class="text-[var(--hs-dim)]" aria-hidden="true" />
        Local-first saves resume right where you left off
      </span>
    </div>
  </ScenarioShelf>
</div>

<style>
  .hs-hero-photo {
    opacity: 0.42;
  }

  .hs-hero-facts {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 1rem 2rem;
    margin: 0;
    padding: 0.85rem 0 0;
    border-top: 1px solid rgb(243 241 235 / 0.14);
  }

  .hs-hero-fact {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
  }

  .hs-hero-fact dt {
    color: rgb(243 241 235 / 0.62);
    font-family: var(--hs-font-body);
    font-size: 0.75rem;
    font-weight: 500;
  }

  .hs-hero-fact dd {
    margin: 0;
    color: #f3f1eb;
    font-family: var(--hs-font-display);
    font-size: 1.55rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: -0.01em;
    font-variant-numeric: tabular-nums;
    text-transform: uppercase;
  }

  @media (max-width: 520px) {
    .hs-hero-facts {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.75rem;
    }

    .hs-hero-fact dd {
      font-size: 1.2rem;
    }
  }

  /* Phones: the fixed 19rem star well plus 18rem gaps pushed the CTAs far
     below the fold; shrink the well and tighten the stack. */
  @media (max-width: 639px) {
    .hs-hero-featured {
      gap: 1.25rem;
      padding: 1rem;
    }
    .hs-hero-star {
      width: 100%;
      max-width: 15rem;
      height: 12.5rem;
      margin-inline: auto;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-hero-facts {
      gap: 1.22rem 2.44rem;
      padding: 1.037rem 0 0;
    }
    .hs-hero-fact {
      gap: 0.183rem;
    }
    .hs-hero-fact dt {
      font-size: 0.915rem;
    }
    .hs-hero-fact dd {
      font-size: 1.6585rem;
    }
  }
</style>
