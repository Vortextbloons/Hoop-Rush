<script lang="ts">
  import type { RewriteCatalog, RewriteScenario } from '@hoop-rush/data-contracts';
  import type { RewriteRunSummary } from '@hoop-rush/persistence';
  import {
    Archive,
    ArrowRight,
    Clock3,
    RotateCcw,
    ShieldCheck,
    Sparkles,
    Trophy,
  } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import ScenarioShelf from '#lib/components/screens/ScenarioShelf.svelte';
  import {
    findPlayer,
    playoffFinishLabel,
    scenarioStampForRuns,
    scenarioYearParts,
    systemName,
    teamOf,
    themeVars,
    type RewriteStampState,
  } from './rewrite-presentation.js';

  let {
    catalog,
    runs,
    activeRunId,
    busy,
    onstart,
    onresume,
  }: {
    catalog: RewriteCatalog;
    runs: readonly RewriteRunSummary[];
    activeRunId: string | null;
    busy: boolean;
    onstart: (scenarioId: string) => void;
    onresume: (runId: string) => void;
  } = $props();

  let pendingScenario = $state<RewriteScenario | null>(null);
  let selectedId = $state<string | null>(null);

  const activeRun = $derived(
    activeRunId === null ? null : (runs.find((run) => run.runId === activeRunId) ?? null),
  );
  const activeScenario = $derived(
    activeRun === null
      ? null
      : (catalog.scenarios.find((scenario) => scenario.id === activeRun.scenarioId) ?? null),
  );
  const activeInProgress = $derived(activeRun?.status === 'active');
  const completedRuns = $derived(runs.filter((run) => run.status === 'completed'));

  const featuredScenario = $derived(
    (selectedId !== null ? catalog.scenarios.find((s) => s.id === selectedId) : null) ??
      activeScenario ??
      catalog.scenarios.find((s) => s.id === '1995-96-bulls') ??
      catalog.scenarios[0]!,
  );
  const featuredTeam = $derived(teamOf(featuredScenario, featuredScenario.teamId));
  const featuredYear = $derived(scenarioYearParts(featuredScenario.seasonKey));
  const featuredStamp = $derived(scenarioStampForRuns(runs, featuredScenario.id));
  const featuredStar = $derived(
    findPlayer(featuredScenario, featuredScenario.realStar.playerId)?.player ?? null,
  );
  const featuredActiveRun = $derived(
    runs.find((run) => run.scenarioId === featuredScenario.id && run.status === 'active') ?? null,
  );

  function selectEra(scenarioId: string): void {
    selectedId = scenarioId;
  }

  function requestStart(scenario: RewriteScenario): void {
    if (busy) return;
    if (activeInProgress) {
      pendingScenario = scenario;
      return;
    }
    onstart(scenario.id);
  }

  function confirmStart(): void {
    const scenario = pendingScenario;
    pendingScenario = null;
    if (scenario !== null) onstart(scenario.id);
  }

  function stampLabel(status: RewriteStampState): string {
    if (status === 'matched') return 'MATCHED';
    if (status === 'rewrote') return 'REWROTE';
    if (status === 'fell-short') return 'FELL SHORT';
    if (status === 'in-progress') return 'IN PROGRESS';
    return 'OPEN ERA';
  }

  function activeProgress(run: RewriteRunSummary): string {
    if (run.status === 'completed') return 'SEASON COMPLETE';
    if (run.completedRegularSlots >= 82) return 'POSTSEASON';
    return `GAME ${String(run.completedRegularSlots + 1)} OF 82`;
  }

  function recordOf(run: RewriteRunSummary): string {
    if (run.regularWins === null || run.regularLosses === null) return '—';
    return `${String(run.regularWins)}–${String(run.regularLosses)}`;
  }

  function eraLabel(scenario: RewriteScenario): string {
    const last = scenario.teamName.split(' ').at(-1) ?? scenario.teamName;
    return `${scenarioYearParts(scenario.seasonKey).start} ${last}`;
  }
</script>

<div class="broadcast-root grid gap-5 text-[var(--rw-ink)]" style={themeVars(featuredScenario)}>
  <!-- Top Broadcast Wordmark Bar (MyNBA ERAS vibe) -->
  <header class="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
    <div class="flex flex-wrap items-center gap-x-4.5 gap-y-2.5">
      <span class="inline-flex flex-col items-start leading-[0.85]">
        <em
          class="font-display text-[1.55rem] font-extrabold tracking-[0.02em] text-red-500 italic"
        >
          REWRITE
        </em>
        <b
          class="mt-0.5 -skew-x-[10deg] bg-[#1968b8] px-1.5 py-0.5 font-display text-[0.92rem] font-extrabold tracking-[0.14em] text-white"
        >
          ERAS
        </b>
      </span>
      <p class="m-0 max-w-136 text-[0.84rem] leading-[1.45] font-medium text-[var(--rw-muted)]">
        Take over a real NBA franchise in an iconic season. Fixed roster. Real league. Different
        ending.
      </p>
    </div>
    <div class="flex flex-wrap gap-x-3.5 gap-y-2" aria-label="Color key">
      <span
        class="inline-flex items-center gap-1.5 font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] [&>i]:h-[0.2rem] [&>i]:w-3 [&>i]:rounded-[1px] [&>i]:bg-current text-[var(--rw-real)]"
        data-tone="real"
      >
        <i></i>REAL HISTORY
      </span>
      <span
        class="inline-flex items-center gap-1.5 font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] [&>i]:h-[0.2rem] [&>i]:w-3 [&>i]:rounded-[1px] [&>i]:bg-current text-[var(--rw-sim)]"
        data-tone="sim"
      >
        <i></i>YOUR SIM
      </span>
    </div>
  </header>

  <!-- Active Season Quick-Resume Banner -->
  {#if activeRun !== null && activeScenario !== null}
    {@const team = teamOf(activeScenario, activeScenario.teamId)}
    <section
      class="relative flex flex-wrap items-center gap-x-4 gap-y-3 overflow-hidden rounded-[0.3rem] border border-[color-mix(in_oklab,var(--rw-accent)_55%,rgb(255_255_255/0.14))] bg-[linear-gradient(95deg,color-mix(in_oklab,var(--rw-accent)_26%,#14161e)_0%,#16171d_55%)] py-3 pr-3.5 pl-5"
      style={themeVars(activeScenario)}
      aria-label="Active Rewrite season"
    >
      <div class="absolute inset-y-0 left-0 w-1 bg-[var(--rw-lime)]" aria-hidden="true"></div>
      <TeamLogo {team} seasonKey={activeScenario.seasonKey} size="md" eager className="rw-logo" />
      <div class="min-w-0 flex-[1_1_13rem]">
        <p
          class="m-0 font-mono text-[0.6875rem] font-extrabold tracking-[0.1em] text-[var(--rw-lime)]"
        >
          {activeRun.status === 'completed' ? 'REPORT READY' : 'ACTIVE FRANCHISE'} · {activeScenario.seasonKey}
        </p>
        <h2 class="mt-0.5 mb-0 font-display text-[1.35rem] leading-none font-extrabold uppercase">
          {team.displayName}
        </h2>
        <p class="mt-1 mb-0 text-[0.74rem] text-[var(--rw-muted)] [&_strong]:text-[var(--rw-ink)]">
          {activeScenario.coachName} · {systemName(activeRun.systemId)} · {activeProgress(
            activeRun,
          )}
          {#if activeRun.completedRegularSlots > 0 && activeRun.status === 'active'}
            · <strong>{recordOf(activeRun)}</strong>
          {/if}
        </p>
      </div>
      <Button tone="primary" size="sm" loading={busy} onclick={() => onresume(activeRun.runId)}>
        {activeRun.status === 'completed' ? 'Open Report' : 'Continue'}
        <ArrowRight size={15} aria-hidden="true" />
      </Button>
    </section>
  {/if}

  <ScenarioShelf
    items={catalog.scenarios}
    selectedId={featuredScenario.id}
    getId={(scenario) => scenario.id}
    onSelect={selectEra}
    featuredStyle={themeVars(featuredScenario)}
    featuredLabel={`Featured era: ${featuredScenario.seasonKey} ${featuredTeam.displayName}`}
    featuredGhost={featuredYear.start}
    stripTitle={`Select Era · ${catalog.scenarios.length} Open`}
    stripHint="Tap an era or swipe the strip"
    stripLabel="Choose a Rewrite era"
    headingId="rw-strip-heading"
    itemStyle={(scenario) => themeVars(scenario)}
  >
    {#snippet featured()}
      <div
        class="relative z-[1] grid gap-5 p-[clamp(1.15rem,3vw,2.35rem)] min-[860px]:min-h-[23.5rem] min-[860px]:grid-cols-[minmax(0,1.15fr)_minmax(18rem,0.95fr)] min-[860px]:items-center min-[860px]:pb-[1.8rem]"
      >
        <div class="grid min-w-0 content-center gap-3.5">
          <div class="flex flex-wrap items-center gap-1.5">
            <Badge
              class="rounded-[0.16rem] border-transparent px-2 py-0.5 text-[0.6875rem] tracking-[0.1em] data-[stamp=in-progress]:bg-[#1968b8] data-[stamp=in-progress]:text-white data-[stamp=matched]:bg-[var(--rw-real)] data-[stamp=matched]:text-[#0b0d10] data-[stamp=rewrote]:bg-[var(--rw-lime)] data-[stamp=rewrote]:text-[#0b0d10]"
              data-stamp={featuredStamp.state}
            >
              {stampLabel(featuredStamp.state)}
            </Badge>
            {#if featuredStamp.revisionist}
              <Badge
                tone="primary"
                class="rounded-[0.16rem] border-transparent bg-[#d4f536] px-2 py-0.5 text-[0.6875rem] tracking-[0.08em] text-[#0b0d10]"
              >
                <Sparkles size={11} aria-hidden="true" /> REVISIONIST
              </Badge>
            {/if}
            <span class="font-mono text-[0.6875rem] font-bold tracking-[0.08em] text-white/70">
              {featuredScenario.conference === 'east' ? 'EASTERN' : 'WESTERN'} · {featuredScenario.seasonKey}
            </span>
          </div>

          <h1
            class="m-0 font-display text-[clamp(2.6rem,6.2vw,4.4rem)] leading-[0.88] font-extrabold tracking-[-0.015em] text-[#e8f532] uppercase [text-shadow:0_4px_24px_rgb(0_0_0/0.45)]"
          >
            {featuredTeam.displayName}
          </h1>
          <p
            class="-mt-1 mb-0 font-display text-[clamp(1.25rem,2.6vw,1.7rem)] leading-[1.05] font-extrabold tracking-[0.03em] text-white uppercase"
          >
            {featuredScenario.directiveTitle}
          </p>
          <p class="m-0 max-w-136 text-[0.9rem] leading-[1.55] text-white/85 [&_strong]:text-white">
            {featuredScenario.directiveDescription} Led by
            <strong>{featuredScenario.characterName}</strong>
            : {featuredScenario.characterNote}
          </p>

          <div class="grid max-w-136 grid-cols-3 gap-2 max-[520px]:grid-cols-1">
            <div
              class="grid gap-0.5 rounded-[0.22rem] border border-white/15 bg-[rgb(11_13_18/0.56)] px-2.5 py-2 backdrop-blur-md"
            >
              <span class="font-mono text-[0.6875rem] font-bold tracking-[0.08em] text-white/60">
                REAL BENCHMARK
              </span>
              <strong
                class="overflow-hidden font-display text-[1.1rem] leading-[1.05] font-extrabold whitespace-nowrap text-ellipsis uppercase text-[var(--rw-real)]"
              >
                {featuredScenario.realWins}–{featuredScenario.realLosses}
              </strong>
              <em class="font-mono text-[0.6875rem] text-white/70 not-italic">
                {playoffFinishLabel(featuredScenario.realPlayoffFinish)}
              </em>
            </div>
            <div
              class="grid gap-0.5 rounded-[0.22rem] border border-white/15 bg-[rgb(11_13_18/0.56)] px-2.5 py-2 backdrop-blur-md"
            >
              <span class="font-mono text-[0.6875rem] font-bold tracking-[0.08em] text-white/60">
                HEAD COACH
              </span>
              <strong
                class="overflow-hidden font-display text-[1.1rem] leading-[1.05] font-extrabold whitespace-nowrap text-ellipsis uppercase"
              >
                {featuredScenario.coachName}
              </strong>
              <em class="font-mono text-[0.6875rem] text-white/70 not-italic">
                {systemName(featuredScenario.nativeSystem)}
              </em>
            </div>
            <div
              class="grid gap-0.5 rounded-[0.22rem] border border-white/15 bg-[rgb(11_13_18/0.56)] px-2.5 py-2 backdrop-blur-md"
            >
              <span class="font-mono text-[0.6875rem] font-bold tracking-[0.08em] text-white/60">
                FRANCHISE STAR
              </span>
              <strong
                class="overflow-hidden font-display text-[1.1rem] leading-[1.05] font-extrabold whitespace-nowrap text-ellipsis uppercase"
              >
                {featuredScenario.realStar.displayName}
              </strong>
              <em class="font-mono text-[0.6875rem] text-white/70 not-italic">
                {featuredScenario.realStar.ppg.toFixed(1)} / {featuredScenario.realStar.rpg.toFixed(
                  1,
                )}
                / {featuredScenario.realStar.apg.toFixed(1)}
              </em>
            </div>
          </div>

          <div class="mt-0.5 flex flex-wrap gap-2">
            {#if featuredActiveRun !== null}
              <Button
                tone="primary"
                loading={busy}
                onclick={() => onresume(featuredActiveRun.runId)}
              >
                Resume {featuredTeam.displayName.split(' ').at(-1)}
                <ArrowRight size={17} aria-hidden="true" />
              </Button>
              <Button
                tone="secondary"
                disabled={busy}
                onclick={() => requestStart(featuredScenario)}
              >
                <RotateCcw size={15} aria-hidden="true" /> New Run
              </Button>
            {:else if featuredStamp.bestRunId !== null && featuredStamp.state !== 'in-progress'}
              <Button tone="primary" loading={busy} onclick={() => requestStart(featuredScenario)}>
                Replay Era
                <RotateCcw size={16} aria-hidden="true" />
              </Button>
              <Button tone="secondary" onclick={() => onresume(featuredStamp.bestRunId!)}>
                <Trophy size={15} aria-hidden="true" /> Best Report
              </Button>
            {:else}
              <Button
                tone="primary"
                loading={busy && pendingScenario?.id === featuredScenario.id}
                disabled={busy}
                onclick={() => requestStart(featuredScenario)}
              >
                Play Era
                <ArrowRight size={17} aria-hidden="true" />
              </Button>
            {/if}
          </div>
        </div>

        <div
          class="relative flex min-h-62 items-end justify-center min-[860px]:-mb-[1.8rem] min-[860px]:min-h-84"
          aria-hidden="true"
        >
          <div
            class="absolute top-1 right-2 scale-[1.15] opacity-[0.92] [filter:drop-shadow(0_10px_28px_rgb(0_0_0/0.65))]"
          >
            <TeamLogo
              team={featuredTeam}
              seasonKey={featuredScenario.seasonKey}
              size="hero"
              eager
              className="rw-logo"
            />
          </div>
          {#if featuredStar !== null}
            <div
              class="relative z-[1] flex h-[clamp(14.5rem,30vw,21.5rem)] w-[min(19rem,78%)] items-end justify-center"
            >
              <PlayerFace
                player={featuredStar}
                size="fill"
                variant="cutout"
                eager
                legacyMask
                class="rw-face"
              />
            </div>
          {/if}
          <div
            class="absolute bottom-2.5 left-1/2 z-[2] grid justify-items-center rounded-[0.2rem] border border-white/20 bg-[rgb(11_13_18/0.86)] px-3 py-1.5 whitespace-nowrap backdrop-blur-md [transform:translateX(-50%)]"
          >
            <strong
              class="font-display text-base leading-none font-extrabold tracking-[0.04em] uppercase"
            >
              {featuredScenario.realStar.displayName}
            </strong>
            <span class="mt-0.5 font-mono text-[0.6875rem] font-bold text-[var(--rw-lime)]">
              {featuredScenario.realStar.ppg.toFixed(1)} PPG · {featuredScenario.seasonKey}
            </span>
          </div>
        </div>
      </div>
    {/snippet}

    {#snippet card(scenario, selected, index)}
      {@const team = teamOf(scenario, scenario.teamId)}
      {@const stamp = scenarioStampForRuns(runs, scenario.id)}
      {@const star = findPlayer(scenario, scenario.realStar.playerId)?.player ?? null}
      <div
        class="relative h-[6.2rem] overflow-hidden bg-[radial-gradient(85%_95%_at_50%_100%,color-mix(in_oklab,var(--rw-accent)_62%,#181a24)_0%,#10121a_88%)]"
        aria-hidden="true"
      >
        {#if star !== null}
          <PlayerFace
            player={star}
            size="fill"
            variant="cutout"
            eager={index < 3}
            legacyMask
            class="rw-face"
          />
        {/if}
        <span class="absolute top-1.5 left-1.5 z-[2]">
          <TeamLogo {team} seasonKey={scenario.seasonKey} size="sm" className="rw-logo" />
        </span>
        {#if stamp.state !== 'unplayed'}
          <span
            class="absolute top-2 right-2 z-[2] h-2 w-2 rounded-full border border-[#0b0d10] bg-[var(--rw-dim)] data-[stamp=in-progress]:bg-sky-400 data-[stamp=matched]:bg-[var(--rw-real)] data-[stamp=rewrote]:bg-[var(--rw-lime)]"
            data-stamp={stamp.state}
          ></span>
        {/if}
      </div>
      <div class="grid gap-0.5 bg-[#0d0e13] px-2 py-1.5">
        <span class="font-mono text-[0.6875rem] font-bold text-[var(--rw-muted)]">
          {scenario.seasonKey}
        </span>
        <strong
          class="overflow-hidden font-display text-[0.94rem] leading-none font-extrabold tracking-[0.02em] whitespace-nowrap text-ellipsis uppercase"
        >
          {eraLabel(scenario)}
        </strong>
      </div>
    {/snippet}

    <!-- Compact Compare Matrix (All Eras at a Glance) -->
    <section class="grid gap-2.5" aria-labelledby="rw-matrix-heading">
      <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5">
        <h2
          id="rw-matrix-heading"
          class="m-0 font-display text-[1.25rem] font-extrabold tracking-[0.05em] text-[var(--rw-ink)] uppercase"
        >
          All Scenarios at a Glance
        </h2>
        <span
          class="font-mono text-[0.6875rem] font-bold tracking-[0.06em] text-[var(--rw-dim)] uppercase"
        >
          Every era unlocked from day one
        </span>
      </div>
      <div class="grid gap-2.5 min-[680px]:grid-cols-2 min-[1060px]:grid-cols-3">
        {#each catalog.scenarios as scenario (scenario.id)}
          {@const team = teamOf(scenario, scenario.teamId)}
          {@const stamp = scenarioStampForRuns(runs, scenario.id)}
          {@const selected = scenario.id === featuredScenario.id}
          <Panel
            as="article"
            padding="sm"
            class="grid gap-2 border-t-[3px] border-t-[var(--rw-accent)] data-[selected=true]:border-white/35 data-[selected=true]:border-t-[var(--rw-lime)] data-[selected=true]:bg-[#1c1e27]"
            data-selected={selected ? 'true' : undefined}
            style={themeVars(scenario)}
          >
            <div class="flex items-center gap-2.5">
              <TeamLogo {team} seasonKey={scenario.seasonKey} size="md" className="rw-logo" />
              <div class="min-w-0 flex-1">
                <span class="block font-mono text-[0.6875rem] font-bold text-[var(--rw-muted)]">
                  {scenario.seasonKey}
                </span>
                <h3
                  class="mt-0.5 mb-0 overflow-hidden font-display text-[1.15rem] leading-none font-extrabold whitespace-nowrap text-ellipsis uppercase"
                >
                  {team.displayName}
                </h3>
              </div>
              <Badge
                class="rounded-[0.15rem] border-transparent px-1.5 py-0.5 text-[0.6875rem] tracking-[0.06em] whitespace-nowrap data-[stamp=in-progress]:bg-[#1968b8] data-[stamp=in-progress]:text-white data-[stamp=matched]:bg-[var(--rw-real)] data-[stamp=matched]:text-[#0b0d10] data-[stamp=rewrote]:bg-[var(--rw-lime)] data-[stamp=rewrote]:text-[#0b0d10]"
                data-stamp={stamp.state}
              >
                {stampLabel(stamp.state)}
              </Badge>
            </div>
            <p class="m-0 text-[0.78rem] leading-[1.35] font-semibold text-[#d6dae3]">
              {scenario.directiveTitle}
            </p>
            <div
              class="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[0.6875rem] font-bold text-[var(--rw-muted)] [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1"
            >
              <span>
                <Archive size={12} aria-hidden="true" /> Real
                <b class="text-[var(--rw-real)]">{scenario.realWins}–{scenario.realLosses}</b>
              </span>
              <span>{playoffFinishLabel(scenario.realPlayoffFinish)}</span>
              {#if stamp.attemptCount > 0}
                <span><Clock3 size={12} aria-hidden="true" /> {stamp.attemptCount}x</span>
              {/if}
            </div>
            <div class="mt-0.5 flex gap-1.5">
              <Button
                size="sm"
                class="min-h-11 flex-1 font-display text-[0.84rem] font-extrabold tracking-[0.05em] uppercase hover:border-[var(--rw-lime)] hover:bg-[var(--rw-lime)] hover:text-[#0b0d10]"
                onclick={() => {
                  selectEra(scenario.id);
                  requestStart(scenario);
                }}
                disabled={busy}
              >
                {stamp.bestRunId && stamp.state !== 'in-progress' ? 'Replay' : 'Play Era'}
                <ArrowRight size={13} aria-hidden="true" />
              </Button>
              {#if stamp.bestRunId && stamp.state !== 'in-progress'}
                <Button
                  size="sm"
                  tone="secondary"
                  class="min-h-11 flex-none bg-transparent font-display text-[0.84rem] font-extrabold tracking-[0.05em] uppercase"
                  onclick={() => onresume(stamp.bestRunId!)}
                >
                  <Trophy size={13} aria-hidden="true" /> Report
                </Button>
              {/if}
            </div>
          </Panel>
        {/each}
      </div>
    </section>

    <!-- Saved Completed Record Book -->
    {#if completedRuns.length > 0}
      <section class="grid gap-2.5" aria-labelledby="rw-shelf-history-title">
        <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5">
          <h2
            id="rw-shelf-history-title"
            class="m-0 font-display text-[1.25rem] font-extrabold tracking-[0.05em] text-[var(--rw-ink)] uppercase"
          >
            Your Rewritten Record Book
          </h2>
          <span
            class="font-mono text-[0.6875rem] font-bold tracking-[0.06em] text-[var(--rw-dim)] uppercase"
          >
            Tap any run to open full report
          </span>
        </div>
        <div class="grid gap-2 min-[700px]:grid-cols-2">
          {#each completedRuns.slice(0, 6) as run (run.runId)}
            {@const scenario = catalog.scenarios.find((entry) => entry.id === run.scenarioId)}
            {#if scenario}
              {@const team = teamOf(scenario, scenario.teamId)}
              <button
                type="button"
                class="flex cursor-pointer items-center gap-2.5 rounded border border-[var(--rw-line)] bg-[var(--rw-bg-elev)] px-3 py-2.5 text-left text-[var(--rw-ink)] transition-colors hover:border-[var(--rw-lime)] hover:bg-[var(--rw-bg-hover)]"
                style={themeVars(scenario)}
                onclick={() => onresume(run.runId)}
              >
                <TeamLogo {team} seasonKey={scenario.seasonKey} size="sm" className="rw-logo" />
                <span
                  class="font-display text-[1.5rem] leading-none font-extrabold text-[var(--rw-real)]"
                >
                  {scenarioYearParts(scenario.seasonKey).start}
                </span>
                <span class="grid min-w-0 flex-1">
                  <strong class="font-display text-base font-extrabold uppercase">
                    {team.displayName}
                  </strong>
                  <span class="font-mono text-[0.6875rem] font-bold text-[var(--rw-muted)]">
                    {recordOf(run)} · {run.grade === 'rewrote'
                      ? 'REWROTE'
                      : run.grade === 'matched'
                        ? 'MATCHED'
                        : 'FELL SHORT'}
                    {#if run.revisionist}
                      · REV{/if}
                  </span>
                </span>
                <Sparkles size={14} aria-hidden="true" />
              </button>
            {/if}
          {/each}
        </div>
      </section>
    {/if}

    <p
      class="m-0 flex items-center gap-1.5 border-t border-[var(--rw-line-soft)] pt-3 text-[0.74rem] leading-[1.45] text-[var(--rw-dim)]"
    >
      <ShieldCheck size={14} aria-hidden="true" />
      No drafts, signings, trades, or scripted injuries. Real rosters, real schedules, health driven by
      minutes, back-to-backs, and rest.
    </p>
  </ScenarioShelf>
</div>

<ConfirmDialog
  open={pendingScenario !== null}
  onOpenChange={(open) => {
    if (!open) pendingScenario = null;
  }}
  title="Start a new Rewrite season?"
  description={activeScenario === null
    ? 'Your current season stays saved and can be resumed from the shelf.'
    : `${activeScenario.teamName} ${activeScenario.seasonKey} is still in progress. It stays saved on the shelf; this starts a new run for ${pendingScenario?.teamName ?? 'another team'}.`}
  confirmLabel="Start new season"
  cancelLabel="Keep current run"
  tone="primary"
  {busy}
  onConfirm={confirmStart}
/>
