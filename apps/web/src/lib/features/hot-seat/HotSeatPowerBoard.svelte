<script lang="ts">
  import type { HotSeatState, HotSeatTeam } from '@hoop-rush/data-contracts';
  import { buildHotSeatPowerBoard } from '@hoop-rush/engine';
  import { ChevronRight } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import HotSeatSectionPanel from './HotSeatSectionPanel.svelte';
  import { teamColorsOf, teamIdentityOf } from './hot-seat-presentation.js';

  let {
    run,
    onTeamSelect,
  }: {
    run: HotSeatState;
    onTeamSelect: (teamId: string) => void;
  } = $props();

  const board = $derived(buildHotSeatPowerBoard(run));
  type PowerRow = (typeof board.rows)[number];
  type OddsRow = (typeof board.odds)[number];
  const teamById = $derived(new Map<string, HotSeatTeam>(run.teams.map((t) => [t.teamId, t])));
  const oddsByTeam = $derived(new Map<string, OddsRow>(board.odds.map((o) => [o.teamId, o])));

  // Dual-sided board: both conferences always visible, every team ranked —
  // no conference or count toggling.
  const eastRows = $derived(board.rows.filter((row) => row.conference === 'east'));
  const westRows = $derived(board.rows.filter((row) => row.conference === 'west'));

  const userRow = $derived(board.rows.find((row) => row.teamId === run.userTeamId) ?? null);
  const userOdds = $derived(oddsByTeam.get(run.userTeamId) ?? null);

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

  function winPctLabel(winPct: number): string {
    if (winPct >= 1) return '1.000';
    return `.${String(Math.round(winPct * 1000)).padStart(3, '0')}`;
  }

  function signed(value: number, digits = 1): string {
    if (value === 0) return '0';
    const text = Math.abs(value).toFixed(digits);
    return `${value > 0 ? '+' : '−'}${text}`;
  }

  function streakLabel(streak: number): string | null {
    if (streak > 0) return `W${String(streak)} streak`;
    if (streak < 0) return `L${String(Math.abs(streak))} streak`;
    return null;
  }

  function conferenceLabel(conference: PowerRow['conference']): string {
    return conference === 'east' ? 'East' : 'West';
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

  function tierRangeLabel(tier: string): string {
    const inTier = board.rows.filter((row) => row.tier === tier);
    const first = inTier[0];
    const last = inTier[inTier.length - 1];
    if (first === undefined || last === undefined) return '';
    return `#${String(first.rank)}–${String(last.rank)}`;
  }

  function rowAriaLabel(row: PowerRow, odds: OddsRow | undefined): string {
    const parts = [
      `Open ${row.displayName} team sheet`,
      `power rank ${String(row.rank)}`,
      `power score ${row.powerScore.toFixed(1)}`,
      `record ${recordLabel(row.wins, row.losses)}`,
      `${row.tierLabel}`,
    ];
    if (odds !== undefined) {
      parts.push(`playoff odds ${oddsLabel(odds.playoffOdds)}`);
      parts.push(`projected ${recordLabel(odds.projectedWins, odds.projectedLosses)}`);
    }
    return parts.join(', ');
  }
</script>

{#snippet powerRow(row: PowerRow, pinned = false)}
  {@const odds = oddsByTeam.get(row.teamId)}
  {@const streak = streakLabel(row.streak)}
  <li>
    <button
      type="button"
      class="hs-power-row"
      data-user={row.teamId === run.userTeamId ? 'true' : undefined}
      data-pinned={pinned ? 'true' : undefined}
      style={`--team-primary:${teamColorsOf(row.teamId).primary}`}
      aria-label={rowAriaLabel(row, odds)}
      aria-haspopup="dialog"
      onclick={() => onTeamSelect(row.teamId)}
    >
      <span class="hs-card-top">
        <span class="hs-rank" data-medal={row.rank <= 3 ? String(row.rank) : undefined}>
          {row.rank}
        </span>

        <span class="hs-power-logo" aria-hidden="true">
          <TeamLogo
            team={identityFor(row.teamId, row.abbreviation)}
            seasonKey={run.seasonKey}
            size="sm"
          />
        </span>

        <span class="hs-power-id">
          <span class="hs-power-name">
            <strong>{row.displayName}</strong>
            {#if row.teamId === run.userTeamId}
              <span class="hs-power-you">You</span>
            {/if}
          </span>
          <span class="hs-meta-wide">
            {conferenceLabel(row.conference)} #{row.currentSeed} seed · {row.tierLabel}{#if streak !== null}
              · <span data-streak={row.streak > 0 ? 'win' : 'loss'}>{streak}</span>
            {/if}
          </span>
          <span class="hs-meta-narrow">
            {row.abbreviation} · {recordLabel(row.wins, row.losses)} · L10 {row.last10Wins}–{row.last10Losses}
            · {signed(row.pointDifferentialPerGame)}/game
          </span>
          <span class="hs-meta-narrow">
            {#if odds !== undefined}
              Proj {recordLabel(odds.projectedWins, odds.projectedLosses)} ·
            {/if}
            {conferenceLabel(row.conference)} #{row.currentSeed} · {row.currentQualified
              ? 'In'
              : 'Out'} · {row.tierLabel}
          </span>
        </span>
        <span class="hs-col-tier">
          <Badge tone={tierTone(row.tier)}>{row.tierLabel}</Badge>
        </span>
        <ChevronRight size={18} class="hs-row-chevron" aria-hidden="true" />
      </span>

      <span class="hs-card-mid">
        <span class="hs-col-record">
          <strong>{recordLabel(row.wins, row.losses)}</strong>
          <span>{winPctLabel(row.winPct)} win pct</span>
        </span>

        <span class="hs-col-form">
          <strong>L10 {row.last10Wins}–{row.last10Losses}</strong>
          <span
            data-tone={row.pointDifferentialPerGame > 0
              ? 'pos'
              : row.pointDifferentialPerGame < 0
                ? 'neg'
                : 'flat'}
          >
            {signed(row.pointDifferentialPerGame)} / game
          </span>
        </span>

        <span class="hs-odds-seed-label hs-card-mid-end">
          {conferenceLabel(row.conference)} #{row.currentSeed} · {row.currentQualified
            ? 'In the picture'
            : 'Outside'}
        </span>
      </span>

      <span class="hs-card-readouts">
        <span class="hs-readout hs-readout-power">
          <span class="hs-readout-top">
            <span class="hs-readout-label">PWR</span>
            <strong class="hs-power-score">{row.powerScore.toFixed(1)}</strong>
          </span>
          <span class="hs-meter hs-meter-power" aria-hidden="true">
            <i style:width={`${String(Math.round(row.powerScore))}%`}></i>
          </span>
        </span>

        <span
          class="hs-readout hs-readout-odds"
          data-tone={odds === undefined ? 'neutral' : oddsTone(odds.playoffOdds)}
        >
          <span class="hs-readout-top">
            <span class="hs-readout-label">PO</span>
            <strong class="hs-odds-value">
              {odds === undefined ? '—' : oddsLabel(odds.playoffOdds)}
            </strong>
            {#if odds !== undefined}
              <span class="hs-odds-proj">
                proj {recordLabel(odds.projectedWins, odds.projectedLosses)}
              </span>
            {/if}
          </span>
          <span class="hs-meter hs-meter-odds" aria-hidden="true">
            <i style:width={`${odds === undefined ? 0 : Math.round(odds.playoffOdds * 100)}%`}></i>
          </span>
        </span>
      </span>
    </button>
  </li>
{/snippet}

<div class="hs-power-board">
  <HotSeatSectionPanel
    class="hs-glass hs-power-panel"
    aria-label="Power rankings and playoff odds"
    eyebrow={`League pulse · ${run.seasonKey}`}
    title="Power rankings & playoff odds"
  >
    {#snippet actions()}
      <Badge tone="neutral">{board.rows.length} teams ranked</Badge>
    {/snippet}

    {#if userRow !== null && userOdds !== null}
      <button
        type="button"
        class="hs-you-strip"
        style={`--team-primary:${teamColorsOf(userRow.teamId).primary}`}
        aria-label={`Open your team sheet, ${userRow.displayName}, power rank ${String(userRow.rank)}, playoff odds ${oddsLabel(userOdds.playoffOdds)}`}
        aria-haspopup="dialog"
        onclick={() => onTeamSelect(userRow.teamId)}
      >
        <span class="hs-you-logo" aria-hidden="true">
          <TeamLogo
            team={identityFor(userRow.teamId, userRow.abbreviation)}
            seasonKey={run.seasonKey}
            size="md"
          />
        </span>
        <span class="hs-you-id">
          <span class="hs-you-kicker">Your franchise · Power #{userRow.rank}</span>
          <strong class="hs-you-name">
            #{userRow.rank}
            {userRow.displayName}
            <span class="hs-power-you">You</span>
          </strong>
          <span class="hs-you-meta">
            {recordLabel(userRow.wins, userRow.losses)} · L10 {userRow.last10Wins}–{userRow.last10Losses}
            · {signed(userRow.pointDifferentialPerGame)}/game · {conferenceLabel(
              userRow.conference,
            )} #{userRow.currentSeed} seed · {userRow.currentQualified
              ? 'In the playoff picture'
              : 'Outside the playoff picture'}
          </span>
        </span>
        <span class="hs-you-readouts">
          <span class="hs-you-readout">
            <span class="hs-you-readout-label">Power</span>
            <strong>{userRow.powerScore.toFixed(1)}</strong>
            <span class="hs-you-readout-sub">{userRow.tierLabel}</span>
          </span>
          <span class="hs-you-divider" aria-hidden="true"></span>
          <span class="hs-you-readout" data-tone={oddsTone(userOdds.playoffOdds)}>
            <span class="hs-you-readout-label">Playoff odds</span>
            <strong>{oddsLabel(userOdds.playoffOdds)}</strong>
            <span class="hs-you-readout-sub">
              proj {recordLabel(userOdds.projectedWins, userOdds.projectedLosses)}
            </span>
          </span>
        </span>
        <ChevronRight size={20} class="hs-row-chevron" aria-hidden="true" />
      </button>
    {/if}

    <div class="hs-power-cols">
      {#each [{ key: 'east', label: 'Eastern Conference', rows: eastRows }, { key: 'west', label: 'Western Conference', rows: westRows }] as conf (conf.key)}
        <section class="hs-conf-col" aria-label={`${conf.label} power rankings`}>
          <header class="hs-conf-head">
            <h3 class="hs-conf-title">{conf.label}</h3>
            <span class="hs-conf-count">{conf.rows.length} shown</span>
          </header>
          <ol class="hs-power-list">
            {#each conf.rows as row, index (row.teamId)}
              {#if index === 0 || conf.rows[index - 1]?.tier !== row.tier}
                <li class="hs-tier-band" data-tier={row.tier}>
                  <span>{row.tierLabel}</span>
                  <span class="hs-tier-band-range">{tierRangeLabel(row.tier)}</span>
                </li>
              {/if}
              {@render powerRow(row)}
            {/each}
          </ol>
        </section>
      {/each}
    </div>

    <p class="hs-power-footnote">
      {board.regularSeasonComplete
        ? 'Regular season complete — the projected records are final and seeding is locked.'
        : `${board.remainingGames.toLocaleString()} games remain. Odds and projections are simulated from roster strength and point differential — a forecast, not a guarantee.`}
    </p>
  </HotSeatSectionPanel>
</div>

<style>
  .hs-power-board {
    min-width: 0;
  }

  /* --- Your-franchise strip --- */
  .hs-you-strip {
    display: flex;
    width: 100%;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.85rem;
    margin: 0 0 1rem;
    padding: 0.9rem 1rem;
    border: 1px solid color-mix(in oklab, var(--team-primary) 55%, var(--hs-line));
    border-radius: 0.9rem;
    background:
      linear-gradient(
        100deg,
        color-mix(in oklab, var(--team-primary) 22%, transparent),
        rgb(243 241 235 / 0.03) 55%,
        transparent
      ),
      var(--hs-surface-well);
    color: var(--hs-ink);
    cursor: pointer;
    font: inherit;
    text-align: left;
    transition: background-color 160ms ease;
  }
  .hs-you-strip:hover {
    background-color: color-mix(in oklab, var(--team-primary) 10%, transparent);
  }
  .hs-you-strip:focus-visible {
    outline: 2px solid var(--hs-rim);
    outline-offset: 2px;
  }
  .hs-you-logo {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 3.4rem;
    height: 3.4rem;
  }

  .hs-you-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
  }
  .hs-you-id {
    display: grid;
    flex: 1 1 13rem;
    gap: 0.15rem;
    min-width: 0;
  }
  .hs-you-kicker {
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .hs-you-name {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: clamp(1.35rem, 2.6vw, 1.8rem);
    font-weight: 800;
    line-height: 1.05;
    letter-spacing: 0.01em;
    text-transform: uppercase;
  }
  .hs-you-meta {
    color: var(--hs-muted);
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.4;
  }
  .hs-you-readouts {
    display: flex;
    flex: none;
    align-items: stretch;
    gap: 0.9rem;
    margin-left: auto;
  }
  .hs-you-readout {
    display: grid;
    justify-items: end;
    gap: 0.1rem;
    line-height: 1;
  }
  .hs-you-readout strong {
    font-family: var(--hs-font-display);
    font-size: 1.9rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .hs-you-readout[data-tone='positive'] strong {
    color: var(--hs-good);
  }
  .hs-you-readout[data-tone='primary'] strong {
    color: var(--hs-rim-text);
  }
  .hs-you-readout[data-tone='accent'] strong {
    color: #fcd34d;
  }
  .hs-you-readout[data-tone='negative'] strong {
    color: var(--hs-bad);
  }
  .hs-you-readout[data-tone='neutral'] strong {
    color: var(--hs-muted);
  }
  .hs-you-readout-label {
    color: var(--hs-dim);
    font-size: 0.62rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .hs-you-readout-sub {
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
  }
  .hs-you-divider {
    width: 1px;
    background: var(--hs-line);
  }

  /* --- Controls --- */
  .hs-power-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0 0 0.65rem;
  }
  /* --- Rows --- */
  .hs-power-list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .hs-power-list li {
    min-width: 0;
  }
  .hs-power-row {
    display: grid;
    grid-template-columns:
      2.75rem 2.7rem minmax(11rem, 1.35fr) 5.75rem 6.75rem 7.25rem 8rem minmax(9.5rem, 1fr)
      1.1rem;
    grid-template-areas: 'rank logo team record form tier power odds chev';
    align-items: center;
    column-gap: 0.85rem;
    width: 100%;
    min-width: 0;
    min-height: 4.35rem;
    padding: 0.7rem 0.6rem;
    border: 0;
    border-bottom: 1px solid var(--hs-line-soft);
    border-left: 3px solid transparent;
    background: transparent;
    color: var(--hs-ink);
    cursor: pointer;
    font: inherit;
    text-align: left;
    touch-action: manipulation;
    transition: background-color 160ms ease;
  }
  .hs-power-row:hover {
    background: color-mix(in oklab, var(--team-primary) 9%, transparent);
  }
  .hs-power-row:focus-visible {
    outline: 2px solid var(--hs-rim);
    outline-offset: -2px;
  }
  .hs-power-row[data-user='true'] {
    border-left-color: var(--team-primary);
    background: color-mix(in oklab, var(--hs-select) 10%, transparent);
  }
  .hs-power-row[data-pinned='true'] {
    border-top: 1px solid var(--hs-line);
    background: rgb(243 241 235 / 0.045);
  }
  .hs-power-row[data-user='true'][data-pinned='true'] {
    background: color-mix(in oklab, var(--hs-select) 14%, transparent);
  }
  .hs-power-row:hover :global(.hs-row-chevron),
  .hs-you-strip:hover :global(.hs-row-chevron) {
    color: var(--hs-ink);
    transform: translateX(2px);
  }
  :global(.hs-row-chevron) {
    color: var(--hs-dim);
    transition:
      transform 120ms ease,
      color 120ms ease;
  }

  /* Rank medallion */
  .hs-rank {
    display: grid;
    grid-area: rank;
    place-items: center;
    width: 2.35rem;
    height: 2.35rem;
    margin: 0 auto;
    border: 1px solid var(--hs-line-strong);
    border-radius: 999px;
    background: var(--hs-surface-well);
    color: var(--hs-muted);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .hs-rank[data-medal='1'] {
    border-color: rgb(245 197 66 / 0.65);
    background: linear-gradient(160deg, #ffe9a3, #f5c542 55%, #c98f1b);
    color: #2a1c02;
  }
  .hs-rank[data-medal='2'] {
    border-color: rgb(215 221 227 / 0.6);
    background: linear-gradient(160deg, #eef2f5, #c3ccd4 55%, #93a1ad);
    color: #232a30;
  }
  .hs-rank[data-medal='3'] {
    border-color: rgb(209 145 95 / 0.6);
    background: linear-gradient(160deg, #f0c49b, #d1915f 55%, #a96a38);
    color: #2a1608;
  }

  /* Team identity */
  .hs-power-logo {
    display: inline-grid;
    grid-area: logo;
    place-items: center;
    justify-self: start;
    width: 2.7rem;
    height: 2.7rem;
  }

  .hs-power-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
  }
  .hs-power-id {
    display: grid;
    grid-area: team;
    gap: 0.12rem;
    min-width: 0;
  }
  .hs-power-name {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }
  .hs-power-name strong {
    overflow: hidden;
    font-size: 1.02rem;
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
    padding: 0.1rem 0.4rem;
    border-radius: 999px;
    background: var(--hs-select);
    color: var(--hs-select-ink);
    font-size: 0.58rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .hs-meta-wide,
  .hs-meta-narrow {
    color: var(--hs-muted);
    font-size: 0.76rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.35;
  }
  .hs-meta-wide span[data-streak='win'] {
    color: var(--hs-good);
  }
  .hs-meta-wide span[data-streak='loss'] {
    color: var(--hs-bad);
  }
  .hs-meta-narrow {
    display: none;
  }

  /* Record + form columns */
  .hs-col-record,
  .hs-col-form {
    display: grid;
    gap: 0.1rem;
    line-height: 1;
    white-space: nowrap;
  }
  .hs-col-record {
    grid-area: record;
  }
  .hs-col-form {
    grid-area: form;
  }
  .hs-col-record strong {
    font-family: var(--hs-font-display);
    font-size: 1.2rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .hs-col-form strong {
    font-family: var(--hs-font-mono);
    font-size: 0.82rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .hs-col-record span,
  .hs-col-form span {
    color: var(--hs-dim);
    font-size: 0.66rem;
    font-variant-numeric: tabular-nums;
  }
  .hs-col-form span[data-tone='pos'] {
    color: var(--hs-good);
  }
  .hs-col-form span[data-tone='neg'] {
    color: var(--hs-bad);
  }
  .hs-col-tier {
    grid-area: tier;
  }
  .hs-power-row .hs-row-chevron {
    grid-area: chev;
    justify-self: end;
  }

  /* Power + odds readouts (the two bars side by side) */
  .hs-readout {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }
  .hs-readout-power {
    grid-area: power;
  }
  .hs-readout-odds {
    grid-area: odds;
  }
  .hs-readout-top {
    display: flex;
    align-items: baseline;
    gap: 0.45rem;
    min-width: 0;
    line-height: 1;
  }
  .hs-readout-label {
    display: none;
    flex: none;
    color: var(--hs-dim);
    font-size: 0.58rem;
    font-weight: 800;
    letter-spacing: 0.06em;
  }
  .hs-power-score {
    font-family: var(--hs-font-display);
    font-size: 1.65rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .hs-odds-value {
    font-family: var(--hs-font-display);
    font-size: 1.4rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .hs-readout-odds[data-tone='positive'] .hs-odds-value {
    color: var(--hs-good);
  }
  .hs-readout-odds[data-tone='primary'] .hs-odds-value {
    color: var(--hs-rim-text);
  }
  .hs-readout-odds[data-tone='accent'] .hs-odds-value {
    color: #fcd34d;
  }
  .hs-readout-odds[data-tone='negative'] .hs-odds-value {
    color: var(--hs-bad);
  }
  .hs-readout-odds[data-tone='neutral'] .hs-odds-value {
    color: var(--hs-muted);
  }
  .hs-odds-proj {
    margin-left: auto;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.7rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .hs-odds-seed-label {
    color: var(--hs-dim);
    font-size: 0.66rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .hs-meter {
    display: block;
    height: 0.45rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.1);
  }
  .hs-meter i {
    display: block;
    height: 100%;
    border-radius: inherit;
    transition: width 240ms ease;
  }
  .hs-meter-power i {
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--team-primary) 70%, var(--hs-gold-bright)),
      var(--team-primary)
    );
  }
  .hs-meter-odds i {
    background: var(--hs-rim);
  }
  .hs-readout-odds[data-tone='positive'] .hs-meter-odds i {
    background: var(--hs-good);
  }
  .hs-readout-odds[data-tone='primary'] .hs-meter-odds i {
    background: var(--hs-rim-text);
  }
  .hs-readout-odds[data-tone='accent'] .hs-meter-odds i {
    background: #fcd34d;
  }
  .hs-readout-odds[data-tone='negative'] .hs-meter-odds i {
    background: var(--hs-bad);
  }
  .hs-readout-odds[data-tone='neutral'] .hs-meter-odds i {
    background: var(--hs-dim);
  }

  /* Tier band headers (full board) */
  .hs-tier-band {
    display: flex;
    align-items: baseline;
    gap: 0.6rem;
    padding: 0.85rem 0.6rem 0.35rem;
    font-family: var(--hs-font-display);
    font-size: 0.85rem;
    font-weight: 800;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }
  .hs-tier-band[data-tier='contender'] {
    color: var(--hs-gold-bright);
  }
  .hs-tier-band[data-tier='playoff'] {
    color: var(--hs-rim-text);
  }
  .hs-tier-band[data-tier='bubble'] {
    color: var(--hs-good);
  }
  .hs-tier-band[data-tier='lottery'] {
    color: var(--hs-muted);
  }
  .hs-tier-band-range {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 700;
  }

  .hs-power-pin-sep {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    margin-top: 0.35rem;
    padding: 0.55rem 0.6rem 0.1rem;
    color: var(--hs-gold-bright);
    font-size: 0.66rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .hs-power-pin-sep::before,
  .hs-power-pin-sep::after {
    height: 1px;
    flex: 1;
    background: var(--hs-line);
    content: '';
  }

  .hs-power-footnote {
    margin: 0.9rem 0 0;
    color: var(--hs-muted);
    font-size: 0.78rem;
    line-height: 1.5;
  }

  /* --- Mid widths: drop Form + Tier columns (tier word stays in the meta line) --- */
  @media (max-width: 1100px) {
    .hs-power-row {
      grid-template-columns: 2.5rem minmax(8.5rem, 1fr) 4.75rem 7rem minmax(8rem, 1fr) 1rem;
      grid-template-areas: 'rank team record power odds chev';
    }
    .hs-col-record strong {
      font-size: 1.05rem;
    }
    .hs-power-logo {
      display: none;
    }
  }

  /* --- Mobile: rank + logo + identity, with PWR / PO bars stacked on the right --- */
  @media (max-width: 700px) {
    .hs-power-controls :global(.ui-segmented) {
      flex: 1 1 10rem;
    }
    .hs-power-row {
      grid-template-columns: 2rem 2.2rem minmax(0, 1fr) minmax(7.5rem, 38%);
      grid-template-rows: auto auto;
      grid-template-areas:
        'rank logo team power'
        'rank logo team odds';
      column-gap: 0.55rem;
      row-gap: 0.4rem;
      min-height: 4.6rem;
      padding: 0.65rem 0.55rem;
    }
    .hs-rank {
      width: 1.95rem;
      height: 1.95rem;
      font-size: 0.92rem;
    }
    .hs-power-logo {
      display: inline-grid;
      width: 2.2rem;
      height: 2.2rem;
      align-self: center;
    }
    .hs-power-id {
      grid-area: team;
      align-self: center;
    }
    .hs-power-name strong {
      font-size: 0.95rem;
    }
    .hs-meta-wide {
      display: none;
    }
    .hs-meta-narrow {
      display: block;
    }
    .hs-col-record,
    .hs-col-form,
    .hs-col-tier,
    .hs-power-row .hs-row-chevron {
      display: none;
    }
    .hs-readout {
      grid-template-columns: auto minmax(2.4rem, auto) 1fr;
      align-items: center;
      gap: 0.35rem;
    }
    .hs-readout-power {
      grid-area: power;
    }
    .hs-readout-odds {
      grid-area: odds;
    }
    .hs-readout-top {
      display: contents;
    }
    .hs-readout-label {
      display: block;
      width: 1.35rem;
    }
    .hs-power-score {
      font-size: 1.12rem;
    }
    .hs-odds-value {
      font-size: 1.02rem;
    }
    .hs-odds-proj,
    .hs-odds-seed-label {
      display: none;
    }
    .hs-meter {
      height: 0.34rem;
    }
    .hs-you-strip {
      gap: 0.65rem;
      padding: 0.75rem 0.8rem;
    }
    .hs-you-logo {
      width: 2.7rem;
      height: 2.7rem;
    }
    .hs-you-readouts {
      flex: 1 1 100%;
      justify-content: flex-end;
      margin-left: 0;
    }
    .hs-you-readout strong {
      font-size: 1.5rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-power-row,
    .hs-you-strip,
    .hs-meter i,
    :global(.hs-row-chevron) {
      transition: none;
    }
  }

  /* --- Dual-conference card layout (overrides the old full-width grid rows) --- */
  .hs-power-cols {
    display: grid;
    gap: 1.1rem;
    min-width: 0;
  }
  @media (min-width: 1024px) {
    .hs-power-cols {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
    }
  }
  .hs-conf-col {
    display: grid;
    align-content: start;
    gap: 0.55rem;
    min-width: 0;
  }
  .hs-conf-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.3rem 0.6rem;
    padding: 0 0.15rem;
  }
  .hs-conf-title {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.3rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }
  .hs-conf-count {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-variant-numeric: tabular-nums;
  }
  .hs-power-list {
    gap: 0.55rem;
  }
  .hs-tier-band {
    padding: 0.45rem 0.15rem 0;
  }
  .hs-power-row {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-height: 0;
    padding: 0.75rem 0.85rem;
    border: 1px solid var(--hs-line);
    border-bottom: 1px solid var(--hs-line);
    border-left: 3px solid transparent;
    border-radius: 0.5rem;
    background:
      radial-gradient(
        72% 72% at 100% 0%,
        color-mix(in oklab, var(--team-primary) 14%, transparent) 0%,
        transparent 62%
      ),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.055),
      0 14px 30px -24px rgb(0 0 0 / 0.94);
  }
  .hs-power-row:hover {
    border-color: color-mix(in oklab, var(--team-primary) 55%, var(--hs-line));
    background:
      radial-gradient(
        72% 72% at 100% 0%,
        color-mix(in oklab, var(--team-primary) 20%, transparent) 0%,
        transparent 62%
      ),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
  }
  .hs-power-row[data-user='true'] {
    border-left-color: var(--team-primary);
    background:
      radial-gradient(
        72% 72% at 0% 0%,
        color-mix(in oklab, var(--hs-select) 13%, transparent) 0%,
        transparent 60%
      ),
      radial-gradient(
        72% 72% at 100% 0%,
        color-mix(in oklab, var(--team-primary) 16%, transparent) 0%,
        transparent 62%
      ),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
  }
  .hs-card-top {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }
  .hs-card-top .hs-rank {
    flex: none;
  }
  .hs-card-top .hs-power-logo {
    flex: none;
  }
  .hs-card-top .hs-power-id {
    flex: 1 1 auto;
  }
  .hs-card-top :global(.hs-row-chevron) {
    flex: none;
  }
  .hs-card-mid {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.3rem 1.1rem;
    min-width: 0;
  }
  .hs-card-readouts {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 0.45rem 0.9rem;
  }
  @media (max-width: 1100px) {
    .hs-power-logo {
      display: inline-grid;
    }
  }
  @media (max-width: 700px) {
    .hs-readout-top {
      display: flex;
    }
    .hs-readout-label {
      display: none;
    }
  }
  @media (max-width: 420px) {
    .hs-card-readouts {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  /* The old row grid named areas for the readouts; in the card's readouts
     grid those names don't exist and the two readouts collide in one cell.
     Reset them and let the labels show so each bar is identified. */
  .hs-readout-power,
  .hs-readout-odds {
    grid-area: auto;
  }
  .hs-readout-label {
    display: block;
  }
  .hs-card-mid-end {
    margin-left: auto;
  }
  .hs-card-top .hs-col-tier {
    flex: none;
  }
  /* Spread the card's rows edge-to-edge so wide cards don't strand their
     content in a left cluster with voids on both sides. */
  .hs-power-row {
    gap: 0.6rem;
    padding: 0.85rem 1rem;
  }
  .hs-card-mid {
    justify-content: space-between;
  }
  .hs-card-mid-end {
    margin-left: 0;
  }
  .hs-card-readouts {
    width: 100%;
  }
  .hs-power-name strong {
    font-size: 1.15rem;
  }
  .hs-meta-wide {
    font-size: 0.82rem;
  }
  .hs-col-record strong {
    font-size: 1.35rem;
  }
  .hs-power-score {
    font-size: 1.9rem;
  }
  .hs-odds-value {
    font-size: 1.6rem;
  }
  .hs-meter {
    height: 0.55rem;
  }
  /* Logo tile: a bigger team-tinted plate so the mark reads first. */
  .hs-power-logo {
    width: 3.4rem;
    height: 3.4rem;
    padding: 0.3rem;
    border: 1px solid color-mix(in oklab, var(--team-primary) 48%, transparent);
    border-radius: 0.55rem;
    background:
      radial-gradient(
        110% 110% at 30% 20%,
        color-mix(in oklab, var(--team-primary) 34%, transparent) 0%,
        transparent 72%
      ),
      linear-gradient(180deg, rgb(23 29 39 / 0.95), rgb(10 13 18 / 0.9));
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.09);
  }
  @media (max-width: 700px) {
    .hs-power-logo {
      width: 2.6rem;
      height: 2.6rem;
    }
  }
  /* Square-ish cards in the dual-column layout: readouts stack full-width
     (taller cards, meters span the card), and on very wide screens each
     conference grid goes two cards per row so nothing stretches thin. */
  @media (min-width: 1024px) {
    .hs-card-readouts {
      grid-template-columns: minmax(0, 1fr);
      gap: 0.5rem;
    }
    .hs-power-name strong {
      font-size: 1.05rem;
    }
  }
  @media (min-width: 1600px) {
    .hs-power-list {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .hs-tier-band {
      grid-column: 1 / -1;
    }
    .hs-power-logo {
      width: 3rem;
      height: 3rem;
    }
  }
  /* Card interior fills its box: bigger logo/name up top, and the mid row
     becomes a bordered three-cell stat strip spanning the full width. */
  .hs-power-logo {
    width: 4.5rem;
    height: 4.5rem;
    padding: 0.4rem;
  }
  .hs-rank {
    width: 2.6rem;
    height: 2.6rem;
    font-size: 1.2rem;
  }
  .hs-power-name strong {
    font-size: 1.5rem;
  }
  .hs-meta-wide {
    font-size: 0.9rem;
  }
  .hs-card-mid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.35fr);
    gap: 0;
    overflow: hidden;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.45rem;
    background: rgb(10 12 17 / 0.5);
  }
  .hs-card-mid > span {
    min-width: 0;
    padding: 0.5rem 0.7rem;
  }
  .hs-card-mid > span + span {
    border-left: 1px solid var(--hs-line-soft);
  }
  .hs-card-mid-end {
    align-self: center;
    text-align: right;
  }
  .hs-col-record,
  .hs-col-form {
    grid-area: auto;
  }
  .hs-col-record strong {
    font-size: 1.5rem;
  }
  .hs-col-record span,
  .hs-col-form span {
    font-size: 0.72rem;
  }
  .hs-odds-seed-label {
    font-size: 0.8rem;
    font-weight: 600;
  }
  .hs-readout-label {
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }
  .hs-power-score {
    font-size: 2.1rem;
  }
  .hs-odds-value {
    font-size: 1.8rem;
  }
  @media (min-width: 1600px) {
    .hs-power-logo {
      width: 3.6rem;
      height: 3.6rem;
      padding: 0.35rem;
    }
    .hs-power-name strong {
      font-size: 1.25rem;
    }
  }
  /* No boxes-in-boxes: the stat strip drops its bordered well (hairline
     cell dividers only) and the logo sits bare at full size. */
  .hs-card-mid {
    border: 0;
    border-radius: 0;
    background: transparent;
    overflow: visible;
  }
  .hs-power-logo {
    padding: 0;
    border: 0;
    background: transparent;
    box-shadow: none;
  }
</style>
