<script lang="ts">
  import type { HotSeatState, HotSeatTeam } from '@hoop-rush/data-contracts';
  import { buildHotSeatPowerBoard } from '@hoop-rush/engine';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import { teamColorsOf, teamIdentityOf } from './hot-seat-presentation.js';

  let {
    run,
    onTeamSelect,
  }: {
    run: HotSeatState;
    onTeamSelect: (teamId: string) => void;
  } = $props();

  let showAllPower = $state(false);

  const board = $derived(buildHotSeatPowerBoard(run));
  const teamById = $derived(
    new Map<string, HotSeatTeam>(run.teams.map((team) => [team.teamId, team])),
  );
  const powerRows = $derived(showAllPower ? board.rows : board.rows.slice(0, 10));
  const userRow = $derived(board.rows.find((row) => row.teamId === run.userTeamId) ?? null);
  const userOutside = $derived(
    !showAllPower && userRow !== null && !powerRows.some((row) => row.teamId === userRow.teamId),
  );
  const eastOdds = $derived(board.odds.filter((row) => row.conference === 'east'));
  const westOdds = $derived(board.odds.filter((row) => row.conference === 'west'));

  function identityFor(teamId: string, abbreviation: string) {
    const team = teamById.get(teamId);
    if (team !== undefined) return teamIdentityOf(team);
    return {
      teamId: teamId as HotSeatTeam['teamId'],
      abbreviation,
      colors: teamColorsOf(teamId),
    };
  }

  function recordLabel(wins: number, losses: number): string {
    return `${String(wins)}–${String(losses)}`;
  }

  function oddsLabel(odds: number): string {
    return `${String(Math.round(odds * 100))}%`;
  }

  function oddsTone(odds: number): 'positive' | 'primary' | 'accent' | 'negative' | 'neutral' {
    if (odds >= 0.9) return 'positive';
    if (odds >= 0.5) return 'primary';
    if (odds >= 0.15) return 'accent';
    if (odds <= 0.01) return 'neutral';
    return 'negative';
  }

  function tierTone(tier: string): 'accent' | 'primary' | 'positive' | 'neutral' {
    if (tier === 'contender') return 'accent';
    if (tier === 'playoff') return 'primary';
    if (tier === 'bubble') return 'positive';
    return 'neutral';
  }
</script>

{#snippet powerRow(row: (typeof board.rows)[number], pinned = false)}
  <li>
    <button
      type="button"
      class="hs-power-row"
      data-user={row.teamId === run.userTeamId ? 'true' : undefined}
      data-pinned={pinned ? 'true' : undefined}
      style={`--team-primary:${teamColorsOf(row.teamId).primary}`}
      aria-label={`Open ${row.displayName} team sheet from power rankings`}
      aria-haspopup="dialog"
      onclick={() => onTeamSelect(row.teamId)}
    >
      <span class="hs-power-rank" data-top={row.rank <= 3 ? 'true' : undefined}>
        {row.rank}
      </span>
      <span class="hs-power-logo">
        <TeamLogo
          team={identityFor(row.teamId, row.abbreviation)}
          seasonKey={run.seasonKey}
          size="xs"
        />
      </span>
      <span class="hs-power-id">
        <span class="hs-power-name">
          <strong>{row.displayName}</strong>
          {#if row.teamId === run.userTeamId}
            <span class="hs-power-you">You</span>
          {/if}
        </span>
        <span class="hs-power-meta">
          {row.abbreviation} · {recordLabel(row.wins, row.losses)} · Last 10:
          {row.last10Wins}–{row.last10Losses}
        </span>
      </span>
      <span class="hs-power-tier">
        <Badge tone={tierTone(row.tier)}>{row.tierLabel}</Badge>
      </span>
      <span
        class="hs-power-diff"
        data-tone={row.pointDifferential > 0 ? 'pos' : row.pointDifferential < 0 ? 'neg' : 'flat'}
      >
        {row.pointDifferential > 0 ? '+' : row.pointDifferential < 0 ? '−' : ''}{Math.abs(
          row.pointDifferential,
        )}
      </span>
      <span class="hs-power-score">
        <strong>{row.powerScore.toFixed(1)}</strong>
        <span>PWR</span>
      </span>
    </button>
  </li>
{/snippet}

{#snippet oddsTable(title: string, rows: readonly (typeof board.odds)[number][])}
  <div class="hs-odds-conference">
    <div class="hs-odds-head">
      <h4 class="hs-odds-title">{title}</h4>
      <span>Projected wins · playoff odds</span>
    </div>
    <ol class="hs-odds-list">
      {#each rows as row, index (row.teamId)}
        <li>
          <button
            type="button"
            class="hs-odds-row"
            data-user={row.teamId === run.userTeamId ? 'true' : undefined}
            style={`--team-primary:${teamColorsOf(row.teamId).primary}`}
            aria-label={`Open ${row.displayName} team sheet from playoff odds`}
            aria-haspopup="dialog"
            onclick={() => onTeamSelect(row.teamId)}
          >
            <span class="hs-odds-seed">{index + 1}</span>
            <span class="hs-odds-logo">
              <TeamLogo
                team={identityFor(row.teamId, row.abbreviation)}
                seasonKey={run.seasonKey}
                size="xs"
              />
            </span>
            <span class="hs-odds-id">
              <strong>{row.abbreviation}</strong>
              <span>{row.displayName}</span>
            </span>
            <span class="hs-odds-projection">
              <strong>{row.projectedWins}–{row.projectedLosses}</strong>
              <span>proj</span>
            </span>
            <span class="hs-odds-bar" aria-hidden="true">
              <i style:width={`${Math.round(row.playoffOdds * 100)}%`}></i>
            </span>
            <span class="hs-odds-value" data-tone={oddsTone(row.playoffOdds)}>
              {oddsLabel(row.playoffOdds)}
            </span>
          </button>
        </li>
      {/each}
    </ol>
  </div>
{/snippet}

<div class="hs-power-board grid min-w-0 gap-4">
  <Panel as="section" padding="md" class="hs-glass hs-power-panel" aria-label="Power rankings">
    <header class="hs-power-head">
      <div class="min-w-0">
        <p class="hs-kicker">League pulse · {run.seasonKey}</p>
        <h3 class="hs-heading m-0 mt-0.5">Power rankings</h3>
        <p class="m-0 mt-1 max-w-prose text-xs text-[var(--hs-muted)]">
          Weighted blend of roster talent, win rate, point differential, and last-10 form.
        </p>
      </div>
      <Badge tone="neutral">1–{board.rows.length} of {board.rows.length}</Badge>
    </header>

    <ol class="hs-power-list">
      {#each powerRows as row (row.teamId)}
        {@render powerRow(row)}
      {/each}
      {#if userOutside && userRow !== null}
        <li class="hs-power-pin-sep">
          <span>Your franchise</span>
        </li>
        {@render powerRow(userRow, true)}
      {/if}
    </ol>

    {#if board.rows.length > 10}
      <div class="hs-power-more">
        <Button size="sm" tone="secondary" onclick={() => (showAllPower = !showAllPower)}>
          {showAllPower ? 'Show top 10' : `Show all ${board.rows.length} teams`}
        </Button>
      </div>
    {/if}
  </Panel>

  <Panel as="section" padding="md" class="hs-glass hs-power-panel" aria-label="Playoff odds">
    <header class="hs-power-head">
      <div class="min-w-0">
        <p class="hs-kicker">Playoff picture · {run.seasonKey}</p>
        <h3 class="hs-heading m-0 mt-0.5">Playoff odds</h3>
        <p class="m-0 mt-1 max-w-prose text-xs text-[var(--hs-muted)]">
          {#if board.regularSeasonComplete}
            Regular season complete — final seeding is locked.
          {:else}
            {board.remainingGames.toLocaleString()} games remaining · {board.simulations.toLocaleString()}
            simulated seasons from roster strength and point differential.
          {/if}
        </p>
      </div>
      {#if userRow !== null}
        <Badge
          tone={oddsTone(board.odds.find((row) => row.teamId === run.userTeamId)?.playoffOdds ?? 0)}
        >
          You: {oddsLabel(
            board.odds.find((row) => row.teamId === run.userTeamId)?.playoffOdds ?? 0,
          )}
        </Badge>
      {/if}
    </header>

    <div class="hs-odds-grid">
      {@render oddsTable('Western Conference', westOdds)}
      {@render oddsTable('Eastern Conference', eastOdds)}
    </div>
    <p class="hs-power-footnote">
      Odds are a deterministic projection, not a guarantee — roster talent anchors early-season
      projections and results take over as games are played.
    </p>
  </Panel>
</div>

<style>
  .hs-power-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .hs-power-tier {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
  }
  .hs-odds-list {
    display: grid;
    gap: 0.2rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .hs-odds-list li {
    min-width: 0;
  }
  .hs-odds-list li:last-child {
    border-bottom: 0;
  }
  .hs-power-row,
  .hs-odds-row {
    display: grid;
    align-items: center;
    gap: 0.45rem;
    width: 100%;
    min-width: 0;
    padding: 0.4rem 0.45rem;
    border: 0;
    border-bottom: 1px solid var(--hs-line-soft);
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
  }
  .hs-power-row {
    grid-template-columns: 1.5rem 1.9rem minmax(0, 1fr) auto auto;
  }
  .hs-power-row:hover,
  .hs-odds-row:hover {
    background: rgb(243 241 235 / 0.035);
  }
  .hs-odds-row:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: -2px;
  }
  .hs-power-row[data-user='true'],
  .hs-odds-row[data-user='true'] {
    background: color-mix(in oklab, var(--hs-select) 8%, transparent);
  }
  .hs-power-row[data-pinned='true'] {
    border-top: 1px solid var(--hs-line);
    background: rgb(243 241 235 / 0.04);
  }
  .hs-power-rank {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.64rem;
    font-weight: 700;
    text-align: center;
  }
  .hs-power-rank[data-top='true'] {
    color: var(--hs-gold-bright);
  }
  .hs-odds-logo,
  .hs-power-logo {
    display: inline-grid;
    place-items: center;
    width: 1.9rem;
    height: 1.9rem;
    padding: 0.15rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.04);
  }
  .hs-odds-id {
    display: grid;
    gap: 0.04rem;
    min-width: 0;
  }
  .hs-power-name {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }
  .hs-power-name strong {
    overflow: hidden;
    font-size: 0.72rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-power-row[data-user='true'] .hs-power-name strong {
    color: var(--hs-select);
  }
  .hs-power-you {
    flex: none;
    padding: 0.06rem 0.26rem;
    border-radius: 999px;
    background: var(--hs-select);
    color: var(--hs-select-ink);
    font-size: 0.52rem;
    font-weight: 800;
    text-transform: uppercase;
  }
  .hs-power-meta {
    color: var(--hs-muted);
    font-size: 0.58rem;
  }
  .hs-power-diff,
  .hs-odds-value {
    font-family: var(--hs-font-mono);
    font-size: 0.64rem;
    font-weight: 700;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .hs-power-diff[data-tone='pos'],
  .hs-odds-value[data-tone='positive'] {
    color: #86efac;
  }
  .hs-power-diff[data-tone='neg'],
  .hs-odds-value[data-tone='negative'] {
    color: #fca5a5;
  }
  .hs-power-diff[data-tone='flat'] {
    color: var(--hs-muted);
  }
  .hs-odds-value[data-tone='accent'] {
    color: #fcd34d;
  }
  .hs-odds-value[data-tone='primary'] {
    color: var(--hs-rim-text);
  }
  .hs-power-score {
    display: grid;
    justify-items: end;
    line-height: 1;
  }
  .hs-power-score strong {
    font-family: var(--hs-font-display);
    font-size: 1.2rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .hs-power-score span {
    color: var(--hs-dim);
    font-size: 0.52rem;
    text-transform: uppercase;
  }
  .hs-power-pin-sep {
    border-top: 1px solid var(--hs-line);
    margin-top: 0.15rem;
    padding-top: 0.15rem;
  }
  .hs-power-more {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.62rem;
  }
  .hs-odds-grid {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }
  .hs-odds-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.4rem;
  }
  .hs-odds-title {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1rem;
    font-weight: 800;
    text-transform: uppercase;
  }
  .hs-odds-head span {
    color: var(--hs-muted);
    font-size: 0.58rem;
  }
  .hs-odds-row {
    grid-template-columns: 2rem 1.8rem minmax(0, 1fr) 3.6rem 2.8rem;
  }
  .hs-odds-seed {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.6rem;
    text-align: center;
  }
  .hs-odds-id strong {
    overflow: hidden;
    font-size: 0.7rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-odds-id span {
    color: var(--hs-muted);
    font-size: 0.56rem;
  }
  .hs-odds-projection {
    display: grid;
    justify-items: end;
    line-height: 1;
  }
  .hs-odds-projection strong {
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
  }
  .hs-odds-projection span {
    color: var(--hs-dim);
    font-size: 0.52rem;
  }
  .hs-odds-bar {
    display: block;
    height: 0.26rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.09);
  }
  .hs-odds-bar i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--hs-rim);
  }
  .hs-power-footnote {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.6rem;
    line-height: 1.4;
  }
  @media (max-width: 620px) {
    .hs-odds-row {
      grid-template-columns: 1.8rem 1.7rem minmax(0, 1fr) 2.5rem;
    }
    .hs-odds-bar,
    .hs-odds-projection {
      display: none;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hs-power-row,
    .hs-odds-row {
      transition: none;
    }
  }
</style>
