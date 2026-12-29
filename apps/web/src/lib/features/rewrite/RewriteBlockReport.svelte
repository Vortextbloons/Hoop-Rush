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

  const userGames = $derived(report.games);
  const lastGame = $derived(userGames.at(-1) ?? null);
  const isPlayoff = $derived(report.kind === 'playoff');
  const playoffRoundLabel = $derived(userGames.at(-1)?.roundLabel ?? 'Playoffs');
  const title = $derived.by(() => {
    if (isPlayoff) {
      if (userGames.length > 1) return `${playoffRoundLabel} Complete`;
      return 'Playoff Game Complete';
    }
    if (report.simulatedSlots > 1) return `Sim ${String(report.simulatedSlots)} Complete`;
    return 'Game Complete';
  });
  const stretchStats = $derived.by(() => {
    let wins = 0;
    let losses = 0;
    let marginSum = 0;
    for (const entry of userGames) {
      if (entry.won) wins += 1;
      else losses += 1;
      marginSum += entry.userPoints - entry.opponentPoints;
    }
    const avgMargin = userGames.length === 0 ? 0 : marginSum / userGames.length;
    return { wins, losses, avgMargin };
  });

  const userInjuries = $derived(report.injuries.filter((i) => i.isUserTeam));
  const loadPct = $derived(Math.min(100, Math.max(0, report.trainingLoad)));
  const loadTone = $derived(loadPct >= 75 ? 'negative' : loadPct >= 50 ? 'warning' : 'positive');
</script>

<section class="rw-br" aria-label={title}>
  <!-- Broadcast Modal Header with Stretch Summary -->
  <header class="rw-br-head">
    <div class="rw-br-head-left">
      <p class="bcast-kicker">
        SIMULATION REPORT
        {#if userGames.length > 1}
          · <span
            class="rw-br-span"
            data-good={stretchStats.wins >= stretchStats.losses ? 'true' : 'false'}
          >
            {stretchStats.wins}–{stretchStats.losses} STRETCH
          </span>
          · AVG {stretchStats.avgMargin >= 0 ? '+' : ''}{stretchStats.avgMargin.toFixed(1)}
        {/if}
      </p>
      <div class="rw-br-title-row">
        <h3 class="rw-br-title">{title}</h3>
        {#if userGames.length > 1}
          <div class="rw-br-dots" aria-hidden="true">
            {#each userGames as g (g.game.gameId)}
              <i data-won={g.won ? 'true' : 'false'}></i>
            {/each}
          </div>
        {/if}
      </div>
    </div>

    <div class="rw-br-head-right">
      {#if lastGame}
        <div class="rw-br-rec">
          <span>{isPlayoff ? 'SERIES' : 'SEASON'}</span>
          <strong>{lastGame.record.wins}–{lastGame.record.losses}</strong>
        </div>
      {/if}
      <button
        type="button"
        class="rw-br-close"
        aria-label="Close simulation report"
        onclick={onDismiss}
      >
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  </header>

  <!-- Scrollable Modal Body -->
  <div class="rw-br-body">
    {#if report.newMilestones.length > 0}
      <ul class="rw-br-milestones" aria-label="Milestones">
        {#each report.newMilestones as milestone (milestone)}
          <li><Trophy size={13} aria-hidden="true" /> {milestone}</li>
        {/each}
      </ul>
    {/if}

    {#if userGames.length > 0}
      <div class="rw-br-games">
        {#each userGames as entry (entry.game.gameId)}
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
      class="rw-br-grid"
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
          <p class="rw-br-empty rw-br-clean">
            No new injuries from this stretch. Roster stays intact.
          </p>
        {:else}
          <ul class="rw-br-inj-list">
            {#each report.injuries as injury (injury.playerName + injury.teamName)}
              <li data-user={injury.isUserTeam ? 'true' : undefined}>
                <div class="rw-br-inj-copy">
                  <strong>{injury.playerName}</strong>
                  <span>{injury.teamName} · {injury.label}</span>
                </div>
                <span class="rw-br-out-badge">
                  {injury.gamesRemaining}G
                </span>
              </li>
            {/each}
          </ul>
        {/if}

        {#if report.tiredPlayers.length > 0}
          <div class="rw-br-tired">
            <span class="rw-br-sub">HEAVY LEGS</span>
            <div class="rw-br-tired-chips">
              {#each report.tiredPlayers as player (player.playerName)}
                <span>{player.playerName} <b>{Math.round(player.fatigue)}%</b></span>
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

        <div class="rw-br-meters">
          <div class="rw-br-meter-card">
            <span>IDENTITY FIT</span>
            <strong>{Math.round(report.identityFit)}%</strong>
            <Meter size="sm" value={report.identityFit} tone="primary" />
          </div>
          <div class="rw-br-meter-card">
            <span>MASTERY</span>
            <strong>{Math.round(report.mastery)}%</strong>
            <span class="rw-br-meter-sky">
              <Meter size="sm" value={report.mastery} tone="primary" />
            </span>
          </div>
          <div class="rw-br-meter-card" title={trainingLabel(report.trainingLoad)}>
            <span>LOAD</span>
            <strong>{Math.round(report.trainingLoad)}</strong>
            <Meter size="sm" value={loadPct} tone={loadTone} />
          </div>
        </div>

        {#if report.races.length > 0}
          <ul class="rw-br-race-list">
            {#each report.races as race (race.id)}
              <li>
                <div class="rw-br-race-copy">
                  <strong>{race.leader}</strong>
                  <span>{race.title}</span>
                </div>
                <span class="rw-br-move" data-move={race.movement}>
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
  <footer class="rw-br-foot">
    <span class="rw-br-foot-hint">Press Esc or click outside to close</span>
    <Button tone="primary" onclick={onDismiss}>Continue</Button>
  </footer>
</section>

<style>
  .rw-br {
    display: flex;
    flex-direction: column;
    height: 100%;
    max-height: 100%;
    min-height: 0;
    overflow: hidden;
    border: 1px solid rgb(255 255 255 / 0.16);
    border-top: 3px solid #d4f536;
    border-radius: 0.3rem;
    background: #121319;
    color: #f8f9fb;
  }

  /* Header */
  .rw-br-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem 1rem;
    padding: 0.85rem 1.05rem;
    border-bottom: 1px solid rgb(255 255 255 / 0.1);
    background: linear-gradient(
      95deg,
      color-mix(in oklab, var(--rw-accent, #1968b8) 22%, #15161e) 0%,
      #14151c 55%
    );
    flex: none;
  }

  .rw-br-span[data-good='true'] {
    color: #4ade80;
  }
  .rw-br-span[data-good='false'] {
    color: #f87171;
  }

  .rw-br-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.65rem;
    margin-top: 0.14rem;
  }

  .rw-br-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(1.55rem, 3vw, 2rem);
    font-weight: 800;
    line-height: 0.95;
    text-transform: uppercase;
  }

  .rw-br-dots {
    display: inline-flex;
    gap: 0.22rem;
  }

  .rw-br-dots i {
    display: inline-block;
    width: 0.55rem;
    height: 0.55rem;
    border-radius: 0.12rem;
  }

  .rw-br-dots i[data-won='true'] {
    background: #22c55e;
  }
  .rw-br-dots i[data-won='false'] {
    background: #dc2626;
  }

  .rw-br-head-right {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .rw-br-rec {
    display: grid;
    justify-items: end;
    line-height: 1;
  }

  .rw-br-rec span {
    color: #6e7584;
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-weight: 800;
    letter-spacing: 0.1em;
  }

  .rw-br-rec strong {
    margin-top: 0.1rem;
    font-family: var(--font-display);
    font-size: 1.7rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .rw-br-close {
    display: grid;
    place-items: center;
    width: 2.1rem;
    height: 2.1rem;
    border: 1px solid rgb(255 255 255 / 0.16);
    border-radius: 0.2rem;
    background: transparent;
    color: #9ca3b0;
    cursor: pointer;
  }
  .rw-br-close:hover {
    background: rgb(255 255 255 / 0.1);
    color: #ffffff;
  }

  /* Scrollable Body */
  .rw-br-body {
    display: grid;
    align-content: start;
    flex: 1 1 auto;
    gap: 0.85rem;
    padding: 0.9rem 1.05rem;
    overflow-y: auto;
    min-height: 0;
  }

  .rw-br-milestones {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-br-milestones li {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.3rem 0.6rem;
    border: 1px solid rgb(245 184 46 / 0.45);
    border-radius: 0.2rem;
    background: rgb(245 184 46 / 0.12);
    color: #fde047;
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 800;
  }

  /* Games Table */
  .rw-br-games {
    display: grid;
    border: 1px solid rgb(255 255 255 / 0.11);
    border-radius: 0.24rem;
    overflow: hidden;
  }

  /* Lower 2-Column Grid */
  .rw-br-grid {
    display: grid;
    gap: 0.75rem;
  }

  @media (min-width: 720px) {
    .rw-br-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: stretch;
    }
    .rw-br-grid[data-empty-inj='true'] {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .rw-br-clean {
    color: #4ade80 !important;
    font-weight: 600;
  }

  .rw-br-empty {
    margin: 0;
    color: #7c8494;
    font-size: 0.74rem;
  }

  .rw-br-meter-sky {
    display: block;
    --color-primary: #38bdf8;
  }

  /* Injury Wire */
  .rw-br-inj-list {
    display: grid;
    gap: 0.28rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-br-inj-list li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    padding: 0.36rem 0.5rem;
    border-radius: 0.18rem;
    border-left: 2.5px solid #3b4052;
    background: #161820;
  }

  .rw-br-inj-list li[data-user='true'] {
    border-left-color: #ef4444;
    background: rgb(239 68 68 / 0.12);
  }

  .rw-br-inj-copy {
    display: grid;
    min-width: 0;
    line-height: 1.18;
  }

  .rw-br-inj-copy strong {
    font-size: 0.76rem;
    color: #f8f9fb;
  }

  .rw-br-inj-copy span {
    color: #8c93a5;
    font-family: var(--font-mono);
    font-size: 0.52rem;
    text-transform: uppercase;
  }

  .rw-br-out-badge {
    flex: none;
    padding: 0.14rem 0.38rem;
    border-radius: 0.14rem;
    background: rgb(239 68 68 / 0.18);
    color: #f87171;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
  }

  .rw-br-tired {
    display: grid;
    gap: 0.32rem;
    padding-top: 0.45rem;
    border-top: 1px solid rgb(255 255 255 / 0.08);
  }

  .rw-br-sub {
    color: #f59e0b;
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-br-tired-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }

  .rw-br-tired-chips span {
    padding: 0.16rem 0.42rem;
    border-radius: 0.14rem;
    background: rgb(245 158 11 / 0.14);
    color: #fcd34d;
    font-size: 0.64rem;
  }

  /* Mini Meters */
  .rw-br-meters {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.45rem;
  }

  .rw-br-meter-card {
    display: grid;
    gap: 0.16rem;
    padding: 0.48rem 0.55rem;
    border: 1px solid rgb(255 255 255 / 0.08);
    border-radius: 0.18rem;
    background: #161820;
  }

  .rw-br-meter-card span {
    color: #6e7584;
    font-family: var(--font-mono);
    font-size: 0.46rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-br-meter-card strong {
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
  }

  /* Award Movement */
  .rw-br-race-list {
    display: grid;
    gap: 0.28rem;
    margin: 0;
    padding: 0.4rem 0 0;
    border-top: 1px solid rgb(255 255 255 / 0.08);
    list-style: none;
  }

  .rw-br-race-list li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    padding: 0.34rem 0.48rem;
    border-radius: 0.16rem;
    background: #161820;
  }

  .rw-br-race-copy {
    display: grid;
    line-height: 1.15;
  }

  .rw-br-race-copy strong {
    font-size: 0.76rem;
  }

  .rw-br-race-copy span {
    color: #7c8494;
    font-family: var(--font-mono);
    font-size: 0.5rem;
    text-transform: uppercase;
  }

  .rw-br-move {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    padding: 0.14rem 0.38rem;
    border-radius: 0.14rem;
    background: #232632;
    color: #9ca3b0;
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 800;
  }

  .rw-br-move[data-move='up'] {
    background: rgb(34 197 94 / 0.18);
    color: #4ade80;
  }
  .rw-br-move[data-move='down'] {
    background: rgb(239 68 68 / 0.18);
    color: #f87171;
  }
  .rw-br-move[data-move='new'] {
    background: rgb(212 245 54 / 0.2);
    color: #d4f536;
  }

  /* Sticky Footer */
  .rw-br-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.72rem 1.05rem;
    border-top: 1px solid rgb(255 255 255 / 0.1);
    background: #0d0e13;
    flex: none;
  }

  .rw-br-foot-hint {
    color: #6e7584;
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 700;
  }

  @media (max-width: 520px) {
    .rw-br-foot-hint {
      display: none;
    }
    .rw-br-foot {
      justify-content: flex-end;
    }
  }
</style>
