<script lang="ts">
  import { Clock, ShieldAlert, ShieldCheck } from '@lucide/svelte';
  import type { HoopRushManifest, PlayerBoxScore, TeamResult } from '@hoop-rush/data-contracts';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import PlayerStatsTable from '#lib/components/PlayerStatsTable.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { BadgeTone } from '#lib/components/ui/types.js';
  import {
    nextPlayerStatsSort,
    sortPlayerStatRows,
    type PlayerStatColumn,
    type PlayerStatsSort,
    type PlayerStatsTotals,
  } from '#lib/components/player-stats-table.js';
  import { SLOT_LABELS } from '#lib/player-positions.js';
  import { initialsOf } from '#lib/branding.js';
  import { usagePct, usagePossessions } from '#lib/format.js';
  import { gamecastTeamOf } from './gamecast-broadcast-view';
  import { gamecastBoxScoreColumns, gamecastBoxScoreTotals } from './gamecast-box-score.js';
  import type {
    GamecastParticipantId,
    GamecastPlayer,
    GamecastRecordedGame,
    GamecastSeries,
    GamecastVerification,
  } from './gamecast-types';

  let {
    output,
    series = null,
    seasonBroadcast = false,
    localParticipantId,
    verification = null,
    readyCountdownMs,
    localReady,
    opponentReady = false,
    onready,
    awaitingContinue = false,
    oncontinue = () => {},
    onreplay = null,
    players = {},
    manifest = null,
    showSeries = true,
  }: {
    output: GamecastRecordedGame;
    series?: GamecastSeries | null;
    seasonBroadcast?: boolean;
    localParticipantId: GamecastParticipantId;
    /** Null for local/single-player recaps that have no peer verification. */
    verification?: GamecastVerification | null;
    readyCountdownMs: number | null;
    localReady: boolean;
    opponentReady?: boolean;
    onready: () => void;
    awaitingContinue?: boolean;
    oncontinue?: () => void;
    /** Local-only rewatch; never repeats the room's ready/continue action. */
    onreplay?: (() => void) | null;
    players?: Record<string, GamecastPlayer>;
    manifest?: HoopRushManifest | null;
    showSeries?: boolean;
  } = $props();

  function playerOf(playerId: string): GamecastPlayer | null {
    return players[playerId] ?? null;
  }

  function nameOf(playerId: string): string {
    return playerOf(playerId)?.displayName ?? playerId.replace(/^p-/, '#').slice(0, 7);
  }

  function formatCountdown(ms: number): string {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return `${String(minutes)}:${String(seconds).padStart(2, '0')}`;
  }

  interface TeamPanel {
    key: 'local' | 'opponent';
    label: string;
    side: 'home' | 'away';
    team: TeamResult;
    won: boolean;
    topPoints: number;
  }

  const localSide = $derived(gamecastTeamOf(output, localParticipantId));
  const localTeam = $derived(localSide === 'home' ? output.result.home : output.result.away);
  const opponentTeam = $derived(localSide === 'home' ? output.result.away : output.result.home);
  const localWon = $derived(output.result.winner === localSide);
  const localSeriesWins = $derived(
    series === null ? 0 : localParticipantId === 'p1' ? series.p1Wins : series.p2Wins,
  );
  const opponentSeriesWins = $derived(
    series === null ? 0 : localParticipantId === 'p1' ? series.p2Wins : series.p1Wins,
  );
  const championIsLocal = $derived(series?.champion === localParticipantId);
  const seriesOver = $derived(!seasonBroadcast && series?.champion != null);

  const panels = $derived.by((): TeamPanel[] => [
    {
      key: 'local',
      label: 'You',
      side: localSide,
      team: localTeam,
      won: localWon,
      topPoints: Math.max(0, ...localTeam.players.map((player) => player.points)),
    },
    {
      key: 'opponent',
      label: 'Opponent',
      side: localSide === 'home' ? 'away' : 'home',
      team: opponentTeam,
      won: !localWon,
      topPoints: Math.max(0, ...opponentTeam.players.map((player) => player.points)),
    },
  ]);

  type GamecastBoxRow = PlayerBoxScore & { slotIndex: number; teamUsage: number };

  // Minutes lead by default so playing-time hierarchy is obvious at a glance.
  let sort = $state<PlayerStatsSort>({ key: 'minutes', dir: 'desc' });

  const boxColumns: readonly PlayerStatColumn<GamecastBoxRow>[] = [
    { key: 'minutes', label: 'MIN', value: (row) => row.minutes, sortValue: (row) => row.minutes },
    ...(gamecastBoxScoreColumns([
      'points',
      'rebounds',
      'assists',
      'turnovers',
      'fieldGoals',
      'threes',
      'freeThrows',
      'trueShootingPct',
    ]) as PlayerStatColumn<GamecastBoxRow>[]),
    {
      key: 'usagePct',
      label: 'USG%',
      value: (row) =>
        usagePct(
          usagePossessions(row.fieldGoals.attempted, row.freeThrows.attempted, row.turnovers),
          row.teamUsage,
        ),
      sortValue: (row) =>
        row.teamUsage <= 0
          ? Number.NEGATIVE_INFINITY
          : usagePossessions(row.fieldGoals.attempted, row.freeThrows.attempted, row.turnovers) /
            row.teamUsage,
    },
  ];

  function rowsOf(panel: TeamPanel): GamecastBoxRow[] {
    const teamUsage = panel.team.players.reduce(
      (total, player) =>
        total +
        usagePossessions(
          player.fieldGoals.attempted,
          player.freeThrows.attempted,
          player.turnovers,
        ),
      0,
    );
    const rows = panel.team.players.map((player, slotIndex) => ({
      ...player,
      slotIndex,
      teamUsage,
    }));
    return sortPlayerStatRows(
      rows,
      boxColumns,
      sort,
      (left, right) => left.slotIndex - right.slotIndex,
    );
  }

  function totalsOf(panel: TeamPanel): PlayerStatsTotals<GamecastBoxRow> {
    return gamecastBoxScoreTotals({
      minutes: panel.team.players.reduce((total, player) => total + player.minutes, 0),
      points: panel.team.box.points,
      rebounds: panel.team.box.rebounds.total,
      assists: panel.team.box.assists,
      steals: panel.team.box.steals,
      blocks: panel.team.box.blocks,
      turnovers: panel.team.box.turnovers,
      fouls: panel.team.box.fouls,
      fieldGoals: panel.team.box.fieldGoals,
      threes: panel.team.box.threes,
      freeThrows: panel.team.box.freeThrows,
    }) as PlayerStatsTotals<GamecastBoxRow>;
  }

  const verificationView = $derived.by(
    (): { tone: string; badgeTone: BadgeTone; label: string; detail: string } | null => {
      if (verification === null) return null;
      if (verification === 'verified') {
        return {
          tone: 'verified',
          badgeTone: 'positive',
          label: 'Verified by both simulations',
          detail: 'Both players produced matching result digests for this game.',
        };
      }
      if (verification === 'mismatch') {
        return {
          tone: 'mismatch',
          badgeTone: 'negative',
          label: 'Verification mismatch',
          detail: 'The two simulations disagree, so this result cannot be confirmed.',
        };
      }
      return {
        tone: 'pending',
        badgeTone: 'primary',
        label: 'Waiting for opponent verification',
        detail: 'This result is provisional until both players confirm matching digests.',
      };
    },
  );

  const seriesMessage = $derived.by((): string => {
    if (seasonBroadcast) return 'The season resumes automatically.';
    if (!series) return 'Waiting for the series to update.';
    if (series.champion !== null) {
      return championIsLocal ? 'You won the series.' : 'Opponent won the series.';
    }
    if (verification === 'mismatch') return 'This result cannot be accepted.';
    if (series.currentGameNumber !== null && series.currentGameNumber > output.gameNumber) {
      return `Game ${series.currentGameNumber} is next.`;
    }
    if (awaitingContinue) return `Game ${output.gameNumber} is under review.`;
    if (series.currentGameNumber !== null) {
      return `Waiting for opponent to accept Game ${output.gameNumber}.`;
    }
    return 'Waiting for the series to update.';
  });

  const countdownLabel = $derived(
    readyCountdownMs === null ? null : formatCountdown(readyCountdownMs),
  );
  const nextGameNumber = $derived(
    series?.currentGameNumber !== null &&
      series?.currentGameNumber !== undefined &&
      series.currentGameNumber > output.gameNumber
      ? series.currentGameNumber
      : null,
  );
  const canReady = $derived(verification === 'verified' && nextGameNumber !== null);
  const readyLabel = $derived(
    localReady ? 'Ready' : nextGameNumber !== null ? `Ready for Game ${nextGameNumber}` : 'Ready',
  );
</script>

<Panel
  as="section"
  padding="none"
  class="grid overflow-clip"
  style="--ui-panel-bg: var(--color-surface-1); --ui-panel-line: var(--color-line-soft); --ui-panel-radius: var(--radius)"
  data-verification={verification}
>
  <header class="head">
    {#if onreplay !== null}
      <div class="head-replay">
        <Button size="sm" tone="secondary" onclick={onreplay}>Watch again</Button>
      </div>
    {/if}
    <p class="ui-label" data-tone="muted">
      {seasonBroadcast
        ? `Head-to-head · Game ${String(output.gameNumber)}`
        : `Game ${String(output.gameNumber)}`}{#if verification !== null}
        · {verification === 'verified' ? 'verified result' : 'provisional result'}{/if}
    </p>
    <h3>
      {#if verification === 'mismatch'}
        Simulations disagree
      {:else if localWon}
        You win Game {output.gameNumber}
      {:else}
        Opponent wins Game {output.gameNumber}
      {/if}
    </h3>
    <p class="score">
      <span data-score="local">{localTeam.box.points}</span>
      <span class="score-dash" aria-hidden="true">–</span>
      <span data-score="opponent">{opponentTeam.box.points}</span>
    </p>
    {#if !seasonBroadcast && showSeries}
      <p class="series">
        Series: You {localSeriesWins} <span aria-hidden="true">–</span>
        {opponentSeriesWins} Opp · {seriesMessage}
      </p>
    {/if}

    {#if verificationView !== null}
      <Badge
        tone={verificationView.badgeTone}
        class="mt-2"
        data-verification={verificationView.tone}
      >
        {#if verificationView.tone === 'verified'}
          <ShieldCheck size={14} aria-hidden="true" />
        {:else if verificationView.tone === 'mismatch'}
          <ShieldAlert size={14} aria-hidden="true" />
        {:else}
          <Clock size={14} aria-hidden="true" />
        {/if}
        <span>{verificationView.label}</span>
      </Badge>
      <p class="badge-detail">{verificationView.detail}</p>
    {/if}
    <div class="head-actions">
      {#if awaitingContinue}
        <Button tone="primary" onclick={oncontinue}>Continue</Button>
      {:else if !seasonBroadcast && !seriesOver && nextGameNumber !== null}
        <Button tone="primary" disabled={localReady || !canReady} onclick={onready}>
          {readyLabel}
        </Button>
      {/if}
    </div>
  </header>

  <div class="box-grid">
    {#each panels as panel (panel.key)}
      <section class="box" data-side={panel.side} aria-label={`${panel.label} box score`}>
        <header class="box-head">
          <span class="box-team" data-side={panel.side}>{panel.label}</span>
          <Badge tone={panel.won ? 'positive' : 'neutral'} data-won={panel.won}>
            {panel.won ? 'W' : 'L'}
          </Badge>
          <strong class="box-score">{panel.team.box.points}</strong>
        </header>
        <ul class="box-cards" aria-label={`${panel.label} player card stats`}>
          {#each rowsOf(panel) as row (row.playerId)}
            <li data-role="player-row">
              <div class="box-card-head">
                {#if manifest && playerOf(row.playerId)?.playerExternalId}
                  <PlayerFace
                    player={{
                      playerId: row.playerId,
                      playerExternalId: playerOf(row.playerId)?.playerExternalId ?? '',
                      altIds: playerOf(row.playerId)?.altIds,
                    }}
                    {manifest}
                    size="sm"
                    fallbackInitials={initialsOf(nameOf(row.playerId))}
                  />
                {:else}
                  <span class="ui-stats-player-fallback">{initialsOf(nameOf(row.playerId))}</span>
                {/if}
                <span class="min-w-0 flex-1">
                  <span class="block truncate font-display text-sm font-extrabold">
                    {nameOf(row.playerId)}
                  </span>
                  <span class="ui-micro">
                    {SLOT_LABELS[row.slotIndex] ?? ''}
                    {#if panel.topPoints > 0 && row.points === panel.topPoints}
                      · Top scorer{/if}
                  </span>
                </span>
                <strong class="font-display text-lg font-extrabold tabular-nums">
                  {row.points} PTS
                </strong>
              </div>
              <dl class="box-card-grid">
                {#each boxColumns as column (column.key)}
                  {#if column.key !== 'points'}
                    <div>
                      <dt>{column.label}</dt>
                      <dd>{column.value(row)}</dd>
                    </div>
                  {/if}
                {/each}
              </dl>
            </li>
          {/each}
        </ul>
        <div class="box-scroll">
          <PlayerStatsTable
            columns={boxColumns}
            rows={rowsOf(panel)}
            rowKey={(row) => row.playerId}
            totals={totalsOf(panel)}
            caption={`${panel.label} box score`}
            tableClass="min-w-[26rem] text-[0.72rem]"
            playerCellClass="ui-stats-player-cell"
            playerHeadCellClass="ui-stats-player-cell"
            playerTotalCellClass="ui-stats-player-cell"
            rowAttributes={() => ({ 'data-role': 'player-row' })}
            {sort}
            onSortChange={(column) => (sort = nextPlayerStatsSort(boxColumns, sort, column.key))}
          >
            {#snippet identity(row)}
              <span class="ui-stats-player">
                {#if manifest && playerOf(row.playerId)?.playerExternalId}
                  <PlayerFace
                    player={{
                      playerId: row.playerId,
                      playerExternalId: playerOf(row.playerId)?.playerExternalId ?? '',
                      altIds: playerOf(row.playerId)?.altIds,
                    }}
                    {manifest}
                    size="sm"
                    fallbackInitials={initialsOf(nameOf(row.playerId))}
                  />
                {:else}
                  <span class="ui-stats-player-fallback">{initialsOf(nameOf(row.playerId))}</span>
                {/if}
                <span class="ui-stats-player-text">
                  <span class="ui-stats-player-name">{nameOf(row.playerId)}</span>
                  <span class="ui-stats-player-meta">
                    {SLOT_LABELS[row.slotIndex] ?? ''}
                    {#if panel.topPoints > 0 && row.points === panel.topPoints}
                      <Badge tone="primary">Top scorer</Badge>
                    {/if}
                  </span>
                </span>
              </span>
            {/snippet}
          </PlayerStatsTable>
        </div>
      </section>
    {/each}
  </div>

  {#if seasonBroadcast || seriesOver || (!awaitingContinue && nextGameNumber !== null)}
    <footer class="ready">
      {#if seasonBroadcast}
        <p class="ready-line">Season resumes automatically.</p>
      {:else if seriesOver}
        <p class="ready-line">Series complete.</p>
      {:else if nextGameNumber !== null}
        <div class="ready-copy">
          <p class="ready-line">
            {#if localReady && opponentReady}
              Both players are ready. Starting Game {nextGameNumber}…
            {:else if localReady}
              You're ready. Waiting for your opponent.
            {:else if opponentReady}
              Your opponent is ready. Ready up to start Game {nextGameNumber}.
            {:else}
              Ready for Game {nextGameNumber}?
            {/if}
          </p>
          {#if countdownLabel !== null}
            <p class="countdown">
              <Clock size={13} aria-hidden="true" />
              Auto-start in <strong>{countdownLabel}</strong>
            </p>
          {/if}
        </div>
      {/if}
    </footer>
  {/if}
</Panel>

<style>
  .head {
    position: relative;
    display: grid;
    justify-items: center;
    gap: 0.3rem;
    padding: 1.1rem 1rem 0.9rem;
    text-align: center;
    background:
      linear-gradient(
        180deg,
        color-mix(in srgb, var(--color-primary) 7%, transparent),
        transparent
      ),
      var(--color-surface-2);
  }

  .head:has(.head-replay) {
    padding-top: 2.9rem;
  }

  .head-replay {
    position: absolute;
    top: 0.75rem;
    right: 0.85rem;
    z-index: 1;
  }

  .head-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }

  .head-actions:empty {
    display: none;
  }

  .head h3 {
    margin: 0.1rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.6rem, 7vw, 2.2rem);
    font-weight: 800;
    letter-spacing: -0.01em;
    text-transform: uppercase;
  }

  .score {
    display: flex;
    align-items: baseline;
    gap: 0.7rem;
    margin: 0.2rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(2.2rem, 11vw, 3.2rem);
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .score-dash {
    color: var(--color-muted-foreground);
    font-size: 0.55em;
  }

  .series {
    margin: 0.15rem 0 0;
    font-size: 0.82rem;
    color: var(--color-muted-foreground);
  }

  .badge-detail {
    max-width: 30rem;
    margin: 0.1rem 0 0;
    font-size: 0.72rem;
    color: var(--color-muted-foreground);
  }

  .box-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
    padding: 0.85rem;
  }

  .box {
    --ui-stats-player-width: 10rem;
    min-width: 0;
    overflow: clip;
    border: 1px solid var(--color-line-soft);
    border-radius: 0.6rem;
    background: var(--color-surface-2);
  }

  .box-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.45rem 0.7rem;
    border-bottom: 1px solid var(--color-line-soft);
  }

  .box-team {
    font-family: var(--font-display);
    font-size: 0.86rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .box-team[data-side='home'] {
    color: var(--color-primary);
  }

  .box-team[data-side='away'] {
    color: #8bc9e0;
  }

  .box-score {
    margin-left: auto;
    font-family: var(--font-display);
    font-size: 1.3rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .box-scroll {
    overflow-x: auto;
    overscroll-behavior-x: contain;
  }
  .box-cards {
    display: none;
    margin: 0;
    padding: 0.6rem;
    list-style: none;
  }
  .box-cards li {
    display: grid;
    gap: 0.5rem;
    padding: 0.65rem;
    border: 1px solid var(--color-line-soft);
    border-radius: 0.5rem;
    background: var(--color-surface-1);
  }
  .box-cards li + li {
    margin-top: 0.5rem;
  }
  .box-card-head {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.5rem;
  }
  .box-card-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.35rem 0.5rem;
    margin: 0;
    padding-top: 0.5rem;
    border-top: 1px solid var(--color-line-soft);
  }
  .box-card-grid dt {
    color: var(--color-muted-foreground);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .box-card-grid dd {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  @media (max-width: 860px) {
    .box-scroll {
      display: none;
    }
    .box-cards {
      display: block;
    }
  }

  .ready {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.6rem 1rem;
    padding: 0.75rem 0.85rem;
    border-top: 1px solid var(--color-line-soft);
    background: var(--color-surface-2);
  }

  .ready-copy {
    min-width: 0;
  }

  .ready-line {
    margin: 0;
    font-size: 0.82rem;
    font-weight: 600;
  }

  .countdown {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    margin: 0.15rem 0 0;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--color-muted-foreground);
  }

  .countdown strong {
    color: var(--color-foreground);
  }

  @media (max-width: 860px) {
    .box-grid {
      grid-template-columns: minmax(0, 1fr);
    }
    .head:has(.head-replay) {
      padding-top: 1.1rem;
    }
    .head-replay {
      position: static;
      justify-self: end;
      margin-bottom: 0.25rem;
    }
  }
</style>
