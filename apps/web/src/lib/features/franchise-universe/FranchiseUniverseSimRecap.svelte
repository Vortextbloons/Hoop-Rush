<script lang="ts">
  import { Newspaper, RotateCcw, Stethoscope, TrendingUp, X } from '@lucide/svelte';
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import FranchiseUniverseBoxScoreDialog from './FranchiseUniverseBoxScoreDialog.svelte';
  import type { UniverseBoxScoreModalPayload } from './universe-box-score.js';
  import { teamMapOf, teamOf } from './universe-presentation-teams.js';
  import { appearanceWithTeamJersey } from './universe-presentation.js';
  import { useUniverseController } from './universe-context.js';
  import type { UniverseSimRecap } from './universe-sim-recap.js';

  let { run, recap }: { run: UniverseState; recap: UniverseSimRecap } = $props();

  const controller = useUniverseController();

  const teamById = $derived(teamMapOf(run.teams));
  const stretchPlayer = $derived(
    recap.playerOfStretch === null ? null : (run.players.find((player) => player.playerId === recap.playerOfStretch?.playerId) ?? null),
  );
  const wins = $derived(recap.results.filter((result) => result.won).length);
  const losses = $derived(recap.results.length - wins);

  let boxModal = $state<UniverseBoxScoreModalPayload | null>(null);
  function openGame(gameId: string): void {
    const game = run.season.games.find((entry) => entry.gameId === gameId);
    if (game === undefined) return;
    boxModal = {
      awayTeam: teamOf(teamById, game.awayTeamId),
      homeTeam: teamOf(teamById, game.homeTeamId),
      awayPoints: game.awayPoints,
      homePoints: game.homePoints,
      overtimePeriods: game.overtimePeriods ?? 0,
      gameLabel: `${run.seasonKey} · Regular season`,
      boxScore: game.boxScore ?? null,
      coachingNotes: game.coachingNotes ?? [],
    };
  }

  function linesOf(rows: readonly string[]): string[] {
    return [...rows];
  }
</script>

<Panel as="section" padding="md" class="hs-glass hs-glass-rim grid gap-3" aria-labelledby="hs-sim-recap-heading">
  <div class="hs-recap-head">
    <div class="min-w-0">
      <h3 id="hs-sim-recap-heading" class="hs-recap-title m-0">
        Last {recap.gamesSimulated} game{recap.gamesSimulated === 1 ? '' : 's'}
        {#if recap.results.length > 0}
          <span class="hs-recap-record">{wins}–{losses}</span>
        {/if}
      </h3>
      <div class="flex flex-wrap gap-1.5">
        <Badge tone="neutral">{recap.recordLine}</Badge>
        {#if recap.seedLine !== null}
          <Badge tone="accent">{recap.seedLine}</Badge>
        {/if}
      </div>
    </div>
    <Button size="sm" tone="ghost" onclick={() => controller.dismissSimRecap()} aria-label="Dismiss simulation recap">
      <X size={14} aria-hidden="true" /> Dismiss
    </Button>
  </div>

  {#if recap.results.length > 0}
    <div class="hs-recap-results" role="group" aria-label="Game results in this stretch">
      {#each recap.results as result (result.gameId)}
        <button
          type="button"
          class="hs-recap-pill"
          data-won={result.won ? 'true' : undefined}
          aria-label={`${result.won ? 'Won' : 'Lost'} ${result.userPoints} to ${result.opponentPoints} against ${result.opponentAbbreviation}. View box score.`}
          title={`${result.userPoints}–${result.opponentPoints} · ${result.opponentAbbreviation}`}
          onclick={() => openGame(result.gameId)}
        >
          <strong>{result.won ? 'W' : 'L'}</strong>
          <span>{result.opponentAbbreviation}</span>
        </button>
      {/each}
    </div>
  {/if}

  <div class="hs-recap-highlights">
    {#if stretchPlayer !== null && recap.playerOfStretch !== null}
      <div class="hs-recap-player">
        <span class="hs-recap-portrait">
          <PlayerPortrait
            playerId={stretchPlayer.playerId}
            displayName={stretchPlayer.displayName}
            appearance={appearanceWithTeamJersey(stretchPlayer)}
            variant="circle"
          />
        </span>
        <span class="min-w-0">
          <span class="hs-recap-player-label">Player of the stretch</span>
          <strong class="hs-recap-player-name">{stretchPlayer.displayName}</strong>
          <span class="hs-recap-player-line">
            {recap.playerOfStretch.pointsPerGame.toFixed(1)} PTS · {recap.playerOfStretch.reboundsPerGame.toFixed(1)} REB · {recap.playerOfStretch.assistsPerGame.toFixed(
              1,
            )} AST
          </span>
        </span>
        <Button size="sm" tone="ghost" onclick={() => controller.openPlayerProfile(stretchPlayer.playerId)}>Profile</Button>
      </div>
    {/if}
    <div class="hs-recap-facts">
      {#if recap.biggestWinLine !== null}
        <span>{recap.biggestWinLine}</span>
      {/if}
      {#if recap.nextGameLine !== null}
        <span>{recap.nextGameLine}</span>
      {/if}
    </div>
  </div>

  {#if recap.trending.length > 0}
    <div class="grid gap-1">
      <p class="hs-label m-0 inline-flex items-center gap-1.5 text-[var(--hs-good)]">
        <TrendingUp size={13} aria-hidden="true" /> Trending up
      </p>
      {#each linesOf(recap.trending) as line (line)}
        <p class="m-0 text-sm text-[var(--hs-ink)]">{line}</p>
      {/each}
    </div>
  {/if}

  {#if recap.rotation.length > 0}
    <div class="grid gap-1">
      <p class="hs-label m-0 inline-flex items-center gap-1.5 text-[var(--hs-rim-text)]">
        <RotateCcw size={13} aria-hidden="true" /> Rotation
      </p>
      {#each linesOf(recap.rotation) as line (line)}
        <p class="m-0 text-sm text-[var(--hs-muted)]">{line}</p>
      {/each}
    </div>
  {/if}

  {#if recap.medical.length > 0}
    <div class="grid gap-1">
      <p class="hs-label m-0 inline-flex items-center gap-1.5 text-[var(--hs-warn)]">
        <Stethoscope size={13} aria-hidden="true" /> Medical
      </p>
      {#each linesOf(recap.medical) as line (line)}
        <p class="m-0 text-sm text-[var(--hs-muted)]">{line}</p>
      {/each}
    </div>
  {/if}

  {#if recap.aroundLeague.length > 0}
    <div class="grid gap-1">
      <p class="hs-label m-0 inline-flex items-center gap-1.5 text-[var(--hs-rim-text)]">
        <Newspaper size={13} aria-hidden="true" /> Around the league
      </p>
      {#each linesOf(recap.aroundLeague) as line (line)}
        <p class="m-0 text-sm text-[var(--hs-muted)]">{line}</p>
      {/each}
    </div>
  {/if}

  {#if recap.offers.length > 0}
    <div class="grid gap-1">
      <p class="hs-label m-0 text-[var(--hs-rim-text)]">Trade inbox</p>
      {#each linesOf(recap.offers) as line (line)}
        <p class="m-0 text-sm text-[var(--hs-muted)]">{line}</p>
      {/each}
    </div>
  {/if}

  {#if recap.attention.length > 0}
    <div class="grid gap-1">
      <p class="hs-label m-0 text-[var(--hs-warn)]">Needs attention</p>
      {#each linesOf(recap.attention) as line (line)}
        <p class="m-0 text-sm text-[var(--hs-ink)]">{line}</p>
      {/each}
    </div>
  {/if}
</Panel>

<FranchiseUniverseBoxScoreDialog {run} {boxModal} onClose={() => (boxModal = null)} animate />

<style>
  .hs-recap-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.4rem 1rem;
  }
  .hs-recap-title {
    font-family: var(--hs-font-display);
    font-size: 1.5rem;
    font-weight: 800;
    line-height: 1.05;
    text-transform: uppercase;
    color: var(--hs-ink);
  }
  .hs-recap-record {
    margin-left: 0.4rem;
    color: var(--hs-rim-text);
    font-variant-numeric: tabular-nums;
  }
  .hs-recap-results {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .hs-recap-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: 2.4rem;
    padding: 0.3rem 0.6rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 0.45rem;
    background: color-mix(in oklab, var(--hs-bad) 14%, transparent);
    color: var(--hs-ink);
    font: inherit;
    font-size: 0.8rem;
    cursor: pointer;
  }
  .hs-recap-pill[data-won='true'] {
    background: color-mix(in oklab, var(--hs-good) 16%, transparent);
  }
  .hs-recap-pill strong {
    font-family: var(--hs-font-display);
    font-size: 1rem;
  }
  .hs-recap-pill[data-won='true'] strong {
    color: var(--hs-good-ink);
  }
  .hs-recap-pill:not([data-won='true']) strong {
    color: var(--hs-bad-ink);
  }
  .hs-recap-pill:hover {
    border-color: var(--hs-select);
  }
  .hs-recap-pill:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }
  .hs-recap-highlights {
    display: grid;
    gap: 0.6rem;
    grid-template-columns: minmax(0, 1fr);
  }
  @media (min-width: 720px) {
    .hs-recap-highlights {
      grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
      align-items: center;
    }
  }
  .hs-recap-player {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    min-width: 0;
    padding: 0.65rem 0.8rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(70% 110% at 0% 0%, color-mix(in oklab, var(--hs-rim) 13%, transparent) 0%, transparent 62%), rgb(8 10 14 / 0.5);
  }
  .hs-recap-portrait {
    display: block;
    flex: none;
    width: 3rem;
    height: 3rem;
    overflow: hidden;
    border-radius: 999px;
    background: var(--hs-surface-2);
  }
  .hs-recap-player-label {
    display: block;
    font-family: var(--hs-font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--hs-rim-text);
  }
  .hs-recap-player-name {
    display: block;
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 1.2rem;
    font-weight: 800;
    line-height: 1.05;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--hs-ink);
  }
  .hs-recap-player-line {
    display: block;
    font-family: var(--hs-font-mono);
    font-size: 0.78rem;
    color: var(--hs-muted);
    font-variant-numeric: tabular-nums;
  }
  .hs-recap-facts {
    display: grid;
    gap: 0.3rem;
    font-family: var(--hs-font-mono);
    font-size: 0.82rem;
    color: var(--hs-muted);
  }
</style>
