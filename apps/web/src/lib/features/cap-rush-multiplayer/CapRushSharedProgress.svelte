<script lang="ts">
  import type {
    CapRushMultiplayerSeatId,
    CapRushMultiplayerState,
  } from '@hoop-rush/data-contracts';
  import { CAP_RUSH_GAME_COUNT } from '@hoop-rush/data-contracts';
  import { capRushMultiplayerPendingH2H } from '@hoop-rush/application/cap-rush-multiplayer';
  import { capRushMultiplayerSeasonWindow } from './cap-rush-multiplayer-derived.js';
  import { buildCapRushMultiplayerCalendar } from './cap-rush-multiplayer-calendar.js';
  import { seatScheduleCells } from './cap-rush-multiplayer-presentation.js';
  import SeasonSimSurface from '#lib/components/basketball/SeasonSimSurface.svelte';
  import GameScoreboard from '#lib/components/GameScoreboard.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import type { CapRushArt } from '../cap-rush/cap-rush-art.js';
  import { capStatusLabel } from '../cap-rush/cap-rush-presentation.js';
  import { seatLabelFor, teamNameOf } from './cap-rush-multiplayer-presentation.js';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';

  type StepAction = 'watch-h2h' | null;

  interface NextStep {
    readonly title: string;
    readonly detail: string;
    readonly action: StepAction;
    readonly actionLabel: string;
    readonly mine: boolean;
  }

  let {
    state: roomState,
    displayedSlot,
    localSeat,
    art = null,
    busy = false,
    broadcastLoading = false,
    onwatchh2h,
  }: {
    state: CapRushMultiplayerState;
    displayedSlot: number;
    localSeat: CapRushMultiplayerSeatId;
    art?: CapRushArt | null;
    busy?: boolean;
    broadcastLoading?: boolean;
    onwatchh2h: (gameId: string) => void;
  } = $props();

  const season = $derived(roomState.season);
  const locked = $derived(roomState.locked);
  const window = $derived(
    season === null || locked === null
      ? null
      : capRushMultiplayerSeasonWindow(locked, season.games, displayedSlot),
  );
  const visibleGames = $derived(window?.games ?? []);
  const records = $derived(window?.records ?? null);
  const localRecord = $derived(records === null ? null : records[localSeat]);
  const otherSeat = $derived(localSeat === 'p1' ? ('p2' as const) : ('p1' as const));
  const otherRecord = $derived(records === null ? null : records[otherSeat]);
  const localName = $derived(
    locked === null ? null : locked.seats[localSeat].franchise.displayName,
  );
  const otherName = $derived(
    locked === null ? null : locked.seats[otherSeat].franchise.displayName,
  );
  const localIdentity = $derived(
    locked === null || art === null
      ? null
      : art.teamFor(locked.seats[localSeat].franchise.franchiseId),
  );
  const otherIdentity = $derived(
    locked === null || art === null
      ? null
      : art.teamFor(locked.seats[otherSeat].franchise.franchiseId),
  );
  const h2h = $derived(capRushMultiplayerPendingH2H({ state: roomState, locked }));
  const localTeamId = $derived(
    locked === null ? null : locked.seats[localSeat].franchise.franchiseId,
  );
  const otherTeamId = $derived(
    locked === null ? null : locked.seats[otherSeat].franchise.franchiseId,
  );
  const calendar = $derived.by(() => {
    if (season === null || locked === null || localTeamId === null || otherTeamId === null) {
      return null;
    }
    return buildCapRushMultiplayerCalendar({
      cells: seatScheduleCells({
        schedule: locked.leagueSchedule,
        games: season.games,
        teamId: localTeamId,
        opponentTeamId: otherTeamId,
      }),
      opponentNameOf: (opponentId) => teamNameOf(locked, opponentId),
    });
  });
  const played = $derived(localRecord?.played ?? 0);
  const remaining = $derived(Math.max(0, CAP_RUSH_GAME_COUNT - played));
  const h2hGame = $derived(
    h2h === null || season === null
      ? null
      : (season.games.find((game) => game.gameId === h2h.gameId) ?? null),
  );
  const localH2HConfirmed = $derived(h2h !== null && !h2h.missing.includes(localSeat));
  const latest = $derived.by(() => {
    if (season === null || locked === null) return null;
    const teamId = locked.seats[localSeat].franchise.franchiseId;
    const game =
      visibleGames
        .filter((entry) => entry.homeTeamId === teamId || entry.awayTeamId === teamId)
        .sort((left, right) => right.slot - left.slot)[0] ?? null;
    if (game === null) return null;
    const humanHome = game.homeTeamId === teamId;
    const pointsFor = humanHome ? game.homePoints : game.awayPoints;
    const pointsAgainst = humanHome ? game.awayPoints : game.homePoints;
    const opponentId = humanHome ? game.awayTeamId : game.homeTeamId;
    return {
      slot: game.slot,
      opponentId,
      humanHome,
      pointsFor,
      pointsAgainst,
      won: pointsFor > pointsAgainst,
      teams: [
        {
          key: 'you',
          label: locked.seats[localSeat].franchise.displayName,
          score: pointsFor,
          winner: pointsFor > pointsAgainst,
        },
        {
          key: 'opponent',
          label: teamName(opponentId),
          score: pointsAgainst,
          winner: pointsFor < pointsAgainst,
        },
      ] as const,
    };
  });
  const latestIdentity = $derived(
    latest === null || art === null ? null : art.teamFor(latest.opponentId),
  );

  const nextStep = $derived.by((): NextStep => {
    if (season === null) {
      return {
        title: 'The shared season is not ready.',
        detail: '',
        action: null,
        actionLabel: '',
        mine: false,
      };
    }

    if (h2h !== null) {
      const localMissing = h2h.missing.includes(localSeat);
      const confirmed = 2 - h2h.missing.length;
      return {
        title: localMissing
          ? `Head-to-head ready · Game ${h2h.slot}`
          : `You confirmed · Game ${h2h.slot}`,
        detail: localMissing
          ? 'Both players must confirm this result. Watch the broadcast, then continue when it ends.'
          : `Waiting for your opponent to watch and confirm. ${confirmed} of 2 confirmed; the season continues once both players confirm.`,
        action: localMissing ? 'watch-h2h' : null,
        actionLabel: localMissing ? 'Watch head-to-head' : '',
        mine: localMissing,
      };
    }

    if (season.frontierSlot >= CAP_RUSH_GAME_COUNT) {
      return {
        title: 'Regular season complete',
        detail: '',
        action: null,
        actionLabel: '',
        mine: false,
      };
    }

    return {
      title: 'Simulating the season',
      detail: '',
      action: null,
      actionLabel: '',
      mine: false,
    };
  });

  function teamName(teamId: string): string {
    return teamNameOf(locked, teamId);
  }
</script>

{#if season === null || locked === null || records === null || localRecord === null || otherRecord === null}
  <p class="text-sm text-muted-foreground">The shared season is not ready yet.</p>
{:else}
  <Panel
    as="section"
    padding="none"
    class="season-hero flex min-w-0 flex-col gap-5 p-4 sm:p-6 lg:p-7"
    data-cap-rush-shared-progress
  >
    <div class="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-end">
      <div class="min-w-0">
        <p class="ui-label">
          Shared season · Through game {Math.floor(displayedSlot)} of {CAP_RUSH_GAME_COUNT}
        </p>
        <div class="mt-2 flex flex-wrap items-end gap-x-4 gap-y-1">
          <h2
            class="font-display text-6xl leading-none font-extrabold tracking-tight tabular-nums sm:text-7xl"
          >
            {localRecord.wins}–{localRecord.losses}
          </h2>
          <div class="min-w-0 pb-1">
            <p class="truncate font-display text-2xl leading-tight font-extrabold uppercase">
              {localName}
            </p>
            <p class="ui-micro">
              {played} played · {capStatusLabel(locked.seats[localSeat].payrollStatus)} · {remaining}
              left
            </p>
          </div>
        </div>
        <p class="ui-micro mt-3 tabular-nums" role="status">
          Through game {Math.floor(displayedSlot)} of {CAP_RUSH_GAME_COUNT}
          {#if latest !== null}
            · Latest: {latest.won ? 'W' : 'L'}
            {String(latest.pointsFor)}–{String(latest.pointsAgainst)}
          {/if}
        </p>
      </div>

      <div class="min-w-0">
        <StatGrid columns={3} mobile={3}>
          <StatTile label="Points for" size="lg" surface="tile" value={localRecord.pointsFor} />
          <StatTile
            label="Points against"
            size="lg"
            surface="tile"
            value={localRecord.pointsAgainst}
          />
          <StatTile label="Remaining" size="lg" surface="tile" value={remaining} />
        </StatGrid>
        <div class="mt-3 flex min-w-0 items-center gap-2 border-t border-line-soft px-1 pt-3">
          {#if otherIdentity !== null && art !== null}
            <TeamLogo
              manifest={art.manifest}
              franchiseId={otherIdentity.franchiseId}
              teamExternalId={otherIdentity.teamExternalId}
              className="h-7 w-7 shrink-0"
            />
          {:else}
            <span
              class="grid h-7 w-7 shrink-0 place-items-center rounded bg-surface-3 font-display text-[9px] font-extrabold text-muted-foreground"
              aria-hidden="true"
            >
              ?
            </span>
          {/if}
          <div class="min-w-0 flex-1">
            <p class="ui-micro">
              {seatLabelFor(otherSeat, localSeat)}
            </p>
            <p class="truncate text-sm font-bold">{otherName}</p>
          </div>
          <p class="shrink-0 font-display text-2xl font-extrabold tabular-nums">
            {otherRecord.wins}–{otherRecord.losses}
          </p>
        </div>
      </div>
    </div>

    {#if calendar !== null}
      <SeasonSimSurface
        eyebrow="Shared season"
        title="Your schedule"
        metrics={[
          { label: 'You', value: `${String(localRecord.wins)}–${String(localRecord.losses)}` },
          { label: 'Opponent', value: `${String(otherRecord.wins)}–${String(otherRecord.losses)}` },
        ]}
        statusLabel={calendar.nextGame === null
          ? 'Regular season complete'
          : `Game ${String(calendar.nextGame.slot)} of ${String(CAP_RUSH_GAME_COUNT)}`}
        months={calendar.months}
        games={calendar.games}
        label="Your shared-season schedule"
        simulating={season.frontierSlot < CAP_RUSH_GAME_COUNT && h2h === null}
        simStatusLine={h2h !== null ? nextStep.title : null}
        latestResult={latest === null
          ? null
          : {
              won: latest.won,
              label: teamName(latest.opponentId),
              scoreLabel: `${String(latest.pointsFor)}–${String(latest.pointsAgainst)}`,
            }}
      />
    {/if}

    <div class="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
      <div
        class="min-w-0 border-t border-line-strong pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4"
      >
        {#if latest === null}
          <p class="ui-label" data-tone="muted">Latest result</p>
          <p class="mt-2 text-sm text-muted-foreground">
            The first results will appear as the season advances.
          </p>
        {:else}
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p class="ui-label" data-tone="muted">
              Latest result · Game {latest.slot} · {latest.humanHome ? 'Home' : 'Away'}
            </p>
            <Badge tone={latest.won ? 'positive' : 'negative'}>
              {latest.won ? 'Win' : 'Loss'}
            </Badge>
          </div>
          <GameScoreboard
            teams={latest.teams}
            label={`Game ${latest.slot} score`}
            layout="duo"
            class="mt-3 text-4xl sm:text-5xl"
          >
            {#snippet team(entry)}
              {@const identity = entry.key === 'you' ? localIdentity : latestIdentity}
              <div
                class="ui-scoreboard-team"
                data-align={entry.key === 'you' ? 'start' : 'end'}
                data-winner={entry.winner === true}
              >
                {#if identity !== null && art !== null}
                  <TeamLogo
                    manifest={art.manifest}
                    franchiseId={identity.franchiseId}
                    teamExternalId={identity.teamExternalId}
                    className="mb-1 h-9 w-9"
                  />
                {/if}
                <span class="ui-scoreboard-label max-w-[11rem] truncate">{entry.label}</span>
                {#key entry.score}
                  <strong class="ui-scoreboard-score">{entry.score}</strong>
                {/key}
              </div>
            {/snippet}
          </GameScoreboard>
        {/if}
      </div>

      <div
        class="flex min-w-0 flex-col gap-2 rounded-xl border p-4 {nextStep.mine
          ? 'border-primary/40 bg-primary/5'
          : 'border-border bg-surface-1'}"
        role="status"
        data-step={nextStep.action ?? 'waiting'}
      >
        <SectionHeading
          eyebrow={nextStep.mine
            ? 'Your move'
            : h2h === null
              ? 'Season in progress'
              : 'Waiting for opponent'}
          eyebrowTone={nextStep.mine ? 'primary' : 'muted'}
          title={nextStep.title}
          level={3}
        />
        {#if h2hGame !== null && localH2HConfirmed}
          <p class="font-mono text-xs font-semibold tabular-nums">
            {teamName(h2hGame.homeTeamId)}
            {h2hGame.homePoints}–{h2hGame.awayPoints}
            {teamName(h2hGame.awayTeamId)}
          </p>
        {/if}
        {#if nextStep.detail}
          <p class="text-xs leading-relaxed text-muted-foreground">{nextStep.detail}</p>
        {/if}
        {#if nextStep.action === 'watch-h2h' && h2hGame !== null}
          <Button
            tone="primary"
            size="sm"
            class="mt-1 w-full sm:w-fit"
            disabled={busy || broadcastLoading}
            onclick={() => onwatchh2h(h2hGame.gameId)}
          >
            {broadcastLoading ? 'Preparing broadcast…' : nextStep.actionLabel}
          </Button>
        {/if}
      </div>
    </div>
  </Panel>
{/if}

<style>
  :global(.season-hero) {
    border-top: 3px solid var(--color-primary);
    background-image: radial-gradient(
      ellipse at top right,
      color-mix(in srgb, var(--color-primary) 12%, transparent),
      transparent 55%
    );
  }
</style>
