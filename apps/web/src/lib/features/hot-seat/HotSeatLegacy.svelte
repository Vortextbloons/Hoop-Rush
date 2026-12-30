<script lang="ts">
  import type {
    HotSeatAwardWinner,
    HotSeatDraftLedgerEntry,
    HotSeatState,
  } from '@hoop-rush/data-contracts';
  import { Trophy } from '@lucide/svelte';
  import AwardCard from '#lib/components/screens/AwardCard.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import HotSeatBracket from './HotSeatBracket.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import { archiveLeaderGroups } from './hot-seat-leaders.ts';
  import {
    finalsMadeByUser,
    isGoldGrade,
    playoffFinishLabel,
    scenarioMetaOf,
    seatStatusLabel,
    seatStatusTone,
    seriesWinsByUser,
    titlesWonByUser,
    userRecordOf,
    userTeamOf,
  } from './hot-seat-presentation.js';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  type LegacySection = 'archive' | 'honors' | 'moves' | 'records';
  let section = $state<LegacySection>('archive');

  interface SeasonRecordRow {
    readonly seasonKey: string;
    readonly wins: number;
    readonly losses: number;
    readonly pct: number;
    readonly isCurrent: boolean;
  }

  interface TitleSeasonRow {
    readonly seasonKey: string;
    readonly wins: number;
    readonly losses: number;
    readonly isCurrent: boolean;
  }

  interface FinalsTripRow {
    readonly seasonKey: string;
    readonly result: 'Champion' | 'Finals';
    readonly isCurrent: boolean;
  }

  interface UserGameResult {
    readonly gameId: string;
    readonly phase: 'regular' | 'playoff';
    readonly isHome: boolean;
    readonly userScore: number;
    readonly opponentScore: number;
    readonly opponentAbbreviation: string;
    readonly margin: number;
    readonly won: boolean;
    readonly round: number | null;
    readonly gameOrdinal: number | null;
  }

  const GRADE_ORDER: readonly string[] = [
    'A+',
    'A',
    'A-',
    'B+',
    'B',
    'B-',
    'C+',
    'C',
    'C-',
    'D',
    'F',
  ];

  function gradeRank(grade: string): number {
    const index = GRADE_ORDER.indexOf(grade);
    return index === -1 ? GRADE_ORDER.length : index;
  }

  function winPctText(pct: number | null): string {
    if (pct === null) return '—';
    return pct.toFixed(3).replace(/^0/, '');
  }

  function seasonRow(
    seasonKey: string,
    wins: number,
    losses: number,
    isCurrent: boolean,
  ): SeasonRecordRow | null {
    const games = wins + losses;
    if (games <= 0) return null;
    return { seasonKey, wins, losses, pct: wins / games, isCurrent };
  }

  function gameLineNote(game: UserGameResult): string {
    const venue = game.isHome ? 'vs' : '@';
    const phase =
      game.phase === 'playoff'
        ? ` · R${String(game.round ?? '?')} G${String(game.gameOrdinal ?? '?')}`
        : '';
    return `${venue} ${game.opponentAbbreviation} · ${game.won ? 'W' : 'L'} ${String(game.userScore)}–${String(game.opponentScore)}${phase}`;
  }

  const userTeam = $derived(userTeamOf(run));
  const currentRecord = $derived(userRecordOf(run));
  const reversedHistory = $derived([...run.history].reverse());
  const currentSeasonArchived = $derived(
    run.history.some((archive) => archive.seasonKey === run.seasonKey),
  );
  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));

  const stretchBadges = $derived(
    run.header.stretchBadges.length > 0
      ? run.header.stretchBadges
      : run.header.stretchBadge !== null
        ? [run.header.stretchBadge]
        : [],
  );

  const allTimeRecord = $derived.by(() => {
    let wins = 0;
    let losses = 0;
    for (const archive of run.history) {
      wins += archive.userRegularWins;
      losses += archive.userRegularLosses;
    }
    if (!currentSeasonArchived) {
      wins += currentRecord.wins;
      losses += currentRecord.losses;
    }
    const games = wins + losses;
    return { wins, losses, pct: games > 0 ? wins / games : null };
  });

  const allTimeNote = $derived.by(() => {
    const archived = run.history.length;
    const currentGames = currentSeasonArchived ? 0 : currentRecord.wins + currentRecord.losses;
    const pct = winPctText(allTimeRecord.pct);
    if (archived === 0) {
      return `${pct} · Current season ${run.seasonKey}`;
    }
    const archivedLabel = `${String(archived)} archived ${archived === 1 ? 'season' : 'seasons'}`;
    if (currentGames > 0) {
      return `${pct} · ${archivedLabel} + ${run.seasonKey} current`;
    }
    return `${pct} · ${archivedLabel}`;
  });

  const seasonRows = $derived.by((): readonly SeasonRecordRow[] => {
    const rows: SeasonRecordRow[] = [];
    for (const archive of run.history) {
      const row = seasonRow(
        archive.seasonKey,
        archive.userRegularWins,
        archive.userRegularLosses,
        false,
      );
      if (row !== null) rows.push(row);
    }
    const current = seasonRow(run.seasonKey, currentRecord.wins, currentRecord.losses, true);
    if (current !== null && !currentSeasonArchived) rows.push(current);
    return rows;
  });

  const bestSeason = $derived.by((): SeasonRecordRow | null => {
    if (seasonRows.length === 0) return null;
    return (
      [...seasonRows].sort(
        (left, right) =>
          right.pct - left.pct ||
          right.wins - left.wins ||
          left.losses - right.losses ||
          left.seasonKey.localeCompare(right.seasonKey),
      )[0] ?? null
    );
  });

  const worstSeason = $derived.by((): SeasonRecordRow | null => {
    if (seasonRows.length === 0) return null;
    return (
      [...seasonRows].sort(
        (left, right) =>
          left.pct - right.pct ||
          left.wins - right.wins ||
          right.losses - left.losses ||
          left.seasonKey.localeCompare(right.seasonKey),
      )[0] ?? null
    );
  });

  const liveChampion = $derived(
    run.playoffs?.championTeamId === run.userTeamId && !currentSeasonArchived,
  );

  const titleSeasons = $derived.by((): readonly TitleSeasonRow[] => {
    const rows: TitleSeasonRow[] = [];
    for (const archive of run.history) {
      if (archive.championTeamId !== run.userTeamId) continue;
      rows.push({
        seasonKey: archive.seasonKey,
        wins: archive.userRegularWins,
        losses: archive.userRegularLosses,
        isCurrent: false,
      });
    }
    if (liveChampion) {
      rows.push({
        seasonKey: run.seasonKey,
        wins: currentRecord.wins,
        losses: currentRecord.losses,
        isCurrent: true,
      });
    }
    return rows;
  });

  const championshipCount = $derived(titlesWonByUser(run) + (liveChampion ? 1 : 0));

  const liveFinalsTrip = $derived(
    !currentSeasonArchived &&
      (liveChampion ||
        run.playoffs?.userFinish === 'finals' ||
        run.playoffs?.userFinish === 'champion'),
  );

  const finalsTrips = $derived(finalsMadeByUser(run) + (liveFinalsTrip ? 1 : 0));

  const finalsSeasons = $derived.by((): readonly FinalsTripRow[] => {
    const rows: FinalsTripRow[] = [];
    for (const archive of run.history) {
      if (archive.userPlayoffFinish !== 'finals' && archive.userPlayoffFinish !== 'champion') {
        continue;
      }
      rows.push({
        seasonKey: archive.seasonKey,
        result: archive.championTeamId === run.userTeamId ? 'Champion' : 'Finals',
        isCurrent: false,
      });
    }
    if (liveFinalsTrip) {
      rows.push({
        seasonKey: run.seasonKey,
        result: liveChampion ? 'Champion' : 'Finals',
        isCurrent: true,
      });
    }
    return rows;
  });

  const livePlayoffAppearance = $derived.by(() => {
    if (currentSeasonArchived) return false;
    if (liveChampion) return true;
    const finish = run.playoffs?.userFinish ?? null;
    return finish !== null && finish !== 'missed';
  });

  const playoffAppearances = $derived(
    run.history.filter((archive) => archive.userPlayoffFinish !== 'missed').length +
      (livePlayoffAppearance ? 1 : 0),
  );

  const totalSeriesWins = $derived(seriesWinsByUser(run));

  const bestReview = $derived.by(() => {
    if (run.seatAssessments.length === 0) return null;
    return (
      [...run.seatAssessments].sort(
        (left, right) => right.score - left.score || gradeRank(left.grade) - gradeRank(right.grade),
      )[0] ?? null
    );
  });

  const draftPicks = $derived.by((): readonly HotSeatDraftLedgerEntry[] => {
    const picks: HotSeatDraftLedgerEntry[] = [];
    for (const entry of run.gmLedger) {
      if (entry.kind === 'draft-pick') picks.push(entry);
    }
    picks.reverse();
    return picks;
  });

  const userAwardWinners = $derived.by(() => {
    const rows: {
      readonly key: string;
      readonly seasonKey: string;
      readonly award: HotSeatAwardWinner;
    }[] = [];
    for (const archive of reversedHistory) {
      for (const award of archive.awards) {
        if (award.teamId !== run.userTeamId) continue;
        rows.push({
          key: `${archive.seasonKey}:${award.awardId}:${award.playerId ?? award.displayName ?? award.teamId}`,
          seasonKey: archive.seasonKey,
          award,
        });
      }
    }
    return rows;
  });

  const currentSeasonGames = $derived.by((): readonly UserGameResult[] => {
    const userTeamId = run.userTeamId;
    return [...run.season.games]
      .filter((game) => game.homeTeamId === userTeamId || game.awayTeamId === userTeamId)
      .sort(
        (left, right) =>
          left.dayOffset - right.dayOffset ||
          left.slot - right.slot ||
          left.gameId.localeCompare(right.gameId),
      )
      .map((game) => {
        const isHome = game.homeTeamId === userTeamId;
        const userScore = isHome ? game.homePoints : game.awayPoints;
        const opponentScore = isHome ? game.awayPoints : game.homePoints;
        const opponentTeamId = isHome ? game.awayTeamId : game.homeTeamId;
        const opponent = teamById.get(opponentTeamId);
        return {
          gameId: game.gameId,
          phase: game.phase,
          isHome,
          userScore,
          opponentScore,
          opponentAbbreviation: opponent?.abbreviation ?? opponentTeamId.slice(0, 3).toUpperCase(),
          margin: userScore - opponentScore,
          won: userScore > opponentScore,
          round: game.round,
          gameOrdinal: game.gameOrdinal,
        };
      });
  });

  const gameHighlights = $derived.by(
    (): {
      readonly highestPoints: UserGameResult | null;
      readonly biggestWin: UserGameResult | null;
      readonly longestWinStreak: number;
      readonly currentWinStreak: number;
    } => {
      if (currentSeasonGames.length === 0) {
        return {
          highestPoints: null,
          biggestWin: null,
          longestWinStreak: 0,
          currentWinStreak: 0,
        };
      }
      let highestPoints: UserGameResult | null = null;
      let biggestWin: UserGameResult | null = null;
      let longestWinStreak = 0;
      let currentWinStreak = 0;
      for (const game of currentSeasonGames) {
        if (highestPoints === null || game.userScore > highestPoints.userScore) {
          highestPoints = game;
        }
        if (game.won) {
          currentWinStreak += 1;
          if (currentWinStreak > longestWinStreak) longestWinStreak = currentWinStreak;
          if (biggestWin === null || game.margin > biggestWin.margin) biggestWin = game;
        } else {
          currentWinStreak = 0;
        }
      }
      return { highestPoints, biggestWin, longestWinStreak, currentWinStreak };
    },
  );
</script>

<div class="hs-grid-safe grid w-full min-w-0 max-w-full gap-4">
  <header class="min-w-0">
    <p class="hs-kicker">Franchise legacy · {run.seasonKey}</p>
    <h2 class="hs-title m-0 mt-0.5">Legacy</h2>
    <p class="m-0 mt-1 max-w-prose text-sm text-[var(--hs-muted)]">
      The record book of the {userTeam.displayName} era — archived seasons, honors, front-office moves,
      and franchise records in one place.
    </p>
  </header>

  <div class="hs-legacy-tabs">
    <Tabs
      label="Legacy view"
      value={section}
      onchange={(next) => (section = next)}
      variant="underline"
      fullWidth
      idPrefix="hs-legacy"
      options={[
        { value: 'archive', label: 'Archive' },
        { value: 'honors', label: 'Honors' },
        { value: 'moves', label: 'Moves' },
        { value: 'records', label: 'Records' },
      ]}
    />
  </div>

  <div
    role="tabpanel"
    id={`hs-legacy-panel-${section}`}
    aria-labelledby={`hs-legacy-tab-${section}`}
    class="min-w-0"
  >
    {#key section}
      <div class="hs-enter min-w-0">
        {#if section === 'archive'}
          <div class="grid gap-3">
            {#if reversedHistory.length === 0}
              <Panel as="section" padding="md" class="hs-glass grid gap-3">
                <EmptyState
                  surface="none"
                  title="No archived seasons yet"
                  message={`Finish Year 1 with ${userTeam.displayName} to unlock the archive — season cards, leaders, awards, playoff brackets, and retirements.`}
                />
                <div class="flex justify-center">
                  <Button size="sm" tone="secondary" onclick={() => (section = 'records')}>
                    View current season records
                  </Button>
                </div>
              </Panel>
            {:else}
              {#each reversedHistory as archive (archive.seasonKey)}
                {@const leaderGroups = archiveLeaderGroups(archive.leaders)}
                {@const wonTitle = archive.championTeamId === run.userTeamId}
                <Panel
                  as="article"
                  padding="md"
                  class={`hs-glass grid gap-3${wonTitle ? ' border-l-[3px] border-l-[var(--hs-gold)]' : ''}`}
                >
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap items-baseline gap-3">
                      <h3 class="hs-num m-0 text-2xl font-extrabold">{archive.seasonKey}</h3>
                      <span class="hs-mono-num text-sm font-bold">
                        {archive.userRegularWins}–{archive.userRegularLosses}
                      </span>
                      <Badge
                        class={wonTitle ? 'hs-gold-seal' : undefined}
                        tone={wonTitle ? 'accent' : 'neutral'}
                      >
                        {playoffFinishLabel(archive.userPlayoffFinish)}
                      </Badge>
                    </div>
                    <span class="font-mono text-xs text-[var(--hs-muted)]">
                      Champion: {archive.championTeamName ?? '—'}
                    </span>
                  </div>

                  {#if leaderGroups.length > 0}
                    <div
                      class="hs-legacy-leaders"
                      aria-label={`${archive.seasonKey} season leaders`}
                    >
                      {#each leaderGroups as group (group.category)}
                        {@const top = group.leaders[0]}
                        {#if top !== undefined}
                          <span class="hs-legacy-leader">
                            <span class="hs-legacy-leader-label">{group.label}</span>
                            <strong>{top.displayName}</strong>
                            <span class="hs-legacy-leader-value">
                              {top.displayValue}
                              {group.unit}
                            </span>
                          </span>
                        {/if}
                      {/each}
                    </div>
                  {/if}

                  <Disclosure
                    summary="Awards & retirements"
                    meta={`${String(archive.awards.length)} awards`}
                  >
                    {#if archive.awards.length === 0}
                      <p class="m-0 text-xs text-[var(--hs-muted)]">
                        No individual awards were recorded for {archive.seasonKey}.
                      </p>
                    {:else}
                      <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                        {#each archive.awards as award, idx (award.awardId)}
                          <AwardCard
                            title={award.title}
                            subtitle={award.teamName}
                            sealLabel={archive.seasonKey}
                            decided={true}
                            userHighlight={award.teamId === run.userTeamId}
                            animated={false}
                            index={idx}
                          >
                            <div class="mt-2 flex items-center gap-2">
                              <div class="h-9 w-9 shrink-0">
                                <HotSeatPortrait
                                  playerId={award.playerId ?? ''}
                                  displayName={award.displayName ?? 'Player'}
                                  variant="circle"
                                />
                              </div>
                              <div class="min-w-0">
                                <p
                                  class="m-0 truncate font-display text-base leading-tight font-extrabold uppercase"
                                >
                                  {award.displayName ?? '—'}
                                </p>
                                <p class="m-0 font-mono text-[0.6875rem] text-[var(--hs-muted)]">
                                  {award.statLine}
                                </p>
                              </div>
                            </div>
                          </AwardCard>
                        {/each}
                      </div>
                    {/if}
                    {#if archive.retirements.length > 0}
                      <p class="mt-2 mb-0 text-xs text-[var(--hs-muted)]">
                        Retired: {archive.retirements
                          .map(
                            (retirement) => `${retirement.displayName} (${String(retirement.age)})`,
                          )
                          .join(', ')}
                      </p>
                    {/if}
                  </Disclosure>

                  {#if archive.playoffs !== null && archive.playoffs.series.length > 0}
                    <Disclosure summary="Playoff bracket" meta={`${archive.seasonKey} postseason`}>
                      <HotSeatBracket
                        teams={run.teams}
                        seasonKey={archive.seasonKey}
                        userTeamId={run.userTeamId}
                        playoffs={archive.playoffs}
                        ariaLabel={`${archive.seasonKey} playoff bracket`}
                      />
                    </Disclosure>
                  {/if}
                </Panel>
              {/each}
            {/if}
          </div>
        {:else if section === 'honors'}
          <div class="grid gap-4">
            <Panel as="section" padding="md" class="hs-glass grid gap-3">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p class="hs-kicker">Championship banners</p>
                  <h3 class="hs-heading m-0 mt-0.5">Raised to the rafters</h3>
                </div>
                <Badge
                  class={championshipCount > 0 ? 'hs-gold-seal' : undefined}
                  tone={championshipCount > 0 ? 'accent' : 'neutral'}
                >
                  {championshipCount}
                  {championshipCount === 1 ? 'title' : 'titles'}
                </Badge>
              </div>

              {#if titleSeasons.length === 0}
                <EmptyState
                  surface="none"
                  title="No banners raised yet"
                  message={`Win a championship with ${userTeam.displayName} to hang the first banner in franchise history.`}
                />
              {:else}
                <div class="hs-legacy-banners">
                  {#each titleSeasons as banner (banner.seasonKey)}
                    <article class="hs-legacy-banner hs-gold-seal" data-tone="gold">
                      <span class="hs-legacy-banner-seal">
                        <Trophy size={13} aria-hidden="true" />
                        Champion
                      </span>
                      <strong class="hs-num hs-legacy-banner-year">{banner.seasonKey}</strong>
                      <span class="hs-mono-num text-xs text-[var(--hs-muted)]">
                        {banner.wins}–{banner.losses} · {userTeam.displayName}
                      </span>
                      {#if banner.isCurrent}
                        <Badge tone="primary">Current season</Badge>
                      {/if}
                    </article>
                  {/each}
                </div>
              {/if}

              <div class="hs-legacy-finals border-t border-[var(--hs-line-soft)] pt-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <p class="hs-label m-0 text-[var(--hs-rim-text)]">
                    Finals trips · {finalsTrips}
                  </p>
                </div>
                {#if finalsSeasons.length === 0}
                  <p class="m-0 mt-1.5 text-xs text-[var(--hs-muted)]">
                    No Finals appearances yet. Break through the conference to earn a trip.
                  </p>
                {:else}
                  <div class="mt-2 flex flex-wrap gap-1.5">
                    {#each finalsSeasons as trip (`${trip.seasonKey}:${trip.isCurrent ? 'current' : 'archive'}`)}
                      <span class="hs-legacy-chip">
                        <strong>{trip.seasonKey}</strong>
                        <span>{trip.result}</span>
                      </span>
                    {/each}
                  </div>
                {/if}
              </div>
            </Panel>

            <Panel as="section" padding="md" class="hs-glass grid gap-3">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p class="hs-kicker">Dynasty markers</p>
                  <h3 class="hs-heading m-0 mt-0.5">Stretch badges</h3>
                </div>
                <Badge tone={stretchBadges.length > 0 ? 'accent' : 'neutral'}>
                  {stretchBadges.length}
                </Badge>
              </div>
              {#if stretchBadges.length === 0}
                <p class="m-0 text-xs text-[var(--hs-muted)]">
                  No stretch badges earned yet. Sustained winning runs and deep playoff pushes
                  unlock them.
                </p>
              {:else}
                <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {#each stretchBadges as badge (`${badge.id}-${badge.earnedSeasonKey}`)}
                    <div class="hs-legacy-badge">
                      <Trophy size={15} class="hs-gold-text shrink-0" aria-hidden="true" />
                      <div class="min-w-0">
                        <strong
                          class="block font-display text-base leading-tight font-extrabold uppercase"
                        >
                          {badge.label}
                        </strong>
                        <span class="mt-0.5 block text-xs leading-relaxed text-[var(--hs-muted)]">
                          {badge.detail}
                        </span>
                        <span class="mt-1 block font-mono text-[0.65rem] text-[var(--hs-dim)]">
                          {badge.earnedSeasonKey}
                        </span>
                      </div>
                    </div>
                  {/each}
                </div>
              {/if}
            </Panel>

            <Panel as="section" padding="md" class="hs-glass grid gap-3">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p class="hs-kicker">Ownership file</p>
                  <h3 class="hs-heading m-0 mt-0.5">Annual ownership reviews</h3>
                </div>
                <Badge tone="neutral">
                  {run.seatAssessments.length}
                  {run.seatAssessments.length === 1 ? 'review' : 'reviews'}
                </Badge>
              </div>
              {#if run.seatAssessments.length === 0}
                <EmptyState
                  surface="none"
                  title="No ownership reviews yet"
                  message="Complete a season to receive your first annual grade and seat status from the front office."
                />
              {:else}
                <div class="hs-legacy-reviews">
                  {#each run.seatAssessments as assessment (assessment.assessmentId)}
                    {@const gold = isGoldGrade(assessment.grade)}
                    {@const fired = assessment.fired || assessment.seatStatus === 'fired'}
                    <article
                      class={['hs-legacy-review', gold ? 'hs-gold-seal' : undefined]}
                      data-tone={gold ? 'gold' : fired ? 'fired' : 'cold'}
                    >
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <span class="hs-mono-num text-xs text-[var(--hs-muted)]">
                          {assessment.seasonKey}
                        </span>
                        <Badge tone={seatStatusTone(assessment.seatStatus)}>
                          {seatStatusLabel(assessment.seatStatus)}
                        </Badge>
                      </div>
                      <div class="mt-1 flex flex-wrap items-baseline gap-2">
                        <strong
                          class={[
                            'hs-num hs-legacy-review-grade font-extrabold',
                            gold
                              ? 'hs-gold-text'
                              : fired
                                ? 'text-[var(--hs-bad)]'
                                : 'text-[var(--hs-ink)]',
                          ]}
                        >
                          {assessment.grade}
                        </strong>
                        <span class="hs-mono-num text-xs text-[var(--hs-muted)]">
                          {assessment.score.toFixed(1)} / 100
                        </span>
                      </div>
                      <p class="mt-1 mb-0 text-sm leading-snug font-semibold text-[var(--hs-ink)]">
                        {assessment.expectationLabel}
                      </p>
                      <p class="mt-0.5 mb-0 text-xs leading-relaxed text-[var(--hs-muted)]">
                        {assessment.expectationDetail}
                      </p>
                      <span
                        class={[
                          'mt-1.5 block text-[0.7rem] font-semibold',
                          assessment.mandateMet ? 'text-[var(--hs-good)]' : 'text-[var(--hs-bad)]',
                        ]}
                      >
                        {assessment.mandateMet ? 'Mandate met' : 'Mandate missed'}
                      </span>
                    </article>
                  {/each}
                </div>
              {/if}
            </Panel>

            <Panel as="section" padding="md" class="hs-glass grid gap-3">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p class="hs-kicker">Individual honors</p>
                  <h3 class="hs-heading m-0 mt-0.5">Your award winners</h3>
                </div>
                <Badge tone={userAwardWinners.length > 0 ? 'accent' : 'neutral'}>
                  {userAwardWinners.length}
                  {userAwardWinners.length === 1 ? 'award' : 'awards'}
                </Badge>
              </div>
              {#if userAwardWinners.length === 0}
                <EmptyState
                  surface="none"
                  title="No player awards yet"
                  message="When your players win MVP, Finals MVP, or other major awards, their honors will be enshrined here."
                />
              {:else}
                <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {#each userAwardWinners as row, idx (row.key)}
                    <AwardCard
                      title={row.award.title}
                      subtitle={`${row.seasonKey} · ${row.award.teamName}`}
                      sealLabel={row.seasonKey}
                      decided={true}
                      userHighlight={true}
                      animated={false}
                      index={idx}
                    >
                      <div class="mt-2.5 flex items-center gap-2.5">
                        <div class="h-10 w-10 shrink-0">
                          <HotSeatPortrait
                            playerId={row.award.playerId ?? ''}
                            displayName={row.award.displayName ?? 'Player'}
                            variant="circle"
                          />
                        </div>
                        <div class="min-w-0">
                          <p
                            class="m-0 truncate font-display text-base leading-tight font-extrabold uppercase"
                          >
                            {row.award.displayName ?? '—'}
                          </p>
                          <p
                            class="mt-0.5 mb-0 truncate font-mono text-[0.6875rem] text-[var(--hs-muted)]"
                          >
                            {row.award.statLine}
                          </p>
                        </div>
                      </div>
                    </AwardCard>
                  {/each}
                </div>
              {/if}
            </Panel>

            <Panel as="section" padding="md" class="hs-glass grid gap-3">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p class="hs-kicker">Pressure wall ledger</p>
                  <h3 class="hs-heading m-0 mt-0.5">Scenario records</h3>
                </div>
                <Badge tone="neutral">
                  {controller.records.length}
                  {controller.records.length === 1 ? 'record' : 'records'}
                </Badge>
              </div>
              {#if controller.records.length === 0}
                <EmptyState
                  surface="none"
                  title="No scenario records yet"
                  message="Finish a scored run in any scenario to save your best grade and latest final report here."
                />
              {:else}
                <div class="hs-legacy-scenario-grid">
                  {#each controller.records as record (record.scenarioId)}
                    {@const meta = scenarioMetaOf(record.scenarioId)}
                    {@const best = record.best}
                    {@const final = record.final}
                    {@const finalGrade =
                      final === null
                        ? null
                        : (final.frozenOutcome.finalGrade ?? final.frozenOutcome.reportCard.grade)}
                    <article class="hs-legacy-scenario-card">
                      <div class="min-w-0">
                        <p class="hs-kicker">{meta.seasonKey} · {meta.teamName}</p>
                        <h4 class="hs-heading m-0 mt-0.5">{meta.shortName}</h4>
                      </div>
                      <div class="hs-legacy-scenario-stats">
                        <div>
                          <span class="hs-label">Best grade</span>
                          {#if best !== null}
                            <strong
                              class={[
                                'hs-num text-2xl leading-none font-extrabold',
                                isGoldGrade(best.grade) ? 'hs-gold-text' : 'text-[var(--hs-ink)]',
                              ]}
                            >
                              {best.grade}
                            </strong>
                            <span class="hs-mono-num text-[0.7rem] text-[var(--hs-muted)]">
                              {best.score.toFixed(1)} / 100 · {best.frozenOutcome.seasonKey}
                            </span>
                          {:else}
                            <strong
                              class="hs-num text-2xl leading-none font-extrabold text-[var(--hs-dim)]"
                            >
                              —
                            </strong>
                            <span class="text-[0.7rem] text-[var(--hs-muted)]">
                              No graded finish
                            </span>
                          {/if}
                        </div>
                        <div>
                          <span class="hs-label">Latest final</span>
                          {#if final !== null && finalGrade !== null}
                            <strong
                              class={[
                                'hs-num text-2xl leading-none font-extrabold',
                                isGoldGrade(finalGrade) ? 'hs-gold-text' : 'text-[var(--hs-ink)]',
                              ]}
                            >
                              {finalGrade}
                            </strong>
                            <span class="hs-mono-num text-[0.7rem] text-[var(--hs-muted)]">
                              {final.frozenOutcome.reportCard.score.toFixed(1)} / 100 · {final
                                .frozenOutcome.seasonKey}{final.frozenOutcome.fired
                                ? ' · Fired'
                                : ''}
                            </span>
                          {:else}
                            <strong
                              class="hs-num text-2xl leading-none font-extrabold text-[var(--hs-dim)]"
                            >
                              —
                            </strong>
                            <span class="text-[0.7rem] text-[var(--hs-muted)]">
                              No final report
                            </span>
                          {/if}
                        </div>
                      </div>
                    </article>
                  {/each}
                </div>
              {/if}
            </Panel>
          </div>
        {:else if section === 'moves'}
          <div class="grid gap-4 lg:grid-cols-2">
            <Panel as="section" padding="md" class="hs-glass grid content-start gap-3">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p class="hs-kicker">Front office</p>
                  <h3 class="hs-heading m-0 mt-0.5">GM ledger</h3>
                </div>
                <Badge tone="neutral">{run.gmLedger.length} moves</Badge>
              </div>
              {#if run.gmLedger.length === 0}
                <EmptyState
                  surface="none"
                  title="No GM moves yet"
                  message="Trades and draft picks you make will build the franchise ledger here."
                />
              {:else}
                <ul class="m-0 grid list-none gap-2 p-0">
                  {#each [...run.gmLedger].reverse() as entry (entry.entryId)}
                    <li class="hs-legacy-move">
                      <div class="flex flex-wrap items-center gap-2">
                        <Badge tone={entry.kind === 'trade' ? 'accent' : 'primary'}>
                          {entry.kind === 'trade' ? 'Trade' : `Pick #${String(entry.pickNumber)}`}
                        </Badge>
                        <span class="hs-mono-num text-xs text-[var(--hs-muted)]">
                          {entry.seasonKey}
                        </span>
                        {#if entry.kind === 'draft-pick'}
                          <span class="text-xs text-[var(--hs-muted)]">
                            {entry.prospectName} · {entry.teamName}
                          </span>
                        {:else}
                          <span class="text-xs text-[var(--hs-muted)]">
                            {entry.partnerTeamName}
                          </span>
                        {/if}
                      </div>
                      <p class="m-0 text-sm leading-relaxed text-[var(--hs-muted)]">
                        {entry.note}
                      </p>
                    </li>
                  {/each}
                </ul>
              {/if}
            </Panel>

            <Panel as="section" padding="md" class="hs-glass grid content-start gap-3">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p class="hs-kicker">League wire</p>
                  <h3 class="hs-heading m-0 mt-0.5">Around the league</h3>
                </div>
                <Badge tone="neutral">{run.leagueTransactions.length} trades</Badge>
              </div>
              {#if run.leagueTransactions.length === 0}
                <EmptyState
                  surface="none"
                  title="No league moves yet"
                  message="Trades around the league will be logged here as other front offices wheel and deal."
                />
              {:else}
                <ul class="m-0 grid list-none gap-2 p-0">
                  {#each [...run.leagueTransactions].reverse() as transaction (transaction.transactionId)}
                    <li class="hs-legacy-move">
                      <div class="flex flex-wrap items-center gap-2">
                        <Badge tone="neutral">League trade</Badge>
                        <span class="hs-mono-num text-xs text-[var(--hs-muted)]">
                          {transaction.seasonKey}
                        </span>
                        {#if transaction.slot !== null}
                          <span class="font-mono text-[0.65rem] text-[var(--hs-dim)]">
                            Slot {transaction.slot}
                          </span>
                        {/if}
                      </div>
                      <p class="m-0 text-sm leading-relaxed text-[var(--hs-muted)]">
                        {transaction.summary}
                      </p>
                    </li>
                  {/each}
                </ul>
              {/if}
            </Panel>
          </div>
        {:else}
          <div class="grid gap-4">
            <Panel as="section" padding="md" class="hs-glass grid gap-3">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p class="hs-kicker">Record book</p>
                  <h3 class="hs-heading m-0 mt-0.5">Franchise résumé</h3>
                  <p class="m-0 mt-1 max-w-prose text-xs text-[var(--hs-muted)]">
                    Every archived season plus the current {run.seasonKey} campaign.
                  </p>
                </div>
              </div>
              <StatGrid columns={4} mobile={2} gap="sm">
                <StatTile
                  label="All-time record"
                  value={`${String(allTimeRecord.wins)}–${String(allTimeRecord.losses)}`}
                  note={allTimeNote}
                  surface="tile"
                  size="md"
                />
                <StatTile
                  label="Best season"
                  value={bestSeason !== null
                    ? `${String(bestSeason.wins)}–${String(bestSeason.losses)}`
                    : '—'}
                  note={bestSeason !== null
                    ? `${bestSeason.seasonKey}${bestSeason.isCurrent ? ' (current)' : ''} · ${winPctText(bestSeason.pct)}`
                    : 'No games played yet'}
                  surface="tile"
                  size="md"
                />
                <StatTile
                  label="Worst season"
                  value={worstSeason !== null
                    ? `${String(worstSeason.wins)}–${String(worstSeason.losses)}`
                    : '—'}
                  note={worstSeason !== null
                    ? `${worstSeason.seasonKey}${worstSeason.isCurrent ? ' (current)' : ''} · ${winPctText(worstSeason.pct)}`
                    : 'No games played yet'}
                  surface="tile"
                  size="md"
                />
                <StatTile
                  label="Playoff appearances"
                  value={String(playoffAppearances)}
                  note="All-time"
                  surface="tile"
                  size="md"
                />
                <StatTile
                  label="Championships"
                  value={String(championshipCount)}
                  note={championshipCount === 0 ? 'No banners yet' : 'Banners raised'}
                  surface="tile"
                  size="md"
                  tone={championshipCount > 0 ? 'accent' : 'default'}
                />
                <StatTile
                  label="Finals trips"
                  value={String(finalsTrips)}
                  note="NBA Finals appearances"
                  surface="tile"
                  size="md"
                />
                <StatTile
                  label="Series wins"
                  value={String(totalSeriesWins)}
                  note="Playoff series won"
                  surface="tile"
                  size="md"
                />
                <StatTile
                  label="Draft picks made"
                  value={String(draftPicks.length)}
                  note={draftPicks.length === 0 ? 'No picks yet' : 'Via GM ledger'}
                  surface="tile"
                  size="md"
                />
                <StatTile
                  label="Best ownership grade"
                  value={bestReview !== null ? bestReview.grade : '—'}
                  note={bestReview !== null
                    ? `${bestReview.score.toFixed(1)} / 100 · ${bestReview.seasonKey}`
                    : 'No reviews yet'}
                  surface="tile"
                  size="md"
                  tone={bestReview !== null && isGoldGrade(bestReview.grade) ? 'accent' : 'default'}
                />
              </StatGrid>
            </Panel>

            <Panel as="section" padding="md" class="hs-glass grid gap-3">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p class="hs-kicker">Current season · {run.seasonKey}</p>
                  <h3 class="hs-heading m-0 mt-0.5">Single-game highs</h3>
                  <p class="m-0 mt-1 max-w-prose text-xs text-[var(--hs-muted)]">
                    Every recorded game this season, regular season and playoffs.
                  </p>
                </div>
                <Badge tone="neutral">
                  {currentRecord.wins}–{currentRecord.losses}
                </Badge>
              </div>
              <StatGrid columns={3} mobile={1} gap="sm">
                <StatTile
                  label="Most points"
                  value={gameHighlights.highestPoints !== null
                    ? String(gameHighlights.highestPoints.userScore)
                    : '—'}
                  note={gameHighlights.highestPoints !== null
                    ? gameLineNote(gameHighlights.highestPoints)
                    : 'No games played yet'}
                  surface="tile"
                  size="lg"
                />
                <StatTile
                  label="Biggest win margin"
                  value={gameHighlights.biggestWin !== null
                    ? `+${String(gameHighlights.biggestWin.margin)}`
                    : '—'}
                  note={gameHighlights.biggestWin !== null
                    ? gameLineNote(gameHighlights.biggestWin)
                    : currentSeasonGames.length === 0
                      ? 'No games played yet'
                      : 'No wins recorded yet'}
                  surface="tile"
                  size="lg"
                />
                <StatTile
                  label="Longest win streak"
                  value={currentSeasonGames.length === 0
                    ? '—'
                    : String(gameHighlights.longestWinStreak)}
                  note={currentSeasonGames.length === 0
                    ? 'No games played yet'
                    : `${String(currentSeasonGames.length)} GP${gameHighlights.currentWinStreak > 0 ? ` · Current ${String(gameHighlights.currentWinStreak)}W` : ''}`}
                  surface="tile"
                  size="lg"
                />
              </StatGrid>
            </Panel>

            {#if draftPicks.length > 0}
              <Panel as="section" padding="md" class="hs-glass grid gap-3">
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p class="hs-kicker">Draft ledger</p>
                    <h3 class="hs-heading m-0 mt-0.5">Draft picks made</h3>
                  </div>
                  <Badge tone="primary">{draftPicks.length} picks</Badge>
                </div>
                <ul class="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
                  {#each draftPicks as pick (pick.entryId)}
                    <li class="hs-legacy-move">
                      <div class="flex flex-wrap items-center gap-2">
                        <Badge tone="primary">Pick #{pick.pickNumber}</Badge>
                        <span class="hs-mono-num text-xs text-[var(--hs-muted)]">
                          {pick.seasonKey} · Round {pick.round}
                        </span>
                      </div>
                      <strong class="font-display text-base leading-tight font-extrabold uppercase">
                        {pick.prospectName}
                      </strong>
                      <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
                        {pick.note}
                      </p>
                    </li>
                  {/each}
                </ul>
              </Panel>
            {/if}
          </div>
        {/if}
      </div>
    {/key}
  </div>
</div>

<style>
  .hs-legacy-tabs {
    min-width: 0;
    max-width: 100%;
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-legacy-leaders {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }

  .hs-legacy-leader {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
  }

  .hs-legacy-leader-label {
    color: var(--hs-dim);
    font-size: 0.65rem;
    font-weight: 600;
  }

  .hs-legacy-leader strong {
    overflow: hidden;
    font-size: 0.8rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-legacy-leader-value {
    color: var(--hs-rim-text);
    font-size: 0.75rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .hs-legacy-banners {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 12.5rem), 1fr));
    gap: 0.65rem;
  }

  .hs-legacy-banner {
    display: grid;
    align-content: start;
    gap: 0.4rem;
    min-width: 0;
    padding: 0.9rem 1rem;
    border: 1px solid color-mix(in oklab, var(--hs-gold) 72%, transparent);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(130% 110% at 100% 0%, rgb(230 179 75 / 0.16) 0%, transparent 62%),
      linear-gradient(180deg, rgb(28 24 16 / 0.92) 0%, rgb(14 16 20 / 0.96) 100%);
    box-shadow: inset 0 1px 0 rgb(247 217 137 / 0.22);
  }

  .hs-legacy-banner-seal {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    color: var(--hs-gold-bright);
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hs-legacy-banner-year {
    color: var(--hs-gold-bright);
    font-size: clamp(1.9rem, 3.4vw, 2.5rem);
    line-height: 0.9;
  }

  .hs-legacy-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 0.35rem;
    padding: 0.25rem 0.5rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
    color: var(--hs-muted);
    font-size: 0.72rem;
  }

  .hs-legacy-chip strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
  }

  .hs-legacy-badge {
    display: flex;
    align-items: flex-start;
    gap: 0.6rem;
    min-width: 0;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }

  .hs-legacy-reviews {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
    gap: 0.65rem;
  }

  .hs-legacy-review {
    display: grid;
    align-content: start;
    gap: 0.15rem;
    min-width: 0;
    padding: 0.75rem 0.85rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }

  .hs-legacy-review[data-tone='gold'] {
    border-color: color-mix(in oklab, var(--hs-gold) 72%, transparent);
    background:
      radial-gradient(130% 110% at 100% 0%, rgb(230 179 75 / 0.16) 0%, transparent 62%),
      linear-gradient(180deg, rgb(28 24 16 / 0.82) 0%, rgb(14 16 20 / 0.94) 100%);
  }

  .hs-legacy-review[data-tone='cold'] {
    border-color: color-mix(in oklab, var(--hs-cool) 35%, var(--hs-line-soft));
    background:
      radial-gradient(
        130% 110% at 100% 0%,
        color-mix(in oklab, var(--hs-cool) 10%, transparent) 0%,
        transparent 62%
      ),
      var(--hs-surface-well);
  }

  .hs-legacy-review[data-tone='fired'] {
    border-color: color-mix(in oklab, var(--hs-bad) 45%, var(--hs-line-soft));
    background:
      radial-gradient(
        130% 110% at 100% 0%,
        color-mix(in oklab, var(--hs-bad) 12%, transparent) 0%,
        transparent 62%
      ),
      var(--hs-surface-well);
  }

  .hs-legacy-review-grade {
    font-size: clamp(1.75rem, 2.6vw, 2.15rem);
    line-height: 0.95;
  }

  .hs-legacy-scenario-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
    gap: 0.65rem;
  }

  .hs-legacy-scenario-card {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.75rem 0.85rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }

  .hs-legacy-scenario-stats {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  .hs-legacy-scenario-stats > div {
    display: grid;
    align-content: start;
    gap: 0.1rem;
    min-width: 0;
    padding: 0.5rem 0.55rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.45);
  }

  .hs-legacy-move {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
    margin: 0;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }

  @media (max-width: 520px) {
    .hs-legacy-leaders {
      grid-template-columns: 1fr;
    }

    .hs-legacy-leader {
      grid-template-columns: auto minmax(0, 1fr) auto;
      align-items: baseline;
      gap: 0.35rem;
    }
  }

  @media (max-width: 480px) {
    .hs-legacy-tabs :global(.ui-tab) {
      padding-inline: 0.4rem;
    }

    .hs-legacy-tabs :global(.ui-tab span) {
      overflow: hidden;
      text-overflow: ellipsis;
    }
  }
</style>
