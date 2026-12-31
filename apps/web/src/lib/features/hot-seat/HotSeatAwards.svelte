<script lang="ts">
  import type { HotSeatSeasonArchive, HotSeatState, HotSeatTeam } from '@hoop-rush/data-contracts';
  import { Award, Crown, Play, Sparkles, Trophy } from '@lucide/svelte';
  import { flip } from 'svelte/animate';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import HotSeatAwardTeams from './HotSeatAwardTeams.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import {
    archiveHonorTeamsOf,
    archiveToAwardsView,
    categorizeHotSeatAwards,
    compactStatLine,
    isFinalsMvpAward,
    isReplayAvailableForRun,
    parseStatChips,
    resolveHotSeatAwardsView,
    shortBadgeForAward,
    teamLookupOf,
    type HotSeatAwardsView,
  } from './hot-seat-awards.js';
  import { requestHotSeatAwardsNightReplay } from './hot-seat-awards-night.svelte.js';
  import { flipDurationMs } from './hot-seat-motion.js';
  import { playoffFinishLabel, teamColorsOf, teamIdentityOf } from './hot-seat-presentation.js';

  const flipDuration = flipDurationMs();

  let {
    run,
    onReplay = undefined,
  }: {
    run: HotSeatState;
    onReplay?: ((seasonKey: string) => void) | undefined;
  } = $props();

  let selectedSeasonKey = $state<string>('__current__');

  const teamById = $derived(teamLookupOf(run));
  const sortedHistory = $derived([...run.history].reverse());
  const selectedArchive = $derived.by((): HotSeatSeasonArchive | null => {
    if (selectedSeasonKey === '__current__') return null;
    return run.history.find((entry) => entry.seasonKey === selectedSeasonKey) ?? null;
  });

  // Reset season selection if a different run is loaded without the selected archive key.
  $effect(() => {
    const key = selectedSeasonKey;
    if (key !== '__current__' && !run.history.some((entry) => entry.seasonKey === key)) {
      selectedSeasonKey = '__current__';
    }
  });

  const liveProjection = $derived(resolveHotSeatAwardsView(run));
  const isArchiveView = $derived(selectedArchive !== null);
  const displaySeasonKey = $derived(selectedArchive?.seasonKey ?? run.seasonKey);
  const hasChampion = $derived(
    selectedArchive !== null
      ? selectedArchive.championTeamId !== null
      : run.playoffs?.championTeamId != null,
  );
  const championTeamId = $derived(
    selectedArchive !== null
      ? selectedArchive.championTeamId
      : (run.playoffs?.championTeamId ?? null),
  );
  const championTeamName = $derived.by(() => {
    if (selectedArchive !== null) return selectedArchive.championTeamName;
    if (championTeamId === null) return null;
    return teamById.get(championTeamId)?.displayName ?? championTeamId;
  });

  const view = $derived.by((): HotSeatAwardsView => {
    if (selectedArchive !== null) return archiveToAwardsView(selectedArchive);
    return liveProjection;
  });

  const categorized = $derived(categorizeHotSeatAwards(view, run.userTeamId, hasChampion));
  const winnerByAwardId = $derived(new Map(view.winners.map((w) => [w.awardId, w])));
  const archiveHonorTeams = $derived(
    selectedArchive !== null ? archiveHonorTeamsOf(selectedArchive) : [],
  );
  const canReplay = $derived(
    isArchiveView
      ? view.winners.length > 0 || archiveHonorTeams.length > 0
      : isReplayAvailableForRun(run, liveProjection),
  );

  // Every section is always stacked on the page; the jump strip below only
  // scrolls to a section, it never hides the others.
  const individualHonors = $derived(
    categorized.majorRaces.filter((race) => !isFinalsMvpAward(race.awardId)),
  );
  const finalsWinnerVisible = $derived(
    hasChampion &&
      categorized.finalsMvpWinner !== null &&
      Boolean(categorized.finalsMvpWinner.displayName),
  );
  const showHonorsSection = $derived(
    individualHonors.length > 0 || !isArchiveView || finalsWinnerVisible,
  );
  const showAllStarsSection = $derived(categorized.allStars.length > 0 || !isArchiveView);
  const showAllLeagueSection = $derived(
    categorized.allLeagueTeams.length + categorized.otherTeams.length > 0 || !isArchiveView,
  );
  const showFinalsSection = $derived(
    categorized.finalsMvpWinner !== null || isArchiveView || run.phase === 'playoffs',
  );

  function jumpToAwardsSection(sectionId: string): void {
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document
      .getElementById(sectionId)
      ?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  const statusBadge = $derived.by(() => {
    if (isArchiveView) return { label: `Archived · ${displaySeasonKey}`, tone: 'neutral' as const };
    if (hasChampion) return { label: 'Season final', tone: 'accent' as const };
    if (view.regularFinal) return { label: 'Regular season locked', tone: 'accent' as const };
    return { label: 'Live races', tone: 'primary' as const };
  });

  function teamMeta(teamId: string, fallbackName = '') {
    const found = teamById.get(teamId);
    if (found) {
      return {
        identity: teamIdentityOf(found),
        abbr: found.abbreviation,
        name: found.displayName,
        colors: teamColorsOf(found.teamId),
      };
    }
    return {
      identity: {
        teamId: teamId as HotSeatTeam['teamId'],
        abbreviation: teamId.slice(0, 3).toUpperCase(),
        colors: teamColorsOf(teamId),
      },
      abbr: teamId.slice(0, 3).toUpperCase(),
      name: fallbackName || teamId,
      colors: teamColorsOf(teamId),
    };
  }

  function handleReplay(): void {
    const targetSeason = selectedArchive?.seasonKey ?? run.seasonKey;
    if (onReplay) {
      onReplay(targetSeason);
    } else {
      requestHotSeatAwardsNightReplay(run.runId, targetSeason);
    }
  }
</script>

<div class="hs-awards-root hs-grid-safe grid w-full min-w-0 gap-5">
  <header class="hs-awards-hero hs-glass">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div class="min-w-0 grid gap-1.5">
        {#key displaySeasonKey}
          <div class="hs-enter-fast grid gap-1.5">
            <div class="flex flex-wrap items-center gap-2">
              <Badge tone={statusBadge.tone}>{statusBadge.label}</Badge>
              {#if isArchiveView && selectedArchive !== null}
                <Badge tone="neutral">
                  {selectedArchive.userRegularWins}–{selectedArchive.userRegularLosses}
                  · {playoffFinishLabel(selectedArchive.userPlayoffFinish)}
                </Badge>
              {:else if run.status === 'continued'}
                <Badge tone="neutral">Continued play</Badge>
              {/if}
            </div>
            <h2 class="hs-title text-[var(--hs-ink)]">
              {displaySeasonKey} League awards
            </h2>
            <p class="m-0 max-w-160 text-sm text-[var(--hs-muted)]">
              {#if isArchiveView}
                Saved individual honors{archiveHonorTeams.length > 0 ? ' and league lineups' : ''} from
                {displaySeasonKey}.
              {:else if hasChampion}
                Full regular-season and postseason honors locked with {championTeamName ??
                  'the champion'}.
              {:else if view.regularFinal}
                Regular-season races are locked. Finals MVP awards once a champion is crowned.
              {:else}
                Live top-5 races update as games finish. Locked winners seal when the regular season
                ends.
              {/if}
            </p>
          </div>
        {/key}
      </div>

      <div class="flex flex-wrap items-end gap-2.5">
        {#if sortedHistory.length > 0}
          <Select label="Season" size="sm" bind:value={selectedSeasonKey} class="min-w-[11rem]">
            <option value="__current__">Current · {run.seasonKey}</option>
            {#each sortedHistory as archive (archive.seasonKey)}
              <option value={archive.seasonKey}>
                {archive.seasonKey} ({archive.userRegularWins}–{archive.userRegularLosses})
              </option>
            {/each}
          </Select>
        {/if}

        <Button
          size="sm"
          tone={canReplay ? 'primary' : 'secondary'}
          disabled={!canReplay}
          onclick={handleReplay}
        >
          <Play size={14} aria-hidden="true" />
          {isArchiveView ? 'Replay ceremony' : 'Awards Night'}
        </Button>
      </div>
    </div>

    {#if categorized.userHighlights.length > 0}
      <div class="hs-user-strip hs-enter-fast" aria-label="Your franchise honors">
        <div class="flex items-center gap-2 shrink-0">
          <Sparkles size={14} class="text-[var(--hs-rim-text)]" aria-hidden="true" />
          <span class="text-xs font-bold text-[var(--hs-ink)]">Your franchise</span>
        </div>
        <div class="hs-user-strip-list">
          {#each categorized.userHighlights.slice(0, 6) as item (item.key)}
            <div class="hs-user-pill" data-locked={item.isLocked ? 'true' : undefined}>
              <div class="hs-user-pill-face">
                <PlayerPortrait
                  playerId={item.playerId ?? ''}
                  displayName={item.displayName}
                  variant="circle"
                />
              </div>
              <div class="min-w-0 leading-tight">
                <strong class="block truncate text-xs font-bold text-[var(--hs-ink)]">
                  {item.displayName}
                </strong>
                <span class="block truncate text-[0.6875rem] text-[var(--hs-muted)]">
                  {item.label}
                </span>
              </div>
            </div>
          {/each}
        </div>
      </div>
    {/if}
  </header>

  {#key displaySeasonKey}
    <div class="hs-enter-fast grid min-w-0 gap-5">
      {#if showFinalsSection}
        {#if !isArchiveView && run.phase === 'playoffs'}
          <article id="hs-awards-finals" class="hs-pending-banner hs-awards-anchor">
            <div class="flex items-center gap-2.5">
              <Trophy size={18} class="text-[var(--hs-dim)] shrink-0" aria-hidden="true" />
              <div>
                <h3 class="m-0 font-display text-lg font-extrabold uppercase text-[var(--hs-ink)]">
                  Finals MVP
                </h3>
                <p class="m-0 text-xs text-[var(--hs-muted)]">
                  Awarded only after the championship series ends. No postseason projections or
                  spoilers shown early.
                </p>
              </div>
            </div>
            <Badge tone="neutral">Decided in Finals</Badge>
          </article>
        {:else if isArchiveView}
          <Panel id="hs-awards-finals" as="section" padding="md" class="hs-glass hs-awards-anchor">
            <EmptyState
              surface="none"
              title="No Finals MVP recorded"
              message={`The ${displaySeasonKey} archive did not include a Finals MVP winner.`}
            />
          </Panel>
        {/if}
      {/if}

      {#if showHonorsSection}
        <section
          class="grid gap-3 hs-awards-anchor"
          id="hs-awards-honors"
          aria-label="Individual honors"
        >
          <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h3 class="hs-heading m-0 text-[var(--hs-ink)]">Individual honors</h3>
            {#if showFinalsSection || showHonorsSection || showAllStarsSection || showAllLeagueSection}
              <nav class="ui-chip-strip items-center" aria-label="Jump to award section">
                <span class="text-xs font-bold text-[var(--hs-muted)]">Jump to</span>
                {#if showFinalsSection}
                  <button
                    type="button"
                    class="ui-chip"
                    onclick={() => jumpToAwardsSection('hs-awards-finals')}
                  >
                    Finals MVP
                  </button>
                {/if}
                {#if showHonorsSection}
                  <button
                    type="button"
                    class="ui-chip"
                    onclick={() => jumpToAwardsSection('hs-awards-honors')}
                  >
                    Individual honors
                  </button>
                {/if}
                {#if showAllStarsSection}
                  <button
                    type="button"
                    class="ui-chip"
                    onclick={() => jumpToAwardsSection('hs-awards-all-stars')}
                  >
                    All-Stars
                  </button>
                {/if}
                {#if showAllLeagueSection}
                  <button
                    type="button"
                    class="ui-chip"
                    onclick={() => jumpToAwardsSection('hs-awards-all-league')}
                  >
                    All-League
                  </button>
                {/if}
              </nav>
            {/if}
          </div>
          {#if individualHonors.length === 0 && !finalsWinnerVisible}
            <Panel as="section" padding="md" class="hs-glass">
              <EmptyState
                surface="none"
                title="No individual award races yet"
                message="Play regular-season games to build qualified player stat lines and unlock award races."
              />
            </Panel>
          {:else}
            <div class="hs-races-grid">
              {#if finalsWinnerVisible && categorized.finalsMvpWinner !== null}
                {@const fmvp = categorized.finalsMvpWinner}
                {@const meta = teamMeta(fmvp.teamId, fmvp.teamName)}
                {@const chips = parseStatChips(fmvp.statLine, 5)}
                {@const isUser = fmvp.teamId === run.userTeamId}
                <article
                  id="hs-awards-finals"
                  class="hs-finals-stage hs-finals-card hs-awards-anchor"
                  data-featured="true"
                  data-user={isUser ? 'true' : undefined}
                  style={`--aw-color:${meta.colors.primary};--aw-color-2:${meta.colors.secondary};`}
                >
                  <div class="hs-stage-backdrop" aria-hidden="true">
                    <span class="hs-stage-watermark hs-stage-watermark-gold">★</span>
                    <span class="hs-stage-logo-ghost">
                      <TeamLogo team={meta.identity} seasonKey={displaySeasonKey} size="hero" />
                    </span>
                  </div>

                  <div class="relative z-[2] grid min-w-0 gap-2 content-center">
                    {#key fmvp.playerId ?? fmvp.displayName}
                      <div class="hs-enter-fast grid gap-2">
                        <div class="flex flex-wrap items-center gap-2">
                          <span
                            class="hs-gold-seal inline-flex items-center gap-1.5 rounded-[0.22rem] px-2 py-0.5 text-xs font-bold"
                          >
                            <Trophy size={13} aria-hidden="true" />
                            {fmvp.title}
                          </span>
                          {#if isUser}
                            <Badge tone="primary">Your franchise</Badge>
                          {/if}
                          {#if championTeamName}
                            <span class="text-xs font-semibold text-[var(--hs-gold-bright)]">
                              {championTeamName} champion
                            </span>
                          {/if}
                        </div>

                        <div class="flex items-center gap-2 text-xs font-semibold text-[#e6e3da]">
                          <TeamLogo team={meta.identity} seasonKey={displaySeasonKey} size="xs" />
                          <span>{meta.name}</span>
                        </div>

                        <h3 class="hs-finals-name">{fmvp.displayName}</h3>

                        {#if chips.length > 0}
                          <div class="mt-1 flex flex-wrap gap-1.5">
                            {#each chips as chip, i (i)}
                              <span class="hs-stat-chip" data-gold="true">
                                <strong>{chip.value}</strong>
                                {#if chip.label}<em>{chip.label}</em>{/if}
                              </span>
                            {/each}
                          </div>
                        {:else}
                          <p class="m-0 text-xs text-[var(--hs-muted)]">{fmvp.statLine}</p>
                        {/if}
                      </div>
                    {/key}
                  </div>

                  <div class="hs-finals-cutout" aria-hidden="true">
                    <PlayerPortrait
                      playerId={fmvp.playerId ?? ''}
                      displayName={fmvp.displayName ?? 'Finals MVP'}
                      variant="cutout"
                      eager
                    />
                  </div>
                </article>
              {/if}
              {#each individualHonors as race (race.awardId)}
                {@const lockedWinner = winnerByAwardId.get(race.awardId) ?? null}
                {@const isLocked = lockedWinner !== null || view.regularFinal}
                {@const hero = lockedWinner ?? race.candidates[0] ?? null}
                {@const heroMeta = hero ? teamMeta(hero.teamId, hero.teamName) : null}
                {@const heroChips = hero ? parseStatChips(hero.statLine, 4) : []}
                {@const isUserHero = hero !== null && hero.teamId === run.userTeamId}
                {@const isFeatured = race.awardId === 'mvp'}
                {@const shortTag = shortBadgeForAward(race.awardId)}
                {@const runners = isArchiveView
                  ? []
                  : race.candidates
                      .filter((cand) =>
                        hero === null
                          ? true
                          : cand.playerId && hero.playerId
                            ? cand.playerId !== hero.playerId
                            : cand.displayName !== hero.displayName,
                      )
                      .slice(0, 4)}

                <article
                  class="hs-aw-card"
                  data-featured={isFeatured ? 'true' : undefined}
                  data-locked={isLocked && hero !== null ? 'true' : undefined}
                  data-user={isUserHero ? 'true' : undefined}
                  style={heroMeta
                    ? `--aw-color:${heroMeta.colors.primary};--aw-color-2:${heroMeta.colors.secondary};`
                    : undefined}
                >
                  <div class="hs-aw-stage">
                    <div class="hs-stage-backdrop" aria-hidden="true">
                      <span class="hs-stage-watermark">
                        {isLocked && hero !== null ? '★' : '1'}
                      </span>
                      {#if heroMeta}
                        <span class="hs-stage-logo-ghost">
                          <TeamLogo
                            team={heroMeta.identity}
                            seasonKey={displaySeasonKey}
                            size="xl"
                          />
                        </span>
                      {/if}
                    </div>

                    <div class="relative z-[2] grid min-w-0 self-stretch content-start gap-1.5">
                      {#key hero?.playerId ?? hero?.displayName ?? 'pending'}
                        <div class="hs-enter-fast grid content-start gap-1.5">
                          <div class="flex flex-wrap items-center gap-1.5">
                            <span class="hs-award-name-tag">
                              {race.title}
                            </span>
                            {#if shortTag !== null && shortTag !== race.title}
                              <span class="hs-award-code">{shortTag}</span>
                            {/if}
                            {#if isLocked && hero !== null}
                              <span
                                class="hs-gold-seal inline-flex items-center gap-1 rounded-[0.18rem] px-1.5 py-0.5 text-[0.6875rem] font-bold leading-none"
                              >
                                <Crown size={10} aria-hidden="true" />
                                Winner
                              </span>
                            {:else if hero === null}
                              <Badge tone="neutral">Pending</Badge>
                            {:else}
                              <Badge tone={isUserHero ? 'primary' : 'neutral'}>
                                {isUserHero ? 'Your team' : 'Live'}
                              </Badge>
                            {/if}
                          </div>

                          {#if hero !== null && hero.displayName}
                            {#if heroMeta}
                              <div
                                class="inline-flex items-center gap-1.5 text-xs font-semibold text-[#d2d6de]"
                              >
                                <TeamLogo
                                  team={heroMeta.identity}
                                  seasonKey={displaySeasonKey}
                                  size="xs"
                                />
                                <span class="truncate">{heroMeta.name}</span>
                              </div>
                            {/if}

                            <h3 class="hs-aw-hero-name">{hero.displayName}</h3>

                            {#if heroChips.length > 0}
                              <div class="mt-1 flex flex-wrap gap-1.5">
                                {#each heroChips as chip, ci (ci)}
                                  <span class="hs-stat-chip">
                                    <strong>{chip.value}</strong>
                                    {#if chip.label}<em>{chip.label}</em>{/if}
                                  </span>
                                {/each}
                              </div>
                            {:else}
                              <p class="m-0 text-xs text-[var(--hs-muted)]">{hero.statLine}</p>
                            {/if}
                          {:else}
                            <h3 class="hs-aw-hero-name hs-aw-hero-pending">Pending</h3>
                            <p class="m-0 max-w-64 text-xs leading-relaxed text-[var(--hs-muted)]">
                              {race.reason ??
                                'No qualified candidates yet. More games are needed before a leader emerges.'}
                            </p>
                          {/if}
                        </div>
                      {/key}
                    </div>

                    {#if hero !== null && hero.displayName}
                      <div class="hs-aw-cutout" aria-hidden="true">
                        <PlayerPortrait
                          playerId={hero.playerId ?? ''}
                          displayName={hero.displayName}
                          variant="cutout"
                          eager={isFeatured}
                        />
                      </div>
                    {/if}
                  </div>

                  {#if runners.length > 0}
                    <ol class="hs-runner-list">
                      {#each runners as cand, i (cand.playerId ?? `${race.awardId}-r-${i}`)}
                        {@const rMeta = teamMeta(cand.teamId, cand.teamName)}
                        {@const isUser = cand.teamId === run.userTeamId}
                        <li
                          animate:flip={{ duration: flipDuration }}
                          data-user={isUser ? 'true' : undefined}
                        >
                          <span class="hs-runner-rank">{i + 2}</span>
                          <div class="hs-runner-face">
                            <PlayerPortrait
                              playerId={cand.playerId ?? ''}
                              displayName={cand.displayName ?? 'Player'}
                              variant="circle"
                            />
                          </div>
                          <div class="min-w-0 grid gap-0.5">
                            <div class="flex min-w-0 items-baseline gap-1.5">
                              <strong
                                class="truncate text-[0.82rem] font-bold text-[var(--hs-ink)]"
                              >
                                {cand.displayName ?? '—'}
                              </strong>
                              <span
                                class="shrink-0 font-mono text-[0.6875rem] font-bold text-[var(--hs-dim)]"
                              >
                                {rMeta.abbr}
                              </span>
                              {#if isUser}
                                <span class="hs-user-tag">You</span>
                              {/if}
                            </div>
                            <span
                              class="truncate text-[0.72rem] text-[var(--hs-muted)] tabular-nums"
                            >
                              {compactStatLine(cand.statLine)}
                            </span>
                          </div>
                          <TeamLogo team={rMeta.identity} seasonKey={displaySeasonKey} size="xs" />
                        </li>
                      {/each}
                    </ol>
                  {/if}
                </article>
              {/each}
            </div>
          {/if}
        </section>
      {/if}

      {#if showAllStarsSection}
        <section id="hs-awards-all-stars" class="hs-awards-anchor" aria-label="All-Star teams">
          {#if categorized.allStars.length > 0}
            <HotSeatAwardTeams
              allStars={categorized.allStars}
              showAllLeague={false}
              {teamById}
              userTeamId={run.userTeamId}
              seasonKey={displaySeasonKey}
              regularFinal={view.regularFinal}
              allStarsFinal={view.allStarsFinal}
            />
          {:else}
            <Panel as="section" padding="md" class="hs-glass">
              <EmptyState
                surface="none"
                title="All-Star rosters pending"
                message="Eastern and Western Conference starters and reserves appear once clubs log enough regular-season games."
              />
            </Panel>
          {/if}
        </section>
      {/if}

      {#if showAllLeagueSection}
        <section id="hs-awards-all-league" class="hs-awards-anchor" aria-label="All-League teams">
          {#if categorized.allLeagueTeams.length > 0 || categorized.otherTeams.length > 0}
            <HotSeatAwardTeams
              showAllStars={false}
              allLeagueTeams={categorized.allLeagueTeams}
              otherTeams={categorized.otherTeams}
              {teamById}
              userTeamId={run.userTeamId}
              seasonKey={displaySeasonKey}
              regularFinal={view.regularFinal}
              allStarsFinal={view.allStarsFinal}
            />
          {:else}
            <Panel as="section" padding="md" class="hs-glass">
              <EmptyState
                surface="none"
                title="All-League teams pending"
                message="All-NBA, All-Defensive, and All-Rookie lineups populate once players qualify by games played."
              />
            </Panel>
          {/if}
        </section>
      {/if}

      {#if isArchiveView && archiveHonorTeams.length === 0}
        <Panel as="section" padding="sm" class="hs-legacy-note">
          <div class="flex items-center gap-2.5 text-xs text-[var(--hs-muted)]">
            <Award size={15} class="shrink-0 text-[var(--hs-dim)]" aria-hidden="true" />
            <span>
              Lineup honors (All-Stars, All-NBA, All-Defensive, and All-Rookie) were not stored in
              this earlier {displaySeasonKey} save. Individual award winners are shown above.
            </span>
          </div>
        </Panel>
      {/if}
    </div>
  {/key}
</div>

<style>
  .hs-awards-anchor {
    scroll-margin-top: calc(var(--ui-header-height, 3.5rem) + 0.75rem);
  }

  @media (min-width: 1080px) {
    .hs-awards-anchor {
      scroll-margin-top: calc(var(--ui-header-height-desktop, 4rem) + 7.25rem);
    }
  }

  .hs-awards-hero {
    display: grid;
    gap: 1rem;
    padding: 1.15rem 1.25rem;
    border-top: 2px solid color-mix(in oklab, var(--hs-rim) 85%, var(--hs-ink));
    background:
      radial-gradient(
        58% 120% at 8% 0%,
        color-mix(in oklab, var(--hs-rim) 16%, transparent) 0%,
        transparent 62%
      ),
      linear-gradient(180deg, var(--hs-surface-2) 0%, var(--hs-surface-1) 100%);
  }

  .hs-user-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
    padding-top: 0.85rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-user-strip-list {
    display: flex;
    flex: 1 1 16rem;
    gap: 0.5rem;
    overflow-x: auto;
    scrollbar-width: none;
    padding-bottom: 0.1rem;
  }

  .hs-user-strip-list::-webkit-scrollbar {
    display: none;
  }

  .hs-user-pill {
    display: flex;
    flex: none;
    align-items: center;
    gap: 0.5rem;
    max-width: 14rem;
    padding: 0.32rem 0.65rem 0.32rem 0.36rem;
    border: 1px solid color-mix(in oklab, var(--hs-rim) 44%, var(--hs-line));
    border-radius: var(--hs-radius-sm);
    background: color-mix(in oklab, var(--hs-rim) 14%, rgb(8 10 14 / 0.7));
  }

  .hs-user-pill[data-locked='true'] {
    border-color: color-mix(in oklab, var(--hs-gold) 58%, var(--hs-line));
    background: color-mix(in oklab, var(--hs-gold) 12%, rgb(8 10 14 / 0.72));
  }

  .hs-user-pill-face {
    width: 2rem;
    height: 2rem;
    flex: none;
  }

  .hs-finals-stage {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 11.5rem;
    align-items: end;
    gap: 1rem;
    min-height: 11.25rem;
    padding: 1.25rem 1.35rem 1.05rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--hs-gold) 62%, var(--hs-line));
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        60% 100% at 86% 78%,
        color-mix(in oklab, var(--aw-color, #e6b34b) 42%, transparent) 0%,
        transparent 72%
      ),
      radial-gradient(46% 90% at 14% 0%, rgb(230 179 75 / 0.16) 0%, transparent 65%),
      linear-gradient(125deg, #1b1812 0%, #101218 68%, #0b0d12 100%);
    box-shadow:
      inset 0 1px 0 rgb(247 217 137 / 0.2),
      var(--hs-shadow-panel);
    transition:
      --aw-color 400ms ease,
      --aw-color-2 400ms ease,
      border-color 250ms ease;
  }

  .hs-finals-stage[data-user='true'] {
    box-shadow:
      inset 0 1px 0 rgb(247 217 137 / 0.24),
      0 0 0 1px color-mix(in oklab, var(--hs-rim) 55%, transparent),
      var(--hs-shadow-panel);
  }

  .hs-finals-name {
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: clamp(2.15rem, 4.2vw, 3.35rem);
    font-weight: 800;
    line-height: 0.9;
    letter-spacing: -0.01em;
    text-transform: uppercase;
    color: #fff8e7;
    text-shadow: 0 4px 18px rgb(0 0 0 / 0.72);
  }

  .hs-finals-cutout {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    height: 10.6rem;
    margin-bottom: -1.05rem;
    mask-image: linear-gradient(to top, transparent 0%, #000 18%, #000 100%);
    -webkit-mask-image: linear-gradient(to top, transparent 0%, #000 18%, #000 100%);
  }

  .hs-pending-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.9rem 1.05rem;
    border: 1px dashed var(--hs-line-strong);
    border-radius: var(--hs-radius);
    background: rgb(12 15 20 / 0.65);
  }

  .hs-races-grid {
    display: grid;
    align-items: start;
    gap: 0.9rem;
  }
  .hs-races-grid > .hs-finals-card:only-child {
    grid-column: 1 / -1;
  }
  /* Finals MVP as a featured grid card beside MVP — same big stage,
     sized for one column instead of a full-width strip. */
  .hs-finals-card {
    grid-template-columns: minmax(0, 1fr) 8.5rem;
    min-height: 11.4rem;
  }
  .hs-finals-card .hs-finals-cutout {
    height: 9.2rem;
  }

  @media (min-width: 720px) {
    .hs-races-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (min-width: 1120px) {
    .hs-races-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  .hs-aw-card {
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background: var(--hs-surface-1);
    box-shadow: var(--hs-shadow-panel);
    /* Team wash crossfades when the leader changes (--aw-color is a
       registered <color> property, see hot-seat.css). */
    transition:
      --aw-color 400ms ease,
      --aw-color-2 400ms ease,
      border-color 250ms ease;
  }

  .hs-aw-card[data-user='true'] {
    border-color: color-mix(in oklab, var(--hs-rim) 58%, var(--hs-line));
  }

  .hs-aw-card[data-locked='true'] {
    border-color: color-mix(in oklab, var(--hs-gold) 52%, var(--hs-line));
  }

  .hs-aw-stage {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 7.4rem;
    align-items: end;
    gap: 0.5rem;
    min-height: 9.6rem;
    padding: 0.9rem 0.75rem 0.8rem 0.95rem;
    overflow: hidden;
    border-bottom: 2px solid color-mix(in oklab, var(--aw-color, var(--hs-gold)) 72%, #000);
    background:
      radial-gradient(
        62% 88% at 88% 82%,
        color-mix(in oklab, var(--aw-color, var(--hs-gold)) 42%, transparent) 0%,
        transparent 72%
      ),
      radial-gradient(
        88% 120% at 88% 100%,
        color-mix(in oklab, var(--aw-color-2, var(--aw-color, var(--hs-gold))) 18%, transparent) 0%,
        transparent 72%
      ),
      linear-gradient(128deg, #171b24 0%, #0e1016 100%);
  }

  .hs-aw-card[data-featured='true'] .hs-aw-stage {
    grid-template-columns: minmax(0, 1fr) 11.2rem;
    min-height: 11.4rem;
    padding: 1.05rem 1.05rem 0.9rem 1.15rem;
  }

  .hs-stage-backdrop {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }

  .hs-stage-watermark {
    position: absolute;
    bottom: -0.22em;
    left: 0.45rem;
    font-family: var(--hs-font-display);
    font-size: 8.5rem;
    font-weight: 800;
    line-height: 0.75;
    color: rgb(255 255 255 / 0.048);
    user-select: none;
  }

  .hs-stage-watermark-gold {
    color: rgb(230 179 75 / 0.075);
  }

  .hs-stage-logo-ghost {
    position: absolute;
    top: -0.6rem;
    right: -0.5rem;
    opacity: 0.16;
    transform: scale(1.22);
  }

  .hs-award-name-tag {
    font-family: var(--hs-font-body);
    font-size: var(--hs-text-label);
    font-weight: 700;
    color: var(--hs-gold-bright);
  }

  .hs-award-code {
    display: inline-flex;
    align-items: center;
    padding: 0.1rem 0.36rem;
    border-radius: 0.18rem;
    border: 1px solid var(--hs-line);
    background: rgb(8 10 14 / 0.65);
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    color: var(--hs-muted);
    line-height: 1.25;
  }

  .hs-aw-hero-name {
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: clamp(1.5rem, 2.5vw, 2.05rem);
    font-weight: 800;
    line-height: 0.92;
    letter-spacing: 0.005em;
    text-transform: uppercase;
    color: var(--hs-ink);
    text-shadow: 0 3px 14px rgb(0 0 0 / 0.65);
  }

  .hs-aw-card[data-featured='true'] .hs-aw-hero-name {
    font-size: clamp(2.05rem, 3.6vw, 2.95rem);
  }

  .hs-aw-hero-pending {
    color: var(--hs-dim);
    text-shadow: none;
  }

  .hs-stat-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 0.3rem;
    padding: 0.28rem 0.48rem;
    border: 1px solid rgb(243 241 235 / 0.18);
    border-radius: 0.2rem;
    background: rgb(9 11 15 / 0.72);
    line-height: 1;
    backdrop-filter: blur(6px);
  }

  .hs-stat-chip strong {
    font-family: var(--hs-font-display);
    font-size: 1.08rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: var(--hs-ink);
  }

  .hs-stat-chip[data-gold='true'] strong {
    font-size: 1.25rem;
    color: var(--hs-gold-bright);
  }

  .hs-aw-card[data-featured='true'] .hs-stat-chip strong {
    font-size: 1.28rem;
  }

  .hs-stat-chip em {
    font-family: var(--hs-font-body);
    font-size: 0.6875rem;
    font-weight: 600;
    font-style: normal;
    color: var(--hs-muted);
  }

  .hs-aw-cutout {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    height: 8.4rem;
    margin-bottom: -0.8rem;
    mask-image: linear-gradient(to top, transparent 0%, #000 18%, #000 100%);
    -webkit-mask-image: linear-gradient(to top, transparent 0%, #000 18%, #000 100%);
  }

  .hs-aw-card[data-featured='true'] .hs-aw-cutout {
    height: 10.6rem;
    margin-bottom: -0.9rem;
  }

  .hs-runner-list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-runner-list li {
    display: grid;
    grid-template-columns: 1.35rem 2.35rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.55rem;
    padding: 0.5rem 0.78rem;
    border-bottom: 1px solid var(--hs-line-soft);
    background: var(--hs-surface-1);
  }

  .hs-runner-list li:nth-child(even) {
    background: rgb(11 14 20 / 0.85);
  }

  .hs-runner-list li:last-child {
    border-bottom: 0;
  }

  .hs-runner-list li[data-user='true'] {
    background: color-mix(in oklab, var(--hs-rim) 16%, var(--hs-surface-1));
    box-shadow: inset 3px 0 0 var(--hs-rim);
  }

  .hs-runner-rank {
    text-align: center;
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
    font-weight: 800;
    color: var(--hs-dim);
  }

  .hs-runner-face {
    width: 2.35rem;
    height: 2.35rem;
    flex: none;
  }

  .hs-user-tag {
    display: inline-flex;
    flex: none;
    align-items: center;
    padding: 0.05rem 0.32rem;
    border-radius: 0.16rem;
    background: var(--hs-rim);
    color: var(--hs-rim-ink);
    font-size: 0.625rem;
    font-weight: 700;
    line-height: 1.25;
  }

  :global(.hs-legacy-note) {
    border-style: dashed;
    background: rgb(12 15 20 / 0.6);
  }

  @media (max-width: 560px) {
    .hs-awards-hero {
      padding: 0.95rem 0.9rem;
    }

    .hs-finals-stage {
      grid-template-columns: minmax(0, 1fr) 6.2rem;
      min-height: 9.8rem;
      padding: 0.95rem 0.8rem 0.85rem;
    }

    .hs-finals-cutout {
      height: 8.4rem;
      margin-bottom: -0.85rem;
    }

    .hs-aw-card[data-featured='true'] .hs-aw-stage {
      grid-template-columns: minmax(0, 1fr) 6.4rem;
      min-height: 9.8rem;
      padding: 0.9rem 0.7rem 0.8rem 0.85rem;
    }

    .hs-aw-card[data-featured='true'] .hs-aw-cutout {
      height: 8.4rem;
      margin-bottom: -0.8rem;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-awards-hero {
      gap: 1.22rem;
      padding: 1.403rem 1.525rem;
    }
    .hs-user-strip {
      gap: 0.915rem;
      padding-top: 1.037rem;
    }
    .hs-user-strip-list {
      gap: 0.61rem;
      padding-bottom: 0.122rem;
    }
    .hs-user-pill {
      gap: 0.61rem;
      padding: 0.3904rem 0.793rem 0.3904rem 0.4392rem;
    }
    .hs-user-pill-face {
      width: 2.48rem;
      height: 2.48rem;
    }
    .hs-finals-stage {
      gap: 1.22rem;
      padding: 1.525rem 1.647rem 1.281rem;
    }
    .hs-pending-banner {
      gap: 0.915rem;
      padding: 1.098rem 1.281rem;
    }
    .hs-races-grid {
      gap: 1.098rem;
    }
    .hs-aw-stage {
      gap: 0.61rem;
      padding: 1.098rem 0.915rem 0.976rem 1.159rem;
    }
    .hs-aw-card[data-featured='true'] .hs-aw-stage {
      padding: 1.281rem 1.281rem 1.098rem 1.403rem;
    }
    .hs-award-code {
      padding: 0.122rem 0.4392rem;
      font-size: 0.7937rem;
    }
    .hs-stat-chip {
      gap: 0.366rem;
      padding: 0.3416rem 0.5856rem;
    }
    .hs-stat-chip strong {
      font-size: 1.2096rem;
    }
    .hs-stat-chip[data-gold='true'] strong {
      font-size: 1.4rem;
    }
    .hs-aw-card[data-featured='true'] .hs-stat-chip strong {
      font-size: 1.4336rem;
    }
    .hs-stat-chip em {
      font-size: 0.8731rem;
    }
    .hs-runner-list li {
      gap: 0.671rem;
      padding: 0.61rem 0.9516rem;
    }
    .hs-runner-rank {
      font-size: 0.915rem;
    }
    .hs-runner-face {
      width: 2.914rem;
      height: 2.914rem;
    }
    .hs-user-tag {
      padding: 0.061rem 0.3904rem;
      font-size: 0.7937rem;
    }
  }
</style>
