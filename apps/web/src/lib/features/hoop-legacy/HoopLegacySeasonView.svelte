<script lang="ts">
  import { Star, X } from '@lucide/svelte';
  import { tick } from 'svelte';
  import { initialsOf } from '#lib/branding.js';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { GamecastPlayer } from '#lib/gamecast/gamecast-types.js';
  import type {
    HoopLegacyFixtureView,
    HoopLegacyPortraitView,
    HoopLegacySeasonBoxPlayerView,
    HoopLegacySeasonDestinationView,
    HoopLegacySeasonResultView,
    HoopLegacyStandingRowView,
    HoopLegacyTeamView,
  } from './hoop-legacy-view.js';

  let {
    view,
    manifest,
    players = {},
    careerPortrait = null,
    onOpenBox,
    onCloseBox,
  }: {
    readonly view: HoopLegacySeasonDestinationView;
    readonly manifest: import('@hoop-rush/data-contracts').HoopRushManifest | null;
    readonly players?: Readonly<Record<string, GamecastPlayer>>;
    readonly careerPortrait?: HoopLegacyPortraitView | null;
    readonly onOpenBox: (fixtureId: string) => void;
    readonly onCloseBox: () => void;
  } = $props();

  let boxHeading = $state<HTMLHeadingElement>();
  let logHeading = $state<HTMLHeadingElement>();
  let boxTrigger: HTMLButtonElement | null = null;

  $effect(() => {
    if (view.box !== null) boxHeading?.focus();
  });

  async function closeBox(): Promise<void> {
    onCloseBox();
    await tick();
    if (boxTrigger?.isConnected) boxTrigger.focus();
    else logHeading?.focus();
    boxTrigger = null;
  }

  const resultByFixture = $derived(
    new Map(view.results.map((result) => [result.fixture.id, result])),
  );

  const record = $derived(
    view.standings.east.find((row) => row.isUserTeam) ??
      view.standings.west.find((row) => row.isUserTeam),
  );

  const streakLabel = $derived.by(() => {
    let label: string | null = null;
    let count = 0;
    for (let index = view.calendar.length - 1; index >= 0; index -= 1) {
      const entry = view.calendar[index];
      if (entry === undefined || entry.status !== 'played') continue;
      const won = resultByFixture.get(entry.id)?.won;
      if (won === null || won === undefined) break;
      const current = won ? 'W' : 'L';
      if (label === null) {
        label = current;
        count = 1;
      } else if (label === current) {
        count += 1;
      } else {
        break;
      }
    }
    return label === null ? null : `${label}${String(count)}`;
  });

  const featured = $derived.by(() => {
    const box = view.box;
    if (box === null) return null;
    const candidates = [
      ...box.awayPlayers.map((player) => ({ player, team: box.awayTeam })),
      ...box.homePlayers.map((player) => ({ player, team: box.homeTeam })),
    ];
    if (candidates.length === 0) return null;
    return candidates.reduce((best, candidate) => {
      const player = candidate.player;
      const current = best.player;
      if (player.points !== current.points)
        return player.points > current.points ? candidate : best;
      const playerExtra = player.rebounds + player.assists;
      const currentExtra = current.rebounds + current.assists;
      if (playerExtra !== currentExtra) return playerExtra > currentExtra ? candidate : best;
      return player.playerId < current.playerId ? candidate : best;
    });
  });

  function statusLabel(status: 'played' | 'next' | 'upcoming'): string {
    return status === 'played' ? 'Played' : status === 'next' ? 'Next' : 'Upcoming';
  }

  function resultFor(id: string): HoopLegacySeasonResultView | undefined {
    return resultByFixture.get(id);
  }
</script>

{#snippet featuredFace(player: HoopLegacySeasonBoxPlayerView, team: HoopLegacyTeamView)}
  {@const source = players[player.playerId]}
  {#if player.isControlled && careerPortrait?.id}
    <PortraitFace
      portraitId={careerPortrait.id}
      franchiseId={team.id}
      size="md"
      fallbackInitials={careerPortrait.initials}
    />
  {:else if manifest && source?.playerExternalId}
    <PlayerFace
      player={{ ...source, playerExternalId: source.playerExternalId }}
      {manifest}
      size="md"
      fallbackInitials={initialsOf(player.displayName)}
    />
  {:else}
    <span class="hl-featured-face" aria-hidden="true">{initialsOf(player.displayName)}</span>
  {/if}
{/snippet}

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
                  <span class="hl-standing-team">
                    {@render teamMark(row.team, 'hl-standing-logo')}
                    <span>{row.seedLabel} · {row.team.label}</span>
                    {#if row.isUserTeam}<small>Your team</small>{/if}
                    {#if row.qualified}<small class="hl-standing-tag">Playoffs</small>{/if}
                  </span>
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
            <th scope="col">STL</th>
            <th scope="col">BLK</th>
            <th scope="col">FG</th>
            <th scope="col">3P</th>
            <th scope="col">FT</th>
          </tr>
        </thead>
        <tbody>
          {#each players as player (player.playerId)}
            <tr data-user={player.isControlled ? 'true' : undefined}>
              <th scope="row">
                <span>{player.displayName}</span>
                {#if player.isControlled}<small>You</small>{:else if player.starter}<small
                    >Started</small
                  >{/if}
              </th>
              <td>{player.minutesLabel}</td>
              <td>{player.points}</td>
              <td>{player.rebounds}</td>
              <td>{player.assists}</td>
              <td>{player.steals}</td>
              <td>{player.blocks}</td>
              <td>{player.fieldGoalsLabel}</td>
              <td>{player.threesLabel}</td>
              <td>{player.freeThrowsLabel}</td>
            </tr>
          {:else}
            <tr>
              <td colspan="10" class="hl-empty-line">No player box was saved for this game.</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
{/snippet}

<div class="hl-season" data-hl-destination="season">
  <nav class="hl-season-jump" aria-label="Season sections">
    <a href="#hl-season-log">Game log</a>
    <a href="#hl-season-standings">Standings</a>
    {#if record !== undefined}
      <span class="hl-season-record" aria-label="Record so far">
        {record.wins}–{record.losses}
        {#if streakLabel !== null}<span class="hl-streak">{streakLabel}</span>{/if}
      </span>
    {/if}
  </nav>

  <div class="hl-season-grid">
    <div class="hl-season-main">
      {#if view.box !== null}
        <Panel as="section" padding="md" class="hl-box-panel" aria-label="Saved box">
          <div class="hl-panel-head">
            <div>
              <p class="hl-kicker">Saved box · {view.box.label}</p>
              <h3 tabindex="-1" bind:this={boxHeading}>{view.box.finalLabel}</h3>
            </div>
            <button type="button" class="hl-box-close" onclick={() => void closeBox()}>
              <X size={14} aria-hidden="true" /> Close box
            </button>
          </div>

          <div class="hl-scorebug" aria-label="Final score">
            <span class="hl-scorebug-side">
              {@render teamMark(view.box.awayTeam, 'hl-fixture-logo')}
              <strong>{view.box.awayTeam.abbreviation}</strong>
            </span>
            <span class="hl-scorebug-score">
              {view.box.score.away}<span aria-hidden="true">–</span>{view.box.score.home}
            </span>
            <span class="hl-scorebug-side">
              {@render teamMark(view.box.homeTeam, 'hl-fixture-logo')}
              <strong>{view.box.homeTeam.abbreviation}</strong>
            </span>
          </div>
          <p class="hl-panel-note">{view.box.note}</p>

          {#if featured !== null}
            <div class="hl-featured" aria-label="Top scorer">
              {@render featuredFace(featured.player, featured.team)}
              <span class="hl-featured-copy">
                <span class="hl-featured-label"
                  ><Star size={12} aria-hidden="true" /> Top scorer</span
                >
                <strong>
                  {featured.player.displayName}
                  {#if featured.player.isControlled}<span class="hl-you-tag">You</span>{/if}
                </strong>
                <span class="hl-featured-team">
                  {@render teamMark(featured.team, 'hl-featured-mark')}
                  {featured.team.label}
                </span>
              </span>
              <span class="hl-featured-line">
                <strong>{featured.player.points}</strong> PTS · {featured.player.rebounds} REB · {featured
                  .player.assists} AST · {featured.player.steals} STL · {featured.player.blocks} BLK
                <span>
                  FG {featured.player.fieldGoalsLabel} · 3P {featured.player.threesLabel} · FT {featured
                    .player.freeThrowsLabel}
                </span>
              </span>
            </div>
          {/if}

          <div class="hl-box-grid">
            {@render boxTable('Away', view.box.awayTeam, view.box.awayPlayers, view.box.score.away)}
            {@render boxTable('Home', view.box.homeTeam, view.box.homePlayers, view.box.score.home)}
          </div>
        </Panel>
      {/if}

      <div id="hl-season-log" class="hl-anchor">
        <Panel as="section" padding="md" aria-label="Season game log">
          <div class="hl-panel-head">
            <div>
              <p class="hl-kicker">Calendar · {view.seasonLabel}</p>
              <h3 tabindex="-1" bind:this={logHeading}>Game log</h3>
            </div>
            <Badge tone={view.final ? 'neutral' : 'primary'}>
              {view.final ? 'Final' : `${view.calendar.length} games`}
            </Badge>
          </div>
          <p class="hl-panel-note">{view.calendarNote}</p>
          {#if view.loading}<p class="hl-panel-note" role="status">Reading committed boxes…</p>{/if}
          {#if view.error !== null}
            <p class="hl-inline-error" role="status">{view.error.message}</p>
          {/if}
          {#if view.calendar.length === 0}
            <p class="hl-empty-line">There is no personal calendar to show yet.</p>
          {:else}
            <div class="hl-calendar-scroll">
              <ol class="hl-calendar">
                {#each view.calendar as entry (entry.id)}
                  {@const result = resultFor(entry.id)}
                  <li data-status={entry.status}>
                    <span class="hl-calendar-game">
                      {entry.label}
                      {#if entry.dayLabel !== null}<small>{entry.dayLabel}</small>{/if}
                    </span>
                    {@render matchup(entry.fixture)}
                    {#if entry.status === 'played' && result !== undefined}
                      <span class="hl-log-score">
                        <strong>
                          {result.score.away}<span aria-hidden="true">–</span>{result.score.home}
                        </strong>
                        <small>{result.finalLabel}</small>
                      </span>
                    {:else if entry.status === 'played'}
                      <span class="hl-log-score"><small>{statusLabel(entry.status)}</small></span>
                    {/if}
                    <span class="hl-row-actions">
                      {#if entry.status === 'played'}
                        {#if result !== undefined}
                          <Badge
                            tone={result.won === true
                              ? 'positive'
                              : result.won === false
                                ? 'negative'
                                : 'neutral'}
                          >
                            {result.won === null ? 'Saved' : result.won ? 'Win' : 'Loss'}
                          </Badge>
                        {/if}
                        {#if result?.canOpenBox}
                          <button
                            type="button"
                            class="hl-box-link"
                            aria-label={`Open the saved box for ${entry.label}`}
                            onclick={(event) => {
                              boxTrigger = event.currentTarget;
                              onOpenBox(entry.id);
                            }}
                          >
                            Box
                          </button>
                        {/if}
                      {:else}
                        <Badge tone={entry.status === 'next' ? 'accent' : 'neutral'}>
                          {statusLabel(entry.status)}
                        </Badge>
                      {/if}
                    </span>
                  </li>
                {/each}
              </ol>
            </div>
          {/if}
          <p class="hl-panel-note">{view.resultsNote}</p>
        </Panel>
      </div>
    </div>

    <aside class="hl-season-rail">
      <div id="hl-season-standings" class="hl-anchor">
        <Panel as="section" padding="md" aria-label="League standings">
          <div class="hl-panel-head">
            <div>
              <p class="hl-kicker">League table</p>
              <h3>Standings</h3>
            </div>
            <Badge tone={view.final ? 'neutral' : 'accent'}>{view.standingsLabel}</Badge>
          </div>
          <p class="hl-panel-note">{view.standingsNote}</p>
          {@render standingsTable('Eastern Conference', view.standings.east)}
          {@render standingsTable('Western Conference', view.standings.west)}
        </Panel>
      </div>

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
          <div class="hl-statline-lead" aria-hidden="true">
            <span><strong>{view.statLine.pointsPerGame}</strong><small>PTS</small></span>
            <span><strong>{view.statLine.reboundsPerGame}</strong><small>REB</small></span>
            <span><strong>{view.statLine.assistsPerGame}</strong><small>AST</small></span>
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
                  <th scope="col">STL</th>
                  <th scope="col">BLK</th>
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
                  <td>{view.statLine.stealsPerGame}</td>
                  <td>{view.statLine.blocksPerGame}</td>
                </tr>
                {#if view.statLine.hasPlayoffs}
                  <tr>
                    <th scope="row">Playoffs</th>
                    <td>{view.statLine.playoffGamesPlayed}</td>
                    <td>{view.statLine.playoffMinutesPerGame}</td>
                    <td>{view.statLine.playoffPointsPerGame}</td>
                    <td>{view.statLine.playoffReboundsPerGame}</td>
                    <td>{view.statLine.playoffAssistsPerGame}</td>
                    <td>{view.statLine.playoffStealsPerGame}</td>
                    <td>{view.statLine.playoffBlocksPerGame}</td>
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

  .hl-season-jump {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    margin-bottom: 0.7rem;
  }

  .hl-season-jump a {
    display: inline-flex;
    align-items: center;
    min-height: 2.5rem;
    padding: 0.35rem 0.7rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 999px;
    color: var(--hl-focus);
    font-size: 0.72rem;
    font-weight: 700;
    text-decoration: none;
  }

  .hl-season-jump a:hover,
  .hl-season-jump a:focus-visible {
    border-color: var(--hl-gold);
    color: var(--hl-gold);
    outline: 2px solid var(--hl-focus);
    outline-offset: 1px;
  }

  .hl-season-record {
    margin-left: auto;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.03em;
  }

  .hl-streak {
    margin-left: 0.4rem;
    padding: 0.08rem 0.4rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    border-radius: 999px;
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    vertical-align: middle;
  }

  .hl-anchor {
    scroll-margin-block-start: 5rem;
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
    max-width: 100%;
    overflow-x: auto;
    scrollbar-color: var(--hl-line-strong) transparent;
  }

  .hl-table-group .hl-scroll,
  .hl-box-team .hl-scroll {
    margin-top: 0.7rem;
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

  .hl-standing-team {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .hl-standing-tag {
    padding: 0.05rem 0.35rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 45%, var(--hl-line));
    border-radius: 999px;
  }

  tr[data-user='true'] td,
  tr[data-user='true'] th {
    color: var(--hl-gold);
  }

  .hl-table-group + .hl-table-group {
    margin-top: 1rem;
  }

  .hl-table-group h4 {
    margin: 0.7rem 0 0;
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

  .hl-calendar {
    display: grid;
    gap: 0.45rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hl-calendar li {
    display: grid;
    grid-template-columns: 4.5rem minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.55rem;
    background: color-mix(in srgb, var(--hl-navy) 35%, transparent);
  }

  .hl-calendar li[data-status='next'] {
    border-color: color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    box-shadow: inset 3px 0 0 var(--hl-gold);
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

  :global(.hl-standing-logo),
  :global(.hl-featured-mark) {
    width: 1.15rem;
    height: 1.15rem;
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

  .hl-standing-team .hl-team-fallback {
    width: 1.15rem;
    height: 1.15rem;
  }

  .hl-log-score {
    display: grid;
    justify-items: end;
    gap: 0.05rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
  }

  .hl-log-score strong {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 900;
    line-height: 1;
    white-space: nowrap;
  }

  .hl-row-actions {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .hl-box-link {
    display: inline-flex;
    align-items: center;
    min-height: 2rem;
    padding: 0.25rem 0.6rem;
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
    display: inline-flex;
    align-items: center;
    min-height: 2.25rem;
    gap: 0.3rem;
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

  :global(.hl-box-panel) {
    animation: hl-box-in 180ms ease-out;
  }

  @keyframes hl-box-in {
    from {
      opacity: 0;
      transform: translateY(6px);
    }

    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .hl-scorebug {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 1rem;
    margin-top: 0.8rem;
    padding: 0.6rem 0.5rem;
    border-top: 1px solid var(--hl-line);
    border-bottom: 1px solid var(--hl-line);
  }

  .hl-scorebug-side {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.04em;
  }

  .hl-scorebug-score {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: clamp(1.8rem, 4vw, 2.6rem);
    font-weight: 900;
    line-height: 1;
    white-space: nowrap;
  }

  .hl-scorebug-score span {
    margin: 0 0.3rem;
    color: var(--hl-gold);
  }

  .hl-featured {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.65rem;
    margin-top: 0.75rem;
    padding: 0.65rem 0.7rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 50%, var(--hl-line));
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--hl-gold) 8%, transparent);
  }

  .hl-featured-face {
    display: grid;
    width: 2.6rem;
    height: 2.6rem;
    flex: 0 0 auto;
    place-items: center;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.5rem;
    background: var(--hl-panel-raised);
    color: var(--hl-focus);
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 800;
  }

  .hl-featured-copy {
    display: grid;
    min-width: 0;
    gap: 0.1rem;
  }

  .hl-featured-label {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-featured-copy strong {
    color: var(--hl-paper);
    font-size: 0.9rem;
    overflow-wrap: anywhere;
  }

  .hl-you-tag {
    margin-left: 0.35rem;
    padding: 0.05rem 0.35rem;
    border-radius: 999px;
    background: var(--hl-blue);
    color: #fff;
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    vertical-align: middle;
  }

  .hl-featured-team {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    color: var(--hl-muted);
    font-size: 0.68rem;
  }

  .hl-featured-line {
    margin-left: auto;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.66rem;
    text-align: right;
  }

  .hl-featured-line strong {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.3rem;
  }

  .hl-featured-line span {
    display: block;
    margin-top: 0.15rem;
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

  .hl-statline-lead {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.5rem;
    margin-top: 0.7rem;
    text-align: center;
  }

  .hl-statline-lead span {
    padding: 0.45rem 0.2rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--hl-navy) 35%, transparent);
  }

  .hl-statline-lead strong {
    display: block;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.4rem;
    font-weight: 900;
    line-height: 1;
  }

  .hl-statline-lead small {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 700;
    letter-spacing: 0.08em;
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

    .hl-featured-line {
      margin-left: 0;
      text-align: left;
    }
  }

  @media (max-width: 560px) {
    .hl-box-link,
    .hl-box-close,
    .hl-season-jump a {
      min-height: 2.75rem;
    }

    .hl-calendar li {
      grid-template-columns: minmax(0, 1fr) auto;
    }

    .hl-calendar-game {
      grid-column: 1 / -1;
    }

    .hl-log-score {
      grid-column: 1 / -1;
      justify-items: start;
      text-align: left;
    }

    .hl-season-record {
      margin-left: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.hl-box-panel) {
      animation: none;
    }

    .hl-box-link,
    .hl-box-close,
    .hl-season-jump a {
      transition: none;
    }
  }
</style>
