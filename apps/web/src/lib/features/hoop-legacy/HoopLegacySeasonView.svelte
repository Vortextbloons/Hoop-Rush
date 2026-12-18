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
  <div class="flex min-w-0 items-center gap-2">
    {@render teamMark(fixture.away)}
    <span class="grid min-w-0">
      <strong class="truncate text-sm"
        >{fixture.away.abbreviation} at {fixture.home.abbreviation}</strong
      >
      <span class="hl-muted truncate text-xs">{fixture.away.label} at {fixture.home.label}</span>
    </span>
    {@render teamMark(fixture.home)}
  </div>
{/snippet}

{#snippet standingsTable(title: string, rows: readonly HoopLegacyStandingRowView[])}
  <section class="mt-4" aria-label={title}>
    <h4 class="hl-kick">{title}</h4>
    {#if rows.length === 0}
      <p class="hl-note">No standings are available yet.</p>
    {:else}
      <div class="hl-scroll mt-2">
        <HoopLegacyDataTable
          variant="season"
          caption={`${title} standings`}
          headers={['Team', 'W', 'L', 'Diff']}
        >
          {#each rows as row (row.team.id + row.seedLabel)}
            <tr data-user={row.isUserTeam ? 'true' : undefined} data-qualified={row.qualified}>
              <th scope="row">
                <span class="inline-flex items-center gap-1.5">
                  {@render teamMark(row.team, true)}
                  <span>{row.seedLabel} · {row.team.label}</span>
                  {#if row.isUserTeam}<small>Your team</small>{/if}
                  {#if row.qualified}<small>Playoffs</small>{/if}
                </span>
              </th>
              <td>{row.wins}</td>
              <td>{row.losses}</td>
              <td>{row.pointDifferentialLabel}</td>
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

<div data-hl-destination="season">
  <nav class="flex flex-wrap items-center gap-x-4 gap-y-2" aria-label="Season sections">
    <a
      class="font-bold text-[var(--hl-focus)] underline-offset-4 hover:underline"
      href="#hl-season-log">Game log</a
    >
    <a
      class="font-bold text-[var(--hl-focus)] underline-offset-4 hover:underline"
      href="#hl-season-standings">Standings</a
    >
    {#if record !== undefined}
      <span class="ml-auto font-mono font-bold" aria-label="Record so far">
        {record.wins}–{record.losses}
        {#if streakLabel !== null}<span class="ml-1 text-[var(--hl-gold)]">{streakLabel}</span>{/if}
      </span>
    {/if}
  </nav>

  <div class="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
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
              <button
                type="button"
                class="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--hl-line-strong)] bg-[var(--hl-panel-raised)] px-3 font-bold"
                onclick={() => void closeBox()}
              >
                <X size={14} aria-hidden="true" /> Close box
              </button>
            {/snippet}
          </HoopLegacyPanelHead>

          <div
            class="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-xl border border-[var(--hl-line)] bg-[var(--hl-navy)] px-3 py-3"
            aria-label="Final score"
          >
            <span class="flex items-center justify-center gap-2">
              {@render teamMark(view.box.awayTeam)}
              <strong>{view.box.awayTeam.abbreviation}</strong>
            </span>
            <span class="font-display text-3xl font-black">
              {view.box.score.away}<span aria-hidden="true">–</span>{view.box.score.home}
            </span>
            <span class="flex items-center justify-center gap-2">
              {@render teamMark(view.box.homeTeam)}
              <strong>{view.box.homeTeam.abbreviation}</strong>
            </span>
          </div>
          <p class="hl-note">{view.box.note}</p>

          {#if featured !== null}
            <div
              class="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--hl-line)] bg-[var(--hl-card-bg)] p-3"
              aria-label="Top scorer"
            >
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
              <ol class="m-0 min-w-[34rem] list-none p-0">
                {#each view.calendar as entry (entry.id)}
                  {@const result = resultFor(entry.id)}
                  <li
                    class="grid grid-cols-[9rem_minmax(0,1fr)_auto_auto] items-center gap-3 border-t border-[color-mix(in_srgb,var(--hl-line)_65%,transparent)] py-2"
                    data-status={entry.status}
                  >
                    <span class="text-sm">
                      {entry.label}
                      {#if entry.dayLabel !== null}<small class="hl-muted block"
                          >{entry.dayLabel}</small
                        >{/if}
                    </span>
                    {@render matchup(entry.fixture)}
                    {#if entry.status === 'played' && result !== undefined}
                      <span class="text-right">
                        <strong class="font-display text-lg">
                          {result.score.away}<span aria-hidden="true">–</span>{result.score.home}
                        </strong>
                        <small class="hl-muted block">{result.finalLabel}</small>
                      </span>
                    {:else if entry.status === 'played'}
                      <span><small class="hl-muted">{statusLabel(entry.status)}</small></span>
                    {:else}
                      <span></span>
                    {/if}
                    <span class="flex items-center gap-2">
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
                            class="inline-flex min-h-11 items-center rounded-lg border border-[var(--hl-line-strong)] bg-[var(--hl-panel-raised)] px-3 font-bold"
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
