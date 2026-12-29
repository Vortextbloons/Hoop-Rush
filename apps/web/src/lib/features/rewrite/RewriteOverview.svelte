<script lang="ts">
  import type {
    RewriteEmphasis,
    RewriteRunState,
    RewriteScenario,
  } from '@hoop-rush/data-contracts';
  import {
    CalendarDays,
    ChevronRight,
    FastForward,
    Gauge,
    Play,
    ShieldAlert,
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
    onGoCalendar = undefined,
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
    onGoCalendar?: () => void;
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
  const moments = $derived([...rewriteStoryMoments(run, scenario)].slice(-4).reverse());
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
      return 'Back-to-back on the calendar. Check fatigue meters before tipping off.';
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
    latestGame === null ? [] : topPerformers(latestGame, scenario.teamId, scenario, 3),
  );

  const simFill = $derived(
    tracker.gamesPlayed === 0 ? 0 : Math.min(100, Math.max(0, (tracker.winPace / 82) * 100)),
  );
  const realMarker = $derived(Math.min(100, Math.max(0, (tracker.realWins / 82) * 100)));
  const regularRemaining = $derived(Math.max(0, 82 - run.completedRegularSlots));
  const showBracket = $derived(run.completedRegularSlots >= 82 || run.playoffs.series.length > 0);

  // Build head-to-head comparison metrics with normalized tug-of-war shares
  const matchupMetrics = $derived.by(() => {
    if (!opponentStats) return [];
    const hasUser = userStats.games > 0;
    const hasOpp = opponentStats.games > 0;
    const share = (a: number, b: number, lowerIsBetter = false): number => {
      if (!hasUser || !hasOpp) return 50;
      if (lowerIsBetter) {
        const diff = b - a;
        return Math.min(82, Math.max(18, 50 + diff * 2.2));
      }
      const diff = a - b;
      return Math.min(82, Math.max(18, 50 + diff * 2.2));
    };
    return [
      {
        label: 'PACE',
        left: hasUser ? userStats.pace.toFixed(1) : '—',
        right: hasOpp ? opponentStats.pace.toFixed(1) : '—',
        leftWins: hasUser && hasOpp && userStats.pace > opponentStats.pace,
        rightWins: hasUser && hasOpp && opponentStats.pace > userStats.pace,
        pct: share(userStats.pace, opponentStats.pace),
      },
      {
        label: 'OFF RTG',
        left: hasUser ? userStats.offRtg.toFixed(1) : '—',
        right: hasOpp ? opponentStats.offRtg.toFixed(1) : '—',
        leftWins: hasUser && hasOpp && userStats.offRtg > opponentStats.offRtg,
        rightWins: hasUser && hasOpp && opponentStats.offRtg > userStats.offRtg,
        pct: share(userStats.offRtg, opponentStats.offRtg),
      },
      {
        label: 'DEF RTG',
        left: hasUser ? userStats.defRtg.toFixed(1) : '—',
        right: hasOpp ? opponentStats.defRtg.toFixed(1) : '—',
        leftWins: hasUser && hasOpp && userStats.defRtg < opponentStats.defRtg,
        rightWins: hasUser && hasOpp && opponentStats.defRtg < userStats.defRtg,
        pct: share(userStats.defRtg, opponentStats.defRtg, true),
      },
      {
        label: 'NET RTG',
        left: hasUser ? formatSigned(userStats.netRtg) : '—',
        right: hasOpp ? formatSigned(opponentStats.netRtg) : '—',
        leftWins: hasUser && hasOpp && userStats.netRtg > opponentStats.netRtg,
        rightWins: hasUser && hasOpp && opponentStats.netRtg > userStats.netRtg,
        pct: share(userStats.netRtg, opponentStats.netRtg),
      },
    ];
  });

  function opponentRealShort(opp: { realWins: number; realLosses: number }): string {
    return `${opp.realWins}–${opp.realLosses} real`;
  }
</script>

<div class="rw-ov">
  <div class="rw-ov-main">
    <!-- Broadcast Next Game Matchup Card -->
    <section
      class="rw-matchup-card"
      data-venue={fixture?.userHome ? 'home' : 'away'}
      aria-labelledby="rw-next-title"
    >
      {#if fixture !== null && opponentTeam !== null}
        <div class="rw-mc-top">
          <div class="rw-mc-eyebrow">
            <span class="rw-mc-badge" data-venue={fixture.userHome ? 'home' : 'away'}>
              {fixture.phase === 'playoff' ? 'POSTSEASON' : fixture.userHome ? 'HOME' : 'AWAY'}
            </span>
            <span class="rw-mc-meta">
              {fixture.phase === 'playoff'
                ? `${fixture.label} · ${fixture.seriesSummary ?? 'Win or go home'}`
                : `GAME ${fixture.slot} OF 82 · ${fixture.label}`}
            </span>
          </div>
          <span class="rw-mc-seed">
            {scenario.conference === 'east' ? 'EAST' : 'WEST'} #{userStandingsRow?.seed ?? 1}
          </span>
        </div>

        <!-- Symmetrical Broadcast Team Versus Strip -->
        <div class="rw-mc-versus">
          <div class="rw-mc-side rw-mc-side-user">
            <RewriteTeamLogo team={userTeam} seasonKey={scenario.seasonKey} size="lg" eager />
            <div class="rw-mc-side-copy">
              <span class="rw-mc-abbr">{userTeam.abbreviation}</span>
              <strong class="rw-mc-name">{userTeam.displayName}</strong>
              <span class="rw-mc-rec">
                {userStandingsRow ? `${userStandingsRow.wins}–${userStandingsRow.losses}` : '0–0'}
              </span>
            </div>
          </div>

          <div class="rw-mc-center" aria-hidden="true">
            <span class="rw-mc-vs">{fixture.userHome ? 'VS' : 'AT'}</span>
            <h2 id="rw-next-title" class="sr-only">
              {fixture.userHome ? 'vs' : '@'}
              {opponentTeam.displayName}
            </h2>
          </div>

          <div class="rw-mc-side rw-mc-side-opp">
            <div class="rw-mc-side-copy rw-mc-side-copy-right">
              <span class="rw-mc-abbr">{opponentTeam.abbreviation}</span>
              <strong class="rw-mc-name">{opponentTeam.displayName}</strong>
              <span class="rw-mc-rec rw-gold">{opponentRealShort(opponentTeam)}</span>
            </div>
            <RewriteTeamLogo team={opponentTeam} seasonKey={scenario.seasonKey} size="lg" eager />
          </div>
        </div>

        <!-- Head-to-Head Tug-of-War Stats (no dead empty space!) -->
        <div class="rw-h2h" aria-label="Team ratings comparison">
          {#each matchupMetrics as m (m.label)}
            <div class="rw-h2h-row">
              <strong class="rw-h2h-val" data-lead={m.leftWins ? 'true' : undefined}
                >{m.left}</strong
              >
              <div class="rw-h2h-mid">
                <span class="rw-h2h-label">{m.label}</span>
                <div class="rw-h2h-bar" aria-hidden="true">
                  <span
                    class="rw-h2h-left"
                    style:width={`${m.pct}%`}
                    data-lead={m.leftWins ? 'true' : undefined}
                  ></span>
                  <span
                    class="rw-h2h-right"
                    style:width={`${100 - m.pct}%`}
                    data-lead={m.rightWins ? 'true' : undefined}
                  ></span>
                </div>
              </div>
              <strong class="rw-h2h-val rw-h2h-val-r" data-lead={m.rightWins ? 'true' : undefined}
                >{m.right}</strong
              >
            </div>
          {/each}
        </div>

        <!-- Connected Broadcast Emphasis Selector -->
        <div class="rw-emp">
          <div class="rw-emp-head">
            <span class="rw-emp-title">POINT OF EMPHASIS</span>
            <span class="rw-emp-hint">{effectiveHint}</span>
            {#if overrideActive}
              <button type="button" class="rw-inline-reset" onclick={() => onSetEmphasis(null)}>
                Reset to {emphasisLabel(run.coaching.defaultEmphasis)}
              </button>
            {/if}
          </div>
          <div class="rw-emp-bar" role="group" aria-label="Point of emphasis override">
            {#each REWRITE_EMPHASIS_OPTIONS as option (option.value)}
              {@const active = effectiveEmphasis === option.value}
              {@const isDefault = option.value === run.coaching.defaultEmphasis}
              <button
                type="button"
                class="rw-emp-btn"
                aria-pressed={active}
                data-active={active ? 'true' : undefined}
                onclick={() => onSetEmphasis(isDefault && overrideActive ? null : option.value)}
              >
                <span>{option.label}</span>
                {#if isDefault}
                  <em class="rw-emp-def">DEFAULT</em>
                {/if}
              </button>
            {/each}
          </div>
        </div>

        {#if restSuggestion !== null}
          <p class="rw-rest-banner">
            <ShieldAlert size={14} aria-hidden="true" />
            <span>{restSuggestion}</span>
          </p>
        {/if}

        <!-- Crisp Action Footer -->
        <div class="rw-mc-actions">
          <div class="rw-mc-sim-group">
            {#if fixture.phase === 'playoff'}
              <Button tone="primary" loading={simulating} onclick={onSimPlayoff}>
                <Play size={16} aria-hidden="true" /> Sim Playoff Game
              </Button>
            {:else}
              <Button tone="primary" loading={simulating} onclick={onSimNext}>
                <Play size={16} aria-hidden="true" /> Sim Next Game
              </Button>
              <Button
                tone="secondary"
                disabled={simulating || regularRemaining === 0}
                onclick={onSimTen}
              >
                <FastForward size={15} aria-hidden="true" /> Sim 10
              </Button>
            {/if}
          </div>

          <div class="rw-mc-util-group">
            <button type="button" class="rw-util-btn" onclick={onGoCoaching}>
              <Gauge size={13} aria-hidden="true" /> Coaching
            </button>
            {#if onGoCalendar}
              <button type="button" class="rw-util-btn" onclick={onGoCalendar}>
                <CalendarDays size={13} aria-hidden="true" /> Calendar
              </button>
            {/if}
          </div>
        </div>
      {:else if run.status === 'active' && run.completedRegularSlots >= 82}
        <h2 id="rw-next-title" class="rw-card-title">Postseason Awaits</h2>
        <p class="rw-empty-copy">
          The bracket is catching up around your series. Advance to sync other matchups and set your
          next game.
        </p>
        <div class="rw-mc-actions">
          <Button tone="primary" loading={simulating} onclick={onSimPlayoff}>
            <Play size={16} aria-hidden="true" /> Advance Postseason
          </Button>
        </div>
      {:else}
        <h2 id="rw-next-title" class="rw-card-title">Season Complete</h2>
        <p class="rw-empty-copy">
          Open the season report for the awards ceremony, fidelity grade, and Real vs Sim ledger.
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
            <span>{progress?.completed ?? 0} / {progress?.total ?? 1}</span>
          </div>
          <Meter
            value={progress?.completed ?? 0}
            max={Math.max(1, progress?.total ?? 1)}
            ariaLabel="Simulation progress"
            tone="primary"
            size="sm"
          />
          {#if progress?.latest}
            <p class="rw-sim-progress-latest">
              G{progress.latest.slot}: {progress.latest.won ? 'W' : 'L'} vs
              {progress.latest.opponentAbbreviation} · {progress.latest.userPoints}–{progress.latest
                .opponentPoints}
            </p>
          {/if}
        </div>
      {/if}
    </section>

    <!-- Broadcast Last Game Box Score Card -->
    {#if latestGame !== null && latestResult !== null && latestOpponent !== null && !simulating}
      {@const userHome = latestGame.homeTeamId === scenario.teamId}
      {@const userQuarters = userHome ? latestGame.home.quarters : latestGame.away.quarters}
      {@const oppQuarters = userHome ? latestGame.away.quarters : latestGame.home.quarters}
      <section
        class="rw-panel rw-last"
        data-won={latestResult.won ? 'true' : 'false'}
        aria-label="Most recent game"
      >
        <div class="rw-last-head">
          <div class="rw-last-title-row">
            <span class="rw-wl-pill" data-won={latestResult.won ? 'true' : 'false'}>
              {latestResult.won ? 'WIN' : 'LOSS'}
            </span>
            <span class="rw-kicker">
              LAST GAME · {latestGame.phase === 'playoff' ? 'PLAYOFFS' : `GAME ${latestGame.slot}`}
              {#if latestGame.overtimePeriods > 0}
                · {latestGame.overtimePeriods}OT{/if}
            </span>
          </div>
          <div class="rw-last-score-inline">
            <RewriteTeamLogo team={userTeam} seasonKey={scenario.seasonKey} size="sm" />
            <strong class:rw-dim-score={!latestResult.won}>{latestResult.userPoints}</strong>
            <span class="rw-score-sep">–</span>
            <strong class:rw-dim-score={latestResult.won}>{latestResult.opponentPoints}</strong>
            <RewriteTeamLogo team={latestOpponent} seasonKey={scenario.seasonKey} size="sm" />
          </div>
        </div>

        <!-- Clean Box-Score Linescore Table -->
        <div class="rw-linescore-wrap">
          <table class="rw-linescore">
            <thead>
              <tr>
                <th scope="col">TEAM</th>
                {#each userQuarters as _, i (i)}
                  <th scope="col">{i < 4 ? `Q${i + 1}` : `OT${i - 3}`}</th>
                {/each}
                <th scope="col" class="rw-ls-total">T</th>
              </tr>
            </thead>
            <tbody>
              <tr class:rw-ls-win={latestResult.won}>
                <th scope="row">{userTeam.abbreviation}</th>
                {#each userQuarters as pts, i (i)}
                  <td>{pts}</td>
                {/each}
                <td class="rw-ls-total">{latestResult.userPoints}</td>
              </tr>
              <tr class:rw-ls-win={!latestResult.won}>
                <th scope="row">{latestOpponent.abbreviation}</th>
                {#each oppQuarters as pts, i (i)}
                  <td>{pts}</td>
                {/each}
                <td class="rw-ls-total">{latestResult.opponentPoints}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {#if latestStars.length > 0}
          <div class="rw-last-performers">
            {#each latestStars as star (star.playerId)}
              {@const found = findPlayer(scenario, star.playerId)?.player ?? null}
              <div class="rw-perf-chip">
                {#if found}
                  <RewritePlayerFace player={found} size="sm" ring="soft" />
                {/if}
                <div class="rw-perf-copy">
                  <strong>{star.displayName}</strong>
                  <span>{star.line}</span>
                </div>
              </div>
            {/each}
          </div>
        {/if}
      </section>
    {/if}

    <!-- History Pace Line -->
    <section class="rw-panel" aria-labelledby="rw-ledger-title">
      <div class="rw-panel-head">
        <div>
          <p class="rw-kicker">HISTORY TRACKER</p>
          <h3 id="rw-ledger-title" class="rw-card-title">Pace vs Real {scenario.seasonKey}</h3>
        </div>
        <span
          class="rw-pace-delta"
          data-sign={tracker.delta > 0.5 ? 'up' : tracker.delta < -0.5 ? 'down' : 'even'}
        >
          {#if tracker.gamesPlayed === 0}
            0G
          {:else}
            {formatSigned(tracker.delta)}W VS REAL
          {/if}
        </span>
      </div>

      <div class="rw-ledger">
        <div class="rw-ledger-row">
          <div class="rw-ledger-meta">
            <span>YOU · {userTeam.abbreviation}</span>
            <strong>{tracker.wins}–{tracker.losses}</strong>
          </div>
          <div class="rw-ledger-track">
            <span class="rw-ledger-fill rw-ledger-sim" style:width={`${simFill}%`}></span>
            <i class="rw-ledger-mark" style:left={`${realMarker}%`}></i>
          </div>
          <span class="rw-ledger-sub">
            {tracker.gamesPlayed === 0
              ? 'Season not started'
              : `Pacing ${Math.round(tracker.winPace)} wins`}
          </span>
        </div>

        <div class="rw-ledger-row">
          <div class="rw-ledger-meta">
            <span class="rw-gold">REAL {scenario.seasonKey}</span>
            <strong class="rw-gold">{tracker.realWins}–{tracker.realLosses}</strong>
          </div>
          <div class="rw-ledger-track">
            <span class="rw-ledger-fill rw-ledger-real" style:width={`${realMarker}%`}></span>
          </div>
        </div>
      </div>
    </section>

    {#if showBracket}
      <section class="rw-panel" aria-labelledby="rw-bracket-title">
        <div class="rw-panel-head">
          <div>
            <p class="rw-kicker">POSTSEASON</p>
            <h3 id="rw-bracket-title" class="rw-card-title">Playoff Bracket</h3>
          </div>
        </div>
        <RewriteBracket
          {scenario}
          series={run.playoffs.series}
          championTeamId={run.playoffs.championTeamId}
        />
      </section>
    {/if}

    <!-- Season Story Ledger -->
    <section class="rw-panel" aria-labelledby="rw-story-title">
      <div class="rw-panel-head">
        <div>
          <p class="rw-kicker">SEASON WIRE</p>
          <h3 id="rw-story-title" class="rw-card-title">Recent Headlines</h3>
        </div>
      </div>
      {#if moments.length === 0}
        <p class="rw-empty-copy">
          Comebacks, breakouts, streaks, and record-chase nights collect here as the season unfolds.
        </p>
      {:else}
        <ul class="rw-story-list">
          {#each moments as moment (moment.gameId + moment.kind + moment.title)}
            <li class="rw-story-item">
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

  <!-- RIGHT BROADCAST RAIL -->
  <aside class="rw-ov-side">
    <!-- Last 10 Compact Form -->
    <section class="rw-panel" aria-labelledby="rw-form-title">
      <div class="rw-panel-head">
        <div>
          <p class="rw-kicker">RECENT FORM · LAST 10</p>
          <h3 id="rw-form-title" class="rw-card-title rw-form-big">
            {lastTen.wins}–{lastTen.losses}
          </h3>
        </div>
      </div>
      {#if recent.length === 0}
        <p class="rw-empty-copy">No games played yet.</p>
      {:else}
        <div class="rw-form-strip" aria-label="Recent results">
          {#each [...recent].reverse() as game (game.gameId)}
            {@const result = userGameResult(game, scenario.teamId)}
            {#if result}
              <span
                class="rw-form-dot"
                data-won={result.won ? 'true' : 'false'}
                title={`${result.userPoints}–${result.opponentPoints}`}
              >
                {result.won ? 'W' : 'L'}
              </span>
            {/if}
          {/each}
        </div>
        <ul class="rw-form-list">
          {#each recent.slice(0, 5) as game (game.gameId)}
            {@const result = userGameResult(game, scenario.teamId)}
            {@const oppId = game.homeTeamId === scenario.teamId ? game.awayTeamId : game.homeTeamId}
            {@const opp = teamOf(scenario, oppId)}
            {#if result}
              <li data-won={result.won ? 'true' : 'false'}>
                <RewriteTeamLogo team={opp} seasonKey={scenario.seasonKey} size="xs" />
                <span class="rw-form-opp">
                  <em>{game.homeTeamId === scenario.teamId ? 'vs' : '@'}</em>
                  {opp.abbreviation}
                </span>
                <span class="rw-form-score" data-won={result.won ? 'true' : 'false'}>
                  <b>{result.won ? 'W' : 'L'}</b>
                  {result.userPoints}–{result.opponentPoints}
                </span>
              </li>
            {/if}
          {/each}
        </ul>
      {/if}
    </section>

    <!-- Live Award Board WITH Player Portraits! -->
    <section class="rw-panel" aria-labelledby="rw-awards-title">
      <div class="rw-panel-head">
        <div>
          <p class="rw-kicker">LIVE RACES</p>
          <h3 id="rw-awards-title" class="rw-card-title">Award Board</h3>
        </div>
        <Trophy size={16} class="rw-head-glyph" aria-hidden="true" />
      </div>
      <div class="rw-race-list">
        {#each featuredAwards as award (award.id)}
          {@const leader = award.winner ?? award.candidates[0] ?? null}
          {#if leader}
            {@const face = findPlayer(scenario, leader.playerId)?.player ?? null}
            <div class="rw-race-item" data-user={leader.isUserTeam ? 'true' : undefined}>
              <div class="rw-race-face">
                {#if face}
                  <RewritePlayerFace
                    player={face}
                    size="sm"
                    ring={leader.isUserTeam ? 'lime' : 'soft'}
                  />
                {/if}
              </div>
              <div class="rw-race-copy">
                <div class="rw-race-head">
                  <span class="rw-race-label">{award.title}</span>
                  {#if leader.isUserTeam}
                    <span class="rw-race-you">YOUR TEAM</span>
                  {/if}
                </div>
                <p class="rw-race-name">{leader.displayName}</p>
                <p class="rw-race-stat">{leader.statLine}</p>
              </div>
            </div>
          {/if}
        {/each}
      </div>
      <button type="button" class="rw-panel-cta" onclick={onGoLeague}>
        <span>ALL AWARDS &amp; LEADERS</span>
        <ChevronRight size={14} aria-hidden="true" />
      </button>
    </section>

    <!-- Standings Snapshot -->
    <section class="rw-panel" aria-labelledby="rw-standings-title">
      <div class="rw-panel-head">
        <div>
          <p class="rw-kicker">
            {scenario.conference === 'east' ? 'EASTERN' : 'WESTERN'} CONFERENCE
          </p>
          <h3 id="rw-standings-title" class="rw-card-title">Standings</h3>
        </div>
      </div>
      <div class="rw-st-table" role="table" aria-label="Conference standings snapshot">
        <div class="rw-st-row rw-st-head" role="row">
          <span role="columnheader">#</span>
          <span role="columnheader">TEAM</span>
          <span role="columnheader">SIM</span>
          <span role="columnheader" class="rw-gold">REAL</span>
        </div>
        {#each standingsSnapshot as row (row.teamId)}
          <div
            class="rw-st-row"
            role="row"
            data-user={row.isUserTeam ? 'true' : undefined}
            data-cutoff={row.seed === 8 ? 'true' : undefined}
          >
            <span role="cell" class="rw-st-seed">{row.seed}</span>
            <span role="cell" class="rw-st-team">
              <RewriteTeamLogo
                team={teamOf(scenario, row.teamId)}
                seasonKey={scenario.seasonKey}
                size="xs"
              />
              <strong>{row.abbreviation}</strong>
            </span>
            <span role="cell" class="rw-st-sim">{row.wins}–{row.losses}</span>
            <span role="cell" class="rw-st-real">{row.realWins}–{row.realLosses}</span>
          </div>
        {/each}
      </div>
      <button type="button" class="rw-panel-cta" onclick={onGoLeague}>
        <span>FULL STANDINGS</span>
        <ChevronRight size={14} aria-hidden="true" />
      </button>
    </section>

    <!-- Team Condition Summary -->
    <section class="rw-panel" aria-labelledby="rw-training-title">
      <div class="rw-panel-head">
        <div>
          <p class="rw-kicker">TEAM CONDITION</p>
          <h3 id="rw-training-title" class="rw-card-title rw-cond-title">
            {trainingLabel(userHealth?.trainingLoad ?? 0)}
          </h3>
        </div>
      </div>
      <div class="rw-cond-grid">
        <div class="rw-cond-cell">
          <span>IDENTITY FIT</span>
          <strong>{Math.round(run.identityFit)}%</strong>
        </div>
        <div class="rw-cond-cell">
          <span>MASTERY</span>
          <strong>{Math.round(run.playbookMastery)}%</strong>
        </div>
        <div class="rw-cond-cell">
          <span>LOAD</span>
          <strong>{Math.round(userHealth?.trainingLoad ?? 0)}/100</strong>
        </div>
        <div class="rw-cond-cell">
          <span>SYSTEM</span>
          <strong class="rw-cond-sys">{systemName(run.coaching.systemId)}</strong>
        </div>
      </div>
      <button type="button" class="rw-panel-cta" onclick={onGoCoaching}>
        <span>OPEN COACHING</span>
        <ChevronRight size={14} aria-hidden="true" />
      </button>
    </section>
  </aside>
</div>

<style>
  .rw-kicker {
    margin: 0;
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .rw-gold {
    color: var(--rw-real) !important;
  }

  .rw-ov {
    display: grid;
    gap: 0.85rem;
    color: var(--rw-ink);
  }

  @media (min-width: 1024px) {
    .rw-ov {
      grid-template-columns: minmax(0, 1.62fr) minmax(19rem, 0.92fr);
      align-items: start;
    }
  }

  .rw-ov-main,
  .rw-ov-side {
    display: grid;
    gap: 0.85rem;
    min-width: 0;
  }

  /* Shared Clean Broadcast Panel */
  .rw-panel {
    min-width: 0;
    padding: 0.95rem 1rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.25rem;
    background: var(--rw-bg-elev);
  }

  .rw-panel-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 0.75rem;
  }

  .rw-card-title {
    margin: 0.15rem 0 0;
    color: var(--rw-ink);
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1;
    text-transform: uppercase;
  }

  :global(.rw-head-glyph) {
    color: var(--rw-real);
    opacity: 0.85;
  }

  .rw-empty-copy {
    margin: 0;
    color: var(--rw-muted);
    font-size: 0.78rem;
    line-height: 1.5;
  }

  /* HERO MATCHUP CARD */
  .rw-matchup-card {
    display: grid;
    gap: 0.95rem;
    padding: 1rem 1.1rem;
    border: 1px solid var(--rw-line-strong);
    border-top: 3px solid #1968b8;
    border-radius: 0.28rem;
    background:
      radial-gradient(60% 80% at 8% 0%, rgb(25 104 184 / 0.16) 0%, transparent 65%),
      linear-gradient(180deg, #1a1c24 0%, #13141a 100%);
  }

  .rw-matchup-card[data-venue='away'] {
    border-top-color: #b91c43;
    background:
      radial-gradient(60% 80% at 92% 0%, rgb(185 28 67 / 0.18) 0%, transparent 65%),
      linear-gradient(180deg, #1a1c24 0%, #13141a 100%);
  }

  .rw-mc-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem;
  }

  .rw-mc-eyebrow {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .rw-mc-badge {
    padding: 0.14rem 0.45rem;
    border-radius: 0.14rem;
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    background: #1968b8;
    color: #ffffff;
  }

  .rw-mc-badge[data-venue='away'] {
    background: #b91c43;
  }

  .rw-mc-meta,
  .rw-mc-seed {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.06em;
  }

  /* Broadcast Versus Banner */
  .rw-mc-versus {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 0.75rem;
    padding: 0.75rem 0.85rem;
    border: 1px solid var(--rw-line-soft);
    border-radius: 0.22rem;
    background: rgb(10 11 15 / 0.55);
  }

  .rw-mc-side {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
  }

  .rw-mc-side-opp {
    justify-content: flex-end;
  }

  .rw-mc-side-copy {
    display: grid;
    min-width: 0;
    line-height: 1.08;
  }

  .rw-mc-side-copy-right {
    justify-items: end;
    text-align: right;
  }

  .rw-mc-abbr {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-mc-name {
    font-family: var(--font-display);
    font-size: clamp(1.1rem, 2.3vw, 1.55rem);
    font-weight: 800;
    text-transform: uppercase;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  @media (max-width: 560px) {
    .rw-mc-name {
      display: none;
    }
    .rw-mc-abbr {
      color: #ffffff;
      font-family: var(--font-display);
      font-size: 1.35rem;
      line-height: 1;
    }
  }

  .rw-mc-rec {
    margin-top: 0.16rem;
    color: #dcdfe6;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
  }

  .rw-mc-center {
    display: grid;
    place-items: center;
  }

  .rw-mc-vs {
    padding: 0.2rem 0.48rem;
    border: 1px solid var(--rw-line-strong);
    border-radius: 0.16rem;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  /* Head-to-Head Tug-of-War Bars */
  .rw-h2h {
    display: grid;
    gap: 0.52rem;
    padding: 0.75rem 0.9rem;
    border: 1px solid var(--rw-line-soft);
    border-radius: 0.22rem;
    background: #111218;
  }

  .rw-h2h-row {
    display: grid;
    grid-template-columns: 3.4rem minmax(0, 1fr) 3.4rem;
    align-items: center;
    gap: 0.75rem;
  }

  .rw-h2h-val {
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: var(--rw-muted);
    line-height: 1;
  }

  .rw-h2h-val-r {
    text-align: right;
  }

  .rw-h2h-val[data-lead='true'] {
    color: #ffffff;
  }

  .rw-h2h-mid {
    display: grid;
    gap: 0.22rem;
  }

  .rw-h2h-label {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-align: center;
  }

  .rw-h2h-bar {
    position: relative;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    height: 0.42rem;
    border-radius: 999px;
    overflow: hidden;
  }

  .rw-h2h-bar::after {
    content: '';
    position: absolute;
    left: 50%;
    top: -1px;
    bottom: -1px;
    width: 2px;
    background: rgb(255 255 255 / 0.35);
    transform: translateX(-50%);
  }

  .rw-h2h-left,
  .rw-h2h-right {
    display: block;
    height: 100%;
    background: #252834;
    border-radius: 999px;
    transition: width 240ms ease;
  }

  .rw-h2h-left {
    justify-self: end;
  }

  .rw-h2h-right {
    justify-self: start;
  }

  .rw-h2h-left[data-lead='true'] {
    background: var(--rw-lime);
  }

  .rw-h2h-right[data-lead='true'] {
    background: #60a5fa;
  }

  /* Connected Emphasis Bar */
  .rw-emp {
    display: grid;
    gap: 0.45rem;
  }

  .rw-emp-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.3rem 0.7rem;
  }

  .rw-emp-title {
    color: var(--rw-ink);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-emp-hint {
    color: var(--rw-muted);
    font-size: 0.72rem;
  }

  .rw-inline-reset {
    margin-left: auto;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--rw-lime);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    text-transform: uppercase;
    cursor: pointer;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .rw-emp-bar {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.16rem;
    padding: 0.2rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.24rem;
    background: #0d0e13;
  }

  @media (max-width: 640px) {
    .rw-emp-bar {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .rw-emp-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.08rem;
    min-height: 2.35rem;
    padding: 0.32rem 0.4rem;
    border: 0;
    border-radius: 0.16rem;
    background: transparent;
    color: var(--rw-muted);
    font-family: var(--font-display);
    font-size: 0.8rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    line-height: 1.05;
    text-transform: uppercase;
    cursor: pointer;
    transition:
      background-color 120ms ease,
      color 120ms ease;
  }

  .rw-emp-btn:hover:not([data-active='true']) {
    background: rgb(255 255 255 / 0.06);
    color: #f8f9fb;
  }

  .rw-emp-btn[data-active='true'] {
    background: #d4f536;
    color: #0b0d10;
  }

  .rw-emp-def {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.45rem;
    font-style: normal;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-emp-btn[data-active='true'] .rw-emp-def {
    color: rgb(11 13 16 / 0.65);
  }

  /* Rest Banner */
  .rw-rest-banner {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0;
    padding: 0.52rem 0.7rem;
    border-left: 3px solid var(--rw-warn);
    border-radius: 0.16rem;
    background: rgb(245 158 11 / 0.1);
    color: #fcd34d;
    font-size: 0.74rem;
    line-height: 1.4;
  }

  /* Matchup Action Bar */
  .rw-mc-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem 1rem;
    padding-top: 0.25rem;
  }

  .rw-mc-sim-group {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .rw-mc-util-group {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }

  .rw-util-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.32rem;
    min-height: 2.15rem;
    padding: 0.32rem 0.6rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.2rem;
    background: transparent;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
    transition:
      color 120ms ease,
      border-color 120ms ease;
  }

  .rw-util-btn:hover {
    color: #ffffff;
    border-color: var(--rw-line-strong);
  }

  /* Sim Progress */
  .rw-sim-progress {
    display: grid;
    gap: 0.4rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid rgb(212 245 54 / 0.3);
    border-radius: 0.2rem;
    background: #0d0e13;
  }

  .rw-sim-progress-head {
    display: flex;
    justify-content: space-between;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    color: #dcdfe6;
  }

  .rw-sim-progress-latest {
    margin: 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
  }

  /* Last Game Box Score Card */
  .rw-last {
    display: grid;
    gap: 0.75rem;
    border-left: 3px solid var(--rw-good);
  }

  .rw-last[data-won='false'] {
    border-left-color: var(--rw-bad);
  }

  .rw-last-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
  }

  .rw-last-title-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .rw-wl-pill {
    padding: 0.14rem 0.45rem;
    border-radius: 0.14rem;
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-wl-pill[data-won='true'] {
    background: #16a34a;
    color: #ffffff;
  }

  .rw-wl-pill[data-won='false'] {
    background: #b91c1c;
    color: #ffffff;
  }

  .rw-last-score-inline {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    font-family: var(--font-display);
    font-size: 1.55rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .rw-dim-score {
    color: var(--rw-dim);
  }

  .rw-score-sep {
    color: var(--rw-dim);
    font-size: 0.9em;
  }

  .rw-linescore-wrap {
    overflow-x: auto;
    border: 1px solid var(--rw-line-soft);
    border-radius: 0.2rem;
    background: #111218;
  }

  .rw-linescore {
    width: 100%;
    border-collapse: collapse;
    font-family: var(--font-mono);
    font-size: 0.64rem;
    font-variant-numeric: tabular-nums;
  }

  .rw-linescore th,
  .rw-linescore td {
    padding: 0.4rem 0.55rem;
    text-align: center;
    border-bottom: 1px solid var(--rw-line-soft);
  }

  .rw-linescore tbody tr:last-child th,
  .rw-linescore tbody tr:last-child td {
    border-bottom: 0;
  }

  .rw-linescore thead th {
    color: var(--rw-dim);
    font-size: 0.54rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-linescore th:first-child {
    text-align: left;
    color: var(--rw-ink);
    font-weight: 800;
  }

  .rw-linescore td {
    color: var(--rw-muted);
  }

  .rw-linescore tr.rw-ls-win td {
    color: #ffffff;
  }

  .rw-ls-total {
    font-weight: 800 !important;
    color: #ffffff !important;
    border-left: 1px solid var(--rw-line-soft);
  }

  .rw-last-performers {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .rw-perf-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0.6rem 0.35rem 0.35rem;
    border: 1px solid var(--rw-line-soft);
    border-radius: 0.22rem;
    background: #111218;
  }

  .rw-perf-copy {
    display: grid;
    line-height: 1.18;
  }

  .rw-perf-copy strong {
    font-size: 0.74rem;
    font-weight: 700;
    color: #f8f9fb;
  }

  .rw-perf-copy span {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.54rem;
  }

  /* Pace Line */
  .rw-pace-delta {
    padding: 0.16rem 0.42rem;
    border-radius: 0.14rem;
    background: #232632;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 800;
  }

  .rw-pace-delta[data-sign='up'] {
    background: rgb(34 197 94 / 0.16);
    color: #4ade80;
  }

  .rw-pace-delta[data-sign='down'] {
    background: rgb(239 68 68 / 0.16);
    color: #f87171;
  }

  .rw-ledger {
    display: grid;
    gap: 0.7rem;
  }

  .rw-ledger-row {
    display: grid;
    gap: 0.28rem;
  }

  .rw-ledger-meta {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    color: var(--rw-muted);
  }

  .rw-ledger-meta strong {
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 800;
    color: #ffffff;
    line-height: 1;
  }

  .rw-ledger-track {
    position: relative;
    height: 0.45rem;
    border-radius: 999px;
    background: #252834;
  }

  .rw-ledger-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
  }

  .rw-ledger-sim {
    background: linear-gradient(90deg, #94e829, #d4f536);
  }

  .rw-ledger-real {
    background: #f5b82e;
  }

  .rw-ledger-mark {
    position: absolute;
    top: -0.18rem;
    bottom: -0.18rem;
    width: 2px;
    background: #f5b82e;
    box-shadow: 0 0 0 2px #16171d;
  }

  .rw-ledger-sub {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.54rem;
  }

  /* Headlines */
  .rw-story-list {
    display: grid;
    gap: 0.6rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-story-item {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.65rem;
    align-items: start;
    padding-bottom: 0.55rem;
    border-bottom: 1px solid var(--rw-line-soft);
  }

  .rw-story-item:last-child {
    padding-bottom: 0;
    border-bottom: 0;
  }

  .rw-story-tag {
    padding: 0.16rem 0.36rem;
    border-radius: 0.14rem;
    background: #232632;
    color: var(--rw-lime);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 800;
    white-space: nowrap;
  }

  .rw-story-title {
    margin: 0;
    font-size: 0.8rem;
    font-weight: 700;
    color: #f8f9fb;
  }

  .rw-story-detail {
    margin: 0.12rem 0 0;
    color: var(--rw-muted);
    font-size: 0.72rem;
  }

  /* RIGHT RAIL: FORM */
  .rw-form-big {
    font-size: 1.7rem;
  }

  .rw-form-strip {
    display: grid;
    grid-template-columns: repeat(10, minmax(0, 1fr));
    gap: 0.22rem;
    margin-bottom: 0.75rem;
  }

  .rw-form-dot {
    display: grid;
    place-items: center;
    height: 1.3rem;
    border-radius: 0.14rem;
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 800;
  }

  .rw-form-dot[data-won='true'] {
    background: #16a34a;
    color: #ffffff;
  }

  .rw-form-dot[data-won='false'] {
    background: rgb(239 68 68 / 0.26);
    color: #fca5a5;
  }

  .rw-form-list {
    display: grid;
    gap: 0.28rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-form-list li {
    display: grid;
    grid-template-columns: 1.45rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.5rem;
    padding: 0.32rem 0.45rem;
    border-left: 2px solid #2e3240;
    border-radius: 0.14rem;
    background: #111218;
  }

  .rw-form-list li[data-won='true'] {
    border-left-color: #22c55e;
  }

  .rw-form-list li[data-won='false'] {
    border-left-color: #dc2626;
  }

  .rw-form-opp {
    font-family: var(--font-display);
    font-size: 0.92rem;
    font-weight: 800;
    letter-spacing: 0.03em;
  }

  .rw-form-opp em {
    margin-right: 0.22rem;
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-style: normal;
  }

  .rw-form-score {
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: #dcdfe6;
  }

  .rw-form-score[data-won='true'] b {
    color: #4ade80;
    margin-right: 0.25rem;
  }

  .rw-form-score[data-won='false'] b {
    color: #f87171;
    margin-right: 0.25rem;
  }

  /* AWARD BOARD WITH FACES */
  .rw-race-list {
    display: grid;
    gap: 0.5rem;
  }

  .rw-race-item {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    padding: 0.48rem 0.55rem;
    border: 1px solid var(--rw-line-soft);
    border-radius: 0.22rem;
    background: #111218;
  }

  .rw-race-item[data-user='true'] {
    border-color: rgb(212 245 54 / 0.4);
    background: rgb(212 245 54 / 0.06);
  }

  .rw-race-copy {
    min-width: 0;
    flex: 1;
  }

  .rw-race-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem;
  }

  .rw-race-label {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .rw-race-you {
    padding: 0.08rem 0.28rem;
    border-radius: 0.12rem;
    background: var(--rw-lime);
    color: #0b0d10;
    font-family: var(--font-mono);
    font-size: 0.46rem;
    font-weight: 800;
  }

  .rw-race-name {
    margin: 0.12rem 0 0;
    font-family: var(--font-display);
    font-size: 1.08rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-race-stat {
    margin: 0.16rem 0 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* STANDINGS MINI */
  .rw-st-table {
    display: grid;
    gap: 1px;
    overflow: hidden;
    border: 1px solid var(--rw-line-soft);
    border-radius: 0.2rem;
    background: var(--rw-line-soft);
  }

  .rw-st-row {
    display: grid;
    grid-template-columns: 1.4rem minmax(0, 1fr) 3rem 3rem;
    align-items: center;
    gap: 0.4rem;
    padding: 0.38rem 0.5rem;
    background: #111218;
    font-family: var(--font-mono);
    font-size: 0.6rem;
    text-align: right;
  }

  .rw-st-head {
    color: var(--rw-dim);
    font-size: 0.5rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-st-row[data-user='true'] {
    background: rgb(212 245 54 / 0.14);
    box-shadow: inset 3px 0 0 var(--rw-lime);
    color: #ffffff;
  }

  .rw-st-row[data-cutoff='true'] {
    box-shadow: inset 0 -1.5px 0 rgb(245 184 46 / 0.48);
  }

  .rw-st-seed {
    color: var(--rw-dim);
    text-align: center;
  }

  .rw-st-team {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    text-align: left;
  }

  .rw-st-team strong {
    font-family: var(--font-display);
    font-size: 0.88rem;
    font-weight: 800;
    letter-spacing: 0.04em;
  }

  .rw-st-sim {
    color: #f8f9fb;
    font-weight: 700;
  }

  .rw-st-real {
    color: var(--rw-real);
    font-weight: 700;
  }

  /* CONDITION */
  .rw-cond-title {
    font-size: 1.15rem;
  }

  .rw-cond-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem;
  }

  .rw-cond-cell {
    display: grid;
    gap: 0.1rem;
    padding: 0.45rem 0.55rem;
    border: 1px solid var(--rw-line-soft);
    border-radius: 0.18rem;
    background: #111218;
  }

  .rw-cond-cell span {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-cond-cell strong {
    font-family: var(--font-display);
    font-size: 1.1rem;
    font-weight: 800;
    line-height: 1.05;
  }

  .rw-cond-sys {
    font-size: 0.88rem !important;
  }

  /* Panel Footer CTA */
  .rw-panel-cta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    margin-top: 0.7rem;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--rw-line-soft);
    border-radius: 0.2rem;
    background: #111218;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    letter-spacing: 0.07em;
    cursor: pointer;
    transition:
      background-color 120ms ease,
      color 120ms ease,
      border-color 120ms ease;
  }

  .rw-panel-cta:hover {
    background: #1f222d;
    border-color: var(--rw-line-strong);
    color: #ffffff;
  }
</style>
