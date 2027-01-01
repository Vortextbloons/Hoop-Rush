<script lang="ts">
  import type { UniverseState, FranchiseUniverseTeam } from '@hoop-rush/data-contracts';
  import { ArrowRight, Newspaper } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { buildUniverseCalendar } from './universe-calendar.js';
  import { useUniverseController } from './universe-context.js';
  import { isDarkLogoTeam, regularSeasonPacingOf, teamColorsOf, teamIdentityOf, userTeamOf } from './universe-presentation.js';
  import { rebuildRushRivalryForState } from './variants/rebuild-rush/rebuild-rush-presentation.js';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();

  const userTeam = $derived(userTeamOf(run));
  const pacing = $derived(regularSeasonPacingOf(run));
  const calendar = $derived(buildUniverseCalendar(run));
  const nextGame = $derived(calendar.nextGame);
  const teamById = $derived(new Map<string, FranchiseUniverseTeam>(run.teams.map((team) => [team.teamId, team])));

  const teamRecords = $derived.by(() => {
    const records = new Map<string, { wins: number; losses: number }>();
    for (const team of run.teams) records.set(team.teamId, { wins: 0, losses: 0 });
    for (const game of run.season.games) {
      if (game.phase !== 'regular') continue;
      const home = records.get(game.homeTeamId) ?? { wins: 0, losses: 0 };
      const away = records.get(game.awayTeamId) ?? { wins: 0, losses: 0 };
      if (game.homePoints > game.awayPoints) {
        home.wins += 1;
        away.losses += 1;
      } else {
        away.wins += 1;
        home.losses += 1;
      }
      records.set(game.homeTeamId, home);
      records.set(game.awayTeamId, away);
    }
    return records;
  });

  const seedByTeamId = $derived.by(() => {
    const map = new Map<string, number>();
    const data = controller.standings;
    if (data !== null) {
      for (const row of [...data.west, ...data.east]) map.set(row.teamId, row.seed);
    }
    return map;
  });

  const nextOpponent = $derived(nextGame === null ? null : (teamById.get(nextGame.opponentTeamId) ?? null));
  const rivalry = $derived(rebuildRushRivalryForState(run));
  const nextIsRivalry = $derived(rivalry !== null && nextGame !== null && nextGame.opponentTeamId === rivalry.teamId);
  const awayTeam = $derived.by((): FranchiseUniverseTeam | null => {
    if (nextGame === null) return null;
    if (nextGame.isHome) {
      return nextOpponent ?? fallbackTeam(nextGame.opponentTeamId);
    }
    return userTeam;
  });
  const homeTeam = $derived.by((): FranchiseUniverseTeam | null => {
    if (nextGame === null) return null;
    if (nextGame.isHome) return userTeam;
    return nextOpponent ?? fallbackTeam(nextGame.opponentTeamId);
  });

  const awayColors = $derived(awayTeam === null ? null : teamColorsOf(awayTeam.teamId));
  const homeColors = $derived(homeTeam === null ? null : teamColorsOf(homeTeam.teamId));
  const marqueeStyle = $derived(
    awayColors !== null && homeColors !== null
      ? `--hs-away:${awayColors.primary};--hs-away-2:${awayColors.secondary};--hs-home:${homeColors.primary};--hs-home-2:${homeColors.secondary};`
      : '',
  );

  const unseenRecap = $derived(controller.unseenSimRecap);
  const unseenRecapWins = $derived(unseenRecap?.results.filter((result) => result.won).length ?? 0);
  const unseenRecapLosses = $derived((unseenRecap?.results.length ?? 0) - unseenRecapWins);

  const liveStatus = $derived.by(() => {
    if (!controller.busy && !controller.batchSimulating) return null;
    const base = controller.busyLabel ?? 'Simulating…';
    if (controller.batchSimulating && controller.simStopRequested) {
      return `${base} Pausing after this game.`;
    }
    return base;
  });

  function fallbackTeam(teamId: string): FranchiseUniverseTeam {
    return {
      teamId: teamId as FranchiseUniverseTeam['teamId'],
      displayName: teamId,
      abbreviation: teamId.slice(0, 3).toUpperCase(),
      conference: 'west',
      gmPersonality: 'balanced',
    };
  }

  function recordOf(teamId: string): { wins: number; losses: number } {
    return teamRecords.get(teamId) ?? { wins: 0, losses: 0 };
  }
</script>

{#snippet teamSpotlight(team: FranchiseUniverseTeam, side: 'away' | 'home')}
  {@const rec = recordOf(team.teamId)}
  {@const seed = seedByTeamId.get(team.teamId)}
  {@const isUser = team.teamId === run.userTeamId}
  {@const darkLogo = isDarkLogoTeam(team.teamId)}
  <div class="hs-marquee-team" data-side={side} data-user={isUser ? 'true' : undefined}>
    <span class={['hs-marquee-crest', darkLogo && 'hs-marquee-crest-light']}>
      <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="hero" eager />
    </span>
    <div class="hs-marquee-team-copy">
      <div class="hs-marquee-team-top">
        <span class="hs-marquee-abbr text-[var(--hs-ink)] font-display font-extrabold">{team.abbreviation}</span>
        {#if isUser}
          <span class="hs-marquee-you rounded-full font-extrabold uppercase">You</span>
        {/if}
      </div>
      <strong class="hs-marquee-name text-[var(--hs-muted)] hs-type-ui font-semibold truncate">{team.displayName}</strong>
      <div class="hs-marquee-team-meta flex flex-wrap items-center text-[var(--hs-dim)] font-mono hs-type-label">
        <span class="text-[var(--hs-ink)] font-bold">{rec.wins}–{rec.losses}</span>
        {#if seed !== undefined}
          <span>{team.conference === 'east' ? 'East' : 'West'} #{seed}</span>
        {/if}
      </div>
    </div>
  </div>
{/snippet}

{#if nextGame !== null && awayTeam !== null && homeTeam !== null}
  <section
    class="hs-marquee hs-glass"
    style={marqueeStyle}
    aria-label={`Next game: ${awayTeam.displayName} at ${homeTeam.displayName}, ${nextGame.dateLabel}, game ${nextGame.slot} of ${pacing.totalGames}`}
  >
    <div class="hs-marquee-top">
      <p class="hs-marquee-kicker inline-flex flex-wrap items-center m-0 text-[var(--hs-muted)] font-mono hs-type-ui font-bold uppercase">
        <span class="hs-marquee-live-dot" aria-hidden="true"></span>
        <span>Next game</span>
        <span class="hs-meta-sep" aria-hidden="true">·</span>
        <span>{nextGame.isHome ? 'Home' : 'Away'}</span>
        <span class="hs-meta-sep" aria-hidden="true">·</span>
        <span>Game {nextGame.slot} of {pacing.totalGames}</span>
        {#if nextIsRivalry && rivalry !== null}
          <span class="hs-meta-sep" aria-hidden="true">·</span>
          <span class="hs-marquee-rivalry rounded-full font-extrabold uppercase">Rivalry game · {rivalry.teamName}</span>
        {/if}
      </p>
      {#if unseenRecap !== null}
        <Button
          size="sm"
          tone="ghost"
          class="hs-marquee-recap-btn"
          aria-label={`Show recap from the last ${unseenRecap.gamesSimulated} simulated games, ${unseenRecapWins} wins and ${unseenRecapLosses} losses`}
          onclick={() => controller.showUnseenSimRecap()}
        >
          <Newspaper size={14} aria-hidden="true" /> Recap · {unseenRecapWins}–{unseenRecapLosses}
        </Button>
      {/if}
    </div>

    {#key `${awayTeam.teamId}@${homeTeam.teamId}:${String(nextGame.slot)}`}
      <div class="hs-marquee-teams hs-enter-fast">
        {@render teamSpotlight(awayTeam, 'away')}
        <div class="hs-marquee-center" aria-hidden="true">
          <span class="hs-marquee-at text-[var(--hs-dim)] font-display font-extrabold leading-none">@</span>
          <span class="hs-marquee-date text-[var(--hs-muted)] hs-type-micro font-bold whitespace-nowrap">{nextGame.dateLabel}</span>
          <span class="hs-marquee-slot text-[var(--hs-dim)] font-mono">G{nextGame.slot} / {pacing.totalGames}</span>
        </div>
        {@render teamSpotlight(homeTeam, 'home')}
      </div>
    {/key}

    <p class="hs-marquee-live" role="status" aria-live="polite" data-hidden={liveStatus === null ? 'true' : undefined}>
      <span class="hs-marquee-live-dot" aria-hidden="true"></span>
      <span>{liveStatus ?? ''}</span>
    </p>
  </section>
{:else}
  <section class="hs-marquee hs-glass" aria-label="Regular season complete">
    <div class="hs-marquee-empty">
      <p class="hs-label text-[var(--hs-rim-text)]">Regular season · {run.seasonKey}</p>
      <h2 class="hs-marquee-empty-title m-0 text-[var(--hs-ink)] font-display font-extrabold leading-none uppercase">Season complete</h2>
      <p class="hs-body max-w-[52ch]">
        All {pacing.totalGames} regular-season games are in the books. Keep an eye on the standings while the postseason picture settles.
      </p>
      <Button tone="primary" class="hs-sim-cta" onclick={() => controller.setTab('league')}>
        View league <ArrowRight size={15} aria-hidden="true" />
      </Button>
    </div>
  </section>
{/if}

<style>
  .hs-marquee {
    position: relative;
    display: grid;
    gap: 0.5rem;
    min-width: 0;
    overflow: hidden;
    padding: 0.65rem 1rem;
  }
  .hs-marquee::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    height: 2px;
    background: linear-gradient(90deg, var(--hs-rim), var(--hs-rim-2));
  }
  .hs-marquee-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem;
  }
  .hs-marquee-kicker {
    gap: 0.4rem;
    letter-spacing: 0.06em;
  }
  .hs-marquee-recap-btn {
    margin-left: auto;
    min-height: 2.25rem;
  }
  .hs-marquee-live-dot {
    width: 0.4rem;
    height: 0.4rem;
    border-radius: 999px;
    background: var(--hs-good);
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--hs-good) 20%, transparent);
  }
  .hs-marquee-rivalry {
    padding: 0.1rem 0.45rem;
    border: 1px solid color-mix(in oklab, var(--hs-rim) 58%, transparent);
    background: color-mix(in oklab, var(--hs-rim) 18%, transparent);
    color: var(--hs-rim-text);
    font-size: 0.58rem;
    letter-spacing: 0.05em;
  }
  /* Stretch both teams to the row height and center their contents:
     with align-items:center on the grid, each side centers independently,
     so a taller logo (wordmark logos) pushes that side's text block down
     and the LAC/MEM baselines drift apart. */
  .hs-marquee-teams {
    display: grid;
    grid-template-columns: minmax(0, 16rem) auto minmax(0, 16rem);
    justify-content: center;
    align-items: stretch;
    gap: 0.6rem;
    min-width: 0;
  }
  .hs-marquee-team {
    display: flex;
    align-items: center;
    height: 100%;
    gap: 0.65rem;
    min-width: 0;
  }
  .hs-marquee-team[data-side='home'] {
    flex-direction: row-reverse;
    text-align: right;
  }
  .hs-marquee-crest {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 6.4rem;
    height: 6.4rem;
  }
  /* The hero logo box (6rem) is larger than the crest well; without this it
     overflows the circle and each logo renders at its own intrinsic height. */
  .hs-marquee-crest :global(.team-logo[data-size='hero']) {
    width: 100%;
    height: 100%;
  }
  .hs-marquee-team-copy {
    display: grid;
    align-content: center;
    gap: 0.16rem;
    min-width: 0;
    min-height: 6.4rem;
  }
  .hs-marquee-team-top {
    display: flex;
    align-items: flex-start;
    gap: 0.35rem;
    min-height: 2.6rem;
  }
  .hs-marquee-team[data-side='home'] .hs-marquee-team-top {
    justify-content: flex-end;
  }
  .hs-marquee-abbr {
    font-size: clamp(2.1rem, 3.4vw, 3.1rem);
    line-height: 0.9;
    letter-spacing: -0.01em;
  }
  .hs-marquee-you {
    padding: 0.08rem 0.3rem;
    background: var(--hs-select);
    color: var(--hs-select-ink);
    font-size: 0.54rem;
    letter-spacing: 0.04em;
  }
  .hs-marquee-team-meta {
    gap: 0.4rem;
  }
  .hs-marquee-team[data-side='home'] .hs-marquee-team-meta {
    justify-content: flex-end;
  }
  .hs-marquee-center {
    display: grid;
    align-self: center;
    justify-items: center;
    gap: 0.12rem;
    min-width: 5rem;
  }
  .hs-marquee-at {
    font-size: 1.5rem;
  }
  .hs-marquee-slot {
    font-size: 0.58rem;
  }
  .hs-marquee-live {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    /* Always reserve one line so the live status appearing during a sim
       doesn't grow the marquee and shove the content below it. */
    min-height: 1.1rem;
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.68rem;
    line-height: 1.1rem;
  }
  .hs-marquee-live[data-hidden='true'] {
    visibility: hidden;
  }
  .hs-marquee-empty {
    display: grid;
    justify-items: start;
    gap: 0.35rem;
    padding: 0.4rem 0;
  }
  .hs-marquee-empty-title {
    font-size: 1.9rem;
  }
  @media (max-width: 760px) {
    .hs-marquee {
      padding: 0.65rem;
    }
    /* Keep the face-off side-by-side on phones: teams stack into two tall
       rows otherwise and the sim actions fall far below the fold. */
    .hs-marquee-teams {
      gap: 0.45rem;
    }
    .hs-marquee-team {
      gap: 0.45rem;
    }
    .hs-marquee-crest {
      width: 3.1rem;
      height: 3.1rem;
    }
    .hs-marquee-abbr {
      font-size: 1.35rem;
    }
    /* The big abbreviation + logo already identify each team (and the
       section's aria-label spells the matchup out); the full name at
       this width only truncated mid-word and starved the record/seed
       line beneath it. */
    .hs-marquee-name {
      display: none;
    }
    .hs-marquee-team-meta {
      font-size: 0.66rem;
    }
    .hs-marquee-team-copy {
      min-height: 3.1rem;
    }
    .hs-marquee-team-top {
      min-height: 1.5rem;
    }
    .hs-marquee-center {
      min-width: 3.2rem;
    }
    .hs-marquee-at {
      font-size: 1rem;
    }
    .hs-marquee-date {
      font-size: 0.62rem;
      white-space: normal;
      text-align: center;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hs-marquee * {
      animation: none !important;
    }
  }
  @media (min-width: 1024px) {
    .hs-marquee-teams {
      gap: 1rem;
    }
  }
</style>
