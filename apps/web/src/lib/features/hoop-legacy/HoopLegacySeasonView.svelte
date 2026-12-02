<script lang="ts">
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type {
    HoopLegacyFixtureView,
    HoopLegacySeasonBoxPlayerView,
    HoopLegacySeasonDestinationView,
    HoopLegacySeasonResultView,
    HoopLegacyStandingRowView,
    HoopLegacyTeamView,
  } from './hoop-legacy-view.js';

  let {
    view,
    manifest,
    onOpenBox,
    onCloseBox,
  }: {
    readonly view: HoopLegacySeasonDestinationView;
    readonly manifest: import('@hoop-rush/data-contracts').HoopRushManifest | null;
    readonly onOpenBox: (fixtureId: string) => void;
    readonly onCloseBox: () => void;
  } = $props();

  function statusLabel(status: 'played' | 'next' | 'upcoming'): string {
    return status === 'played' ? 'Played' : status === 'next' ? 'Next' : 'Upcoming';
  }

  function resultBadge(result: HoopLegacySeasonResultView): 'positive' | 'negative' | 'neutral' {
    return result.won === true ? 'positive' : result.won === false ? 'negative' : 'neutral';
  }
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
    <span class="hl-team-fallback" aria-hidden="true">{team.abbreviation}</span>
  {/if}
{/snippet}

{#snippet matchup(fixture: HoopLegacyFixtureView)}
  <div class="hl-fixture">
    {@render teamMark(fixture.away, 'hl-fixture-logo')}
    <span class="hl-fixture-text">
      <strong>{fixture.away.abbreviation} at {fixture.home.abbreviation}</strong>
      <span>{fixture.away.label} at {fixture.home.label}</span>
    </span>
    {@render teamMark(fixture.home, 'hl-fixture-logo')}
  </div>
{/snippet}

{#snippet standingsTable(title: string, rows: readonly HoopLegacyStandingRowView[])}
  <section class="hl-table-group" aria-label={title}>
    <h4>{title}</h4>
    {#if rows.length === 0}
      <p class="hl-empty-line">No standings are available yet.</p>
    {:else}
      <div class="hl-scroll">
        <table>
          <caption class="sr-only">{title} standings</caption>
          <thead>
            <tr>
              <th scope="col">Team</th>
              <th scope="col">W</th>
              <th scope="col">L</th>
              <th scope="col">Diff</th>
            </tr>
          </thead>
          <tbody>
            {#each rows as row (row.team.id + row.seedLabel)}
              <tr data-user={row.isUserTeam ? 'true' : undefined} data-qualified={row.qualified}>
                <th scope="row">
                  <span>{row.seedLabel} · {row.team.label}</span>
                  {#if row.isUserTeam}<small>Your team</small>{/if}
                </th>
                <td>{row.wins}</td>
                <td>{row.losses}</td>
                <td>{row.pointDifferentialLabel}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>
{/snippet}

{#snippet boxTable(
  label: string,
  team: HoopLegacyTeamView,
  players: readonly HoopLegacySeasonBoxPlayerView[],
  points: number,
)}
  <section class="hl-box-team" aria-label={`${label} box`}>
    <div class="hl-box-head">
      {@render teamMark(team, 'hl-fixture-logo')}
      <strong>{team.label}</strong>
      <span class="hl-box-points">{points}</span>
    </div>
    <div class="hl-scroll">
      <table>
        <caption class="sr-only">{team.label} saved box</caption>
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col">MIN</th>
            <th scope="col">PTS</th>
            <th scope="col">REB</th>
            <th scope="col">AST</th>
            <th scope="col">FG</th>
          </tr>
        </thead>
        <tbody>
          {#each players as player (player.playerId)}
            <tr data-user={player.isControlled ? 'true' : undefined}>
              <th scope="row">
                <span>{player.displayName}</span>
                {#if player.starter}<small>Started</small>{/if}
              </th>
              <td>{player.minutesLabel}</td>
              <td>{player.points}</td>
              <td>{player.rebounds}</td>
              <td>{player.assists}</td>
              <td>{player.fieldGoalsLabel}</td>
            </tr>
          {:else}
            <tr>
              <td colspan="6" class="hl-empty-line">No player box was saved for this game.</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
{/snippet}

<div class="hl-season" data-hl-destination="season">
  <div class="hl-season-grid">
    <div class="hl-season-main">
      {#if view.box !== null}
        <Panel as="section" padding="md" aria-label="Saved box">
          <div class="hl-panel-head">
            <div>
              <p class="hl-kicker">Saved box · {view.box.label}</p>
              <h3>{view.box.finalLabel}</h3>
            </div>
            <button type="button" class="hl-box-close" onclick={() => onCloseBox()}>
              Close box
            </button>
          </div>
          <p class="hl-panel-note">{view.box.note}</p>
          <div class="hl-box-grid">
            {@render boxTable('Away', view.box.awayTeam, view.box.awayPlayers, view.box.score.away)}
            {@render boxTable('Home', view.box.homeTeam, view.box.homePlayers, view.box.score.home)}
          </div>
        </Panel>
      {/if}

      <Panel as="section" padding="md" aria-label="Season calendar">
        <div class="hl-panel-head">
          <div>
            <p class="hl-kicker">Calendar · {view.seasonLabel}</p>
            <h3>Your games</h3>
          </div>
          <Badge tone={view.final ? 'neutral' : 'primary'}>
            {view.final ? 'Final' : `${view.calendar.length} games`}
          </Badge>
        </div>
        <p class="hl-panel-note">{view.calendarNote}</p>
        {#if view.loading}<p class="hl-panel-note">Reading committed boxes…</p>{/if}
        {#if view.error !== null}
          <p class="hl-inline-error" role="status">{view.error.message}</p>
        {/if}
        {#if view.calendar.length === 0}
          <p class="hl-empty-line">There is no personal calendar to show yet.</p>
        {:else}
          <div class="hl-calendar-scroll">
            <ol class="hl-calendar">
              {#each view.calendar as entry (entry.id)}
                <li data-status={entry.status}>
                  <span class="hl-calendar-game">
                    {entry.label}
                    {#if entry.dayLabel !== null}<small>{entry.dayLabel}</small>{/if}
                  </span>
                  {@render matchup(entry.fixture)}
                  <div class="hl-row-actions">
                    <Badge
                      tone={entry.status === 'next'
                        ? 'accent'
                        : entry.status === 'played'
                          ? 'primary'
                          : 'neutral'}
                    >
                      {statusLabel(entry.status)}
                    </Badge>
                    {#if entry.status === 'played'}
                      <button
                        type="button"
                        class="hl-box-link"
                        aria-label={`Open the saved box for ${entry.label}`}
                        onclick={() => onOpenBox(entry.id)}
                      >
                        Box
                      </button>
                    {/if}
                  </div>
                </li>
              {/each}
            </ol>
          </div>
        {/if}
      </Panel>

      <Panel as="section" padding="md" aria-label="Completed game results">
        <div class="hl-panel-head">
          <div>
            <p class="hl-kicker">Committed results</p>
            <h3>Results</h3>
          </div>
          <Badge tone="neutral">{view.results.length} shown</Badge>
        </div>
        <p class="hl-panel-note">{view.resultsNote}</p>
        {#if view.results.length === 0}
          <p class="hl-empty-line">No completed games are saved for this athlete yet.</p>
        {:else}
          <ul class="hl-results">
            {#each view.results as result (result.id)}
              <li>
                <div class="hl-result-head">
                  <span class="hl-calendar-game">{result.label} · {result.finalLabel}</span>
                  <Badge tone={resultBadge(result)}>
                    {result.won === null ? 'Saved' : result.won ? 'Win' : 'Loss'}
                  </Badge>
                </div>
                {@render matchup(result.fixture)}
                <p class="hl-result-score">
                  {result.fixture.away.abbreviation} <strong>{result.score.away}</strong>
                  <span aria-hidden="true">–</span>
                  <strong>{result.score.home}</strong>
                  {result.fixture.home.abbreviation}
                </p>
                <p class="hl-result-note">
                  {result.outcomeLabel}
                  <button
                    type="button"
                    class="hl-box-link"
                    aria-label={`Open the saved box for ${result.label}`}
                    onclick={() => onOpenBox(result.fixture.id)}
                  >
                    Box
                  </button>
                </p>
              </li>
            {/each}
          </ul>
        {/if}
      </Panel>
    </div>

    <aside class="hl-season-rail">
      <Panel as="section" padding="md" aria-label="League standings">
        <div class="hl-panel-head">
          <div>
            <p class="hl-kicker">League table</p>
            <h3>Standings</h3>
          </div>
          <Badge tone={view.final ? 'neutral' : 'accent'}>{view.standingsLabel}</Badge>
        </div>
        <p class="hl-panel-note">{view.standingsNote}</p>
        {#if view.standings.east.length > 0 || view.standings.west.length > 0}
          {@render standingsTable('Eastern Conference', view.standings.east)}
          {@render standingsTable('Western Conference', view.standings.west)}
        {/if}
      </Panel>

      {#if view.statLine !== null}
        <Panel as="section" padding="md" aria-label="Current-season stat line">
          <div class="hl-panel-head">
            <div>
              <p class="hl-kicker">This season</p>
              <h3>Your stat line</h3>
            </div>
            <Badge tone="accent"
              >{view.statLine.hasPlayoffs ? 'Regular + playoffs' : 'Regular season'}</Badge
            >
          </div>
          <div class="hl-scroll">
            <table>
              <caption class="sr-only">Your committed current-season averages</caption>
              <thead>
                <tr>
                  <th scope="col">Split</th>
                  <th scope="col">GP</th>
                  <th scope="col">MIN</th>
                  <th scope="col">PTS</th>
                  <th scope="col">REB</th>
                  <th scope="col">AST</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Regular</th>
                  <td>{view.statLine.gamesPlayed}</td>
                  <td>{view.statLine.minutesPerGame}</td>
                  <td>{view.statLine.pointsPerGame}</td>
                  <td>{view.statLine.reboundsPerGame}</td>
                  <td>{view.statLine.assistsPerGame}</td>
                </tr>
                {#if view.statLine.hasPlayoffs}
                  <tr>
                    <th scope="row">Playoffs</th>
                    <td>{view.statLine.playoffGamesPlayed}</td>
                    <td>{view.statLine.playoffMinutesPerGame}</td>
                    <td>{view.statLine.playoffPointsPerGame}</td>
                    <td>{view.statLine.playoffReboundsPerGame}</td>
                    <td>{view.statLine.playoffAssistsPerGame}</td>
                  </tr>
                {/if}
              </tbody>
            </table>
          </div>
          <p class="hl-panel-note">The same committed line shown on Home.</p>
        </Panel>
      {/if}
    </aside>
  </div>
</div>

<style>
  .hl-season {
    margin-top: 1rem;
  }

  .hl-season-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.45fr) minmax(17rem, 0.8fr);
    align-items: start;
    gap: 1rem;
  }

  .hl-season-main,
  .hl-season-rail {
    display: grid;
    gap: 1rem;
    min-width: 0;
  }

  .hl-panel-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hl-panel-head h3 {
    margin: 0.2rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .hl-kicker {
    color: var(--hl-focus);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .hl-panel-note {
    margin: 0.5rem 0 0;
    color: var(--hl-muted);
    font-size: 0.7rem;
    line-height: 1.45;
  }

  .hl-inline-error {
    margin: 0.6rem 0 0;
    padding: 0.5rem 0.6rem;
    border: 1px solid color-mix(in srgb, var(--hl-negative) 55%, transparent);
    border-radius: 0.5rem;
    color: var(--hl-negative);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .hl-empty-line {
    margin: 0.75rem 0 0;
    padding: 0.6rem 0.7rem;
    border: 1px dashed var(--hl-line-strong);
    border-radius: 0.5rem;
    color: var(--hl-muted);
    font-size: 0.74rem;
    line-height: 1.45;
  }

  .hl-scroll {
    margin-top: 0.7rem;
    overflow-x: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    white-space: nowrap;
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

  tbody th {
    color: var(--hl-muted);
    font-family: var(--font-sans);
    font-size: 0.7rem;
    font-weight: 600;
    text-align: left;
  }

  tbody td {
    color: var(--hl-paper);
    font-weight: 700;
  }

  tbody tr + tr {
    border-top: 1px solid color-mix(in srgb, var(--hl-line) 65%, transparent);
  }

  tbody th small {
    display: block;
    color: var(--hl-gold);
    font-size: 0.58rem;
  }

  tbody tr[data-qualified='true'] th span::after {
    content: ' · playoffs';
    color: var(--hl-gold);
    font-size: 0.54rem;
  }

  tr[data-user='true'] td,
  tr[data-user='true'] th {
    color: var(--hl-gold);
  }

  .hl-table-group + .hl-table-group {
    margin-top: 1rem;
  }

  .hl-table-group h4 {
    margin: 0;
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 0.9rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hl-calendar-scroll {
    max-height: 34rem;
    margin-top: 0.8rem;
    overflow-y: auto;
    scrollbar-color: var(--hl-line-strong) transparent;
  }

  .hl-calendar,
  .hl-results {
    display: grid;
    gap: 0.45rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hl-calendar li,
  .hl-results li {
    display: grid;
    grid-template-columns: 4.5rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.55rem;
    background: color-mix(in srgb, var(--hl-navy) 35%, transparent);
  }

  .hl-calendar li[data-status='next'],
  .hl-results li:first-child {
    border-color: color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
  }

  .hl-calendar-game {
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hl-calendar-game small {
    display: block;
    margin-top: 0.1rem;
    color: var(--hl-muted);
    font-size: 0.54rem;
    font-weight: 600;
    letter-spacing: 0;
    text-transform: none;
  }

  .hl-fixture {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  :global(.hl-fixture-logo) {
    width: 1.6rem;
    height: 1.6rem;
    flex: 0 0 auto;
  }

  .hl-fixture-text {
    display: grid;
    min-width: 0;
    gap: 0.05rem;
  }

  .hl-fixture-text strong {
    font-size: 0.78rem;
  }

  .hl-fixture-text span {
    color: var(--hl-muted);
    font-size: 0.62rem;
    overflow-wrap: anywhere;
  }

  .hl-team-fallback {
    display: inline-grid;
    width: 1.6rem;
    height: 1.6rem;
    flex: 0 0 auto;
    place-items: center;
    border: 1px dashed color-mix(in srgb, var(--hl-muted) 60%, transparent);
    border-radius: 0.3rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 700;
  }

  .hl-row-actions {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .hl-box-link {
    padding: 0.2rem 0.45rem;
    border: 1px solid color-mix(in srgb, var(--hl-focus) 55%, transparent);
    border-radius: 0.35rem;
    color: var(--hl-focus);
    background: transparent;
    font-family: var(--font-sans);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    cursor: pointer;
  }

  .hl-box-link:hover,
  .hl-box-link:focus-visible {
    border-color: var(--hl-gold);
    color: var(--hl-gold);
    outline: 2px solid var(--hl-focus);
    outline-offset: 1px;
  }

  .hl-box-close {
    padding: 0.35rem 0.6rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.45rem;
    color: var(--hl-paper);
    background: var(--hl-surface-3);
    font-family: var(--font-sans);
    font-size: 0.7rem;
    font-weight: 700;
    cursor: pointer;
  }

  .hl-box-close:focus-visible {
    outline: 2px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-box-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
    margin-top: 0.75rem;
  }

  .hl-box-team {
    min-width: 0;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.55rem;
    background: color-mix(in srgb, var(--hl-navy) 35%, transparent);
  }

  .hl-box-head {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .hl-box-head strong {
    min-width: 0;
    color: var(--hl-paper);
    font-size: 0.76rem;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }

  .hl-box-points {
    margin-left: auto;
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.2rem;
    font-weight: 900;
  }

  .hl-results li {
    grid-template-columns: 1fr;
    gap: 0.25rem;
  }

  .hl-result-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .hl-result-score {
    display: flex;
    align-items: baseline;
    gap: 0.35rem;
    margin: 0.25rem 0 0;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.66rem;
  }

  .hl-result-score strong {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.4rem;
    font-weight: 900;
    line-height: 0.9;
  }

  .hl-result-note {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin: 0.15rem 0 0;
    color: var(--hl-gold);
    font-size: 0.68rem;
    line-height: 1.4;
  }

  @media (max-width: 1000px) {
    .hl-season-grid {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 720px) {
    .hl-box-grid {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 560px) {
    .hl-calendar li {
      grid-template-columns: minmax(0, 1fr) auto;
    }

    .hl-calendar-game {
      grid-column: 1 / -1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hl-box-link,
    .hl-box-close {
      transition: none;
    }
  }
</style>
