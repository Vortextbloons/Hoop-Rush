<script lang="ts">
  import type { Snippet } from 'svelte';
  import { ChevronRight, Play, Trophy } from '@lucide/svelte';
  import { initialsOf } from '#lib/branding.js';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HoopLegacyCourtLines from './HoopLegacyCourtLines.svelte';
  import HoopLegacyDataTable from './HoopLegacyDataTable.svelte';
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
                class="hl-row justify-between"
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

<div data-hl-destination="playoffs">
  <Panel
    as="section"
    padding="lg"
    class="relative overflow-hidden"
    data-tone={view.outcomeTone}
    aria-label="Playoff series"
  >
    <span
      class="pointer-events-none absolute inset-y-0 right-0 hidden w-72 text-[var(--hl-blue)] opacity-25 md:block"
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
        <div
          class="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-xl border border-[var(--hl-line)] bg-[var(--hl-navy)] px-4 py-3"
          aria-label="Series score"
        >
          <div class="grid justify-items-center gap-1 text-center">
            <HoopLegacyTeamMark
              team={view.matchup.home}
              {manifest}
              variant="playoff"
              className="h-12 w-12"
            />
            <strong>{view.matchup.home.abbreviation}</strong>
            <span class="hl-muted text-xs">{view.matchup.home.label}</span>
          </div>
          <div
            class="grid justify-items-center gap-1.5 text-center"
            aria-label={view.matchup.seriesScoreLabel}
          >
            {#key view.matchup.seriesScoreLabel}
              <span class="font-display text-4xl font-black">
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
            <small class="hl-muted">{view.matchup.nextGameLabel}</small>
          </div>
          <div class="grid justify-items-center gap-1 text-center">
            <HoopLegacyTeamMark
              team={view.matchup.away}
              {manifest}
              variant="playoff"
              className="h-12 w-12"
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
          <ol class="hl-list mt-2">
            {#each view.matchup.games as game (game.id)}
              <li
                class="hl-row"
                data-status={game.status}
                data-result={game.won === true ? 'win' : game.won === false ? 'loss' : undefined}
              >
                <span class="hl-kick w-20 shrink-0">{game.label}</span>
                {#if game.status === 'played'}
                  <span class="min-w-0 flex-1"
                    >{game.away.abbreviation} at {game.home.abbreviation}</span
                  >
                  <strong class="font-display text-lg">{game.awayPoints}–{game.homePoints}</strong>
                  <span class="hl-muted min-w-16 text-right text-sm">{statusLabel(game)}</span>
                  {#if game.won !== null}
                    <span
                      class="grid h-7 w-7 place-items-center rounded-full font-mono text-xs font-black {game.won
                        ? 'bg-[var(--hl-positive)] text-[var(--hl-navy)]'
                        : 'bg-[var(--hl-negative)] text-[var(--hl-navy)]'}"
                    >
                      <span aria-hidden="true">{game.won ? 'W' : 'L'}</span>
                      <span class="sr-only">{game.won ? 'Win' : 'Loss'}</span>
                    </span>
                  {/if}
                {:else}
                  <span class="min-w-0 flex-1"
                    >{game.home.abbreviation} vs {game.away.abbreviation}</span
                  >
                  <strong class="hl-muted font-display text-lg" aria-hidden="true">—</strong>
                  <span class="hl-muted min-w-16 text-right text-sm">{statusLabel(game)}</span>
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
          <div class="mt-3 flex items-center gap-3">
            {#if athlete?.portrait.id}
              <PortraitFace
                portraitId={athlete.portrait.id}
                franchiseId={athlete.team.id}
                size="sm"
                fallbackInitials={athlete.portrait.initials}
              />
            {:else}
              <span class="hl-face-fb h-9 w-9" aria-hidden="true"
                >{initialsOf(view.playerName ?? 'Your athlete')}</span
              >
            {/if}
            <span class="grid">
              <strong>{view.playerName ?? 'Your athlete'}</strong>
              <small class="hl-muted">This series only</small>
            </span>
          </div>
          <div class="hl-scroll mt-3">
            <HoopLegacyDataTable
              caption={`${view.playerName ?? 'Your athlete'} · this series only`}
              headers={['GP', 'MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', 'FG%', '3P%', 'FT%']}
            >
              <tr>
                <td>{view.playerLine.gamesPlayed}</td>
                <td>{view.playerLine.minutesPerGame}</td>
                <td>{view.playerLine.pointsPerGame}</td>
                <td>{view.playerLine.reboundsPerGame}</td>
                <td>{view.playerLine.assistsPerGame}</td>
                <td>{view.playerLine.stealsPerGame}</td>
                <td>{view.playerLine.blocksPerGame}</td>
                <td>{view.playerLine.fieldGoalPct}</td>
                <td>{view.playerLine.threePointPct}</td>
                <td>{view.playerLine.freeThrowPct}</td>
              </tr>
            </HoopLegacyDataTable>
          </div>
          <p class="hl-note">{view.playerLineNote}</p>
        {/if}
      </Panel>
    </div>

    <aside class="min-w-0">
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
