<script lang="ts">
  import type {
    RewriteEmphasis,
    RewriteRunState,
    RewriteScenario,
  } from '@hoop-rush/data-contracts';
  import {
    Activity,
    ArrowRight,
    CalendarDays,
    ChevronRight,
    FastForward,
    Flame,
    Gauge,
    History,
    Play,
    ShieldAlert,
    Sparkles,
    Trophy,
  } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import RewriteBracket from './RewriteBracket.svelte';
  import RewritePlayerFace from './RewritePlayerFace.svelte';
  import RewriteTeamLogo from './RewriteTeamLogo.svelte';
  import type { RewriteProgress } from './rewrite-worker-protocol.js';
  import {
    REWRITE_EMPHASIS_OPTIONS,
    emphasisLabel,
    findPlayer,
    formatOne,
    formatSigned,
    lastTenRecord,
    recentUserGames,
    rewriteAwards,
    rewriteHistoryTracker,
    rewriteNextUserFixture,
    rewriteStandings,
    rewriteStoryMoments,
    rewriteTeamStats,
    systemName,
    teamOf,
    topPerformers,
    trainingLabel,
    userGameResult,
    userTeamOf,
  } from './rewrite-presentation.js';

  let {
    scenario,
    run,
    simulating,
    progress,
    onSimNext,
    onSimTen,
    onSimPlayoff,
    onSetEmphasis,
    onGoCoaching,
    onGoLeague,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
    simulating: boolean;
    progress: RewriteProgress | null;
    onSimNext: () => void;
    onSimTen: () => void;
    onSimPlayoff: () => void;
    onSetEmphasis: (emphasis: RewriteEmphasis | null) => void;
    onGoCoaching: () => void;
    onGoLeague: () => void;
  } = $props();

  const userTeam = $derived(userTeamOf(scenario));
  const fixture = $derived(rewriteNextUserFixture(run, scenario));
  const tracker = $derived(rewriteHistoryTracker(run, scenario));
  const standings = $derived(rewriteStandings(run, scenario));
  const userStandingsRow = $derived(
    [...standings.east, ...standings.west].find((row) => row.teamId === scenario.teamId) ?? null,
  );
  const userConferenceRows = $derived(
    scenario.conference === 'east' ? standings.east : standings.west,
  );
  const standingsSnapshot = $derived.by(() => {
    const top = userConferenceRows.slice(0, 8);
    if (userStandingsRow !== null && !top.some((row) => row.teamId === scenario.teamId)) {
      return [...top, userStandingsRow];
    }
    return top;
  });
  const awards = $derived(rewriteAwards(run, scenario).awards);
  const featuredAwards = $derived(
    awards.filter((award) =>
      ['mvp', 'dpoy', 'rookie-of-the-year', 'scoring-champ'].includes(award.id),
    ),
  );
  const recent = $derived(recentUserGames(run, scenario, 10));
  const lastTen = $derived(lastTenRecord(run, scenario));
  const moments = $derived([...rewriteStoryMoments(run, scenario)].slice(-3).reverse());
  const userHealth = $derived(run.health[scenario.teamId]);
  const userStats = $derived(rewriteTeamStats(run, scenario.teamId));
  const opponentStats = $derived(
    fixture === null ? null : rewriteTeamStats(run, fixture.opponentTeamId),
  );
  const opponentTeam = $derived(fixture === null ? null : teamOf(scenario, fixture.opponentTeamId));
  const overrideActive = $derived(
    fixture !== null &&
      run.emphasisOverride !== null &&
      run.emphasisOverride.gameId === fixture.gameId,
  );
  const effectiveEmphasis = $derived<RewriteEmphasis>(
    overrideActive && run.emphasisOverride !== null
      ? run.emphasisOverride.emphasis
      : run.coaching.defaultEmphasis,
  );
  const effectiveHint = $derived(
    REWRITE_EMPHASIS_OPTIONS.find((option) => option.value === effectiveEmphasis)?.hint ?? '',
  );
  const restSuggestion = $derived.by(() => {
    if (fixture === null || fixture.phase !== 'regular' || userHealth === undefined) return null;
    const lastUserGame = [...run.games]
      .reverse()
      .find(
        (game) =>
          game.phase === 'regular' &&
          (game.homeTeamId === scenario.teamId || game.awayTeamId === scenario.teamId),
      );
    const isBackToBack =
      lastUserGame !== undefined && fixture.dayOffset - lastUserGame.dayOffset <= 1;
    const tiredStars = Object.entries(userHealth.players)
      .filter(
        ([playerId, health]) => run.coaching.tiers[playerId] === 'star' && health.fatigue >= 68,
      )
      .map(
        ([playerId]) =>
          userTeam.roster.find((player) => player.playerId === playerId)?.displayName ?? playerId,
      );
    if (tiredStars.length > 0) {
      return `${tiredStars.join(' and ')} ${tiredStars.length === 1 ? 'is' : 'are'} carrying heavy legs. Consider Light / Recovery or lower their minutes.`;
    }
    if (isBackToBack) {
      return 'Back-to-back on the calendar. Watch the fatigue meters before the tip.';
    }
    return null;
  });
  const latestGame = $derived(recent[0] ?? null);
  const latestResult = $derived(
    latestGame === null ? null : userGameResult(latestGame, scenario.teamId),
  );
  const latestOpponent = $derived.by(() => {
    if (latestGame === null) return null;
    const opponentId =
      latestGame.homeTeamId === scenario.teamId ? latestGame.awayTeamId : latestGame.homeTeamId;
    return teamOf(scenario, opponentId);
  });
  const latestStars = $derived(
    latestGame === null ? [] : topPerformers(latestGame, scenario.teamId, scenario, 2),
  );

  const simFill = $derived(
    tracker.gamesPlayed === 0 ? 0 : Math.min(100, Math.max(0, (tracker.winPace / 82) * 100)),
  );
  const realMarker = $derived(Math.min(100, Math.max(0, (tracker.realWins / 82) * 100)));
  const regularRemaining = $derived(Math.max(0, 82 - run.completedRegularSlots));
  const showBracket = $derived(run.completedRegularSlots >= 82 || run.playoffs.series.length > 0);

  function statOrDash(value: number, games: number, digits = 1): string {
    return games === 0 ? '—' : value.toFixed(digits);
  }
</script>

<div class="rw-overview">
  <div class="rw-overview-main">
    <section class="rw-next-card" aria-labelledby="rw-next-title">
      <div class="rw-next-head">
        <div>
          <p class="rw-kicker">
            {#if fixture === null}
              Season status
            {:else if fixture.phase === 'playoff'}
              Postseason · {fixture.label}
            {:else}
              Next game · {fixture.label}
            {/if}
          </p>
          <h2 id="rw-next-title" class="rw-next-title">
            {#if fixture === null}
              {run.completedRegularSlots >= 82 ? 'Postseason awaits' : 'No fixture scheduled'}
            {:else}
              {fixture.userHome ? 'vs' : '@'} {opponentTeam?.displayName}
            {/if}
          </h2>
        </div>
        {#if fixture !== null && opponentTeam !== null}
          <div class="rw-next-matchup" aria-hidden="true">
            <RewriteTeamLogo team={userTeam} seasonKey={scenario.seasonKey} size="md" />
            <span class="rw-next-vs">{fixture.userHome ? 'vs' : '@'}</span>
            <RewriteTeamLogo team={opponentTeam} seasonKey={scenario.seasonKey} size="md" />
          </div>
        {/if}
      </div>

      {#if fixture !== null && opponentTeam !== null}
        <div class="rw-next-meta-row">
          <span class="rw-next-meta">
            <CalendarDays size={13} aria-hidden="true" />
            {fixture.phase === 'playoff'
              ? (fixture.seriesSummary ?? 'Win or go home')
              : `Game ${fixture.slot} of 82`}
          </span>
          <span class="rw-next-meta">
            <RewriteTeamLogo team={userTeam} seasonKey={scenario.seasonKey} size="xs" />
            {userTeam.abbreviation}
            <span class="rw-next-meta-sep">·</span>
            {userStandingsRow ? `${userStandingsRow.wins}–${userStandingsRow.losses}` : '0–0'}
          </span>
          <span class="rw-next-meta">
            <RewriteTeamLogo team={opponentTeam} seasonKey={scenario.seasonKey} size="xs" />
            {opponentTeam.abbreviation}
            <span class="rw-next-meta-sep">·</span>
            {opponentTeam.realWins}–{opponentTeam.realLosses} in real life
          </span>
        </div>

        <div class="rw-tendency-compare" aria-label="Team tendencies comparison">
          <div class="rw-tendency-row rw-tendency-head">
            <span>Matchup pulse</span>
            <span>{userTeam.abbreviation}</span>
            <span>{opponentTeam.abbreviation}</span>
          </div>
          <div class="rw-tendency-row">
            <span>Pace</span>
            <strong>{statOrDash(userStats.pace, userStats.games)}</strong>
            <strong>{statOrDash(opponentStats?.pace ?? 0, opponentStats?.games ?? 0)}</strong>
          </div>
          <div class="rw-tendency-row">
            <span>Offense</span>
            <strong>{statOrDash(userStats.offRtg, userStats.games)}</strong>
            <strong>{statOrDash(opponentStats?.offRtg ?? 0, opponentStats?.games ?? 0)}</strong>
          </div>
          <div class="rw-tendency-row">
            <span>Defense</span>
            <strong>{statOrDash(userStats.defRtg, userStats.games)}</strong>
            <strong>{statOrDash(opponentStats?.defRtg ?? 0, opponentStats?.games ?? 0)}</strong>
          </div>
          <div class="rw-tendency-row">
            <span>Net rating</span>
            <strong class="rw-sim-ink"
              >{userStats.games === 0 ? '—' : formatSigned(userStats.netRtg)}</strong
            >
            <strong
              >{opponentStats === null || opponentStats.games === 0
                ? '—'
                : formatSigned(opponentStats.netRtg)}</strong
            >
          </div>
        </div>

        <div class="rw-emphasis">
          <div class="rw-emphasis-head">
            <div>
              <p class="rw-emphasis-label">Point of emphasis for this game</p>
              <p class="rw-emphasis-hint">{effectiveHint}</p>
            </div>
            {#if overrideActive}
              <button type="button" class="rw-link-btn" onclick={() => onSetEmphasis(null)}>
                Use default ({emphasisLabel(run.coaching.defaultEmphasis)})
              </button>
            {/if}
          </div>
          <div class="rw-emphasis-options" role="group" aria-label="Point of emphasis override">
            {#each REWRITE_EMPHASIS_OPTIONS as option (option.value)}
              <button
                type="button"
                class="rw-emphasis-pill"
                aria-pressed={overrideActive
                  ? effectiveEmphasis === option.value
                  : effectiveEmphasis === option.value &&
                    option.value === run.coaching.defaultEmphasis}
                data-active={effectiveEmphasis === option.value ? 'true' : undefined}
                data-override={overrideActive && effectiveEmphasis === option.value
                  ? 'true'
                  : undefined}
                onclick={() =>
                  onSetEmphasis(
                    option.value === run.coaching.defaultEmphasis && overrideActive
                      ? null
                      : option.value,
                  )}
              >
                {option.label}
                {#if option.value === run.coaching.defaultEmphasis}
                  <span class="rw-emphasis-default-tag">default</span>
                {/if}
              </button>
            {/each}
          </div>
        </div>

        {#if restSuggestion !== null}
          <p class="rw-rest-note">
            <ShieldAlert size={14} aria-hidden="true" />
            {restSuggestion}
          </p>
        {/if}

        <div class="rw-next-actions">
          {#if fixture.phase === 'playoff'}
            <Button tone="primary" loading={simulating} onclick={onSimPlayoff}>
              <Play size={16} aria-hidden="true" /> Sim next playoff game
            </Button>
          {:else}
            <Button tone="primary" loading={simulating} onclick={onSimNext}>
              <Play size={16} aria-hidden="true" /> Sim next game
            </Button>
            <Button
              tone="secondary"
              disabled={simulating || regularRemaining === 0}
              onclick={onSimTen}
            >
              <FastForward size={16} aria-hidden="true" /> Sim 10
            </Button>
          {/if}
          <button type="button" class="rw-link-btn" onclick={onGoCoaching}>
            <Gauge size={14} aria-hidden="true" /> Adjust coaching
          </button>
        </div>
      {:else if run.status === 'active' && run.completedRegularSlots >= 82}
        <p class="rw-empty-copy">
          The bracket is catching up around your series. Advance the postseason to sync the other
          series and set your next matchup.
        </p>
        <div class="rw-next-actions">
          <Button tone="primary" loading={simulating} onclick={onSimPlayoff}>
            <Play size={16} aria-hidden="true" /> Advance postseason
          </Button>
        </div>
      {:else}
        <p class="rw-empty-copy">
          The season is complete. Open the season report for the awards ceremony, fidelity grade,
          and Real vs Sim comparison.
        </p>
      {/if}

      {#if simulating}
        <div class="rw-sim-progress" role="status" aria-live="polite">
          <div class="rw-sim-progress-head">
            <span>
              Simulating {fixture?.phase === 'playoff'
                ? 'playoff game'
                : `${progress?.total ?? (regularRemaining >= 10 ? 10 : regularRemaining)} games`}…
            </span>
            <span class="rw-sim-progress-count">
              {progress?.completed ?? 0} / {progress?.total ?? 1}
            </span>
          </div>
          <Meter
            value={progress?.completed ?? 0}
            max={Math.max(1, progress?.total ?? 1)}
            ariaLabel="Simulation progress"
            tone="accent"
            size="sm"
          />
          {#if progress?.latest}
            <p class="rw-sim-progress-latest">
              Game {progress.latest.slot}: {progress.latest.won ? 'W' : 'L'} vs
              {progress.latest.opponentAbbreviation} · {progress.latest.userPoints}–{progress.latest
                .opponentPoints}
            </p>
          {/if}
        </div>
      {/if}
    </section>

    {#if latestGame !== null && latestResult !== null && latestOpponent !== null && !simulating}
      <section class="rw-last-game" aria-label="Most recent game">
        <div class="rw-last-game-score">
          <span class="rw-last-result" data-won={latestResult.won ? 'true' : 'false'}>
            {latestResult.won ? 'W' : 'L'}
          </span>
          <div>
            <p class="rw-kicker">
              Last time out · {latestGame.phase === 'playoff'
                ? 'Playoffs'
                : `Game ${latestGame.slot}`}
            </p>
            <p class="rw-last-line">
              <strong>{latestResult.userPoints}–{latestResult.opponentPoints}</strong>
              <span
                >{latestGame.homeTeamId === scenario.teamId ? 'vs' : '@'}
                {latestOpponent.displayName}</span
              >
              {#if latestGame.overtimePeriods > 0}
                <span class="rw-ot-tag">{latestGame.overtimePeriods}OT</span>
              {/if}
            </p>
          </div>
        </div>
        <div class="rw-last-quarters" aria-label="Quarter scores">
          {#each latestGame.home.quarters as _, index (index)}
            <span class="rw-quarter-cell">
              <em>Q{index + 1}</em>
              <b
                >{latestGame.homeTeamId === scenario.teamId
                  ? latestGame.home.quarters[index]
                  : latestGame.away.quarters[index]}</b
              >
              <i
                >{latestGame.homeTeamId === scenario.teamId
                  ? latestGame.away.quarters[index]
                  : latestGame.home.quarters[index]}</i
              >
            </span>
          {/each}
        </div>
        {#if latestStars.length > 0}
          <div class="rw-last-stars">
            {#each latestStars as star (star.playerId)}
              {@const found = findPlayer(scenario, star.playerId)?.player ?? null}
              <span class="rw-last-star">
                {#if found}
                  <RewritePlayerFace player={found} size="xs" ring="soft" />
                {/if}
                <span><strong>{star.displayName}</strong> {star.line}</span>
              </span>
            {/each}
          </div>
        {/if}
      </section>
    {/if}

    <section class="rw-ledger-card" aria-labelledby="rw-ledger-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">History tracker</p>
          <h3 id="rw-ledger-title" class="rw-card-title">The pace line</h3>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><History size={16} /></span>
      </div>
      <div class="rw-ledger-rows">
        <div class="rw-ledger-row rw-ledger-sim">
          <div class="rw-ledger-row-head">
            <span class="rw-ledger-label">You · {scenario.seasonKey}</span>
            <strong>{tracker.wins}–{tracker.losses}</strong>
          </div>
          <div class="rw-ledger-track" aria-hidden="true">
            <span class="rw-ledger-fill rw-ledger-fill-sim" style:width={`${simFill}%`}></span>
            <span class="rw-ledger-real-tick" style:left={`${realMarker}%`}></span>
          </div>
          <p class="rw-ledger-note">
            {#if tracker.gamesPlayed === 0}
              Season not started
            {:else}
              Pacing for <strong class="rw-sim-ink">{Math.round(tracker.winPace)}</strong> wins
              {#if tracker.delta > 0}
                · <span class="rw-sim-ink">{formatSigned(tracker.delta)} vs real pace</span>
              {:else if tracker.delta < 0}
                · <span class="rw-negative-ink">{formatSigned(tracker.delta)} vs real pace</span>
              {:else}
                · level with real pace
              {/if}
            {/if}
          </p>
        </div>
        <div class="rw-ledger-row rw-ledger-real">
          <div class="rw-ledger-row-head">
            <span class="rw-ledger-label">Real {scenario.seasonKey} · {userTeam.displayName}</span>
            <strong>{tracker.realWins}–{tracker.realLosses}</strong>
          </div>
          <div class="rw-ledger-track" aria-hidden="true">
            <span class="rw-ledger-fill rw-ledger-fill-real" style:width={`${realMarker}%`}></span>
          </div>
          <p class="rw-ledger-note">
            <span class="rw-real-ink">Gold</span> is real history ·
            <span class="rw-sim-ink">white</span> is your simulation
          </p>
        </div>
      </div>
    </section>

    {#if showBracket}
      <section class="rw-card" aria-labelledby="rw-bracket-title">
        <div class="rw-card-head">
          <div>
            <p class="rw-kicker">Postseason</p>
            <h3 id="rw-bracket-title" class="rw-card-title">Bracket</h3>
          </div>
          <span class="rw-card-icon" aria-hidden="true"><Trophy size={16} /></span>
        </div>
        <RewriteBracket
          {scenario}
          series={run.playoffs.series}
          championTeamId={run.playoffs.championTeamId}
        />
      </section>
    {/if}

    <section class="rw-card" aria-labelledby="rw-story-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">Season story</p>
          <h3 id="rw-story-title" class="rw-card-title">What has happened so far</h3>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><Sparkles size={16} /></span>
      </div>
      {#if moments.length === 0}
        <p class="rw-empty-copy">
          Story moments collect as the season unfolds: comebacks, breakouts, streaks, and
          record-chase nights.
        </p>
      {:else}
        <ul class="rw-story-list">
          {#each moments as moment (moment.gameId + moment.kind + moment.title)}
            <li class="rw-story-item" data-kind={moment.kind}>
              <span class="rw-story-tag">{moment.gameLabel}</span>
              <div>
                <p class="rw-story-title">{moment.title}</p>
                <p class="rw-story-detail">{moment.detail}</p>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>

  <aside class="rw-overview-side">
    <section class="rw-card" aria-labelledby="rw-form-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">Last 10</p>
          <h3 id="rw-form-title" class="rw-card-title">
            {lastTen.wins}–{lastTen.losses}
          </h3>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><Flame size={16} /></span>
      </div>
      {#if recent.length === 0}
        <p class="rw-empty-copy">No games played yet. Your first result lands here.</p>
      {:else}
        <div class="rw-form-pills" aria-label="Recent results, oldest to newest">
          {#each [...recent].reverse() as game (game.gameId)}
            {@const result = userGameResult(game, scenario.teamId)}
            {#if result}
              <span
                class="rw-form-pill"
                data-won={result.won ? 'true' : 'false'}
                title={`${result.userPoints}–${result.opponentPoints}`}
              >
                {result.won ? 'W' : 'L'}
              </span>
            {/if}
          {/each}
        </div>
        <ul class="rw-form-list">
          {#each recent.slice(0, 4) as game (game.gameId)}
            {@const result = userGameResult(game, scenario.teamId)}
            {@const opponentId =
              game.homeTeamId === scenario.teamId ? game.awayTeamId : game.homeTeamId}
            {#if result}
              <li>
                <span class="rw-form-opponent">
                  {game.homeTeamId === scenario.teamId ? 'vs' : '@'}
                  {teamOf(scenario, opponentId).abbreviation}
                </span>
                <span class="rw-form-score" data-won={result.won ? 'true' : 'false'}>
                  {result.won ? 'W' : 'L'}
                  {result.userPoints}–{result.opponentPoints}
                </span>
              </li>
            {/if}
          {/each}
        </ul>
      {/if}
    </section>

    <section class="rw-card" aria-labelledby="rw-awards-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">Live races</p>
          <h3 id="rw-awards-title" class="rw-card-title">Award board</h3>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><Trophy size={16} /></span>
      </div>
      <div class="rw-race-list">
        {#each featuredAwards as award (award.id)}
          {@const leader = award.winner ?? award.candidates[0] ?? null}
          {#if leader}
            <div class="rw-race-item">
              <div class="rw-race-head">
                <span class="rw-race-title">{award.title}</span>
                {#if leader.isUserTeam}
                  <span class="rw-race-user">Your team</span>
                {/if}
              </div>
              <p class="rw-race-leader">{leader.displayName}</p>
              <p class="rw-race-line">{leader.statLine}</p>
              <p class="rw-race-summary">{leader.summary}</p>
            </div>
          {/if}
        {/each}
      </div>
      <button type="button" class="rw-link-btn rw-link-btn-wide" onclick={onGoLeague}>
        View every award and leaderboard <ChevronRight size={14} aria-hidden="true" />
      </button>
    </section>

    <section class="rw-card" aria-labelledby="rw-standings-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">
            {scenario.conference === 'east' ? 'Eastern' : 'Western'} Conference
          </p>
          <h3 id="rw-standings-title" class="rw-card-title">Standings snapshot</h3>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><Activity size={16} /></span>
      </div>
      <div class="rw-standings-mini" role="table" aria-label="Conference standings snapshot">
        <div class="rw-standings-mini-row rw-standings-mini-head" role="row">
          <span role="columnheader">#</span>
          <span role="columnheader">Team</span>
          <span role="columnheader" class="rw-sim-ink">Sim</span>
          <span role="columnheader" class="rw-real-ink">Real</span>
        </div>
        {#each standingsSnapshot as row (row.teamId)}
          <div
            class="rw-standings-mini-row"
            role="row"
            data-user={row.isUserTeam ? 'true' : undefined}
            data-cutoff={row.seed === 8 ? 'true' : undefined}
          >
            <span role="cell" class="rw-standings-seed">{row.seed}</span>
            <span role="cell" class="rw-standings-team">
              <RewriteTeamLogo
                team={teamOf(scenario, row.teamId)}
                seasonKey={scenario.seasonKey}
                size="xs"
              />
              <span class="rw-standings-abbr">{row.abbreviation}</span>
              <span class="rw-standings-name">{row.displayName}</span>
            </span>
            <span role="cell" class="rw-standings-sim">{row.wins}–{row.losses}</span>
            <span role="cell" class="rw-standings-real">{row.realWins}–{row.realLosses}</span>
          </div>
        {/each}
      </div>
      <button type="button" class="rw-link-btn rw-link-btn-wide" onclick={onGoLeague}>
        Full standings <ChevronRight size={14} aria-hidden="true" />
      </button>
    </section>

    <section class="rw-card rw-training-summary" aria-labelledby="rw-training-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">Team condition</p>
          <h3 id="rw-training-title" class="rw-card-title">
            {trainingLabel(userHealth?.trainingLoad ?? 0)}
          </h3>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><Gauge size={16} /></span>
      </div>
      <dl class="rw-condition-grid">
        <div>
          <dt>Identity Fit</dt>
          <dd>{Math.round(run.identityFit)}%</dd>
        </div>
        <div>
          <dt>Playbook Mastery</dt>
          <dd>{Math.round(run.playbookMastery)}%</dd>
        </div>
        <div>
          <dt>Training load</dt>
          <dd>{Math.round(userHealth?.trainingLoad ?? 0)} / 100</dd>
        </div>
        <div>
          <dt>Current system</dt>
          <dd>{systemName(run.coaching.systemId)}</dd>
        </div>
      </dl>
      <button type="button" class="rw-link-btn rw-link-btn-wide" onclick={onGoCoaching}>
        Open coaching <ArrowRight size={14} aria-hidden="true" />
      </button>
    </section>
  </aside>
</div>

<style>
  .rw-kicker {
    margin: 0;
    color: #93a2b1;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.11em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .rw-sim-ink {
    color: #f5f1e8;
  }

  .rw-real-ink {
    color: #e7b04b;
  }

  .rw-negative-ink {
    color: #f08a7a;
  }

  .rw-overview {
    display: grid;
    gap: 1.1rem;
  }

  @media (min-width: 1024px) {
    .rw-overview {
      grid-template-columns: minmax(0, 1.55fr) minmax(19rem, 0.9fr);
      align-items: start;
    }
  }

  .rw-overview-main,
  .rw-overview-side {
    display: grid;
    gap: 1.1rem;
    min-width: 0;
  }

  .rw-next-card,
  .rw-card,
  .rw-last-game {
    min-width: 0;
    border: 1px solid #26323e;
    border-radius: 0.8rem;
    background: #10161d;
    color: #f3efe6;
  }

  .rw-next-card {
    display: grid;
    gap: 0.9rem;
    padding: 1.25rem;
    border-color: color-mix(in oklab, var(--rw-accent) 28%, #26323e);
    background:
      radial-gradient(
        90% 100% at 100% 0%,
        color-mix(in oklab, var(--rw-accent) 13%, transparent) 0%,
        transparent 48%
      ),
      #10161d;
  }

  .rw-next-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .rw-next-title {
    margin: 0.25rem 0 0;
    color: #f5f1e8;
    font-family: var(--font-display);
    font-size: clamp(2rem, 4vw, 2.9rem);
    font-weight: 800;
    letter-spacing: 0.008em;
    line-height: 0.95;
    text-transform: uppercase;
  }

  .rw-next-matchup {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.35rem 0.55rem;
    border: 1px solid #2b3946;
    border-radius: 0.5rem;
    background: rgb(8 13 18 / 0.45);
  }

  .rw-next-vs {
    color: #93a2b1;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    text-transform: uppercase;
  }

  .rw-next-meta-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem 1rem;
    align-items: center;
  }

  .rw-next-meta {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: #b7c3ce;
    font-size: 0.76rem;
  }

  .rw-next-meta-sep {
    color: #596a7a;
  }

  .rw-tendency-compare {
    display: grid;
    gap: 1px;
    overflow: hidden;
    border: 1px solid #24313d;
    border-radius: 0.55rem;
    background: #24313d;
  }

  .rw-tendency-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 4rem 4rem;
    align-items: center;
    gap: 0.5rem;
    padding: 0.42rem 0.65rem;
    background: #0d141b;
    color: #b8c4cf;
    font-size: 0.76rem;
    text-align: right;
  }

  .rw-tendency-row span:first-child {
    text-align: left;
  }

  .rw-tendency-row strong {
    color: #e7edf2;
    font-family: var(--font-display);
    font-size: 1.02rem;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.02em;
  }

  .rw-tendency-head {
    color: #8c9baa;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }

  .rw-emphasis {
    display: grid;
    gap: 0.55rem;
    padding: 0.75rem 0.8rem;
    border: 1px solid #23303c;
    border-radius: 0.55rem;
    background: rgb(8 13 18 / 0.42);
  }

  .rw-emphasis-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.4rem 0.75rem;
  }

  .rw-emphasis-label {
    margin: 0;
    color: #f3efe6;
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 700;
    letter-spacing: 0.035em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-emphasis-hint {
    margin: 0.25rem 0 0;
    color: #9eacba;
    font-size: 0.74rem;
    line-height: 1.45;
  }

  .rw-emphasis-options {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .rw-emphasis-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    min-height: 2rem;
    padding: 0.3rem 0.55rem;
    border: 1px solid #2c3a47;
    border-radius: 0.4rem;
    background: #131c25;
    color: #b9c5d0;
    font-family: var(--font-display);
    font-size: 0.84rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    cursor: pointer;
    outline: none;
    transition:
      border-color 150ms ease,
      background-color 150ms ease,
      color 150ms ease;
  }

  .rw-emphasis-pill:hover {
    border-color: #46596b;
    color: #f3efe6;
  }

  .rw-emphasis-pill:focus-visible {
    outline: 2px solid var(--color-ring);
    outline-offset: 2px;
  }

  .rw-emphasis-pill[data-active='true'] {
    border-color: color-mix(in oklab, var(--rw-accent) 65%, white 12%);
    background: color-mix(in oklab, var(--rw-accent) 22%, #131c25);
    color: #fff;
  }

  .rw-emphasis-pill[data-override='true'] {
    box-shadow: 0 0 0 1px color-mix(in oklab, var(--rw-accent) 55%, transparent);
  }

  .rw-emphasis-default-tag {
    color: #93a2b1;
    font-family: var(--font-mono);
    font-size: 0.5rem;
    letter-spacing: 0.06em;
  }

  .rw-link-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    min-height: 2rem;
    padding: 0.25rem 0.1rem;
    border: 0;
    background: transparent;
    color: #b9c5d0;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
    outline: none;
    text-decoration: underline;
    text-decoration-color: transparent;
    text-underline-offset: 3px;
    transition:
      color 150ms ease,
      text-decoration-color 150ms ease;
  }

  .rw-link-btn:hover {
    color: #fff;
    text-decoration-color: currentColor;
  }

  .rw-link-btn:focus-visible {
    outline: 2px solid var(--color-ring);
    outline-offset: 2px;
    border-radius: 0.25rem;
  }

  .rw-link-btn-wide {
    justify-content: space-between;
    width: 100%;
    margin-top: 0.55rem;
    padding-top: 0.55rem;
    border-top: 1px solid #1e2a35;
    text-decoration: none;
  }

  .rw-rest-note {
    display: flex;
    align-items: flex-start;
    gap: 0.45rem;
    margin: 0;
    padding: 0.55rem 0.65rem;
    border: 1px solid rgb(231 176 75 / 0.32);
    border-radius: 0.45rem;
    background: rgb(231 176 75 / 0.07);
    color: #efd59e;
    font-size: 0.76rem;
    line-height: 1.45;
  }

  .rw-rest-note :global(svg) {
    flex: none;
    margin-top: 0.1rem;
  }

  .rw-next-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    padding-top: 0.15rem;
  }

  .rw-empty-copy {
    margin: 0;
    color: #93a2b1;
    font-size: 0.8rem;
    line-height: 1.55;
  }

  .rw-sim-progress {
    display: grid;
    gap: 0.4rem;
    padding: 0.7rem 0.8rem;
    border: 1px solid #2a3947;
    border-radius: 0.5rem;
    background: #0c1319;
  }

  .rw-sim-progress-head {
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
    color: #d6dee6;
    font-size: 0.78rem;
    font-weight: 600;
  }

  .rw-sim-progress-count {
    font-family: var(--font-mono);
    font-size: 0.68rem;
    color: #a5b3c0;
  }

  .rw-sim-progress-latest {
    margin: 0;
    color: #93a2b1;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    text-transform: uppercase;
  }

  .rw-last-game {
    display: grid;
    gap: 0.65rem;
    padding: 0.95rem 1.05rem;
  }

  .rw-last-game-score {
    display: flex;
    align-items: center;
    gap: 0.65rem;
  }

  .rw-last-result {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.1rem;
    height: 2.1rem;
    border-radius: 0.4rem;
    background: #1c2833;
    color: #f5f1e8;
    font-family: var(--font-display);
    font-size: 1.2rem;
    font-weight: 800;
  }

  .rw-last-result[data-won='true'] {
    background: #1f6b4a;
  }

  .rw-last-result[data-won='false'] {
    background: #6a2a2a;
  }

  .rw-last-line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.4rem;
    margin: 0.15rem 0 0;
    color: #b7c3ce;
    font-size: 0.8rem;
  }

  .rw-last-line strong {
    color: #f5f1e8;
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-variant-numeric: tabular-nums;
  }

  .rw-ot-tag {
    padding: 0.1rem 0.3rem;
    border-radius: 999px;
    background: #263542;
    color: #d5dde5;
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
  }

  .rw-last-quarters {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .rw-quarter-cell {
    display: inline-flex;
    align-items: baseline;
    gap: 0.25rem;
    padding: 0.24rem 0.42rem;
    border: 1px solid #24313d;
    border-radius: 0.35rem;
    background: #0c1319;
    font-family: var(--font-mono);
    font-size: 0.64rem;
    font-variant-numeric: tabular-nums;
  }

  .rw-quarter-cell em {
    color: #718393;
    font-style: normal;
  }

  .rw-quarter-cell b {
    color: #f5f1e8;
    font-weight: 700;
  }

  .rw-quarter-cell i {
    color: #8a99a8;
    font-style: normal;
  }

  .rw-last-stars {
    display: grid;
    gap: 0.3rem;
    color: #9eacba;
    font-size: 0.74rem;
  }

  .rw-last-star {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
  }

  .rw-last-stars strong {
    color: #e7edf2;
    font-weight: 700;
  }

  .rw-card {
    display: grid;
    gap: 0.75rem;
    align-content: start;
    padding: 1rem 1.05rem;
  }

  .rw-card-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .rw-card-title {
    margin: 0.2rem 0 0;
    color: #f3efe6;
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 800;
    letter-spacing: 0.015em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-card-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border: 1px solid #2a3845;
    border-radius: 0.45rem;
    color: #9eacba;
    background: #0d141b;
  }

  .rw-ledger-rows {
    display: grid;
    gap: 0.75rem;
  }

  .rw-ledger-row {
    display: grid;
    gap: 0.35rem;
  }

  .rw-ledger-row-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .rw-ledger-label {
    color: #aebbc7;
    font-family: var(--font-mono);
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .rw-ledger-row-head strong {
    font-family: var(--font-display);
    font-size: 1.55rem;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .rw-ledger-sim .rw-ledger-row-head strong {
    color: #f5f1e8;
  }

  .rw-ledger-real .rw-ledger-row-head strong {
    color: #e7b04b;
  }

  .rw-ledger-track {
    position: relative;
    height: 0.55rem;
    overflow: visible;
    border-radius: 999px;
    background: #1a2631;
  }

  .rw-ledger-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    transition: width 320ms var(--ease-out, ease-out);
  }

  .rw-ledger-fill-sim {
    background: #f5f1e8;
  }

  .rw-ledger-fill-real {
    background: #e7b04b;
  }

  .rw-ledger-real-tick {
    position: absolute;
    top: -0.22rem;
    bottom: -0.22rem;
    width: 2px;
    border-radius: 999px;
    background: #e7b04b;
    box-shadow: 0 0 0 2px #10161d;
  }

  .rw-ledger-note {
    margin: 0;
    color: #93a2b1;
    font-size: 0.76rem;
    line-height: 1.45;
  }

  .rw-story-list {
    display: grid;
    gap: 0.75rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-story-item {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.65rem;
    align-items: start;
  }

  .rw-story-tag {
    padding: 0.2rem 0.4rem;
    border: 1px solid #2e3d4b;
    border-radius: 0.3rem;
    color: #aebbc7;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .rw-story-title {
    margin: 0;
    color: #eef2f6;
    font-size: 0.84rem;
    font-weight: 700;
    line-height: 1.35;
  }

  .rw-story-detail {
    margin: 0.15rem 0 0;
    color: #93a2b1;
    font-size: 0.76rem;
    line-height: 1.45;
  }

  .rw-form-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }

  .rw-form-pill {
    display: grid;
    place-items: center;
    width: 1.7rem;
    height: 1.7rem;
    border-radius: 0.35rem;
    background: #1a2631;
    color: #d5dde5;
    font-family: var(--font-display);
    font-size: 0.9rem;
    font-weight: 800;
    line-height: 1;
  }

  .rw-form-pill[data-won='true'] {
    background: #1f6b4a;
    color: #fff;
  }

  .rw-form-pill[data-won='false'] {
    background: #59262a;
    color: #f0c9c5;
  }

  .rw-form-list {
    display: grid;
    gap: 0.35rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-form-list li {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.75rem;
    color: #93a2b1;
    font-size: 0.76rem;
  }

  .rw-form-opponent {
    font-family: var(--font-display);
    font-size: 0.95rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    color: #d5dde5;
  }

  .rw-form-score {
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .rw-form-score[data-won='true'] {
    color: #8bd8b4;
  }

  .rw-form-score[data-won='false'] {
    color: #d99b97;
  }

  .rw-race-list {
    display: grid;
    gap: 0.75rem;
  }

  .rw-race-item {
    padding-bottom: 0.7rem;
    border-bottom: 1px solid #1f2b36;
  }

  .rw-race-item:last-child {
    padding-bottom: 0;
    border-bottom: 0;
  }

  .rw-race-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    justify-content: space-between;
  }

  .rw-race-title {
    color: #93a2b1;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .rw-race-user {
    padding: 0.12rem 0.35rem;
    border-radius: 999px;
    background: #1c2b38;
    color: #d5dde5;
    font-family: var(--font-mono);
    font-size: 0.53rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .rw-race-leader {
    margin: 0.25rem 0 0;
    color: #f3efe6;
    font-family: var(--font-display);
    font-size: 1.2rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-race-line {
    margin: 0.22rem 0 0;
    color: #c9d2db;
    font-family: var(--font-mono);
    font-size: 0.64rem;
    font-variant-numeric: tabular-nums;
  }

  .rw-race-summary {
    margin: 0.22rem 0 0;
    color: #8f9eac;
    font-size: 0.72rem;
    line-height: 1.4;
  }

  .rw-standings-mini {
    display: grid;
    gap: 1px;
    overflow: hidden;
    border-radius: 0.45rem;
    background: #1b2731;
  }

  .rw-standings-mini-row {
    display: grid;
    grid-template-columns: 1.35rem minmax(0, 1fr) 3.3rem 3.3rem;
    align-items: center;
    gap: 0.4rem;
    padding: 0.42rem 0.5rem;
    background: #0e151c;
    color: #b8c4cf;
    font-size: 0.75rem;
    text-align: right;
  }

  .rw-standings-mini-row[data-user='true'] {
    background: color-mix(in oklab, var(--rw-accent) 17%, #0e151c);
    color: #fff;
  }

  .rw-standings-mini-row[data-cutoff='true'] {
    box-shadow: inset 0 -1px 0 color-mix(in oklab, #e7b04b 40%, transparent);
  }

  .rw-standings-mini-head {
    color: #8292a2;
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .rw-standings-seed {
    font-family: var(--font-mono);
    font-size: 0.62rem;
    color: #7f90a0;
    text-align: center;
  }

  .rw-standings-team {
    display: inline-flex;
    align-items: baseline;
    gap: 0.4rem;
    min-width: 0;
    text-align: left;
  }

  .rw-standings-abbr {
    flex: none;
    color: #f3efe6;
    font-family: var(--font-display);
    font-size: 0.9rem;
    font-weight: 800;
    letter-spacing: 0.04em;
  }

  .rw-standings-name {
    overflow: hidden;
    color: #8f9eac;
    font-size: 0.7rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-standings-sim {
    color: #f5f1e8;
    font-family: var(--font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .rw-standings-real {
    color: #e7b04b;
    font-family: var(--font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .rw-condition-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem 0.85rem;
    margin: 0;
  }

  .rw-condition-grid dt {
    color: #8b9baa;
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .rw-condition-grid dd {
    margin: 0.15rem 0 0;
    color: #f3efe6;
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 700;
    line-height: 1.1;
  }
</style>
