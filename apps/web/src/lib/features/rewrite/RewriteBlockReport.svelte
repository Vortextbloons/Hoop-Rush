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
  } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import type { RewriteBlockReport } from './rewrite-controller.svelte.js';
  import { topPerformers, trainingLabel, userSideOf } from './rewrite-presentation.js';

  let {
    scenario,
    report,
    onDismiss,
  }: {
    scenario: RewriteScenario;
    report: RewriteBlockReport;
    onDismiss: () => void;
  } = $props();

  const title = $derived.by(() => {
    if (report.kind === 'playoff') return 'Postseason game complete';
    if (report.simulatedSlots > 1) return `Sim ${String(report.simulatedSlots)} complete`;
    return 'Game complete';
  });
  const lastGame = $derived(report.games.at(-1) ?? null);
  const userGames = $derived(report.games);
</script>

<section class="rw-report" aria-label={title}>
  <div class="rw-report-head">
    <div>
      <p class="rw-kicker">Simulation report</p>
      <h3 class="rw-report-title">{title}</h3>
    </div>
    {#if lastGame}
      <div class="rw-report-record">
        <span class="rw-kicker">Season record</span>
        <strong>{lastGame.record.wins}–{lastGame.record.losses}</strong>
      </div>
    {/if}
  </div>

  {#if report.newMilestones.length > 0}
    <ul class="rw-report-milestones" aria-label="Milestones">
      {#each report.newMilestones as milestone (milestone)}
        <li><Trophy size={13} aria-hidden="true" /> {milestone}</li>
      {/each}
    </ul>
  {/if}

  {#if userGames.length > 0}
    <div class="rw-report-games">
      {#each userGames as entry (entry.game.gameId)}
        {@const side = userSideOf(entry.game, scenario.teamId)}
        {@const star = topPerformers(entry.game, scenario.teamId, scenario, 1)[0] ?? null}
        <div class="rw-report-game" data-result={entry.won ? 'win' : 'loss'}>
          <span class="rw-report-result">{entry.won ? 'W' : 'L'}</span>
          <span class="rw-report-opponent">
            <span class="rw-report-vs">{side === 'home' ? 'vs' : '@'}</span>
            {entry.opponentAbbreviation}
            {#if entry.roundLabel}
              <span class="rw-report-round">{entry.roundLabel}</span>
            {/if}
          </span>
          <span class="rw-report-score">
            <strong>{entry.userPoints}</strong>–{entry.opponentPoints}
          </span>
          {#if star}
            <span class="rw-report-star">
              {star.displayName} · {star.line.split(' · ').slice(0, 2).join(', ')}
            </span>
          {/if}
          <span class="rw-report-record-chip">{entry.record.wins}–{entry.record.losses}</span>
        </div>
      {/each}
    </div>
  {/if}

  <div class="rw-report-grid">
    <div class="rw-report-panel">
      <p class="rw-report-panel-title"><HeartPulse size={14} aria-hidden="true" /> Injury wire</p>
      {#if report.injuries.length === 0}
        <p class="rw-report-empty">No new injuries from this stretch.</p>
      {:else}
        <ul class="rw-report-list">
          {#each report.injuries as injury (injury.playerName + injury.teamName)}
            <li data-user={injury.isUserTeam ? 'true' : undefined}>
              <span class="rw-report-list-main">
                <strong>{injury.playerName}</strong>
                <span>{injury.teamName}</span>
              </span>
              <span class="rw-report-list-meta">
                {injury.label} · {injury.gamesRemaining}
                {injury.gamesRemaining === 1 ? 'game' : 'games'}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
      {#if report.tiredPlayers.length > 0}
        <p class="rw-report-subtitle">Heavy legs watch</p>
        <div class="rw-report-tired">
          {#each report.tiredPlayers as player (player.playerName)}
            <span class="rw-tired-chip">{player.playerName} · {Math.round(player.fatigue)}%</span>
          {/each}
        </div>
      {/if}
    </div>

    <div class="rw-report-panel">
      <p class="rw-report-panel-title"><Activity size={14} aria-hidden="true" /> Form & races</p>
      <dl class="rw-report-form">
        <div>
          <dt>Identity Fit</dt>
          <dd>{Math.round(report.identityFit)}%</dd>
        </div>
        <div>
          <dt>Playbook Mastery</dt>
          <dd>{Math.round(report.mastery)}%</dd>
        </div>
        <div>
          <dt>Training load</dt>
          <dd>{Math.round(report.trainingLoad)} · {trainingLabel(report.trainingLoad)}</dd>
        </div>
      </dl>
      {#if report.races.length > 0}
        <ul class="rw-report-list rw-report-races">
          {#each report.races as race (race.id)}
            <li>
              <span class="rw-report-list-main">
                <strong>{race.leader}</strong>
                <span>{race.title}</span>
              </span>
              <span class="rw-report-list-meta">
                {#if race.movement === 'up'}
                  <ArrowUp size={12} aria-hidden="true" /> rising
                {:else if race.movement === 'down'}
                  <ArrowDown size={12} aria-hidden="true" /> slipping
                {:else if race.movement === 'new'}
                  <CircleAlert size={12} aria-hidden="true" /> new leader
                {:else}
                  <Minus size={12} aria-hidden="true" /> holding
                {/if}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  </div>

  <div class="rw-report-actions">
    <Button tone="primary" onclick={onDismiss}>Continue</Button>
  </div>
</section>

<style>
  .rw-report {
    display: grid;
    gap: 1rem;
    padding: 1.25rem;
    border: 1px solid color-mix(in oklab, var(--rw-accent, #f97316) 36%, #26323e);
    border-radius: 0.85rem;
    background: linear-gradient(
      140deg,
      color-mix(in oklab, var(--rw-accent, #f97316) 9%, #101820) 0%,
      #101820 45%,
      #0d141b 100%
    );
    color: #f3efe6;
  }

  .rw-kicker {
    margin: 0;
    color: #93a2b1;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .rw-report-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .rw-report-title {
    margin: 0.2rem 0 0;
    font-family: var(--font-display);
    font-size: 1.9rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-report-record {
    display: grid;
    justify-items: end;
  }

  .rw-report-record strong {
    color: #f5f1e8;
    font-family: var(--font-display);
    font-size: 1.9rem;
    line-height: 0.95;
  }

  .rw-report-milestones {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-report-milestones li {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.35rem 0.6rem;
    border: 1px solid color-mix(in oklab, #e7b04b 45%, #26323e);
    border-radius: 999px;
    color: #f6d99e;
    background: rgb(231 176 75 / 0.08);
    font-size: 0.74rem;
    font-weight: 600;
  }

  .rw-report-games {
    display: grid;
    gap: 1px;
    overflow: hidden;
    border: 1px solid #23303c;
    border-radius: 0.6rem;
    background: #23303c;
  }

  .rw-report-game {
    display: grid;
    grid-template-columns: auto auto minmax(4rem, auto) minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.65rem;
    padding: 0.55rem 0.7rem;
    background: #0e151c;
    font-size: 0.8rem;
  }

  @media (max-width: 640px) {
    .rw-report-game {
      grid-template-columns: auto minmax(0, 1fr) auto auto;
    }
    .rw-report-star {
      grid-column: 1 / -1;
      padding-left: 2.2rem;
    }
  }

  .rw-report-result {
    display: grid;
    place-items: center;
    width: 1.55rem;
    height: 1.55rem;
    border-radius: 0.3rem;
    font-family: var(--font-display);
    font-size: 0.95rem;
    font-weight: 800;
    background: #1a2733;
    color: #f5f1e8;
  }

  .rw-report-game[data-result='win'] .rw-report-result {
    background: #1f6b4a;
  }

  .rw-report-game[data-result='loss'] .rw-report-result {
    background: #6a2a2a;
  }

  .rw-report-opponent {
    display: inline-flex;
    align-items: baseline;
    gap: 0.35rem;
    font-family: var(--font-display);
    font-size: 1.02rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    color: #f3efe6;
  }

  .rw-report-vs {
    color: #8796a5;
    font-family: var(--font-mono);
    font-size: 0.64rem;
    font-weight: 700;
    text-transform: uppercase;
  }

  .rw-report-round {
    padding: 0.1rem 0.35rem;
    border: 1px solid #344352;
    border-radius: 999px;
    color: #a9b7c4;
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .rw-report-score {
    font-family: var(--font-display);
    font-size: 1.1rem;
    font-variant-numeric: tabular-nums;
    color: #c6d0da;
  }

  .rw-report-score strong {
    color: #f5f1e8;
    font-size: 1.25rem;
  }

  .rw-report-star {
    overflow: hidden;
    color: #93a2b1;
    font-size: 0.72rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-report-record-chip {
    color: #aab7c4;
    font-family: var(--font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .rw-report-grid {
    display: grid;
    gap: 0.85rem;
  }

  @media (min-width: 760px) {
    .rw-report-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .rw-report-panel {
    padding: 0.85rem 0.95rem;
    border: 1px solid #23303c;
    border-radius: 0.65rem;
    background: rgb(9 14 20 / 0.42);
  }

  .rw-report-panel-title {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0 0 0.55rem;
    color: #d5dde5;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .rw-report-empty {
    margin: 0;
    color: #8b9aa9;
    font-size: 0.78rem;
  }

  .rw-report-list {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-report-list li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.25rem 0.75rem;
    font-size: 0.76rem;
  }

  .rw-report-list li[data-user='true'] .rw-report-list-main strong {
    color: #fff;
  }

  .rw-report-list-main {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.35rem;
    min-width: 0;
  }

  .rw-report-list-main strong {
    color: #e7edf2;
    font-weight: 700;
  }

  .rw-report-list-main span {
    color: #8d9caa;
  }

  .rw-report-list-meta {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    color: #b7c3ce;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    text-transform: uppercase;
  }

  .rw-report-subtitle {
    margin: 0.75rem 0 0.35rem;
    color: #93a2b1;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .rw-report-tired {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .rw-tired-chip {
    padding: 0.22rem 0.45rem;
    border-radius: 999px;
    background: #1b2630;
    color: #d5dde5;
    font-size: 0.7rem;
  }

  .rw-report-form {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
    margin: 0 0 0.65rem;
  }

  .rw-report-form dt {
    color: #8b9aa9;
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .rw-report-form dd {
    margin: 0.12rem 0 0;
    color: #f3efe6;
    font-family: var(--font-display);
    font-size: 0.95rem;
    font-weight: 700;
    line-height: 1.1;
  }

  .rw-report-races {
    padding-top: 0.55rem;
    border-top: 1px solid #23303c;
  }

  .rw-report-actions {
    display: flex;
    justify-content: flex-end;
  }
</style>
