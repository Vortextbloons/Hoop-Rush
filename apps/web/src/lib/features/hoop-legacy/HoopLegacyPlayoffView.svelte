<script lang="ts">
  import type { Snippet } from 'svelte';
  import { ChevronRight, Play, Radio, Trophy } from '@lucide/svelte';
  import { initialsOf } from '#lib/branding.js';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HoopLegacyCourtLines from './HoopLegacyCourtLines.svelte';
  import type {
    HoopLegacyCareerSummaryView,
    HoopLegacyDecisionView,
    HoopLegacyPlayoffBracketRoundView,
    HoopLegacyPlayoffDestinationView,
    HoopLegacyPlayoffSeriesGameView,
    HoopLegacyTeamView,
    HoopLegacyViewAction,
  } from './hoop-legacy-view.js';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';

  let {
    view,
    manifest,
    athlete = null,
    onSimulate,
    onNextGame,
    onOpenRecap,
    decisionCard,
  }: {
    readonly view: HoopLegacyPlayoffDestinationView;
    readonly manifest: HoopRushManifest | null;
    readonly athlete?: HoopLegacyCareerSummaryView | null;
    readonly onSimulate: HoopLegacyViewAction;
    readonly onNextGame: HoopLegacyViewAction;
    readonly onOpenRecap: HoopLegacyViewAction;
    readonly decisionCard?: Snippet<[HoopLegacyDecisionView]>;
  } = $props();

  function run(action: HoopLegacyViewAction | undefined): void {
    if (action !== undefined) void action();
  }

  function statusLabel(game: HoopLegacyPlayoffSeriesGameView): string {
    if (game.status === 'played') return game.finalLabel;
    if (game.status === 'next') return 'Next';
    if (game.status === 'if-needed') return 'If needed';
    return 'Upcoming';
  }

  const simulateLabel = $derived(
    view.outcomeTone === 'eliminated' || view.outcomeTone === 'missed'
      ? 'Simulate to offseason'
      : 'Simulate next game',
  );
</script>

{#snippet teamMark(team: HoopLegacyTeamView, className: string)}
  {#if manifest && team.teamExternalId && !team.neutral}
    <TeamLogo
      {manifest}
      franchiseId={team.id}
      teamExternalId={team.teamExternalId}
      logoCandidates={[...(team.logoCandidates ?? [])]}
      {className}
      eager
    />
  {:else}
    <span class="hl-playoff-fallback" aria-hidden="true">{team.abbreviation}</span>
  {/if}
{/snippet}

{#snippet bracketRounds()}
  {#if view.bracket.length === 0}
    <p class="hl-playoff-empty">No committed series are saved for this bracket yet.</p>
  {:else}
    {#each view.bracket as round (round.label)}
      <section class="hl-bracket-round" aria-label={round.label}>
        <h4>{round.label}</h4>
        <ol>
          {#each round.series as series (series.id)}
            {@const winner =
              series.status === 'complete'
                ? series.highWins > series.lowWins
                  ? series.high
                  : series.low
                : null}
            <li data-user={series.isUserSeries ? 'true' : undefined}>
              <span class="hl-bracket-teams">
                <span>
                  {series.label}{#if series.isUserSeries}<span class="hl-bracket-tag"
                      >Your series</span
                    >{/if}
                </span>
                <small class="hl-bracket-matchup">
                  {@render teamMark(series.high, 'hl-bracket-mark')}
                  {series.high.abbreviation} · {@render teamMark(series.low, 'hl-bracket-mark')}
                  {series.low.abbreviation}
                  {#if winner !== null}<span class="hl-bracket-winner">
                      — {winner.abbreviation} wins</span
                    >{/if}
                </small>
              </span>
              <strong>{series.scoreLabel}</strong>
            </li>
          {/each}
        </ol>
      </section>
    {/each}
  {/if}
{/snippet}

<div class="hl-playoffs" data-hl-destination="playoffs">
  <Panel
    as="section"
    padding="lg"
    class="hl-playoff-hero"
    data-tone={view.outcomeTone}
    aria-label="Playoff series"
  >
    <span class="hl-playoff-court" aria-hidden="true"><HoopLegacyCourtLines /></span>
    <div class="hl-playoff-hero-copy">
      <div class="hl-playoff-kickers">
        <p class="hl-kicker">Postseason · {view.seasonLabel}</p>
        <Badge
          tone={view.outcomeTone === 'champion'
            ? 'accent'
            : view.outcomeTone === 'eliminated' || view.outcomeTone === 'missed'
              ? 'negative'
              : view.outcomeTone === 'unavailable'
                ? 'neutral'
                : 'primary'}
        >
          {view.outcomeLabel}
        </Badge>
      </div>
      <h3 class="hl-playoff-headline">
        {#if view.outcomeTone === 'champion'}<Trophy size={22} aria-hidden="true" />{/if}
        {view.headline}
      </h3>
      <p class="hl-playoff-description">{view.description}</p>

      {#if view.matchup !== null}
        <div class="hl-playoff-scoreboard" aria-label="Series score">
          <div class="hl-playoff-side">
            {@render teamMark(view.matchup.home, 'hl-playoff-logo')}
            <strong>{view.matchup.home.abbreviation}</strong>
            <span>{view.matchup.home.label}</span>
          </div>
          <div class="hl-playoff-score" aria-label={view.matchup.seriesScoreLabel}>
            {#key view.matchup.seriesScoreLabel}
              <span class="hl-playoff-score-anim">
                <span>{view.matchup.homeWins}</span>
                <span aria-hidden="true">–</span>
                <span>{view.matchup.awayWins}</span>
              </span>
            {/key}
            <span class="hl-pips" aria-hidden="true">
              <span class="hl-pip-group">
                {#each Array.from({ length: 4 }) as _, index (index)}
                  <span class="hl-pip" data-filled={index < view.matchup.homeWins}></span>
                {/each}
              </span>
              <span class="hl-pip-sep">·</span>
              <span class="hl-pip-group">
                {#each Array.from({ length: 4 }) as _, index (index)}
                  <span class="hl-pip" data-filled={index < view.matchup.awayWins}></span>
                {/each}
              </span>
            </span>
            <small>{view.matchup.nextGameLabel}</small>
          </div>
          <div class="hl-playoff-side">
            {@render teamMark(view.matchup.away, 'hl-playoff-logo')}
            <strong>{view.matchup.away.abbreviation}</strong>
            <span>{view.matchup.away.label}</span>
          </div>
        </div>
        <p class="hl-playoff-note">{view.matchup.note}</p>
      {/if}
    </div>
  </Panel>

  {#if view.error !== null}
    <Panel as="section" padding="md" class="hl-playoff-alert" aria-label="Playoff reload status">
      <p>{view.error.message}</p>
      {#if view.error.recoverable}
        <Button tone="secondary" onclick={() => run(onSimulate)}>Try again</Button>
      {/if}
    </Panel>
  {/if}

  {#if view.decision !== null && decisionCard !== undefined}
    <div class="hl-playoff-decision">
      {@render decisionCard(view.decision)}
    </div>
  {/if}

  <div class="hl-playoff-actions">
    {#if view.busy}
      <Button tone="primary" loading>{view.busyLabel}</Button>
    {:else if view.canSimulate}
      <Button tone="primary" onclick={() => run(onSimulate)}>
        <Play size={16} aria-hidden="true" />
        {simulateLabel}
      </Button>
      <Button tone="secondary" disabled={!view.canNextGame} onclick={() => run(onNextGame)}>
        <ChevronRight size={16} aria-hidden="true" />
        Next game
      </Button>
    {:else if view.canOpenRecap}
      <Button tone="primary" onclick={() => run(onOpenRecap)}>
        <Trophy size={16} aria-hidden="true" />
        Open season recap
      </Button>
    {/if}
  </div>

  <div class="hl-playoff-grid">
    <div class="hl-playoff-main">
      <Panel as="section" padding="md" aria-label="Series games">
        <div class="hl-playoff-panel-head">
          <div>
            <p class="hl-kicker">Game by game</p>
            <h4>Series results</h4>
          </div>
          {#if view.matchup !== null}
            <Badge tone="neutral">{view.matchup.roundLabel}</Badge>
          {/if}
        </div>
        {#if view.matchup === null}
          <p class="hl-playoff-empty">{view.outcomeDetail}</p>
        {:else}
          <ol class="hl-game-strip">
            {#each view.matchup.games as game (game.id)}
              <li
                data-status={game.status}
                data-result={game.won === true ? 'win' : game.won === false ? 'loss' : undefined}
              >
                <span class="hl-game-label">{game.label}</span>
                {#if game.status === 'played'}
                  <span class="hl-game-matchup"
                    >{game.away.abbreviation} at {game.home.abbreviation}</span
                  >
                  <strong class="hl-game-score">{game.awayPoints}–{game.homePoints}</strong>
                  <span class="hl-game-status">{statusLabel(game)}</span>
                  {#if game.won !== null}
                    <span class="hl-game-result" data-result={game.won ? 'win' : 'loss'}>
                      <span aria-hidden="true">{game.won ? 'W' : 'L'}</span>
                      <span class="sr-only">{game.won ? 'Win' : 'Loss'}</span>
                    </span>
                  {/if}
                {:else}
                  <span class="hl-game-matchup"
                    >{game.home.abbreviation} vs {game.away.abbreviation}</span
                  >
                  <strong class="hl-game-score" aria-hidden="true">—</strong>
                  <span class="hl-game-status">{statusLabel(game)}</span>
                {/if}
              </li>
            {/each}
          </ol>
          <p class="hl-playoff-note">{view.outcomeDetail}</p>
        {/if}
      </Panel>

      <Panel as="section" padding="md" aria-label="Your series line">
        <div class="hl-playoff-panel-head">
          <div>
            <p class="hl-kicker">Your contribution</p>
            <h4>Series line</h4>
          </div>
          {#if view.playerRoleLabel !== null}
            <Badge tone="accent">{view.playerRoleLabel}</Badge>
          {/if}
        </div>
        {#if view.playerLine === null}
          <p class="hl-playoff-empty">{view.playerLineNote}</p>
        {:else}
          <div class="hl-series-identity">
            {#if athlete?.portrait.id}
              <PortraitFace
                portraitId={athlete.portrait.id}
                franchiseId={athlete.team.id}
                size="sm"
                fallbackInitials={athlete.portrait.initials}
              />
            {:else}
              <span class="hl-series-face" aria-hidden="true"
                >{initialsOf(view.playerName ?? 'Your athlete')}</span
              >
            {/if}
            <span>
              <strong>{view.playerName ?? 'Your athlete'}</strong>
              <small>This series only</small>
            </span>
          </div>
          <div class="hl-playoff-scroll">
            <table>
              <caption class="sr-only">
                {view.playerName ?? 'Your athlete'} · this series only
              </caption>
              <thead>
                <tr>
                  <th scope="col">GP</th>
                  <th scope="col">MIN</th>
                  <th scope="col">PTS</th>
                  <th scope="col">REB</th>
                  <th scope="col">AST</th>
                  <th scope="col">STL</th>
                  <th scope="col">BLK</th>
                  <th scope="col">FG%</th>
                  <th scope="col">3P%</th>
                  <th scope="col">FT%</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{view.playerLine.gamesPlayed}</td>
                  <td>{view.playerLine.minutesPerGame}</td>
                  <td>{view.playerLine.pointsPerGame}</td>
                  <td>{view.playerLine.reboundsPerGame}</td>
                  <td>{view.playerLine.assistsPerGame}</td>
                  <td>{view.playerLine.stealsPerGame}</td>
                  <td>{view.playerLine.blocksPerGame}</td>
                  <td>{view.playerLine.fieldGoalPct}</td>
                  <td>{view.playerLine.threePointPct}</td>
                  <td>{view.playerLine.freeThrowPct}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="hl-playoff-note">{view.playerLineNote}</p>
        {/if}
      </Panel>
    </div>

    <aside class="hl-playoff-rail">
      <Panel as="section" padding="md" aria-label="League bracket">
        <div class="hl-playoff-panel-head">
          <div>
            <p class="hl-kicker">League bracket</p>
            <h4>Round by round</h4>
          </div>
        </div>
        <p class="hl-playoff-note">{view.bracketNote}</p>
        <div class="hl-bracket-wide">
          {@render bracketRounds()}
        </div>
        <details class="hl-bracket-mobile">
          <summary>Open league bracket</summary>
          {@render bracketRounds()}
        </details>
      </Panel>
    </aside>
  </div>
</div>

<style>
  .hl-playoffs {
    display: grid;
    gap: 1rem;
    margin-top: 1rem;
  }

  :global(.hl-playoff-hero) {
    position: relative;
    overflow: hidden;
    background:
      radial-gradient(
        ellipse 85% 120% at 50% -30%,
        color-mix(in srgb, var(--hl-blue) 42%, transparent),
        transparent 70%
      ),
      var(--hl-panel);
  }

  :global(.hl-playoff-hero[data-tone='champion']) {
    background:
      radial-gradient(
        ellipse 85% 120% at 50% -30%,
        color-mix(in srgb, var(--hl-gold) 40%, transparent),
        transparent 70%
      ),
      var(--hl-panel);
  }

  .hl-playoff-court {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: color-mix(in srgb, var(--hl-focus) 16%, transparent);
    pointer-events: none;
  }

  .hl-playoff-court :global(svg) {
    width: min(75%, 34rem);
    opacity: 0.5;
  }

  .hl-playoff-hero-copy {
    position: relative;
    display: grid;
    gap: 0.6rem;
  }

  .hl-playoff-kickers {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .hl-kicker {
    margin: 0;
    color: var(--hl-focus);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .hl-playoff-headline {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin: 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: clamp(1.65rem, 3.4vw, 2.6rem);
    font-weight: 800;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .hl-playoff-headline :global(svg) {
    color: var(--hl-gold);
  }

  .hl-playoff-description,
  .hl-playoff-note {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.75rem;
    line-height: 1.5;
  }

  .hl-playoff-scoreboard {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 0.75rem;
    margin-top: 0.9rem;
    padding: 0.9rem 0.5rem;
    border-top: 1px solid var(--hl-line);
    border-bottom: 1px solid var(--hl-line);
  }

  .hl-playoff-side {
    display: grid;
    justify-items: center;
    gap: 0.2rem;
    min-width: 0;
    text-align: center;
  }

  .hl-playoff-side strong {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.15rem;
    letter-spacing: 0.04em;
  }

  .hl-playoff-side span {
    color: var(--hl-muted);
    font-size: 0.7rem;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  :global(.hl-playoff-logo) {
    width: 3rem;
    height: 3rem;
  }

  .hl-playoff-fallback {
    display: inline-grid;
    width: 3rem;
    height: 3rem;
    place-items: center;
    border: 1px dashed var(--hl-line-strong);
    border-radius: 0.5rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.8rem;
    font-weight: 800;
  }

  .hl-playoff-score {
    display: grid;
    justify-items: center;
    grid-auto-flow: column;
    align-items: baseline;
    gap: 0.35rem;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: clamp(2.4rem, 6vw, 3.75rem);
    font-weight: 900;
    line-height: 0.9;
  }

  .hl-playoff-score small {
    grid-column: 1 / -1;
    color: var(--hl-gold);
    font-family: var(--font-sans);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-playoff-score-anim {
    display: contents;
  }

  .hl-playoff-score-anim > span {
    animation: hl-series-in 200ms ease-out;
  }

  @keyframes hl-series-in {
    from {
      opacity: 0;
      transform: translateY(4px);
    }

    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .hl-pips {
    display: inline-flex;
    grid-column: 1 / -1;
    align-items: center;
    gap: 0.45rem;
  }

  .hl-pip-group {
    display: inline-flex;
    gap: 0.25rem;
  }

  .hl-pip {
    width: 0.5rem;
    height: 0.5rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 999px;
    background: transparent;
  }

  .hl-pip[data-filled='true'] {
    border-color: var(--hl-gold);
    background: var(--hl-gold);
  }

  .hl-pip-sep {
    color: var(--hl-muted);
    font-size: 0.8rem;
  }

  :global(.hl-playoff-alert) p {
    margin: 0 0 0.5rem;
    color: var(--hl-negative);
    font-size: 0.75rem;
  }

  .hl-playoff-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .hl-playoff-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.45fr) minmax(17rem, 0.85fr);
    align-items: start;
    gap: 1rem;
  }

  .hl-playoff-main,
  .hl-playoff-rail {
    display: grid;
    gap: 1rem;
    min-width: 0;
  }

  .hl-playoff-panel-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hl-playoff-panel-head h4 {
    margin: 0.15rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.3rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .hl-playoff-empty {
    margin: 0.75rem 0 0;
    padding: 0.6rem 0.7rem;
    border: 1px dashed var(--hl-line-strong);
    border-radius: 0.5rem;
    color: var(--hl-muted);
    font-size: 0.74rem;
    line-height: 1.45;
  }

  .hl-game-strip {
    display: grid;
    grid-template-columns: repeat(7, minmax(4.5rem, 1fr));
    gap: 0.35rem;
    margin: 0.85rem 0;
    padding: 0;
    list-style: none;
  }

  .hl-game-strip li {
    display: grid;
    gap: 0.15rem;
    padding: 0.45rem 0.4rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--hl-navy) 35%, transparent);
  }

  .hl-game-strip li[data-status='next'] {
    border-color: var(--hl-gold);
    animation: hl-next-glow 1.8s ease-in-out infinite alternate;
  }

  @keyframes hl-next-glow {
    from {
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--hl-gold) 20%, transparent);
    }

    to {
      box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--hl-gold) 60%, transparent);
    }
  }

  .hl-game-strip li[data-result='win'] {
    border-color: color-mix(in srgb, var(--hl-positive) 60%, var(--hl-line));
  }

  .hl-game-label {
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    text-transform: uppercase;
  }

  .hl-game-matchup {
    color: var(--hl-muted);
    font-size: 0.6rem;
    overflow-wrap: anywhere;
  }

  .hl-game-score {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.05rem;
    line-height: 1;
  }

  .hl-game-status {
    color: var(--hl-gold);
    font-size: 0.56rem;
    font-weight: 700;
    letter-spacing: 0.04em;
  }

  .hl-game-result {
    display: inline-grid;
    width: 1.15rem;
    height: 1.15rem;
    place-items: center;
    border-radius: 999px;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 800;
  }

  .hl-game-result[data-result='win'] {
    background: color-mix(in srgb, var(--hl-positive) 28%, transparent);
    color: var(--hl-positive);
  }

  .hl-game-result[data-result='loss'] {
    background: color-mix(in srgb, var(--hl-negative) 24%, transparent);
    color: var(--hl-negative);
  }

  .hl-series-identity {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    margin-top: 0.7rem;
  }

  .hl-series-face {
    display: grid;
    width: 2.2rem;
    height: 2.2rem;
    flex: 0 0 auto;
    place-items: center;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.45rem;
    background: var(--hl-panel-raised);
    color: var(--hl-focus);
    font-family: var(--font-display);
    font-size: 0.85rem;
    font-weight: 800;
  }

  .hl-series-identity strong {
    display: block;
    color: var(--hl-paper);
    font-size: 0.85rem;
    overflow-wrap: anywhere;
  }

  .hl-series-identity small {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hl-playoff-scroll {
    margin-top: 0.7rem;
    overflow-x: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-family: var(--font-mono);
    font-size: 0.72rem;
  }

  th,
  td {
    padding: 0.26rem 0.3rem;
    text-align: right;
  }

  thead th {
    border-bottom: 1px solid var(--hl-line);
    color: var(--hl-muted);
    font-size: 0.56rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  tbody td {
    color: var(--hl-paper);
    font-weight: 700;
  }

  .hl-bracket-round + .hl-bracket-round {
    margin-top: 0.85rem;
  }

  .hl-bracket-round h4 {
    margin: 0 0 0.35rem;
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 0.9rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hl-bracket-round ol {
    display: grid;
    gap: 0.3rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hl-bracket-round li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.3rem;
    padding: 0.35rem 0.45rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.4rem;
    background: color-mix(in srgb, var(--hl-navy) 35%, transparent);
  }

  .hl-bracket-round li[data-user='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
  }

  .hl-bracket-teams {
    display: grid;
    min-width: 0;
    gap: 0.05rem;
  }

  .hl-bracket-teams span {
    color: var(--hl-paper);
    font-size: 0.68rem;
    overflow-wrap: anywhere;
  }

  .hl-bracket-teams small {
    color: var(--hl-muted);
    font-size: 0.56rem;
  }

  .hl-bracket-round li strong {
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.68rem;
    white-space: nowrap;
  }

  .hl-bracket-mobile {
    display: none;
  }

  .hl-bracket-mobile summary {
    display: flex;
    align-items: center;
    min-height: 2.75rem;
    padding: 0.5rem 0;
    color: var(--hl-focus);
    font-size: 0.85rem;
    font-weight: 700;
    cursor: pointer;
  }

  :global(.hl-bracket-mark) {
    width: 1rem;
    height: 1rem;
    flex: 0 0 auto;
  }

  .hl-bracket-matchup {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem;
  }

  .hl-bracket-tag {
    margin-left: 0.4rem;
    padding: 0.05rem 0.4rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    border-radius: 999px;
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hl-bracket-winner {
    color: var(--hl-gold);
    font-weight: 800;
  }

  .hl-playoff-actions :global(button) {
    min-height: 2.75rem;
  }

  .hl-bracket-mobile summary:focus-visible {
    outline: 2px solid var(--hl-focus);
    outline-offset: 2px;
  }

  @media (max-width: 1000px) {
    .hl-playoff-grid {
      grid-template-columns: 1fr;
    }

    .hl-bracket-wide {
      display: none;
    }

    .hl-bracket-mobile {
      display: block;
    }
  }

  @media (max-width: 560px) {
    .hl-playoff-scoreboard {
      gap: 0.4rem;
      padding: 0.7rem 0.25rem;
    }

    :global(.hl-playoff-logo) {
      width: 2.2rem;
      height: 2.2rem;
    }

    .hl-playoff-fallback {
      width: 2.2rem;
      height: 2.2rem;
    }

    .hl-playoff-side span {
      font-size: 0.62rem;
    }

    .hl-game-strip {
      grid-template-columns: repeat(7, 4.75rem);
      max-width: 100%;
      overflow-x: auto;
    }

    .hl-playoff-actions :global(button) {
      flex: 1 1 10rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hl-playoff-score-anim,
    .hl-game-strip li[data-status='next'] {
      animation: none;
    }
  }
</style>
