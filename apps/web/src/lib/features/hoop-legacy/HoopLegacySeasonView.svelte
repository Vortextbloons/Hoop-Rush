<script lang="ts">
  import { Star, X } from '@lucide/svelte';
  import { tick } from 'svelte';
  import { initialsOf } from '#lib/branding.js';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HoopLegacyDataTable from './HoopLegacyDataTable.svelte';
  import HoopLegacyPanelHead from './HoopLegacyPanelHead.svelte';
  import HoopLegacyTeamMark from './HoopLegacyTeamMark.svelte';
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

  const nextEntry = $derived(view.calendar.find((entry) => entry.status === 'next') ?? null);
  const recentForm = $derived(
    view.calendar
      .filter((entry) => entry.status === 'played')
      .slice(-5)
      .map((entry) => ({ id: entry.id, won: resultFor(entry.id)?.won ?? null })),
  );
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
    <span class="hl-face-fb h-12 w-12" aria-hidden="true">{initialsOf(player.displayName)}</span>
  {/if}
{/snippet}

{#snippet teamMark(team: HoopLegacyTeamView, compact = false)}
  <HoopLegacyTeamMark {team} {manifest} variant="season" {compact} className="h-6 w-6" />
{/snippet}

{#snippet matchup(fixture: HoopLegacyFixtureView)}
  <div class="flex min-w-0 items-center gap-2.5">
    {@render teamMark(fixture.away)}
    <span class="grid min-w-0">
      <strong class="truncate font-display text-base uppercase italic"
        >{fixture.away.abbreviation} <span class="hl-muted not-italic text-xs">at</span>
        {fixture.home.abbreviation}</strong
      >
      <span class="hl-muted truncate text-xs">{fixture.away.label} at {fixture.home.label}</span>
    </span>
    {@render teamMark(fixture.home)}
  </div>
{/snippet}

{#snippet standingsTable(title: string, rows: readonly HoopLegacyStandingRowView[])}
  <section class="mt-3" aria-label={title}>
    <h4 class="hl-conf-band">
      {title}
      <span class="hl-muted font-mono text-[0.62rem] font-bold not-italic tracking-wider">
        {rows.length} teams
      </span>
    </h4>
    {#if rows.length === 0}
      <p class="hl-note">No standings are available yet.</p>
    {:else}
      <div class="hl-scroll mt-2">
        <HoopLegacyDataTable
          variant="season"
          class="hl-standings"
          caption={`${title} standings`}
          headers={['Team', 'W', 'L', 'Diff']}
        >
          {#each rows as row (row.team.id + row.seedLabel)}
            <tr data-user={row.isUserTeam ? 'true' : undefined} data-qualified={row.qualified}>
              <th scope="row">
                <span class="inline-flex items-center gap-1.5">
                  {@render teamMark(row.team, true)}
                  <span class="hl-muted font-mono text-[0.68rem]">{row.seedLabel}</span>
                  <span>{row.team.label}</span>
                  {#if row.isUserTeam}<small>Your team</small>{/if}
                  {#if row.qualified}<small>Playoffs</small>{/if}
                </span>
              </th>
              <td>{row.wins}</td>
              <td>{row.losses}</td>
              <td
                data-diff={row.pointDifferentialLabel.trim().startsWith('-')
                  ? 'negative'
                  : 'positive'}>{row.pointDifferentialLabel}</td
              >
            </tr>
          {/each}
        </HoopLegacyDataTable>
      </div>
    {/if}
  </section>
{/snippet}

{#snippet boxTable(
  label: string,
  team: HoopLegacyTeamView,
  boxPlayers: readonly HoopLegacySeasonBoxPlayerView[],
  points: number,
)}
  <section aria-label={`${label} box`}>
    <div class="flex items-center gap-2">
      {@render teamMark(team)}
      <strong>{team.label}</strong>
      <span class="ml-auto font-display text-xl font-black text-[var(--hl-gold)]">{points}</span>
    </div>
    <div class="hl-scroll mt-2">
      <HoopLegacyDataTable
        variant="season"
        caption={`${team.label} saved box`}
        headers={['Player', 'MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', 'FG', '3P', 'FT']}
      >
        {#each boxPlayers as player (player.playerId)}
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
            <td colspan="10" class="hl-note">No player box was saved for this game.</td>
          </tr>
        {/each}
      </HoopLegacyDataTable>
    </div>
  </section>
{/snippet}

<div class="hl-enter" data-hl-destination="season">
  <section class="hl-season-hero" aria-label="Team season overview">
    <div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div class="flex min-w-0 items-center gap-3">
        {#if record !== undefined}
          <HoopLegacyTeamMark
            team={record.team}
            {manifest}
            variant="playoff"
            className="h-14 w-14 shrink-0"
          />
          <div class="min-w-0">
            <p class="hl-kick">Franchise hub · {view.seasonLabel}</p>
            <h2 class="hl-season-team">{record.team.label}</h2>
            <p class="hl-muted text-sm">
              Seed {record.seedLabel} · Diff {record.pointDifferentialLabel}{#if record.qualified}
                · <span class="font-semibold text-[var(--hl-positive)]">Playoff position</span>{/if}
            </p>
          </div>
        {:else}
          <div>
            <p class="hl-kick">Franchise hub · {view.seasonLabel}</p>
            <h2 class="hl-season-team">League season</h2>
          </div>
        {/if}
      </div>
      {#if record !== undefined}
        <div class="flex flex-wrap items-center gap-3">
          {#if recentForm.length > 0}
            <div class="grid gap-1">
              <span class="hl-field-label">Last {recentForm.length}</span>
              <span class="hl-form-row" aria-label="Recent form">
                {#each recentForm as form (form.id)}
                  <span
                    class="hl-form-pip"
                    data-result={form.won === true
                      ? 'win'
                      : form.won === false
                        ? 'loss'
                        : undefined}
                    >{form.won === true ? 'W' : form.won === false ? 'L' : '–'}</span
                  >
                {/each}
              </span>
            </div>
          {/if}
          <div class="hl-record-big">
            <strong>{record.wins}–{record.losses}</strong>
            <span>Record</span>
          </div>
        </div>
      {/if}
    </div>
    {#if nextEntry !== undefined && nextEntry !== null}
      <div class="hl-next-up">
        <span class="hl-kick">Next up</span>
        {@render matchup(nextEntry.fixture)}
        <span class="hl-chip ml-auto">
          {nextEntry.label}{#if nextEntry.dayLabel !== null}
            · {nextEntry.dayLabel}{/if}
        </span>
      </div>
    {/if}
  </section>

  <nav class="hl-season-bar mt-4" aria-label="Season sections">
    <a class="hl-chip" href="#hl-season-log">Game log</a>
    <a class="hl-chip" href="#hl-season-standings">Standings</a>
    {#if record !== undefined}
      <span class="ml-auto inline-flex items-center gap-1.5" aria-label="Record so far">
        <span class="hl-record-pill"><strong>{record.wins}</strong>W</span>
        <span class="hl-record-pill"><strong>{record.losses}</strong>L</span>
        {#if streakLabel !== null}
          <span class="hl-chip text-[var(--hl-gold)]">{streakLabel}</span>
        {/if}
      </span>
    {/if}
  </nav>

  <div class="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
    <div class="grid min-w-0 gap-4">
      {#if view.box !== null}
        <Panel as="section" padding="md" aria-label="Saved box">
          <HoopLegacyPanelHead
            kicker={`Saved box · ${view.box.label}`}
            title={view.box.finalLabel}
            focusable
            bind:heading={boxHeading}
          >
            {#snippet trailing()}
              <button type="button" class="hl-log-box" onclick={() => void closeBox()}>
                <X size={14} aria-hidden="true" /> Close box
              </button>
            {/snippet}
          </HoopLegacyPanelHead>

          <div class="mt-4 grid grid-cols-2 items-center gap-2 hl-final" aria-label="Final score">
            <div class="hl-final-side">
              <span class="flex items-center justify-center gap-2">
                {@render teamMark(view.box.awayTeam)}
                <strong class="font-display text-lg italic">{view.box.awayTeam.abbreviation}</strong
                >
              </span>
              <strong class="hl-final-score">{view.box.score.away}</strong>
            </div>
            <div class="hl-final-side">
              <span class="flex items-center justify-center gap-2">
                {@render teamMark(view.box.homeTeam)}
                <strong class="font-display text-lg italic">{view.box.homeTeam.abbreviation}</strong
                >
              </span>
              <strong class="hl-final-score">{view.box.score.home}</strong>
            </div>
            <span class="hl-final-label col-span-2 text-center">Final</span>
          </div>
          <p class="hl-note">{view.box.note}</p>

          {#if featured !== null}
            <div class="hl-card mt-4 flex flex-wrap items-center gap-3" aria-label="Top scorer">
              {@render featuredFace(featured.player, featured.team)}
              <span class="grid min-w-0 gap-0.5">
                <span class="hl-kick inline-flex items-center gap-1"
                  ><Star size={12} aria-hidden="true" /> Top scorer</span
                >
                <strong>
                  {featured.player.displayName}
                  {#if featured.player.isControlled}<span class="hl-est ml-1">You</span>{/if}
                </strong>
                <span class="hl-muted flex items-center gap-1.5 text-sm">
                  {@render teamMark(featured.team)}
                  {featured.team.label}
                </span>
              </span>
              <span class="ml-auto grid justify-items-end gap-0.5 text-right">
                <strong class="font-display text-xl">
                  {featured.player.points} PTS · {featured.player.rebounds} REB · {featured.player
                    .assists} AST · {featured.player.steals} STL · {featured.player.blocks} BLK
                </strong>
                <span class="hl-muted font-mono text-xs">
                  FG {featured.player.fieldGoalsLabel} · 3P {featured.player.threesLabel} · FT {featured
                    .player.freeThrowsLabel}
                </span>
              </span>
            </div>
          {/if}

          <div class="mt-4 grid gap-5 xl:grid-cols-2">
            {@render boxTable('Away', view.box.awayTeam, view.box.awayPlayers, view.box.score.away)}
            {@render boxTable('Home', view.box.homeTeam, view.box.homePlayers, view.box.score.home)}
          </div>
        </Panel>
      {/if}

      <div id="hl-season-log" class="hl-anchor">
        <Panel as="section" padding="md" aria-label="Season game log">
          <HoopLegacyPanelHead
            kicker={`Calendar · ${view.seasonLabel}`}
            title="Game log"
            focusable
            bind:heading={logHeading}
            badgeTone={view.final ? 'neutral' : 'primary'}
            badgeLabel={view.final ? 'Final' : `${view.calendar.length} games`}
          />
          <p class="hl-note" style="margin-top:0.4rem">{view.calendarNote}</p>
          {#if view.loading}<p class="hl-note" role="status">Reading committed boxes…</p>{/if}
          {#if view.error !== null}
            <p class="mt-2 font-semibold text-[var(--hl-negative)]" role="status">
              {view.error.message}
            </p>
          {/if}
          {#if view.calendar.length === 0}
            <p class="hl-note">There is no personal calendar to show yet.</p>
          {:else}
            <div class="mt-2 overflow-x-auto">
              <ol class="hl-list m-0 min-w-[36rem] p-0">
                {#each view.calendar as entry (entry.id)}
                  {@const result = resultFor(entry.id)}
                  <li
                    class="hl-log-row"
                    data-status={entry.status}
                    data-result={result?.won === true
                      ? 'win'
                      : result?.won === false
                        ? 'loss'
                        : undefined}
                  >
                    <span class="grid gap-0.5">
                      <span class="font-display text-sm font-extrabold uppercase tracking-wide"
                        >{entry.label}</span
                      >
                      {#if entry.dayLabel !== null}<small class="hl-muted text-[0.68rem]"
                          >{entry.dayLabel}</small
                        >{/if}
                    </span>
                    {@render matchup(entry.fixture)}
                    {#if entry.status === 'played' && result !== undefined}
                      <span class="hl-log-score">
                        <strong
                          >{result.score.away}<span aria-hidden="true">–</span>{result.score
                            .home}</strong
                        >
                        <small>{result.finalLabel}</small>
                      </span>
                    {:else if entry.status === 'played'}
                      <span class="hl-muted text-right text-xs">{statusLabel(entry.status)}</span>
                    {:else}
                      <span></span>
                    {/if}
                    <span class="flex justify-end">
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
                      {:else}
                        <Badge tone={entry.status === 'next' ? 'accent' : 'neutral'}>
                          {statusLabel(entry.status)}
                        </Badge>
                      {/if}
                    </span>
                    <span class="flex justify-end">
                      {#if result?.canOpenBox}
                        <button
                          type="button"
                          class="hl-log-box"
                          aria-label={`Open the saved box for ${entry.label}`}
                          onclick={(event) => {
                            boxTrigger = event.currentTarget;
                            onOpenBox(entry.id);
                          }}
                        >
                          Box
                        </button>
                      {/if}
                    </span>
                  </li>
                {/each}
              </ol>
            </div>
          {/if}
          <p class="hl-note">{view.resultsNote}</p>
        </Panel>
      </div>
    </div>

    <aside class="grid min-w-0 gap-4">
      <div id="hl-season-standings" class="hl-anchor">
        <Panel as="section" padding="md" aria-label="League standings">
          <HoopLegacyPanelHead
            kicker="League table"
            title="Standings"
            badgeTone={view.final ? 'neutral' : 'accent'}
            badgeLabel={view.standingsLabel}
          />
          <p class="hl-note" style="margin-top:0.4rem">{view.standingsNote}</p>
          {@render standingsTable('Eastern Conference', view.standings.east)}
          {@render standingsTable('Western Conference', view.standings.west)}
        </Panel>
      </div>

      {#if view.statLine !== null}
        <Panel as="section" padding="md" aria-label="Current-season stat line">
          <HoopLegacyPanelHead
            kicker="This season"
            title="Your stat line"
            badgeTone="accent"
            badgeLabel={view.statLine.hasPlayoffs ? 'Regular + playoffs' : 'Regular season'}
          />
          <div class="mt-3 flex gap-5" aria-hidden="true">
            <span class="grid justify-items-center">
              <strong class="font-display text-3xl font-black text-[var(--hl-gold)]"
                >{view.statLine.pointsPerGame}</strong
              ><small class="hl-kick">PTS</small>
            </span>
            <span class="grid justify-items-center">
              <strong class="font-display text-3xl font-black text-[var(--hl-gold)]"
                >{view.statLine.reboundsPerGame}</strong
              ><small class="hl-kick">REB</small>
            </span>
            <span class="grid justify-items-center">
              <strong class="font-display text-3xl font-black text-[var(--hl-gold)]"
                >{view.statLine.assistsPerGame}</strong
              ><small class="hl-kick">AST</small>
            </span>
          </div>
          <div class="hl-scroll mt-3">
            <HoopLegacyDataTable
              variant="season"
              caption="Your committed current-season averages"
              headers={['Split', 'GP', 'MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK']}
            >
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
            </HoopLegacyDataTable>
          </div>
          <p class="hl-note">The same committed line shown on Home.</p>
        </Panel>
      {/if}
    </aside>
  </div>
</div>
