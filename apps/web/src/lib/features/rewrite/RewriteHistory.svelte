<script lang="ts">
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import type { RewriteRunSummary } from '@hoop-rush/persistence';
  import {
    Archive,
    Clock3,
    Crown,
    Flame,
    History,
    RotateCcw,
    ShieldAlert,
    Sparkles,
    TrendingUp,
    Trophy,
    Zap,
  } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import {
    findPlayer,
    formatSigned,
    gradeTone,
    playoffFinishLabel,
    rewriteHistoryTracker,
    rewriteStoryMoments,
    scenarioYearParts,
    systemName,
    userTeamOf,
  } from './rewrite-presentation.js';

  let {
    scenario,
    run,
    runs,
    onOpenReport,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
    runs: readonly RewriteRunSummary[];
    onOpenReport: (runId: string) => void;
  } = $props();

  const team = $derived(userTeamOf(scenario));
  const year = $derived(scenarioYearParts(scenario.seasonKey));
  const tracker = $derived(rewriteHistoryTracker(run, scenario));
  const realStarPlayer = $derived(findPlayer(scenario, scenario.realStar.playerId)?.player ?? null);
  const allMoments = $derived([...rewriteStoryMoments(run, scenario)].reverse());

  type MomentFilter = 'all' | 'streak' | 'breakout' | 'comeback' | 'record-chase' | 'playoff';
  let momentFilter = $state<MomentFilter>('all');

  const filteredMoments = $derived(
    momentFilter === 'all'
      ? allMoments
      : allMoments.filter((m) =>
          momentFilter === 'playoff'
            ? m.kind === 'playoff' || m.kind === 'championship'
            : m.kind === momentFilter,
        ),
  );

  const otherRuns = $derived(
    runs
      .filter((entry) => entry.scenarioId === scenario.id && entry.runId !== run.runId)
      .sort((left, right) => right.updatedAtIso.localeCompare(left.updatedAtIso)),
  );
  const completedAttempts = $derived(otherRuns.filter((entry) => entry.status === 'completed'));
  const activeOthersCount = $derived(otherRuns.filter((entry) => entry.status === 'active').length);

  function recordOf(entry: RewriteRunSummary): string {
    if (entry.regularWins === null || entry.regularLosses === null) return '—';
    return `${String(entry.regularWins)}–${String(entry.regularLosses)}`;
  }

  function momentLabel(kind: string): string {
    switch (kind) {
      case 'comeback':
        return 'COMEBACK';
      case 'injury-crisis':
        return 'NEXT MAN UP';
      case 'breakout':
        return 'BREAKOUT';
      case 'record-chase':
        return 'RECORD CHASE';
      case 'streak':
        return 'STREAK';
      case 'shootout':
        return 'SHOOTOUT';
      case 'playoff':
        return 'PLAYOFFS';
      default:
        return 'CHAMPIONSHIP';
    }
  }

  function filterCount(filter: MomentFilter): number {
    if (filter === 'all') return allMoments.length;
    if (filter === 'playoff') {
      return allMoments.filter((m) => m.kind === 'playoff' || m.kind === 'championship').length;
    }
    return allMoments.filter((m) => m.kind === filter).length;
  }
</script>

<div class="grid gap-3.5 text-[var(--rw-ink)]">
  <!-- Dramatic Top Broadcast Banner: Your Run vs Real History -->
  <header
    class="flex flex-wrap items-center justify-between gap-x-5 gap-y-3.5 rounded border border-[var(--rw-line)] bg-[radial-gradient(60%_120%_at_8%_0%,color-mix(in_oklab,var(--rw-accent)_24%,transparent)_0%,transparent_65%),#14151c] px-4 py-3.5"
  >
    <div class="flex min-w-0 items-center gap-3">
      <TeamLogo {team} seasonKey={scenario.seasonKey} size="lg" eager className="rw-logo" />
      <div>
        <p class="bcast-kicker text-[var(--rw-dim)]">
          FRANCHISE ARCHIVE &amp; TIMELINE · {scenario.seasonKey}
        </p>
        <h2
          class="mt-0.5 mb-0 font-display text-[clamp(1.5rem,3vw,2.2rem)] leading-[0.96] font-extrabold uppercase"
        >
          {team.displayName}
        </h2>
        <p class="mt-1 mb-0 font-mono text-[0.6875rem] font-bold text-[var(--rw-muted)]">
          {scenario.directiveTitle} ·
          <span class="text-[var(--rw-real)]">
            Benchmark: {scenario.realWins}–{scenario.realLosses} ({playoffFinishLabel(
              scenario.realPlayoffFinish,
            )})
          </span>
        </p>
      </div>
    </div>

    <div class="flex flex-wrap gap-1.5">
      <div
        class="grid min-w-[4.3rem] justify-items-center rounded-[0.22rem] border border-[var(--rw-line)] bg-[#0e0f14] px-2.5 py-1.5 leading-none"
      >
        <span
          class="font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-dim)]"
        >
          YOU
        </span>
        <strong class="mt-0.5 font-display text-[1.3rem] font-extrabold tabular-nums">
          {tracker.wins}–{tracker.losses}
        </strong>
      </div>
      <div
        class="grid min-w-[4.3rem] justify-items-center rounded-[0.22rem] border border-[var(--rw-line)] bg-[#0e0f14] px-2.5 py-1.5 leading-none"
      >
        <span
          class="font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-dim)]"
        >
          PACE
        </span>
        <strong
          class="mt-0.5 font-display text-[1.3rem] font-extrabold tabular-nums text-[var(--rw-lime)]"
        >
          {tracker.gamesPlayed === 0 ? '—' : `${Math.round(tracker.winPace)}W`}
        </strong>
      </div>
      <div
        class="grid min-w-[4.3rem] justify-items-center rounded-[0.22rem] border border-[var(--rw-line)] bg-[#0e0f14] px-2.5 py-1.5 leading-none"
      >
        <span
          class="font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-dim)]"
        >
          VS REAL
        </span>
        <strong
          class="mt-0.5 font-display text-[1.3rem] font-extrabold tabular-nums data-[sign=down]:text-[#f87171] data-[sign=up]:text-[#4ade80]"
          data-sign={tracker.delta > 0.5 ? 'up' : tracker.delta < -0.5 ? 'down' : undefined}
        >
          {tracker.gamesPlayed === 0 ? '—' : formatSigned(tracker.delta)}
        </strong>
      </div>
      <div
        class="grid min-w-[4.3rem] justify-items-center rounded-[0.22rem] border border-[var(--rw-line)] bg-[#0e0f14] px-2.5 py-1.5 leading-none"
      >
        <span
          class="font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-dim)]"
        >
          MOMENTS
        </span>
        <strong class="mt-0.5 font-display text-[1.3rem] font-extrabold tabular-nums">
          {allMoments.length}
        </strong>
      </div>
    </div>
  </header>

  <div
    class="grid gap-3.5 min-[1024px]:grid-cols-[minmax(0,1.35fr)_minmax(20rem,0.92fr)] min-[1024px]:items-start"
  >
    <!-- LEFT: Rich Broadcast Story Ledger -->
    <Panel as="section" padding="sm" aria-labelledby="rw-history-story-title">
      <div class="bcast-panel-head">
        <div>
          <p class="bcast-kicker text-[var(--rw-dim)]">SEASON STORY · {scenario.seasonKey}</p>
          <h3
            id="rw-history-story-title"
            class="mt-0.5 font-display text-[1.38rem] leading-none font-extrabold uppercase"
          >
            The Season, In Facts
          </h3>
        </div>
        <span class="bcast-chip">{filteredMoments.length} ENTRIES</span>
      </div>

      <!-- Filter Chips -->
      {#if allMoments.length > 0}
        <div class="mb-3.5 flex flex-wrap gap-1" role="group" aria-label="Filter season moments">
          {#each [{ id: 'all', label: 'All' }, { id: 'streak', label: 'Streaks' }, { id: 'breakout', label: 'Breakouts' }, { id: 'comeback', label: 'Comebacks' }, { id: 'record-chase', label: 'Records' }, { id: 'playoff', label: 'Playoffs' }] as f (f.id)}
            {@const count = filterCount(f.id as MomentFilter)}
            {#if f.id === 'all' || count > 0}
              <button
                type="button"
                class="inline-flex cursor-pointer items-center gap-1 rounded-[0.2rem] border border-[var(--rw-line)] bg-[#101116] px-2 py-1 font-mono text-[0.6875rem] font-extrabold tracking-[0.05em] text-[var(--rw-muted)] uppercase transition-colors hover:border-[var(--rw-line-strong)] hover:text-[#f8f9fb] data-[active=true]:border-white data-[active=true]:bg-white data-[active=true]:text-[#0b0d10] [&>em]:opacity-70 [&>em]:not-italic"
                data-active={momentFilter === f.id ? 'true' : undefined}
                onclick={() => (momentFilter = f.id as MomentFilter)}
              >
                {f.label} <em>{count}</em>
              </button>
            {/if}
          {/each}
        </div>
      {/if}

      {#if filteredMoments.length === 0}
        <div
          class="grid justify-items-center gap-2 rounded-[0.24rem] border border-dashed border-[var(--rw-line-strong)] bg-[#101116] px-4 py-6 text-center text-[var(--rw-muted)]"
        >
          <History size={24} aria-hidden="true" />
          <p class="m-0 max-w-96 text-[0.78rem] leading-[1.5]">
            {allMoments.length === 0
              ? 'No moments yet. Sim a game to start.'
              : 'No moments match that filter yet.'}
          </p>
        </div>
      {:else}
        <ol class="m-0 grid list-none p-0">
          {#each filteredMoments as moment, index (moment.gameId + moment.kind + moment.title + index)}
            <li class="rw-tl-item" data-kind={moment.kind}>
              <div class="rw-tl-rail" aria-hidden="true">
                <span class="rw-tl-node">
                  {#if moment.kind === 'streak'}
                    <Flame size={12} />
                  {:else if moment.kind === 'breakout'}
                    <Zap size={12} />
                  {:else if moment.kind === 'comeback'}
                    <TrendingUp size={12} />
                  {:else if moment.kind === 'championship' || moment.kind === 'playoff'}
                    <Crown size={12} />
                  {:else if moment.kind === 'injury-crisis'}
                    <ShieldAlert size={12} />
                  {:else}
                    <Trophy size={12} />
                  {/if}
                </span>
              </div>
              <article class="rw-tl-card">
                <div class="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1">
                  <Badge
                    class="rounded-[0.14rem] border-transparent bg-[#232632] px-1 py-0.5 text-[#dcdfe6] tracking-[0.08em] data-[kind=breakout]:bg-[rgb(212_245_54/0.2)] data-[kind=breakout]:text-[#d4f536] data-[kind=championship]:bg-[rgb(245_184_46/0.18)] data-[kind=championship]:text-[#fde047] data-[kind=comeback]:bg-[rgb(56_189_248/0.18)] data-[kind=comeback]:text-[#7dd3fc] data-[kind=record-chase]:bg-[rgb(245_184_46/0.18)] data-[kind=record-chase]:text-[#fde047] data-[kind=streak]:bg-[rgb(34_197_94/0.18)] data-[kind=streak]:text-[#4ade80]"
                    data-kind={moment.kind}
                  >
                    {momentLabel(moment.kind)}
                  </Badge>
                  <span class="font-mono text-[0.6875rem] font-bold text-[var(--rw-dim)]">
                    {moment.gameLabel}
                  </span>
                </div>
                <h4
                  class="mt-0.5 mb-0 font-display text-[1.16rem] leading-[1.05] font-extrabold text-white uppercase"
                >
                  {moment.title}
                </h4>
                <p class="m-0 text-[0.76rem] leading-[1.45] text-[var(--rw-muted)]">
                  {moment.detail}
                </p>
              </article>
            </li>
          {/each}
        </ol>
      {/if}
    </Panel>

    <!-- RIGHT: Dramatic Gold-Lit Benchmark Poster + Record Book -->
    <aside class="grid min-w-0 gap-3.5">
      <!-- Real History Poster Card (with transparent cutout star!) -->
      <section class="rw-wall" aria-labelledby="rw-archive-title">
        <div class="rw-wall-stage">
          <div class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
            <span
              class="absolute bottom-[-0.22em] left-1 font-display text-[6.2rem] leading-[0.8] font-extrabold text-[rgb(245_184_46/0.08)] select-none"
            >
              {year.start}
            </span>
          </div>
          <div class="relative z-[2] grid content-start gap-1 self-stretch">
            <span
              class="font-mono text-[0.6875rem] font-extrabold tracking-[0.1em] text-[var(--rw-real)]"
            >
              REAL {scenario.seasonKey} BENCHMARK
            </span>
            <h3
              id="rw-archive-title"
              class="m-0 font-display text-[1.55rem] leading-[0.95] font-extrabold uppercase"
            >
              History on the Wall
            </h3>
            <div class="mt-1 grid">
              <span
                class="font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-dim)]"
              >
                FRANCHISE STAR
              </span>
              <strong
                class="font-display text-[1.15rem] leading-[1.05] font-extrabold text-[#fde047] uppercase"
              >
                {scenario.realStar.displayName}
              </strong>
            </div>
            <div
              class="mt-0.5 flex flex-wrap gap-1 [&>span]:inline-flex [&>span]:items-baseline [&>span]:gap-0.5 [&>span]:rounded-[0.16rem] [&>span]:border [&>span]:border-[rgb(245_184_46/0.3)] [&>span]:bg-[rgb(9_10_14/0.72)] [&>span]:px-1.5 [&>span]:py-0.5 [&>span]:leading-none [&>span>strong]:font-display [&>span>strong]:text-[0.98rem] [&>span>strong]:font-extrabold [&>span>strong]:text-white [&>span>em]:font-mono [&>span>em]:text-[0.6875rem] [&>span>em]:font-extrabold [&>span>em]:text-[var(--rw-real)] [&>span>em]:not-italic"
            >
              <span><strong>{scenario.realStar.ppg.toFixed(1)}</strong> <em>PTS</em></span>
              <span><strong>{scenario.realStar.rpg.toFixed(1)}</strong> <em>REB</em></span>
              <span><strong>{scenario.realStar.apg.toFixed(1)}</strong> <em>AST</em></span>
            </div>
          </div>
          {#if realStarPlayer !== null}
            <div
              class="relative z-[1] -mb-3 flex h-[8.6rem] items-end justify-center"
              aria-hidden="true"
            >
              <PlayerFace
                player={realStarPlayer}
                size="fill"
                variant="cutout"
                eager
                legacyMask
                class="rw-face"
              />
            </div>
          {/if}
        </div>

        <div class="grid gap-3 px-3.5 py-3">
          <dl
            class="m-0 grid grid-cols-2 gap-1.5 [&_div]:rounded-[0.18rem] [&_div]:border [&_div]:border-[var(--rw-line-soft)] [&_div]:bg-[#101116] [&_div]:px-2 [&_div]:py-1.5 [&_dt]:font-mono [&_dt]:text-[0.6875rem] [&_dt]:font-extrabold [&_dt]:tracking-[0.08em] [&_dt]:text-[var(--rw-dim)] [&_dd]:mt-0.5 [&_dd]:font-display [&_dd]:text-[1.15rem] [&_dd]:leading-[1.05] [&_dd]:font-extrabold"
          >
            <div>
              <dt>REAL RECORD</dt>
              <dd class="text-[var(--rw-real)]">{scenario.realWins}–{scenario.realLosses}</dd>
            </div>
            <div>
              <dt>PLAYOFF FINISH</dt>
              <dd class="text-[var(--rw-real)]">
                {playoffFinishLabel(scenario.realPlayoffFinish)}
              </dd>
            </div>
            <div>
              <dt>PLAYOFF W–L</dt>
              <dd class="text-[var(--rw-real)]">
                {scenario.realPlayoffWins}–{scenario.realPlayoffLosses}
              </dd>
            </div>
            <div>
              <dt>FIRST ROUND</dt>
              <dd>Best of {scenario.firstRoundBestOf}</dd>
            </div>
          </dl>

          <p class="m-0 text-[0.75rem] leading-[1.5] text-[var(--rw-muted)]">
            {scenario.benchmarkSummary}. Beat the win total or playoff finish to rewrite history.
            {#if scenario.realChampion}
              A more dominant championship run also counts.
            {/if}
          </p>

          <div
            class="flex items-start gap-2 rounded-[0.18rem] border-l-[3px] border-l-[var(--rw-lime)] bg-[rgb(212_245_54/0.08)] px-3 py-2.5 text-[#e4e7ee] [&>svg]:mt-0.5 [&>svg]:flex-none [&>svg]:text-[var(--rw-lime)]"
          >
            <RotateCcw size={15} aria-hidden="true" />
            <div>
              <span
                class="block font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-lime)]"
              >
                DIRECTIVE
              </span>
              <p class="mt-0.5 mb-0 text-[0.74rem] leading-[1.45]">
                <strong>{scenario.directiveTitle}.</strong>
                {scenario.directiveDescription}
              </p>
            </div>
          </div>
        </div>
      </section>

      <!-- Completed Attempts Record Book -->
      <Panel as="section" padding="sm" aria-labelledby="rw-attempts-title">
        <div class="bcast-panel-head">
          <div>
            <p class="bcast-kicker text-[var(--rw-dim)]">SCENARIO RECORD BOOK</p>
            <h3
              id="rw-attempts-title"
              class="mt-0.5 font-display text-[1.38rem] leading-none font-extrabold uppercase"
            >
              Completed Runs
            </h3>
          </div>
          <span class="bcast-chip">{completedAttempts.length} SAVED</span>
        </div>

        {#if completedAttempts.length === 0}
          <div
            class="grid justify-items-center gap-2 rounded-[0.24rem] border border-dashed border-[var(--rw-line-strong)] bg-[#101116] px-4 py-6 text-center text-[var(--rw-muted)]"
          >
            <Trophy size={20} aria-hidden="true" />
            <p class="m-0 max-w-96 text-[0.78rem] leading-[1.5]">
              No completed runs for <strong>{team.displayName} {scenario.seasonKey}</strong> yet. Finish
              this season to stamp your card and unlock its full report here.
            </p>
          </div>
        {:else}
          <ul class="m-0 grid list-none gap-2 p-0">
            {#each completedAttempts as entry (entry.runId)}
              {@const entryGrade = entry.grade ?? 'fell-short'}
              <li
                class="grid gap-1 rounded-[0.22rem] border border-[var(--rw-line)] border-l-[3px] border-l-[#6e7584] bg-[#101116] px-3 py-2.5 data-[tone=accent]:border-l-[#f5b82e] data-[tone=positive]:border-l-[#d4f536]"
                data-tone={gradeTone(entryGrade)}
              >
                <div class="flex items-baseline justify-between gap-2">
                  <strong class="font-display text-[1.5rem] leading-none font-extrabold">
                    {recordOf(entry)}
                  </strong>
                  <Badge
                    class="rounded-[0.14rem] border-transparent bg-[#232632] px-1.5 py-0.5 text-[var(--rw-muted)] tracking-[0.08em] data-[tone=accent]:bg-[#f5b82e] data-[tone=accent]:text-[#0b0d10] data-[tone=positive]:bg-[#d4f536] data-[tone=positive]:text-[#0b0d10]"
                    data-tone={gradeTone(entryGrade)}
                  >
                    {entryGrade === 'rewrote'
                      ? 'REWROTE'
                      : entryGrade === 'matched'
                        ? 'MATCHED'
                        : 'FELL SHORT'}
                  </Badge>
                </div>
                <p
                  class="m-0 inline-flex items-center gap-1 text-[0.74rem] font-semibold text-[#dcdfe6]"
                >
                  {entry.playoffFinish === null
                    ? 'Season complete'
                    : playoffFinishLabel(entry.playoffFinish)}
                  {#if entry.champion === true}
                    · <Crown size={11} aria-hidden="true" /> Champion
                  {/if}
                  {#if entry.revisionist === true}
                    · <Sparkles size={11} aria-hidden="true" /> Revisionist
                  {/if}
                </p>
                <p class="mt-0 mb-1 font-mono text-[0.6875rem] text-[var(--rw-dim)]">
                  {systemName(entry.systemId)} · {new Date(entry.updatedAtIso).toLocaleDateString()}
                </p>
                <Button tone="secondary" size="sm" onclick={() => onOpenReport(entry.runId)}>
                  <Archive size={13} aria-hidden="true" /> Open Report
                </Button>
              </li>
            {/each}
          </ul>
        {/if}

        {#if activeOthersCount > 0}
          <p class="mt-2.5 mb-0 flex items-center gap-1.5 text-[0.7rem] text-[var(--rw-muted)]">
            <Clock3 size={13} aria-hidden="true" />
            {activeOthersCount} other active {activeOthersCount === 1 ? 'run' : 'runs'} for this scenario
            saved on the shelf.
          </p>
        {/if}
      </Panel>
    </aside>
  </div>
</div>

<style>
  /* Season-story timeline rail + kind-tinted nodes/cards (genuinely unique) */
  .rw-tl-item {
    display: grid;
    grid-template-columns: 1.85rem minmax(0, 1fr);
    gap: 0.65rem;
    padding-bottom: 0.7rem;
  }
  .rw-tl-item:last-child {
    padding-bottom: 0;
  }
  .rw-tl-rail {
    position: relative;
    display: flex;
    justify-content: center;
  }
  .rw-tl-rail::before {
    content: '';
    position: absolute;
    top: 1.5rem;
    bottom: -0.7rem;
    width: 1.5px;
    background: rgb(255 255 255 / 0.12);
  }
  .rw-tl-item:last-child .rw-tl-rail::before {
    display: none;
  }
  .rw-tl-node {
    position: relative;
    z-index: 1;
    display: grid;
    place-items: center;
    width: 1.65rem;
    height: 1.65rem;
    margin-top: 0.18rem;
    border-radius: 999px;
    border: 1.5px solid #3f4659;
    background: #111218;
    color: #c8cdd8;
  }
  .rw-tl-item[data-kind='streak'] .rw-tl-node {
    border-color: #22c55e;
    color: #4ade80;
    background: rgb(34 197 94 / 0.14);
  }
  .rw-tl-item[data-kind='breakout'] .rw-tl-node {
    border-color: #d4f536;
    color: #d4f536;
    background: rgb(212 245 54 / 0.14);
  }
  .rw-tl-item[data-kind='comeback'] .rw-tl-node {
    border-color: #38bdf8;
    color: #38bdf8;
    background: rgb(56 189 248 / 0.14);
  }
  .rw-tl-item[data-kind='record-chase'] .rw-tl-node,
  .rw-tl-item[data-kind='championship'] .rw-tl-node {
    border-color: #f5b82e;
    color: #f5b82e;
    background: rgb(245 184 46 / 0.14);
  }
  .rw-tl-item[data-kind='injury-crisis'] .rw-tl-node {
    border-color: #ef4444;
    color: #f87171;
    background: rgb(239 68 68 / 0.14);
  }
  .rw-tl-card {
    display: grid;
    gap: 0.24rem;
    padding: 0.62rem 0.78rem;
    border: 1px solid var(--rw-line-soft);
    border-left: 3px solid #3f4659;
    border-radius: 0.22rem;
    background: #111218;
  }
  .rw-tl-item[data-kind='streak'] .rw-tl-card {
    border-left-color: #22c55e;
  }
  .rw-tl-item[data-kind='breakout'] .rw-tl-card {
    border-left-color: #d4f536;
  }
  .rw-tl-item[data-kind='comeback'] .rw-tl-card {
    border-left-color: #38bdf8;
  }
  .rw-tl-item[data-kind='record-chase'] .rw-tl-card,
  .rw-tl-item[data-kind='championship'] .rw-tl-card {
    border-left-color: #f5b82e;
  }
  .rw-tl-item[data-kind='injury-crisis'] .rw-tl-card {
    border-left-color: #ef4444;
  }
  /* Gold-lit "History on the Wall" poster frame + stage */
  .rw-wall {
    overflow: hidden;
    border: 1px solid rgb(245 184 46 / 0.45);
    border-radius: 0.3rem;
    background: #14151c;
    box-shadow: 0 14px 32px -18px rgb(0 0 0 / 0.85);
  }
  .rw-wall-stage {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 7.5rem;
    align-items: end;
    gap: 0.4rem;
    min-height: 9.8rem;
    overflow: hidden;
    padding: 0.9rem 0.7rem 0.75rem 0.95rem;
    border-bottom: 2px solid #f5b82e;
    background:
      radial-gradient(85% 130% at 88% 100%, rgb(245 184 46 / 0.42) 0%, transparent 66%),
      linear-gradient(125deg, #1b1812 0%, #0f1015 100%);
  }
  @media (max-width: 480px) {
    .rw-wall-stage {
      grid-template-columns: minmax(0, 1fr) 4.75rem;
      padding-left: 0.75rem;
    }
  }
</style>
