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
  import Button from '#lib/components/ui/Button.svelte';
  import RewritePlayerFace from './RewritePlayerFace.svelte';
  import RewriteTeamLogo from './RewriteTeamLogo.svelte';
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
  const loadColor = $derived(loadPct >= 75 ? '#ef4444' : loadPct >= 50 ? '#f59e0b' : '#22c55e');
</script>

<section class="rw-br" aria-label={title}>
  <!-- Broadcast Modal Header with Stretch Summary -->
  <header class="rw-br-head">
    <div class="rw-br-head-left">
      <p class="rw-br-kicker">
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
          {@const star = topPerformers(entry.game, scenario.teamId, scenario, 1)[0] ?? null}
          {@const starFace = star ? (findPlayer(scenario, star.playerId)?.player ?? null) : null}
          {@const margin = entry.userPoints - entry.opponentPoints}
          <div class="rw-br-row" data-won={entry.won ? 'true' : 'false'}>
            <span class="rw-br-wl" data-won={entry.won ? 'true' : 'false'}>
              {entry.won ? 'W' : 'L'}
            </span>

            <div class="rw-br-opp">
              <RewriteTeamLogo team={opp} seasonKey={scenario.seasonKey} size="sm" />
              <div class="rw-br-opp-copy">
                <span class="rw-br-vs">{side === 'home' ? 'VS' : '@'}</span>
                <strong>{entry.opponentAbbreviation}</strong>
                {#if isPlayoff && entry.game.gameOrdinal !== null}
                  <em class="rw-br-game-tag">G{entry.game.gameOrdinal}</em>
                {:else if entry.phase === 'regular'}
                  <em class="rw-br-game-tag rw-br-game-tag-reg">G{entry.game.slot}</em>
                {/if}
              </div>
            </div>

            <div class="rw-br-score">
              <strong class:rw-br-dim={!entry.won}>{entry.userPoints}</strong>
              <span>–</span>
              <b class:rw-br-dim={entry.won}>{entry.opponentPoints}</b>
              <em class="rw-br-margin" data-won={entry.won ? 'true' : 'false'}>
                {margin > 0 ? `+${margin}` : margin}
              </em>
            </div>

            <div class="rw-br-star">
              {#if star}
                {#if starFace}
                  <RewritePlayerFace player={starFace} size="xs" ring="soft" />
                {/if}
                <span>
                  <strong>{star.displayName}</strong>
                  <em>{star.line.split(' · ').slice(0, 2).join(' · ')}</em>
                </span>
              {/if}
            </div>

            <span class="rw-br-run-rec">{entry.record.wins}–{entry.record.losses}</span>
          </div>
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
      <section class="rw-br-panel rw-br-inj-panel">
        <header class="rw-br-panel-head">
          <span><HeartPulse size={14} aria-hidden="true" /> INJURY WIRE</span>
          {#if userInjuries.length > 0}
            <em class="rw-br-alert-chip">{userInjuries.length} YOUR TEAM</em>
          {:else}
            <em>{report.injuries.length === 0 ? 'CLEAN' : `${report.injuries.length} LEAGUE`}</em>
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
      </section>

      <!-- Form & Award Movement -->
      <section class="rw-br-panel">
        <header class="rw-br-panel-head">
          <span><Activity size={14} aria-hidden="true" /> FORM &amp; RACES</span>
        </header>

        <div class="rw-br-meters">
          <div class="rw-br-meter-card">
            <span>IDENTITY FIT</span>
            <strong>{Math.round(report.identityFit)}%</strong>
            <div class="rw-br-mini-track">
              <i style:width={`${report.identityFit}%`} style:background="#d4f536"></i>
            </div>
          </div>
          <div class="rw-br-meter-card">
            <span>MASTERY</span>
            <strong>{Math.round(report.mastery)}%</strong>
            <div class="rw-br-mini-track">
              <i style:width={`${report.mastery}%`} style:background="#38bdf8"></i>
            </div>
          </div>
          <div class="rw-br-meter-card" title={trainingLabel(report.trainingLoad)}>
            <span>LOAD</span>
            <strong>{Math.round(report.trainingLoad)}</strong>
            <div class="rw-br-mini-track">
              <i style:width={`${loadPct}%`} style:background={loadColor}></i>
            </div>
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
      </section>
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
    max-height: calc(100dvh - 2rem);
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

  .rw-br-kicker {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    margin: 0;
    color: #8c93a5;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    letter-spacing: 0.08em;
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

  .rw-br-row {
    display: grid;
    grid-template-columns: 1.75rem minmax(7.8rem, 8.6rem) minmax(8.2rem, 9.2rem) minmax(
        0,
        1fr
      ) 3.4rem;
    align-items: center;
    gap: 0.7rem;
    padding: 0.5rem 0.72rem;
    border-bottom: 1px solid rgb(255 255 255 / 0.07);
    border-left: 3px solid transparent;
    background: #161820;
  }

  .rw-br-row:nth-child(even) {
    background: #12141b;
  }

  .rw-br-row:last-child {
    border-bottom: 0;
  }

  .rw-br-row[data-won='true'] {
    border-left-color: #22c55e;
  }
  .rw-br-row[data-won='false'] {
    border-left-color: #dc2626;
  }

  @media (max-width: 640px) {
    .rw-br-row {
      grid-template-columns: 1.6rem minmax(0, 1fr) auto auto;
      gap: 0.45rem;
    }
    .rw-br-star {
      grid-column: 2 / -1;
      padding-top: 0.15rem;
    }
  }

  .rw-br-wl {
    display: grid;
    place-items: center;
    width: 1.55rem;
    height: 1.55rem;
    border-radius: 0.16rem;
    font-family: var(--font-display);
    font-size: 0.96rem;
    font-weight: 800;
  }

  .rw-br-wl[data-won='true'] {
    background: #16a34a;
    color: #ffffff;
  }
  .rw-br-wl[data-won='false'] {
    background: #b91c1c;
    color: #ffffff;
  }

  .rw-br-opp {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }

  .rw-br-opp-copy {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    min-width: 0;
    white-space: nowrap;
  }

  .rw-br-game-tag {
    padding: 0.08rem 0.28rem;
    border-radius: 0.12rem;
    background: rgb(245 184 46 / 0.18);
    color: #fde047;
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-style: normal;
    font-weight: 800;
  }

  .rw-br-game-tag-reg {
    background: rgb(255 255 255 / 0.08);
    color: #9ca3b0;
  }

  .rw-br-clean {
    color: #4ade80 !important;
    font-weight: 600;
  }

  .rw-br-vs {
    color: #6e7584;
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 800;
  }

  .rw-br-opp-copy strong {
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.03em;
  }

  .rw-br-score {
    display: flex;
    align-items: baseline;
    gap: 0.18rem;
    font-family: var(--font-display);
    font-size: 1.22rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .rw-br-score span {
    color: #6e7584;
    font-size: 0.8em;
  }

  .rw-br-dim {
    color: #7c8494 !important;
  }

  .rw-br-margin {
    margin-left: 0.32rem;
    padding: 0.08rem 0.26rem;
    border-radius: 0.12rem;
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-style: normal;
    font-weight: 800;
  }

  .rw-br-margin[data-won='true'] {
    background: rgb(34 197 94 / 0.16);
    color: #4ade80;
  }
  .rw-br-margin[data-won='false'] {
    background: rgb(239 68 68 / 0.16);
    color: #f87171;
  }

  .rw-br-star {
    display: flex;
    align-items: center;
    gap: 0.42rem;
    min-width: 0;
  }

  .rw-br-star span {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.15rem 0.42rem;
    min-width: 0;
    font-size: 0.72rem;
  }

  .rw-br-star strong {
    color: #f1f3f7;
    font-weight: 700;
  }

  .rw-br-star em {
    color: #8c93a5;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-style: normal;
  }

  .rw-br-run-rec {
    color: #9ca3b0;
    font-family: var(--font-mono);
    font-size: 0.64rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    text-align: right;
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

  .rw-br-panel {
    display: grid;
    gap: 0.6rem;
    padding: 0.78rem 0.88rem;
    border: 1px solid rgb(255 255 255 / 0.1);
    border-radius: 0.24rem;
    background: #101116;
  }

  .rw-br-panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding-bottom: 0.4rem;
    border-bottom: 1px solid rgb(255 255 255 / 0.08);
  }

  .rw-br-panel-head span {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: #dcdfe6;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-br-panel-head em {
    color: #6e7584;
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-style: normal;
    font-weight: 800;
  }

  .rw-br-alert-chip {
    padding: 0.1rem 0.34rem;
    border-radius: 0.12rem;
    background: rgb(239 68 68 / 0.2);
    color: #f87171 !important;
  }

  .rw-br-empty {
    margin: 0;
    color: #7c8494;
    font-size: 0.74rem;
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

  .rw-br-mini-track {
    height: 3px;
    border-radius: 999px;
    background: #252834;
    overflow: hidden;
  }

  .rw-br-mini-track i {
    display: block;
    height: 100%;
    border-radius: 999px;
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
