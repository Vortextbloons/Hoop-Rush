<script lang="ts">
  import type { RewriteScenario } from '@hoop-rush/data-contracts';
  import {
    Activity,
    ArrowDown,
    ArrowUp,
    CircleAlert,
    HeartPulse,
    Minus,
    Trophy,
    X,
  } from '@lucide/svelte';
  import RecapGameRow from '#lib/components/screens/RecapGameRow.svelte';
  import { marginLabel } from '#lib/components/screens/report-presentation.js';
  import Button from '#lib/components/ui/Button.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import type { RewriteBlockReport } from './rewrite-controller.svelte.js';
  import {
    findPlayer,
    teamOf,
    topPerformers,
    trainingLabel,
    userSideOf,
  } from './rewrite-presentation.js';

  let {
    scenario,
    report,
    onDismiss,
  }: {
    scenario: RewriteScenario;
    report: RewriteBlockReport;
    onDismiss: () => void;
  } = $props();

  const lastGame = $derived(report.games.at(-1) ?? null);
  const isPlayoff = $derived(report.kind === 'playoff');
  const playoffRoundLabel = $derived(report.games.at(-1)?.roundLabel ?? 'Playoffs');
  const title = $derived.by(() => {
    if (isPlayoff) {
      if (report.games.length > 1) return `${playoffRoundLabel} Complete`;
      return 'Playoff Game Complete';
    }
    if (report.simulatedSlots > 1) return `Sim ${String(report.simulatedSlots)} Complete`;
    return 'Game Complete';
  });
  const stretchStats = $derived.by(() => {
    let wins = 0;
    let losses = 0;
    let marginSum = 0;
    for (const entry of report.games) {
      if (entry.won) wins += 1;
      else losses += 1;
      marginSum += entry.userPoints - entry.opponentPoints;
    }
    const avgMargin = report.games.length === 0 ? 0 : marginSum / report.games.length;
    return { wins, losses, avgMargin };
  });

  const userInjuries = $derived(report.injuries.filter((i) => i.isUserTeam));
  const loadPct = $derived(Math.min(100, Math.max(0, report.trainingLoad)));
  const loadTone = $derived(loadPct >= 75 ? 'negative' : loadPct >= 50 ? 'warning' : 'positive');
</script>

<section
  class="flex h-full max-h-full min-h-0 flex-col overflow-hidden rounded-[0.3rem] border border-white/20 border-t-[3px] border-t-[#d4f536] bg-[#121319] text-[#f8f9fb]"
  aria-label={title}
>
  <!-- Broadcast Modal Header with Stretch Summary -->
  <header
    class="flex flex-none flex-wrap items-center justify-between gap-x-4 gap-y-2.5 border-b border-white/10 bg-[linear-gradient(95deg,color-mix(in_oklab,var(--rw-accent,#1968b8)_22%,#15161e)_0%,#14151c_55%)] px-4.5 py-3.5"
  >
    <div class="rw-br-head-left">
      <p class="bcast-kicker">
        SIMULATION REPORT
        {#if report.games.length > 1}
          · <span
            class="data-[good=false]:text-[#f87171] data-[good=true]:text-[#4ade80]"
            data-good={stretchStats.wins >= stretchStats.losses ? 'true' : 'false'}
          >
            {stretchStats.wins}–{stretchStats.losses} STRETCH
          </span>
          · AVG {stretchStats.avgMargin >= 0 ? '+' : ''}{stretchStats.avgMargin.toFixed(1)}
        {/if}
      </p>
      <div class="mt-0.5 flex flex-wrap items-center gap-2.5">
        <h3
          class="m-0 font-display text-[clamp(1.55rem,3vw,2rem)] leading-[0.95] font-extrabold uppercase"
        >
          {title}
        </h3>
        {#if report.games.length > 1}
          <div class="inline-flex gap-1" aria-hidden="true">
            {#each report.games as g (g.game.gameId)}
              <i
                class="inline-block h-2 w-2 rounded-[0.12rem] data-[won=false]:bg-[#dc2626] data-[won=true]:bg-[#22c55e]"
                data-won={g.won ? 'true' : 'false'}
              ></i>
            {/each}
          </div>
        {/if}
      </div>
    </div>

    <div class="flex items-center gap-3">
      {#if lastGame}
        <div class="grid justify-items-end leading-none">
          <span class="font-mono text-[0.6875rem] font-extrabold tracking-[0.1em] text-[#6e7584]">
            {isPlayoff ? 'SERIES' : 'SEASON'}
          </span>
          <strong class="mt-0.5 font-display text-[1.7rem] font-extrabold tabular-nums">
            {lastGame.record.wins}–{lastGame.record.losses}
          </strong>
        </div>
      {/if}
      <button
        type="button"
        class="grid h-8.5 w-8.5 cursor-pointer place-items-center rounded-[0.2rem] border border-white/20 bg-transparent text-[#9ca3b0] hover:bg-white/10 hover:text-white"
        aria-label="Close simulation report"
        onclick={onDismiss}
      >
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  </header>

  <!-- Scrollable Modal Body -->
  <div class="grid min-h-0 flex-[1_1_auto] content-start gap-3.5 overflow-y-auto px-4.5 py-3.5">
    {#if report.newMilestones.length > 0}
      <ul
        class="m-0 flex flex-wrap gap-1.5 p-0 list-none [&>li]:inline-flex [&>li]:items-center [&>li]:gap-1.5 [&>li]:rounded-[0.2rem] [&>li]:border [&>li]:border-[rgb(245_184_46/0.45)] [&>li]:bg-[rgb(245_184_46/0.12)] [&>li]:px-2.5 [&>li]:py-1 [&>li]:font-mono [&>li]:text-[0.6875rem] [&>li]:font-extrabold [&>li]:text-[#fde047]"
        aria-label="Milestones"
      >
        {#each report.newMilestones as milestone (milestone)}
          <li><Trophy size={13} aria-hidden="true" /> {milestone}</li>
        {/each}
      </ul>
    {/if}

    {#if report.games.length > 0}
      <div class="grid overflow-hidden rounded-[0.24rem] border border-white/10">
        {#each report.games as entry (entry.game.gameId)}
          {@const side = userSideOf(entry.game, scenario.teamId)}
          {@const opp = teamOf(scenario, entry.opponentTeamId)}
          {@const starPerformer =
            topPerformers(entry.game, scenario.teamId, scenario, 1)[0] ?? null}
          {@const starFace = starPerformer
            ? (findPlayer(scenario, starPerformer.playerId)?.player ?? null)
            : null}
          <RecapGameRow
            won={entry.won}
            vsLabel={side === 'home' ? 'VS' : '@'}
            opponentAbbreviation={entry.opponentAbbreviation}
            gameTag={isPlayoff && entry.game.gameOrdinal !== null
              ? `G${entry.game.gameOrdinal}`
              : entry.phase === 'regular'
                ? `G${entry.game.slot}`
                : null}
            gameTagTone={isPlayoff ? 'gold' : 'muted'}
            userPoints={entry.userPoints}
            opponentPoints={entry.opponentPoints}
            margin={marginLabel(entry.userPoints, entry.opponentPoints)}
            recordLabel={`${entry.record.wins}–${entry.record.losses}`}
          >
            {#snippet logo()}
              <TeamLogo team={opp} seasonKey={scenario.seasonKey} size="sm" className="rw-logo" />
            {/snippet}
            {#snippet star()}
              {#if starPerformer}
                {#if starFace}
                  <PlayerFace player={starFace} size="xs" ring="soft" legacyMask class="rw-face" />
                {/if}
                <span>
                  <strong>{starPerformer.displayName}</strong>
                  <em>{starPerformer.line.split(' · ').slice(0, 2).join(' · ')}</em>
                </span>
              {/if}
            {/snippet}
          </RecapGameRow>
        {/each}
      </div>
    {/if}

    <div
      class="rw-br-grid grid gap-3 min-[720px]:grid-cols-2 min-[720px]:items-stretch data-[empty-inj=true]:min-[720px]:grid-cols-1"
      data-empty-inj={report.injuries.length === 0 && report.tiredPlayers.length === 0
        ? 'true'
        : undefined}
    >
      <!-- Injury Wire -->
      <Panel as="section" padding="sm" class="bcast-panel">
        <header class="bcast-panel-head bcast-panel-head--ruled">
          <span class="bcast-panel-meta">
            <HeartPulse size={14} aria-hidden="true" /> INJURY WIRE
          </span>
          {#if userInjuries.length > 0}
            <em class="bcast-chip" data-tone="danger">{userInjuries.length} YOUR TEAM</em>
          {:else}
            <em class="bcast-panel-meta">
              {report.injuries.length === 0 ? 'CLEAN' : `${report.injuries.length} LEAGUE`}
            </em>
          {/if}
        </header>

        {#if report.injuries.length === 0}
          <p class="m-0 text-[0.74rem] font-semibold text-[#4ade80]">
            No new injuries from this stretch. Roster stays intact.
          </p>
        {:else}
          <ul
            class="m-0 grid list-none gap-1 p-0 [&>li]:flex [&>li]:items-center [&>li]:justify-between [&>li]:gap-2.5 [&>li]:rounded-[0.18rem] [&>li]:border-l-[2.5px] [&>li]:border-l-[#3b4052] [&>li]:bg-[#161820] [&>li]:px-2 [&>li]:py-1.5 [&>li[data-user=true]]:border-l-[#ef4444] [&>li[data-user=true]]:bg-[rgb(239_68_68/0.12)]"
          >
            {#each report.injuries as injury (injury.playerId + injury.teamId + injury.label)}
              {@const injuryPlayer = findPlayer(scenario, injury.playerId)?.player ?? null}
              {@const injuryTeam = teamOf(scenario, injury.teamId)}
              <li data-user={injury.isUserTeam ? 'true' : undefined}>
                <div class="flex min-w-0 items-center gap-2">
                  {#if injuryPlayer !== null}
                    <PlayerFace
                      player={injuryPlayer}
                      size="sm"
                      ring="soft"
                      legacyMask
                      class="rw-face"
                    />
                  {/if}
                  <div class="grid min-w-0 leading-[1.18]">
                    <strong class="truncate text-[0.76rem] text-[#f8f9fb]"
                      >{injury.playerName}</strong
                    >
                    <span
                      class="flex min-w-0 items-center gap-1 font-mono text-[0.6875rem] text-[#8c93a5] uppercase"
                    >
                      <TeamLogo
                        team={injuryTeam}
                        seasonKey={scenario.seasonKey}
                        size="xs"
                        className="rw-logo"
                      />
                      <span class="truncate">{injury.teamName} · {injury.label}</span>
                    </span>
                  </div>
                </div>
                <span
                  class="flex-none rounded-[0.14rem] bg-[rgb(239_68_68/0.18)] px-1.5 py-0.5 font-mono text-[0.6875rem] font-extrabold text-[#f87171]"
                >
                  {injury.gamesRemaining}G
                </span>
              </li>
            {/each}
          </ul>
        {/if}

        {#if report.tiredPlayers.length > 0}
          <div class="grid gap-1 border-t border-white/[0.08] pt-2">
            <span
              class="font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[#f59e0b]"
            >
              HEAVY LEGS
            </span>
            <div class="flex flex-wrap gap-1">
              {#each report.tiredPlayers as player (player.playerId)}
                {@const tiredFace = findPlayer(scenario, player.playerId)?.player ?? null}
                <span
                  class="inline-flex items-center gap-1.5 rounded-[0.14rem] bg-[rgb(245_158_11/0.14)] px-1.5 py-0.5 text-[0.6875rem] text-[#fcd34d]"
                >
                  {#if tiredFace !== null}
                    <PlayerFace player={tiredFace} size="xs" legacyMask />
                  {/if}
                  {player.playerName}
                  <b>{Math.round(player.fatigue)}%</b>
                </span>
              {/each}
            </div>
          </div>
        {/if}
      </Panel>

      <!-- Form & Award Movement -->
      <Panel as="section" padding="sm" class="bcast-panel">
        <header class="bcast-panel-head bcast-panel-head--ruled">
          <span class="bcast-panel-meta">
            <Activity size={14} aria-hidden="true" /> FORM &amp; RACES
          </span>
        </header>

        <div class="grid grid-cols-3 gap-1.5">
          <div
            class="grid gap-0.5 rounded-[0.18rem] border border-white/[0.08] bg-[#161820] px-2 py-2 [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[#6e7584] [&>strong]:font-display [&>strong]:text-[1.35rem] [&>strong]:leading-none [&>strong]:font-extrabold"
          >
            <span>IDENTITY FIT</span>
            <strong>{Math.round(report.identityFit)}%</strong>
            <Meter size="sm" value={report.identityFit} tone="primary" />
          </div>
          <div
            class="grid gap-0.5 rounded-[0.18rem] border border-white/[0.08] bg-[#161820] px-2 py-2 [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[#6e7584] [&>strong]:font-display [&>strong]:text-[1.35rem] [&>strong]:leading-none [&>strong]:font-extrabold"
          >
            <span>MASTERY</span>
            <strong>{Math.round(report.mastery)}%</strong>
            <span class="block" style="--color-primary:#38bdf8">
              <Meter size="sm" value={report.mastery} tone="primary" />
            </span>
          </div>
          <div
            class="grid gap-0.5 rounded-[0.18rem] border border-white/[0.08] bg-[#161820] px-2 py-2 [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[#6e7584] [&>strong]:font-display [&>strong]:text-[1.35rem] [&>strong]:leading-none [&>strong]:font-extrabold"
            title={trainingLabel(report.trainingLoad)}
          >
            <span>LOAD</span>
            <strong>{Math.round(report.trainingLoad)}</strong>
            <Meter size="sm" value={loadPct} tone={loadTone} />
          </div>
        </div>

        {#if report.races.length > 0}
          <ul
            class="m-0 grid list-none gap-1 border-t border-white/[0.08] px-0 pt-1.5 pb-0 [&>li]:flex [&>li]:items-center [&>li]:justify-between [&>li]:gap-2.5 [&>li]:rounded-[0.16rem] [&>li]:bg-[#161820] [&>li]:px-2 [&>li]:py-1.5"
          >
            {#each report.races as race (race.id)}
              {@const racePlayer = race.playerId
                ? (findPlayer(scenario, race.playerId)?.player ?? null)
                : null}
              {@const raceTeam = teamOf(scenario, race.teamId)}
              <li>
                <div class="flex min-w-0 items-center gap-2">
                  {#if racePlayer !== null}
                    <PlayerFace
                      player={racePlayer}
                      size="sm"
                      ring="soft"
                      legacyMask
                      class="rw-face"
                    />
                  {/if}
                  <div class="grid min-w-0 leading-[1.15]">
                    <strong class="truncate text-[0.76rem]">{race.leader}</strong>
                    <span
                      class="flex min-w-0 items-center gap-1 font-mono text-[0.6875rem] text-[#7c8494] uppercase"
                    >
                      <TeamLogo
                        team={raceTeam}
                        seasonKey={scenario.seasonKey}
                        size="xs"
                        className="rw-logo"
                      />
                      <span class="truncate">{race.title}</span>
                    </span>
                  </div>
                </div>
                <span
                  class="inline-flex items-center gap-0.5 rounded-[0.14rem] bg-[#232632] px-1.5 py-0.5 font-mono text-[0.6875rem] font-extrabold text-[#9ca3b0] data-[move=down]:bg-[rgb(239_68_68/0.18)] data-[move=down]:text-[#f87171] data-[move=new]:bg-[rgb(212_245_54/0.2)] data-[move=new]:text-[#d4f536] data-[move=up]:bg-[rgb(34_197_94/0.18)] data-[move=up]:text-[#4ade80]"
                  data-move={race.movement}
                >
                  {#if race.movement === 'up'}
                    <ArrowUp size={11} aria-hidden="true" /> RISING
                  {:else if race.movement === 'down'}
                    <ArrowDown size={11} aria-hidden="true" /> SLIPPING
                  {:else if race.movement === 'new'}
                    <CircleAlert size={11} aria-hidden="true" /> NEW
                  {:else}
                    <Minus size={11} aria-hidden="true" /> HOLDING
                  {/if}
                </span>
              </li>
            {/each}
          </ul>
        {/if}
      </Panel>
    </div>
  </div>

  <!-- Sticky Action Footer -->
  <footer
    class="flex flex-none flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-[#0d0e13] px-4.5 py-3 max-[520px]:justify-end"
  >
    <span class="font-mono text-[0.6875rem] font-bold text-[#6e7584] max-[520px]:hidden">
      Press Esc or click outside to close
    </span>
    <Button tone="primary" onclick={onDismiss}>Continue</Button>
  </footer>
</section>

<style>
  /* Lower grid columns live here so the broadcast narrow-screen safety
     (:where(.rw-br-grid)) still wins below 720px without fighting utilities. */
  @media (min-width: 720px) {
    .rw-br-grid[data-empty-inj='true'] {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
