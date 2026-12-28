<script lang="ts">
  import type { Snippet } from 'svelte';
  import { ChevronRight, Play, Trophy } from '@lucide/svelte';
  import { initialsOf } from '#lib/branding.js';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HoopLegacyCourtLines from './HoopLegacyCourtLines.svelte';
  import HoopLegacyPanelHead from './HoopLegacyPanelHead.svelte';
  import HoopLegacyTeamMark from './HoopLegacyTeamMark.svelte';
  import type {
    HoopLegacyCareerSummaryView,
    HoopLegacyDecisionView,
    HoopLegacyPlayoffDestinationView,
    HoopLegacyPlayoffSeriesGameView,
    HoopLegacyTeamView,
    HoopLegacyViewAction,
  } from './hoop-legacy-view.js';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';

  let {
    view,
    manifest,
    athlete = null,
    onSimulate,
    onNextGame,
    onOpenRecap,
    decisionCard,
  }: {
    readonly view: HoopLegacyPlayoffDestinationView;
    readonly manifest: HoopRushManifest | null;
    readonly athlete?: HoopLegacyCareerSummaryView | null;
    readonly onSimulate: HoopLegacyViewAction;
    readonly onNextGame: HoopLegacyViewAction;
    readonly onOpenRecap: HoopLegacyViewAction;
    readonly decisionCard?: Snippet<[HoopLegacyDecisionView]>;
  } = $props();

  function run(action: HoopLegacyViewAction | undefined): void {
    if (action !== undefined) void action();
  }

  function statusLabel(game: HoopLegacyPlayoffSeriesGameView): string {
    if (game.status === 'played') return game.finalLabel;
    if (game.status === 'next') return 'Next';
    if (game.status === 'if-needed') return 'If needed';
    return 'Upcoming';
  }

  const simulateLabel = $derived(
    view.outcomeTone === 'eliminated' || view.outcomeTone === 'missed'
      ? 'Simulate to offseason'
      : 'Simulate next game',
  );
</script>

{#snippet bracketRounds()}
  {#if view.bracket.length === 0}
    <p class="hl-note">No committed series are saved for this bracket yet.</p>
  {:else}
    <div class="grid gap-4">
      {#each view.bracket as round (round.label)}
        <section aria-label={round.label}>
          <h4 class="hl-kick">{round.label}</h4>
          <ol class="hl-list mt-2">
            {#each round.series as series (series.id)}
              {@const winner =
                series.status === 'complete'
                  ? series.highWins > series.lowWins
                    ? series.high
                    : series.low
                  : null}
              <li
                class="hl-row hl-bracket-series justify-between"
                data-user={series.isUserSeries ? 'true' : undefined}
              >
                <span class="grid min-w-0 gap-0.5">
                  <span class="font-semibold">
                    {series.label}{#if series.isUserSeries}<span class="hl-est ml-1.5"
                        >Your series</span
                      >{/if}
                  </span>
                  <small class="hl-muted flex flex-wrap items-center gap-1.5 text-xs">
                    <HoopLegacyTeamMark
                      team={series.high}
                      {manifest}
                      variant="playoff"
                      className="h-6 w-6 text-[0.5rem]"
                    />
                    {series.high.abbreviation} ·
                    <HoopLegacyTeamMark
                      team={series.low}
                      {manifest}
                      variant="playoff"
                      className="h-6 w-6 text-[0.5rem]"
                    />
                    {series.low.abbreviation}
                    {#if winner !== null}<span class="font-bold text-[var(--hl-gold)]"
                        >— {winner.abbreviation} wins</span
                      >{/if}
                  </small>
                </span>
                <strong class="font-display text-lg">{series.scoreLabel}</strong>
              </li>
            {/each}
          </ol>
        </section>
      {/each}
    </div>
  {/if}
{/snippet}

<div class="hl-enter" data-hl-destination="playoffs">
  <Panel
    as="section"
    padding="lg"
    class="hl-game-hero relative overflow-hidden"
    data-tone={view.outcomeTone}
    aria-label="Playoff series"
  >
    <span
      class="pointer-events-none absolute inset-y-0 right-0 hidden w-80 text-[var(--hl-team-bright)] opacity-20 md:block"
      aria-hidden="true"><HoopLegacyCourtLines /></span
    >
    <div class="relative grid gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <p class="hl-kick hl-kick--sans">Postseason · {view.seasonLabel}</p>
        <Badge
          tone={view.outcomeTone === 'champion'
            ? 'accent'
            : view.outcomeTone === 'eliminated' || view.outcomeTone === 'missed'
              ? 'negative'
              : view.outcomeTone === 'unavailable'
                ? 'neutral'
                : 'primary'}
        >
          {view.outcomeLabel}
        </Badge>
      </div>
      <h3 class="hl-title" style="margin-top:0">
        {#if view.outcomeTone === 'champion'}<Trophy
            size={22}
            aria-hidden="true"
            class="mr-2 inline"
          />{/if}{view.headline}
      </h3>
      <p class="hl-copy">{view.description}</p>

      {#if view.matchup !== null}
        <div class="hl-series-board" aria-label="Series score">
          <div class="hl-series-side">
            <HoopLegacyTeamMark
              team={view.matchup.home}
              {manifest}
              variant="playoff"
              className="h-16 w-16"
            />
            <strong>{view.matchup.home.abbreviation}</strong>
            <span class="hl-muted text-xs">{view.matchup.home.label}</span>
          </div>
          <div class="hl-series-mid" aria-label={view.matchup.seriesScoreLabel}>
            {#key view.matchup.seriesScoreLabel}
              <span class="hl-series-score">
                <span>{view.matchup.homeWins}</span>
                <span aria-hidden="true">–</span>
                <span>{view.matchup.awayWins}</span>
              </span>
            {/key}
            <span class="hl-pips" aria-hidden="true">
              <span class="hl-pip-group">
                {#each Array.from({ length: 4 }) as _, index (index)}
                  <span class="hl-pip" data-filled={index < view.matchup.homeWins}></span>
                {/each}
              </span>
              <span class="hl-pip-sep">·</span>
              <span class="hl-pip-group">
                {#each Array.from({ length: 4 }) as _, index (index)}
                  <span class="hl-pip" data-filled={index < view.matchup.awayWins}></span>
                {/each}
              </span>
            </span>
            <small class="hl-muted text-xs">{view.matchup.nextGameLabel}</small>
          </div>
          <div class="hl-series-side">
            <HoopLegacyTeamMark
              team={view.matchup.away}
              {manifest}
              variant="playoff"
              className="h-16 w-16"
            />
            <strong>{view.matchup.away.abbreviation}</strong>
            <span class="hl-muted text-xs">{view.matchup.away.label}</span>
          </div>
        </div>
        <p class="hl-note">{view.matchup.note}</p>
      {/if}
    </div>
  </Panel>

  {#if view.error !== null}
    <Panel as="section" padding="md" class="mt-4" aria-label="Playoff reload status">
      <p>{view.error.message}</p>
      {#if view.error.recoverable}
        <div class="hl-actions">
          <Button tone="secondary" onclick={() => run(onSimulate)}>Try again</Button>
        </div>
      {/if}
    </Panel>
  {/if}

  {#if view.decision !== null && decisionCard !== undefined}
    <div class="mt-4">
      {@render decisionCard(view.decision)}
    </div>
  {/if}

  <div class="hl-actions">
    {#if view.busy}
      <Button tone="primary" loading>{view.busyLabel}</Button>
    {:else if view.canSimulate}
      <Button tone="primary" onclick={() => run(onSimulate)}>
        <Play size={16} aria-hidden="true" />
        {simulateLabel}
      </Button>
      <Button tone="secondary" disabled={!view.canNextGame} onclick={() => run(onNextGame)}>
        <ChevronRight size={16} aria-hidden="true" />
        Next game
      </Button>
    {:else if view.canOpenRecap}
      <Button tone="primary" onclick={() => run(onOpenRecap)}>
        <Trophy size={16} aria-hidden="true" />
        Open season recap
      </Button>
    {/if}
  </div>

  <div class="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
    <div class="grid min-w-0 gap-4">
      <Panel as="section" padding="md" aria-label="Series games">
        <HoopLegacyPanelHead
          kicker="Game by game"
          title="Series results"
          level={4}
          titleVariant="h4"
          badgeTone="neutral"
          badgeLabel={view.matchup !== null ? view.matchup.roundLabel : undefined}
        />
        {#if view.matchup === null}
          <p class="hl-note">{view.outcomeDetail}</p>
        {:else}
          <ol class="mt-2 list-none p-0">
            {#each view.matchup.games as game (game.id)}
              <li
                class="hl-series-game"
                data-status={game.status}
                data-result={game.won === true ? 'win' : game.won === false ? 'loss' : undefined}
              >
                <span class="hl-kick">{game.label}</span>
                {#if game.status === 'played'}
                  <span class="flex min-w-0 items-center gap-2">
                    <HoopLegacyTeamMark team={game.away} {manifest} className="h-6 w-6" />
                    <span class="truncate font-display text-base font-extrabold uppercase italic">
                      {game.away.abbreviation}
                      <span class="hl-muted text-xs not-italic">at</span>
                      {game.home.abbreviation}
                    </span>
                    <HoopLegacyTeamMark team={game.home} {manifest} className="h-6 w-6" />
                  </span>
                  <span class="hl-log-score justify-self-end">
                    <strong>{game.awayPoints}–{game.homePoints}</strong>
                    <small>{statusLabel(game)}</small>
                  </span>
                  <span></span>
                  {#if game.won !== null}
                    <span
                      class="hl-wl-block justify-self-end"
                      data-result={game.won ? 'win' : 'loss'}
                    >
                      <span aria-hidden="true">{game.won ? 'W' : 'L'}</span>
                      <span class="sr-only">{game.won ? 'Win' : 'Loss'}</span>
                    </span>
                  {/if}
                {:else}
                  <span class="flex min-w-0 items-center gap-2">
                    <HoopLegacyTeamMark team={game.home} {manifest} className="h-6 w-6" />
                    <span class="truncate font-display text-base font-extrabold uppercase italic">
                      {game.home.abbreviation}
                      <span class="hl-muted text-xs not-italic">vs</span>
                      {game.away.abbreviation}
                    </span>
                    <HoopLegacyTeamMark team={game.away} {manifest} className="h-6 w-6" />
                  </span>
                  <strong
                    class="hl-muted justify-self-end font-display text-lg italic"
                    aria-hidden="true">—</strong
                  >
                  <span class="hl-muted text-right text-xs">{statusLabel(game)}</span>
                {/if}
              </li>
            {/each}
          </ol>
          <p class="hl-note">{view.outcomeDetail}</p>
        {/if}
      </Panel>

      <Panel as="section" padding="md" aria-label="Your series line">
        <HoopLegacyPanelHead
          kicker="Your contribution"
          title="Series line"
          level={4}
          titleVariant="h4"
          badgeTone="accent"
          badgeLabel={view.playerRoleLabel ?? undefined}
        />
        {#if view.playerLine === null}
          <p class="hl-note">{view.playerLineNote}</p>
        {:else}
          <div class="hl-series-line-head">
            {#if athlete?.portrait.id}
              <PortraitFace
                portraitId={athlete.portrait.id}
                franchiseId={athlete.team.id}
                size="md"
                fallbackInitials={athlete.portrait.initials}
              />
            {:else}
              <span class="hl-face-fb h-12 w-12" aria-hidden="true"
                >{initialsOf(view.playerName ?? 'Your athlete')}</span
              >
            {/if}
            <span class="grid">
              <strong>{view.playerName ?? 'Your athlete'}</strong>
              <small class="hl-muted text-xs">This series only</small>
            </span>
          </div>
          <dl
            class="hl-stat-grid mt-3"
            aria-label={`${view.playerName ?? 'Your athlete'} · this series only`}
          >
            <div>
              <dt>GP</dt>
              <dd>{view.playerLine.gamesPlayed}</dd>
            </div>
            <div>
              <dt>MIN</dt>
              <dd>{view.playerLine.minutesPerGame}</dd>
            </div>
            <div>
              <dt>PTS</dt>
              <dd>{view.playerLine.pointsPerGame}</dd>
            </div>
            <div>
              <dt>REB</dt>
              <dd>{view.playerLine.reboundsPerGame}</dd>
            </div>
            <div>
              <dt>AST</dt>
              <dd>{view.playerLine.assistsPerGame}</dd>
            </div>
            <div>
              <dt>STL</dt>
              <dd>{view.playerLine.stealsPerGame}</dd>
            </div>
            <div>
              <dt>BLK</dt>
              <dd>{view.playerLine.blocksPerGame}</dd>
            </div>
            <div>
              <dt>FG%</dt>
              <dd>{view.playerLine.fieldGoalPct}</dd>
            </div>
            <div>
              <dt>3P%</dt>
              <dd>{view.playerLine.threePointPct}</dd>
            </div>
            <div>
              <dt>FT%</dt>
              <dd>{view.playerLine.freeThrowPct}</dd>
            </div>
          </dl>
          <p class="hl-note">{view.playerLineNote}</p>
        {/if}
      </Panel>
    </div>

    <aside class="min-w-0 lg:sticky lg:top-[5.25rem]">
      <Panel as="section" padding="md" aria-label="League bracket">
        <HoopLegacyPanelHead
          kicker="League bracket"
          title="Round by round"
          level={4}
          titleVariant="h4"
        />
        <p class="hl-note" style="margin-top:0.4rem">{view.bracketNote}</p>
        <details class="hl-bracket mt-3">
          <summary class="min-h-11 cursor-pointer py-2 font-bold text-[var(--hl-focus)]"
            >Open league bracket</summary
          >
          <div class="hl-bracket-body">
            {@render bracketRounds()}
          </div>
        </details>
      </Panel>
    </aside>
  </div>
</div>
