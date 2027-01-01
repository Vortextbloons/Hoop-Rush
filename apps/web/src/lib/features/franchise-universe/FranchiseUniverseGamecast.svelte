<script lang="ts">
  import type { PlayerAppearanceConfig, UniverseGamePlayback, FranchiseUniverseTeam } from '@hoop-rush/data-contracts';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import GamecastLiveLayout from '#lib/gamecast/GamecastLiveLayout.svelte';
  import GamecastLivePanels, { type GamecastLivePanelRow, type GamecastLivePanelSide } from '#lib/gamecast/GamecastLivePanels.svelte';
  import GamecastPlaybackControls from '#lib/gamecast/GamecastPlaybackControls.svelte';
  import GamecastScoreboardHeader from '#lib/gamecast/GamecastScoreboardHeader.svelte';
  import { gamecastPeriodLabel } from '#lib/gamecast/gamecast-broadcast-view.js';
  import { gamecastLiveScore } from '#lib/gamecast/gamecast-live-score.js';
  import { LocalGamecastPlayback } from '#lib/gamecast/local-gamecast-playback.svelte.js';
  import {
    leagueGamecastFold,
    leaguePossessionCursor,
    leaguePossessionLabel,
    leagueUnitNameFor,
    type LeagueLiveLine,
  } from '#lib/gamecast/gamecast-league-fold.js';
  import { formatClock } from '#lib/format.js';
  import { onMount, untrack } from 'svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { buildUniverseGamecastTimeline } from './universe-gamecast-moments.js';
  import { isDarkLogoTeam, teamColorsOf, teamIdentityOf } from './universe-presentation.js';

  // Deterministic confetti burst for a won game's final takeover.
  const WIN_CONFETTI = [
    { x: 4, delay: 0, duration: 1250, rotate: 210, drift: -24, tone: 'gold' },
    { x: 10, delay: 170, duration: 1460, rotate: -260, drift: 14, tone: 'team' },
    { x: 16, delay: 80, duration: 1180, rotate: 300, drift: -10, tone: 'ink' },
    { x: 23, delay: 260, duration: 1540, rotate: -190, drift: 28, tone: 'gold' },
    { x: 30, delay: 40, duration: 1360, rotate: 240, drift: -16, tone: 'team' },
    { x: 37, delay: 310, duration: 1610, rotate: -320, drift: 10, tone: 'gold' },
    { x: 44, delay: 130, duration: 1240, rotate: 200, drift: -28, tone: 'ink' },
    { x: 51, delay: 230, duration: 1500, rotate: -230, drift: 18, tone: 'team' },
    { x: 58, delay: 20, duration: 1420, rotate: 280, drift: -12, tone: 'gold' },
    { x: 65, delay: 340, duration: 1320, rotate: -270, drift: 24, tone: 'ink' },
    { x: 72, delay: 110, duration: 1560, rotate: 320, drift: -18, tone: 'gold' },
    { x: 79, delay: 280, duration: 1280, rotate: -200, drift: 16, tone: 'team' },
    { x: 86, delay: 60, duration: 1480, rotate: 250, drift: -22, tone: 'gold' },
    { x: 92, delay: 210, duration: 1380, rotate: -300, drift: 12, tone: 'ink' },
    { x: 97, delay: 150, duration: 1220, rotate: 220, drift: -8, tone: 'team' },
  ] as const;

  // Read-only GameCast replay of a just-simmed Hot Seat game. The game is
  // already played, saved, and in the books; this only walks its possession
  // tape through the shared Gamecast playback UI.
  let {
    game,
    userTeamId,
    label,
    seasonKey,
    homeTeam = null,
    awayTeam = null,
    appearanceByPlayerId = undefined,
    onclose,
  }: {
    game: UniverseGamePlayback;
    userTeamId: string;
    label: string;
    seasonKey: string;
    homeTeam?: FranchiseUniverseTeam | null;
    awayTeam?: FranchiseUniverseTeam | null;
    /** Generated-player deck portraits by playerId (see appearanceByPlayerIdOf). */
    appearanceByPlayerId?: ReadonlyMap<string, PlayerAppearanceConfig> | undefined;
    onclose: () => void;
  } = $props();

  const homeIsUser = $derived(game.result.home.teamId === userTeamId);
  const userSide = $derived(homeIsUser ? ('home' as const) : ('away' as const));
  const userSideIndex = $derived(homeIsUser ? 0 : 1);
  const total = $derived(game.tape.length);
  const totalFrames = $derived(Math.max(1, total));
  const replayKey = $derived(`${game.result.seed}:${String(game.result.gameNumber)}`);
  const playback = new LocalGamecastPlayback();

  $effect(() => {
    const key = replayKey;
    const count = total;
    untrack(() => playback.sync(key, count));
  });
  onMount(() => {
    untrack(() => playback.sync(replayKey, total));
    return playback.start();
  });

  const cursor = $derived(playback.cursor);
  const paused = $derived(playback.paused);
  const finished = $derived(total === 0 || cursor >= total);
  const progress = $derived(total === 0 ? 1 : Math.min(1, cursor / total));

  const fold = $derived(leagueGamecastFold(game));
  const view = $derived(fold.viewAt(cursor));
  const frame = $derived(view.frame);
  const userBox = $derived(homeIsUser ? view.box.home : view.box.away);
  const opponentBox = $derived(homeIsUser ? view.box.away : view.box.home);
  // Postgame strip: the scoreboard header already carries the final score,
  // so the final banner adds player-of-the-game and team edges instead of
  // repeating it.
  const playerOfGame = $derived.by(() => {
    const lines = [...view.box.home, ...view.box.away];
    return lines.reduce<LeagueLiveLine | null>((best, line) => (best === null || line.points > best.points ? line : best), null);
  });
  const teamShootingPct = (box: readonly LeagueLiveLine[]): string => {
    const made = box.reduce((sum, line) => sum + line.fieldGoalsMade, 0);
    const attempted = box.reduce((sum, line) => sum + line.fieldGoalsAttempted, 0);
    return attempted === 0 ? '—' : `${((made / attempted) * 100).toFixed(1)}%`;
  };
  const turnoverDiff = $derived(
    userBox.reduce((sum, line) => sum + line.turnovers, 0) - opponentBox.reduce((sum, line) => sum + line.turnovers, 0),
  );
  const liveScore = $derived(gamecastLiveScore(game.result, userSide, frame, finished));
  const { userScore, opponentScore, leader } = $derived(liveScore);
  const possession = $derived(leaguePossessionLabel(frame, userSideIndex));

  const userTeamName = $derived(game.result[userSide].displayName);
  const opponentTeamName = $derived(game.result[homeIsUser ? 'away' : 'home'].displayName);
  const opponentColor = $derived(teamColorsOf(game.result[homeIsUser ? 'away' : 'home'].teamId).primary);
  const timeline = $derived(buildUniverseGamecastTimeline(game, userSide));
  const momentState = $derived(timeline.stateAt(cursor, finished));
  const tickerAccent = $derived.by(() => {
    if (momentState.moment?.kind === 'injury') return 'var(--hs-bad)';
    const side = momentState.moment?.side ?? momentState.run?.side ?? null;
    if (side === 'user') return 'var(--hs-rim)';
    if (side === 'opponent') return opponentColor;
    return 'var(--hs-ink)';
  });
  const tickerKicker = $derived.by(() => {
    if (momentState.clutch && momentState.run !== null) return 'Clutch time · Scoring run';
    if (momentState.run !== null) return 'Scoring run';
    if (momentState.clutch) return 'Clutch time';
    if (frame.kind === 'period') return 'Period';
    return possession ?? 'Live';
  });
  const tickerTitle = $derived.by(() => {
    if (momentState.run !== null) {
      return `${momentState.run.label} · ${momentState.run.side === 'user' ? userTeamName : opponentTeamName}`;
    }
    if (frame.caption !== null) return frame.caption;
    if (frame.kind === 'period') return `${gamecastPeriodLabel(frame.period + 1)} underway`;
    return possession ?? 'Tip-off';
  });
  const tickerDetail = $derived.by(() => {
    if (momentState.run !== null) return frame.caption;
    if (momentState.clutch) return 'Final 2:00 · One-possession game';
    return null;
  });

  interface UniversePanelRow extends GamecastLivePanelRow {
    readonly playerId: string;
  }

  function rowDetail(line: LeagueLiveLine, team: UniverseGamePlayback['result']['home'], onCourtIds: readonly string[]): string {
    return (onCourtIds.includes(line.playerId) ? leagueUnitNameFor(team, onCourtIds) : null) ?? (line.startedGame ? 'Starter' : 'Bench');
  }

  const sides = $derived.by((): GamecastLivePanelSide<UniversePanelRow>[] => {
    const buildSide = (
      panelSide: 'home' | 'away',
      team: UniverseGamePlayback['result']['home'],
      teamSide: 'home' | 'away',
      box: readonly LeagueLiveLine[],
      score: number,
    ): GamecastLivePanelSide<UniversePanelRow> => ({
      side: panelSide,
      label: panelSide === 'home' ? 'You' : 'Opponent',
      score,
      rows: box.map((line) => ({
        ...line,
        key: line.playerId,
        detail: rowDetail(line, team, teamSide === 'home' ? frame.homeUnit : frame.awayUnit),
      })),
      onselect: null,
    });
    return [
      buildSide('home', game.result[userSide], userSide, userBox, userScore),
      buildSide(
        'away',
        game.result[userSide === 'home' ? 'away' : 'home'],
        userSide === 'home' ? 'away' : 'home',
        opponentBox,
        opponentScore,
      ),
    ];
  });

  const teamForSide = (side: 'home' | 'away' | undefined): FranchiseUniverseTeam | null =>
    side === 'home' ? homeTeam : side === 'away' ? awayTeam : null;

  const teamNameForSide = (side: 'home' | 'away' | undefined): string =>
    side === 'home' ? game.result.home.displayName : side === 'away' ? game.result.away.displayName : '';

  function step(direction: -1 | 1): void {
    playback.pause();
    playback.seek(leaguePossessionCursor(game.tape, cursor, direction));
  }

  function seek(value: number): void {
    playback.scrub(value);
  }

  function clockLabel(secondsRemaining: number): string {
    return formatClock(Math.max(0, Math.floor(secondsRemaining)));
  }
</script>

<div class="broadcast hs-gc" style={`--hs-gc-opp:${opponentColor};`}>
  <GamecastLiveLayout label="Hot Seat gamecast" progress={finished ? 1 : progress}>
    {#snippet scoreboard()}
      <GamecastScoreboardHeader
        teams={[
          { key: 'local', label: 'You', score: userScore, side: userSide },
          { key: 'opponent', label: 'Opponent', score: opponentScore, side: userSide === 'home' ? 'away' : 'home' },
        ]}
        {leader}
        complete={finished}
        {paused}
        clockText={`${gamecastPeriodLabel(frame.period + 1)} · ${clockLabel(frame.clockSeconds)}`}
        note={finished ? null : (possession ?? 'Tip-off soon')}
        quarterPips={{ count: 4, current: frame.period + 1 }}
        label={`${label} score`}
      >
        {#snippet teamIdentity(side, entry)}
          {entry.label} &middot; {side ?? ''}
        {/snippet}
        {#snippet teamDetail(side, _entry)}
          {@const team = teamForSide(side)}
          <span class="flex items-center gap-2 min-w-0">
            {#if team !== null}
              <span class={['shrink-0', isDarkLogoTeam(team.teamId) && 'hs-logo-plate']}>
                <TeamLogo team={teamIdentityOf(team)} {seasonKey} size="sm" eager />
              </span>
            {/if}
            {teamNameForSide(side)}
          </span>
        {/snippet}
      </GamecastScoreboardHeader>
    {/snippet}

    {#snippet content()}
      {#if finished && momentState.final !== null}
        {@const final = momentState.final}
        {#key replayKey}
          <section
            class="hs-gc-final"
            data-outcome={final.outcome}
            role="status"
            aria-label={`Final: ${final.outcome === 'win' ? 'win' : 'loss'} ${final.score}`}
          >
            {#if final.outcome === 'win'}
              <div class="hs-gc-final-confetti" aria-hidden="true">
                {#each WIN_CONFETTI as piece, index (index)}
                  <i
                    data-tone={piece.tone}
                    style={`--x:${String(piece.x)}%;--delay:${String(piece.delay)}ms;--dur:${String(piece.duration)}ms;--rot:${String(piece.rotate)}deg;--drift:${String(piece.drift)}px;`}
                  ></i>
                {/each}
              </div>
            {/if}
            <div class="hs-gc-final-copy">
              <span class="hs-gc-final-kicker m-0 text-[var(--hs-muted)] font-mono font-bold uppercase">Final</span>
              <strong class="hs-gc-final-title text-[var(--hs-ink)] font-display font-extrabold uppercase"
                >{final.outcome === 'win' ? 'Win' : 'Loss'}</strong
              >
              {#if final.notes.length > 0}
                <span class="hs-gc-final-notes text-[var(--hs-muted)] hs-type-micro">
                  {#each final.notes as note (note)}
                    <em>{note}</em>
                  {/each}
                </span>
              {/if}
            </div>
            <div class="hs-gc-final-strip">
              {#if playerOfGame !== null && playerOfGame.points > 0}
                <div class="hs-gc-potg">
                  <span class="hs-gc-potg-kicker">Player of the game</span>
                  <strong>{playerOfGame.displayName}</strong>
                  <span class="hs-gc-potg-line">
                    {playerOfGame.points} PTS · {playerOfGame.rebounds} REB · {playerOfGame.assists} AST
                  </span>
                </div>
              {/if}
              <div class="hs-gc-final-edges">
                <span>{userTeamName} shooting <strong>{teamShootingPct(userBox)}</strong></span>
                <span>
                  Turnover diff <strong>{turnoverDiff > 0 ? '+' : ''}{turnoverDiff}</strong>
                </span>
              </div>
            </div>
          </section>
        {/key}
      {:else}
        <div
          class="hs-gc-ticker"
          data-emphasis={momentState.moment !== null ? 'true' : undefined}
          data-kind={momentState.moment?.kind ?? (momentState.run !== null ? 'run' : 'live')}
          data-side={momentState.moment?.side ?? momentState.run?.side ?? undefined}
          style={`--hs-gc-accent:${tickerAccent};`}
          role={momentState.moment !== null ? 'status' : undefined}
          aria-live={momentState.moment !== null ? 'polite' : 'off'}
        >
          {#if momentState.moment !== null}
            {#key momentState.moment.id}
              <div class="hs-gc-ticker-row">
                <span class="hs-gc-ticker-kicker font-mono font-bold uppercase">{momentState.moment.kicker}</span>
                <strong class="m-0 text-[var(--hs-ink)] font-display hs-type-subhead font-extrabold leading-none uppercase"
                  >{momentState.moment.title}</strong
                >
                <span class="hs-gc-ticker-detail text-[var(--hs-muted)] hs-type-micro">{momentState.moment.detail}</span>
              </div>
            {/key}
          {:else}
            <div class="hs-gc-ticker-row">
              <span class="hs-gc-ticker-kicker font-mono font-bold uppercase">{tickerKicker}</span>
              <strong class="m-0 text-[var(--hs-ink)] font-display hs-type-subhead font-extrabold leading-none uppercase"
                >{tickerTitle}</strong
              >
              {#if tickerDetail !== null}
                <span class="hs-gc-ticker-detail text-[var(--hs-muted)] hs-type-micro">{tickerDetail}</span>
              {/if}
            </div>
          {/if}
        </div>
      {/if}

      <div class="mt-3 flex flex-wrap items-center gap-3">
        <GamecastPlaybackControls
          {paused}
          complete={finished}
          ontoggle={() => playback.toggle()}
          onskip={() => playback.skip()}
          oncontinue={finished ? onclose : null}
          continueLabel="Continue"
          speed={playback.speed}
          onspeedchange={(next) => playback.setSpeed(next)}
          size="md"
        />
        {#if finished}
          <div class="ml-auto">
            <Button size="sm" tone="secondary" onclick={() => playback.replay()}>Replay</Button>
          </div>
        {/if}
      </div>
      {#if !finished}
        <label class="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
          <span class="shrink-0">Game timeline</span>
          <input
            class="ui-range w-full min-w-0"
            type="range"
            min="0"
            max={totalFrames}
            value={cursor}
            style={`--ui-range-progress: ${String(progress * 100)}%`}
            aria-label="Game timeline"
            oninput={(event) => seek(event.currentTarget.valueAsNumber)}
          />
        </label>
      {/if}

      <div class="mt-3">
        <GamecastLivePanels {sides}>
          {#snippet avatar(row)}
            <span class="hs-gc-avatar">
              <PlayerPortrait
                playerId={row.playerId}
                displayName={row.displayName}
                appearance={appearanceByPlayerId?.get(row.playerId)}
                variant="circle"
                frame="thumb"
                eager
              />
            </span>
          {/snippet}
        </GamecastLivePanels>
      </div>
    {/snippet}
  </GamecastLiveLayout>

  {#if !finished}
    <div class="flex flex-wrap items-center gap-2">
      <Button size="sm" tone="secondary" disabled={cursor === 0} onclick={() => step(-1)}>Previous possession</Button>
      <Button size="sm" tone="secondary" onclick={() => step(1)}>Next possession</Button>
      <Button class="ml-auto" tone="secondary" onclick={onclose}>Skip and continue</Button>
    </div>
  {/if}
</div>

<style>
  .hs-gc-avatar {
    display: grid;
    place-items: center;
    width: 2.2rem;
    height: 2.2rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(18 21 30 / 0.9);
  }
  .hs-gc-avatar :global(.hs-portrait) {
    width: 100%;
    height: 100%;
  }
  .hs-gc :global(.bc-name) {
    overflow: hidden;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-gc :global(.bc-ident) {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.58rem;
  }
  .hs-gc-ticker {
    position: relative;
    display: grid;
    gap: 0.2rem;
    padding: 0.55rem 0.65rem 0.55rem 0.85rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: linear-gradient(135deg, rgb(22 27 37 / 0.95), rgb(10 13 18 / 0.95));
  }
  .hs-gc-ticker::before {
    content: '';
    position: absolute;
    inset: 0 auto 0 0;
    width: 3px;
    background: var(--hs-rim);
  }
  .hs-gc-ticker-row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.4rem;
  }
  .hs-gc-ticker-kicker {
    color: var(--hs-rim-text);
    font-size: 0.56rem;
    letter-spacing: 0.05em;
  }
  .hs-gc-ticker-detail {
    line-height: 1.35;
  }
  .hs-gc-ticker[data-kind='run'] {
    border-color: color-mix(in oklab, var(--hs-warn) 38%, var(--hs-line));
  }
  .hs-gc-ticker[data-emphasis='true'] {
    border-color: color-mix(in oklab, var(--hs-select) 55%, var(--hs-line));
    background: linear-gradient(135deg, color-mix(in oklab, var(--hs-select) 12%, #141923), #0a0d13);
    box-shadow: 0 0 0 1px color-mix(in oklab, var(--hs-select) 25%, transparent);
  }
  .hs-gc-ticker[data-emphasis='true']::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(115deg, transparent 30%, rgb(255 255 255 / 0.1) 48%, transparent 66%);
    animation: hs-gc-sweep 1.6s ease-out both;
  }
  .hs-gc-ticker[data-emphasis='true'] .hs-gc-ticker-row {
    position: relative;
    z-index: 1;
  }
  .hs-gc-ticker[data-kind='injury'] {
    border-color: rgb(239 77 77 / 0.42);
  }
  .hs-gc-ticker[data-kind='injury'] .hs-gc-ticker-kicker {
    color: var(--hs-bad-ink);
  }
  .hs-gc-ticker[data-kind='buzzer-beater'] {
    border-color: color-mix(in oklab, var(--hs-gold) 50%, var(--hs-line));
  }
  .hs-gc-ticker[data-kind='buzzer-beater'] .hs-gc-ticker-kicker {
    color: var(--hs-gold-bright);
  }
  .hs-gc-final {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.65rem;
    padding: 0.75rem 0.85rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--hs-good) 38%, var(--hs-line));
    border-radius: var(--hs-radius);
    background:
      radial-gradient(60% 90% at 88% 30%, color-mix(in oklab, var(--hs-rim) 26%, transparent), transparent 65%),
      linear-gradient(145deg, #171d28, #0a0d13);
  }
  .hs-gc-final[data-outcome='loss'] {
    border-color: rgb(239 77 77 / 0.36);
  }
  .hs-gc-final::after {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    height: 2px;
    background: linear-gradient(90deg, var(--hs-rim), var(--hs-gold));
  }
  .hs-gc-final-copy {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
  }
  .hs-gc-final-kicker {
    font-size: 0.56rem;
    letter-spacing: 0.06em;
  }
  .hs-gc-final-title {
    margin: 0.1rem 0 0;
    font-size: 1.65rem;
    line-height: 0.9;
  }
  .hs-gc-final[data-outcome='win'] .hs-gc-final-title {
    color: var(--hs-good-ink);
  }
  .hs-gc-final[data-outcome='loss'] .hs-gc-final-title {
    color: var(--hs-bad-ink);
  }
  .hs-gc-final-notes {
    margin: 0.15rem 0 0;
    line-height: 1.4;
  }
  .hs-gc-final-notes em {
    color: var(--hs-ink);
    font-style: normal;
    font-weight: 700;
  }
  .hs-gc-final-strip {
    display: grid;
    justify-items: end;
    gap: 0.3rem;
    min-width: 0;
    text-align: right;
  }
  .hs-gc-potg {
    display: grid;
    gap: 0.05rem;
  }
  .hs-gc-potg-kicker {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono, monospace);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .hs-gc-potg strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.25rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }
  .hs-gc-potg-line {
    color: var(--hs-muted);
    font-size: 0.78rem;
    font-variant-numeric: tabular-nums;
  }
  .hs-gc-final-edges {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.25rem 0.9rem;
    color: var(--hs-muted);
    font-size: 0.75rem;
  }
  .hs-gc-final-edges strong {
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-gc-final-confetti {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .hs-gc-final-confetti i {
    position: absolute;
    top: -0.6rem;
    width: 0.32rem;
    height: 0.6rem;
    border-radius: 1px;
    background: var(--hs-ink);
    opacity: 0.75;
    animation: hs-gc-confetti-fall 1.8s ease-in both;
  }
  .hs-gc-final-confetti i[data-tone='gold'] {
    background: var(--hs-gold-bright);
  }
  .hs-gc-final-confetti i[data-tone='team'] {
    background: var(--hs-rim);
  }
  .hs-gc-final-confetti i[data-tone='ink'] {
    background: var(--hs-muted);
  }
  @keyframes hs-gc-sweep {
    from {
      transform: translateX(-100%);
    }
    to {
      transform: translateX(100%);
    }
  }
  @keyframes hs-gc-confetti-fall {
    from {
      transform: translateY(0) rotate(0);
      opacity: 0.8;
    }
    to {
      transform: translateY(14rem) rotate(280deg);
      opacity: 0;
    }
  }
  @media (max-width: 520px) {
    .hs-gc-final {
      grid-template-columns: minmax(0, 1fr);
    }
    .hs-gc-final-score {
      justify-self: start;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hs-gc-ticker[data-emphasis='true']::after,
    .hs-gc-final-confetti i {
      animation: none;
    }
  }
</style>
