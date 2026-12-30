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
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem 1rem;
  }

  .hs-power-list,
  .hs-odds-list {
    display: grid;
    margin: 0.75rem 0 0;
    padding: 0;
    list-style: none;
  }

  .hs-power-list li,
  .hs-odds-list li {
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-power-list li:last-child,
  .hs-odds-list li:last-child {
    border-bottom: 0;
  }

  .hs-power-row {
    display: grid;
    grid-template-columns: 1.9rem 2.25rem minmax(0, 1fr) auto auto 3.1rem;
    align-items: center;
    gap: 0.55rem;
    width: 100%;
    min-width: 0;
    padding: 0.55rem 0.35rem;
    border: 0;
    border-left: 3px solid transparent;
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    touch-action: manipulation;
    transition: background-color 120ms ease;
  }

  .hs-power-row:hover {
    background: color-mix(in oklab, var(--team-primary) 9%, transparent);
  }

  .hs-power-row:focus-visible,
  .hs-odds-row:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: -2px;
  }

  .hs-power-row[data-user='true'] {
    border-left-color: var(--team-primary);
    background: color-mix(in oklab, var(--team-primary) 11%, transparent);
  }

  .hs-power-row[data-pinned='true'] {
    border-top: 0;
  }

  .hs-power-rank {
    display: grid;
    place-items: center;
    width: 1.75rem;
    height: 1.75rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: var(--hs-surface-well);
    color: var(--hs-muted);
    font-family: var(--hs-font-display);
    font-size: 1rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .hs-power-rank[data-top='true'] {
    border-color: color-mix(in oklab, var(--hs-gold) 65%, transparent);
    background: color-mix(in oklab, var(--hs-gold) 16%, var(--hs-surface-well));
    color: var(--hs-gold-bright);
  }

  .hs-power-logo,
  .hs-odds-logo {
    display: grid;
    place-items: center;
    width: 2.1rem;
    height: 2.1rem;
    padding: 0.2rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 0.32rem;
    background: var(--hs-surface-well);
  }

  .hs-power-id,
  .hs-odds-id {
    display: grid;
    gap: 0.08rem;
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
    font-size: 0.85rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-power-row[data-user='true'] .hs-power-name strong {
    color: var(--hs-rim-text);
    font-weight: 800;
  }

  .hs-power-you {
    flex: none;
    padding: 0.02rem 0.28rem;
    border-radius: 0.16rem;
    background: var(--hs-rim);
    color: var(--hs-rim-ink);
    font-size: 0.6rem;
    font-weight: 700;
    line-height: 1.3;
  }

  .hs-power-meta {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.7rem;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-power-diff {
    font-size: 0.78rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .hs-power-diff[data-tone='pos'] {
    color: var(--hs-good);
  }

  .hs-power-diff[data-tone='neg'] {
    color: var(--hs-bad);
  }

  .hs-power-diff[data-tone='flat'] {
    color: var(--hs-muted);
  }

  .hs-power-score {
    display: grid;
    justify-items: end;
    gap: 0.05rem;
    line-height: 1;
  }

  .hs-power-score strong {
    font-family: var(--hs-font-display);
    font-size: 1.3rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .hs-power-score span {
    color: var(--hs-dim);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.06em;
  }

  .hs-power-pin-sep {
    margin-top: 0.35rem;
    padding: 0.35rem 0.4rem 0.25rem;
    border-top: 1px solid var(--hs-line) !important;
    color: var(--hs-dim);
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hs-power-more {
    display: flex;
    justify-content: center;
    padding-top: 0.7rem;
  }

  .hs-odds-grid {
    display: grid;
    gap: 1.1rem;
  }

  @media (min-width: 760px) {
    .hs-odds-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1.25rem;
    }
  }

  .hs-odds-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.25rem 0.5rem;
    padding: 0.25rem 0.35rem 0.4rem;
    border-bottom: 1px solid var(--hs-line);
  }

  .hs-odds-title {
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    text-transform: uppercase;
  }

  .hs-odds-head span {
    color: var(--hs-dim);
    font-size: 0.65rem;
  }

  .hs-odds-row {
    display: grid;
    grid-template-columns: 1.3rem 1.8rem minmax(0, 1fr) auto minmax(2rem, 0.7fr) 2.6rem;
    align-items: center;
    gap: 0.45rem;
    width: 100%;
    min-width: 0;
    padding: 0.48rem 0.25rem;
    border: 0;
    border-left: 3px solid transparent;
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    touch-action: manipulation;
  }

  .hs-odds-row:hover {
    background: color-mix(in oklab, var(--team-primary) 9%, transparent);
  }

  .hs-odds-row[data-user='true'] {
    border-left-color: var(--team-primary);
    background: color-mix(in oklab, var(--team-primary) 11%, transparent);
  }

  .hs-odds-seed {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    text-align: center;
  }

  .hs-odds-logo {
    width: 1.75rem;
    height: 1.75rem;
    padding: 0.15rem;
  }

  .hs-odds-id strong {
    font-size: 0.78rem;
    font-weight: 800;
    line-height: 1.15;
  }

  .hs-odds-id span {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.65rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-odds-projection {
    display: grid;
    justify-items: end;
    gap: 0.05rem;
    line-height: 1;
  }

  .hs-odds-projection strong {
    font-family: var(--hs-font-display);
    font-size: 0.98rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .hs-odds-projection span {
    color: var(--hs-dim);
    font-size: 0.55rem;
    font-weight: 700;
    text-transform: uppercase;
  }

  .hs-odds-bar {
    display: block;
    height: 0.34rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.08);
  }

  .hs-odds-bar i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--team-primary) 65%, #f3f1eb),
      var(--hs-gold-bright)
    );
  }

  .hs-odds-value {
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .hs-odds-value[data-tone='positive'] {
    color: var(--hs-good);
  }

  .hs-odds-value[data-tone='primary'] {
    color: var(--hs-rim-text);
  }

  .hs-odds-value[data-tone='accent'] {
    color: var(--hs-gold-bright);
  }

  .hs-odds-value[data-tone='negative'] {
    color: var(--hs-bad);
  }

  .hs-odds-value[data-tone='neutral'] {
    color: var(--hs-dim);
  }

  .hs-power-footnote {
    margin: 0.8rem 0 0;
    padding-top: 0.65rem;
    border-top: 1px solid var(--hs-line-soft);
    color: var(--hs-dim);
    font-size: 0.7rem;
    line-height: 1.45;
  }

  @media (max-width: 620px) {
    .hs-power-row {
      grid-template-columns: 1.7rem 1.95rem minmax(0, 1fr) auto 2.6rem;
      gap: 0.4rem;
    }

    .hs-power-tier {
      display: none;
    }

    .hs-power-logo {
      width: 1.85rem;
      height: 1.85rem;
    }

    .hs-odds-row {
      grid-template-columns: 1.1rem 1.55rem minmax(0, 1fr) auto 2.5rem;
      gap: 0.35rem;
    }

    .hs-odds-bar {
      display: none;
    }

    .hs-odds-logo {
      width: 1.55rem;
      height: 1.55rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-power-row {
      transition: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-power-head {
      gap: 0.732rem 1.22rem;
    }
    .hs-power-row {
      gap: 0.671rem;
      padding: 0.671rem 0.427rem;
    }
    .hs-power-rank {
      width: 2.17rem;
      height: 2.17rem;
      font-size: 1.18rem;
    }
    .hs-power-logo,
    .hs-odds-logo {
      width: 2.604rem;
      height: 2.604rem;
      padding: 0.244rem;
    }
    .hs-power-id,
    .hs-odds-id {
      gap: 0.0976rem;
    }
    .hs-power-name {
      gap: 0.427rem;
    }
    .hs-power-name strong {
      font-size: 1.037rem;
    }
    .hs-power-you {
      padding: 0.0244rem 0.3416rem;
      font-size: 0.792rem;
    }
    .hs-power-meta {
      font-size: 0.889rem;
    }
    .hs-power-diff {
      font-size: 0.9516rem;
    }
    .hs-power-score {
      gap: 0.061rem;
    }
    .hs-power-score strong {
      font-size: 1.456rem;
    }
    .hs-power-score span {
      font-size: 0.7656rem;
    }
    .hs-power-pin-sep {
      padding: 0.427rem 0.488rem 0.305rem;
      font-size: 0.8255rem;
    }
    .hs-power-more {
      padding-top: 0.854rem;
    }
    .hs-odds-grid {
      gap: 1.342rem;
    }
    .hs-odds-head {
      gap: 0.305rem 0.61rem;
      padding: 0.305rem 0.427rem 0.488rem;
    }
    .hs-odds-title {
      font-size: 1.239rem;
    }
    .hs-odds-head span {
      font-size: 0.8255rem;
    }
    .hs-odds-row {
      gap: 0.549rem;
      padding: 0.5856rem 0.305rem;
    }
    .hs-odds-seed {
      font-size: 0.889rem;
    }
    .hs-odds-logo {
      width: 2.17rem;
      height: 2.17rem;
      padding: 0.183rem;
    }
    .hs-odds-id strong {
      font-size: 0.9516rem;
    }
    .hs-odds-id span {
      font-size: 0.8255rem;
    }
    .hs-odds-projection {
      gap: 0.061rem;
    }
    .hs-odds-projection strong {
      font-size: 1.1564rem;
    }
    .hs-odds-projection span {
      font-size: 0.726rem;
    }
    .hs-odds-value {
      font-size: 1.239rem;
    }
    .hs-power-footnote {
      padding-top: 0.793rem;
      font-size: 0.889rem;
    }
  }
</style>
