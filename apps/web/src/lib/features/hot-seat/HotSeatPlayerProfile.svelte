<script lang="ts">
  import type { HotSeatPlayer, HotSeatState } from '@hoop-rush/data-contracts';
  import {
    PROMISE_OPPORTUNITY_GAMES,
    evaluateHotSeatMorale,
    hotSeatRotationProjection,
  } from '@hoop-rush/engine';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import { ratingBarColor } from '#lib/components/basketball/player-hero.ts';
  import { formatPositions } from '#lib/player-positions.js';
  import HotSeatOverallRing from './HotSeatOverallRing.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import { perGameOf, seasonLineOf } from './hot-seat-league.ts';
  import {
    playerProfileContractOf,
    playerProfileOutlookOf,
    playerProfileProductionOf,
    playerProfileRatingGroupsOf,
    playerProfileTagsOf,
    playerProfileVitalsOf,
  } from './hot-seat-player-profile.ts';
  import {
    moodDotColor,
    moraleTone,
    roleExpectationLabel,
    teamColorsOf,
    teamIdentityOf,
  } from './hot-seat-presentation.js';
  import { playerNameParts } from './hot-seat-roster-presenter.js';

  let {
    run,
    player,
    patienceValue = null,
    starter = null,
    projectedMinutes = null,
    tierLabel = null,
    tierHighlight = false,
  }: {
    run: HotSeatState;
    player: HotSeatPlayer;
    /** Live patience-board value when known; falls back to the player's own read on your team. */
    patienceValue?: number | null;
    starter?: boolean | null;
    projectedMinutes?: number | null;
    tierLabel?: string | null;
    tierHighlight?: boolean;
  } = $props();

  const scenarioId = $derived(run.header.scenarioId);
  const team = $derived(run.teams.find((entry) => entry.teamId === player.teamId) ?? null);
  const teamAbbreviation = $derived(team?.abbreviation ?? player.teamId.slice(0, 3).toUpperCase());
  const teamName = $derived(team?.displayName ?? player.teamId);
  const teamIdentity = $derived(team !== null ? teamIdentityOf(team) : null);
  const colors = $derived(teamColorsOf(player.teamId));
  const name = $derived(playerNameParts(player.displayName));
  const isUserPlayer = $derived(player.teamId === run.userTeamId);
  const projectionEntry = $derived.by(() => {
    if (!isUserPlayer) return null;
    return (
      hotSeatRotationProjection(run).players.find((entry) => entry.playerId === player.playerId) ??
      null
    );
  });
  const resolvedStarter = $derived(starter ?? projectionEntry?.starter ?? null);
  const resolvedProjectedMinutes = $derived(
    projectedMinutes ?? projectionEntry?.projectedMinutes ?? null,
  );
  const developmentFocus = $derived(run.coaching.developmentPlayerId === player.playerId);
  const resolvedPatience = $derived(isUserPlayer ? (patienceValue ?? player.starPatience) : null);
  const moraleAssessment = $derived(
    evaluateHotSeatMorale(run, player.teamId).players.find(
      (entry) => entry.playerId === player.playerId,
    ) ?? null,
  );
  const healthEntry = $derived(run.season.health[player.teamId]?.players[player.playerId] ?? null);
  const injuryGamesRemaining = $derived(healthEntry?.injuryGamesRemaining ?? 0);
  const injurySeverity = $derived(healthEntry?.injurySeverity ?? null);
  const overall = $derived(Math.round(player.summaryRatings.overallRating));
  const offenseRating = $derived(Math.round(player.summaryRatings.offenseRating));
  const defenseRating = $derived(Math.round(player.summaryRatings.defenseRating));
  const tags = $derived(
    playerProfileTagsOf(player, { starter: resolvedStarter, injuryGamesRemaining, injurySeverity }),
  );
  const vitals = $derived(playerProfileVitalsOf(player));
  const perGame = $derived(perGameOf(seasonLineOf(run.season.playerStats, player.playerId)));
  const ratingGroups = $derived(playerProfileRatingGroupsOf(player));
  const ratingColumns = $derived([
    ratingGroups.filter((group) => group.key === 'scoring' || group.key === 'defense'),
    ratingGroups.filter(
      (group) =>
        group.key === 'playmaking' || group.key === 'rebounding' || group.key === 'athleticism',
    ),
  ]);
  const production = $derived(playerProfileProductionOf(perGame));
  const contract = $derived(playerProfileContractOf(player, scenarioId));
  const outlook = $derived(playerProfileOutlookOf(player));
  const resolvedTierLabel = $derived(
    tierLabel ?? (resolvedStarter === null ? null : resolvedStarter ? 'Starter' : 'Reserve'),
  );
  const resolvedTierHighlight = $derived(tierHighlight || resolvedStarter === true);
  const patienceTone = $derived(
    resolvedPatience === null
      ? 'default'
      : resolvedPatience >= 65
        ? 'positive'
        : resolvedPatience >= 45
          ? 'warning'
          : 'negative',
  );
</script>

<section
  class="hs-profile"
  aria-label={`${player.displayName} profile`}
  style={`--team-primary:${colors.primary};--team-secondary:${colors.secondary}`}
>
  <header class="hs-profile-hero">
    <div class="hs-profile-portrait">
      <span class="hs-profile-watermark" aria-hidden="true">{teamAbbreviation}</span>
      <span class="hs-profile-grid" aria-hidden="true"></span>
      <span class="hs-profile-cutout">
        <HotSeatPortrait
          playerId={player.playerId}
          displayName={player.displayName}
          variant="cutout"
          frame="hero"
          eager
        />
      </span>
      {#if resolvedTierLabel !== null}
        <span class="hs-profile-role" data-highlight={resolvedTierHighlight ? 'true' : undefined}>
          {resolvedTierLabel}
        </span>
      {/if}
    </div>

    <div class="hs-profile-id">
      <div class="hs-profile-teamline">
        {#if teamIdentity !== null}
          <span class="hs-profile-team-logo">
            <TeamLogo team={teamIdentity} seasonKey={run.seasonKey} size="sm" eager />
          </span>
        {/if}
        <span class="hs-profile-team-name">{teamName}</span>
        <span class="hs-profile-team-sep" aria-hidden="true">·</span>
        <span>{formatPositions(player.positions.playable)}</span>
      </div>

      <h2 class="hs-profile-name">
        {#if name.firstName !== ''}
          <span class="hs-profile-first">{name.firstName}</span>
        {/if}
        <span class="hs-profile-surname">{name.lastName}</span>
      </h2>

      <div class="hs-profile-tags">
        {#if developmentFocus}
          <span class="hs-profile-tag" data-tone="gold">Development focus</span>
        {/if}
        {#each tags as tag (tag.label)}
          <span class="hs-profile-tag" data-tone={tag.tone ?? 'neutral'}>{tag.label}</span>
        {/each}
      </div>

      <dl class="hs-profile-vitals">
        {#each vitals as vital (vital.label)}
          <div>
            <dt>{vital.label}</dt>
            <dd>{vital.value}</dd>
          </div>
        {/each}
        <div>
          <dt>POT</dt>
          <dd>{outlook.potential}</dd>
        </div>
        {#if resolvedProjectedMinutes !== null}
          <div>
            <dt>MIN</dt>
            <dd>{resolvedProjectedMinutes}</dd>
          </div>
        {/if}
      </dl>
    </div>

    <div class="hs-profile-rating">
      <div class="hs-profile-ovr">
        <HotSeatOverallRing {overall} size="lg" />
      </div>
      <div class="hs-profile-splits" aria-label="Offense and defense ratings">
        <div class="hs-profile-split">
          <div class="hs-profile-split-head">
            <span>OFF</span>
            <strong>{offenseRating}</strong>
          </div>
          <span class="hs-profile-split-track">
            <i style:width={`${offenseRating}%`} style:background={ratingBarColor(offenseRating)}
            ></i>
          </span>
        </div>
        <div class="hs-profile-split">
          <div class="hs-profile-split-head">
            <span>DEF</span>
            <strong>{defenseRating}</strong>
          </div>
          <span class="hs-profile-split-track">
            <i style:width={`${defenseRating}%`} style:background={ratingBarColor(defenseRating)}
            ></i>
          </span>
        </div>
      </div>
    </div>
  </header>

  <div class="hs-profile-body">
    <section class="hs-profile-panel hs-profile-ratings" aria-label="Attribute ratings">
      <header class="hs-profile-panel-head">
        <div>
          <p class="hs-kicker">Attribute ratings</p>
          <h3 class="hs-profile-panel-title">Full skill set</h3>
        </div>
        <span class="hs-profile-panel-meta">0–100 scale</span>
      </header>

      <div class="hs-profile-rating-cols">
        {#each ratingColumns as column, columnIndex (columnIndex)}
          <div class="hs-profile-rating-col">
            {#each column as group (group.key)}
              <div class="hs-profile-rating-group">
                <div class="hs-profile-group-head">
                  <h4>{group.label}</h4>
                  <span class="hs-profile-group-avg">{group.average}</span>
                </div>
                <ul class="hs-profile-rating-list">
                  {#each group.rows as row (row.key)}
                    <li class="hs-profile-rating-row">
                      <span class="hs-profile-rating-label">{row.label}</span>
                      <span
                        class="hs-profile-rating-track"
                        role="img"
                        aria-label={`${row.label} ${row.value} out of 100`}
                      >
                        <i
                          style:width={`${row.value}%`}
                          style:background={ratingBarColor(row.value)}
                        ></i>
                      </span>
                      <strong class="hs-profile-rating-value">{row.value}</strong>
                    </li>
                  {/each}
                </ul>
              </div>
            {/each}
          </div>
        {/each}
      </div>
    </section>

    <section class="hs-profile-panel hs-profile-production" aria-label="Season production">
      <header class="hs-profile-panel-head">
        <div>
          <p class="hs-kicker">Season production</p>
          <h3 class="hs-profile-panel-title">Per-game output</h3>
        </div>
        <span class="hs-profile-panel-meta">
          {#if production !== null}
            {production.gamesPlayed} GP · {production.starts} GS
          {:else}
            {run.seasonKey}
          {/if}
        </span>
      </header>

      {#if production !== null}
        <div class="hs-profile-prod-headline">
          {#each production.headline as stat (stat.key)}
            <div class="hs-profile-prod-feature" title={stat.name}>
              <strong>{stat.value}</strong>
              <span>{stat.label}</span>
            </div>
          {/each}
        </div>

        <div class="hs-profile-prod-secondary">
          {#each production.secondary as stat (stat.key)}
            <div title={stat.name}>
              <span>{stat.label}</span>
              <strong>{stat.value}</strong>
            </div>
          {/each}
        </div>

        <div class="hs-profile-shooting" aria-label="Shooting splits">
          {#each production.shooting as split (split.key)}
            <div class="hs-profile-shooting-row">
              <span class="hs-profile-shooting-label">{split.label}</span>
              <span
                class="hs-profile-shooting-track"
                role="img"
                aria-label={`${split.name} ${split.value}`}
              >
                <i style:width={`${split.barWidth}%`}></i>
              </span>
              <strong>{split.value}</strong>
            </div>
          {/each}
        </div>
      {:else}
        <div class="hs-profile-prod-empty">
          <strong>No games played yet</strong>
          <p>Season averages appear after tip-off.</p>
        </div>
      {/if}
    </section>

    <section class="hs-profile-panel hs-profile-outlook" aria-label="Career outlook">
      <header class="hs-profile-panel-head">
        <div>
          <p class="hs-kicker">Career outlook</p>
          <h3 class="hs-profile-panel-title">Development &amp; ceiling</h3>
        </div>
        {#if outlook.potentialGap > 0}
          <span class="hs-profile-panel-meta" data-tone="positive">
            +{outlook.potentialGap} growth
          </span>
        {:else}
          <span class="hs-profile-panel-meta">At ceiling</span>
        {/if}
      </header>

      <div class="hs-profile-potential">
        <div class="hs-profile-potential-head">
          <span>Overall → Potential</span>
          <strong>{outlook.overall} <i aria-hidden="true">→</i> {outlook.potential}</strong>
        </div>
        <span
          class="hs-profile-potential-track"
          role="img"
          aria-label={`Overall ${outlook.overall}, potential ${outlook.potential}`}
        >
          <i style:width={`${outlook.overall}%`}></i>
          <b style:left={`${Math.min(100, Math.max(0, outlook.potential))}%`}></b>
        </span>
      </div>

      <dl class="hs-profile-facts">
        <div>
          <dt>Age</dt>
          <dd>{player.age}</dd>
        </div>
        <div>
          <dt>Peak</dt>
          <dd>{outlook.peak}</dd>
        </div>
        <div>
          <dt>Trajectory</dt>
          <dd>{outlook.trajectory}</dd>
        </div>
        <div>
          <dt>Durability</dt>
          <dd>{outlook.durability}</dd>
        </div>
        <div>
          <dt>Stamina</dt>
          <dd>{outlook.stamina}</dd>
        </div>
        {#if outlook.draftYear !== null}
          <div>
            <dt>Draft</dt>
            <dd>{outlook.draftYear}</dd>
          </div>
        {/if}
      </dl>

      {#if resolvedPatience !== null}
        <div class="hs-profile-patience">
          <div class="hs-profile-patience-head">
            <span>Star patience</span>
            <strong data-tone={patienceTone}>{Math.round(resolvedPatience)}</strong>
          </div>
          <span class="hs-profile-patience-track">
            <i
              style:width={`${Math.min(100, Math.max(0, Math.round(resolvedPatience)))}%`}
              style:background={moodDotColor(resolvedPatience)}
            ></i>
          </span>
        </div>
      {/if}

      {#if moraleAssessment !== null}
        <div class="hs-profile-patience">
          <div class="hs-profile-patience-head">
            <span>Morale · {roleExpectationLabel(moraleAssessment.expectedRole)}</span>
            <strong data-tone={moraleTone(moraleAssessment.morale)}
              >{moraleAssessment.morale}</strong
            >
          </div>
          <span class="hs-profile-patience-track">
            <i
              style:width={`${Math.min(100, Math.max(0, moraleAssessment.morale))}%`}
              style:background={moodDotColor(moraleAssessment.morale)}
            ></i>
          </span>
          <p class="hs-profile-morale-line">
            {Math.round(moraleAssessment.actualMinutes)} min{#if moraleAssessment.minutesSource === 'projected'}
              (projected){/if} vs {Math.round(moraleAssessment.expectedMinutes)} expected · Team chem
            {moraleAssessment.teammateChemistry} · Coach chem {moraleAssessment.coachChemistry}
          </p>
          {#if moraleAssessment.promiseStatus === 'kept'}
            <p class="hs-profile-morale-line" data-tone="positive">
              Promise kept: {roleExpectationLabel(
                moraleAssessment.promise?.role ?? moraleAssessment.expectedRole,
              )}{moraleAssessment.promisedMinutes !== null
                ? ` · ${Math.round(moraleAssessment.promisedMinutes)} min`
                : ''}
            </p>
          {:else if moraleAssessment.promiseStatus === 'pending'}
            <p class="hs-profile-morale-line" data-tone="warning">
              Promise pending: {moraleAssessment.opportunityGames}/{PROMISE_OPPORTUNITY_GAMES} opportunity
              games — no verdict until he has had a real chance to play.
            </p>
          {:else if moraleAssessment.brokenPromise}
            <p class="hs-profile-morale-line" data-tone="negative">
              Broken promise: expected {roleExpectationLabel(
                moraleAssessment.promise?.role ?? moraleAssessment.expectedRole,
              )}{moraleAssessment.promisedMinutes !== null
                ? ` · ${Math.round(moraleAssessment.promisedMinutes)} min`
                : ''}, getting {Math.round(moraleAssessment.actualMinutes)}.
            </p>
          {/if}
          {#if moraleAssessment.publicDemand}
            <p class="hs-profile-morale-line" data-tone="negative">
              Public demand — wants a {roleExpectationLabel(
                moraleAssessment.preferredRole,
              ).toLowerCase()} role{#if moraleAssessment.demandDestinationTeamName !== null}
                out; {moraleAssessment.demandDestinationTeamName} is the rumored fit{/if}.
            </p>
          {/if}
          {#if moraleAssessment.developmentTension}
            <p class="hs-profile-morale-line" data-tone="warning">
              Development focus without development minutes — tension in the room.
            </p>
          {/if}
        </div>
      {/if}
    </section>

    <section class="hs-profile-panel hs-profile-contract" aria-label="Contract">
      <header class="hs-profile-panel-head">
        <div>
          <p class="hs-kicker">Contract</p>
          <h3 class="hs-profile-panel-title">Deal &amp; rights</h3>
        </div>
      </header>

      <div class="hs-profile-contract-hero">
        <div>
          <span>Salary</span>
          <strong>{contract.salaryLabel}</strong>
        </div>
        <div>
          <span>Term</span>
          <strong class="hs-profile-contract-years">{contract.yearsLabel}</strong>
        </div>
      </div>

      <dl class="hs-profile-facts hs-profile-facts-compact">
        {#each contract.rows as row (row.key)}
          <div>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        {/each}
      </dl>
    </section>
  </div>
</section>

<style>
  .hs-profile {
    display: grid;
    min-width: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    background: #090c11;
  }

  .hs-profile-hero {
    position: relative;
    display: grid;
    grid-template-columns: minmax(9.5rem, 11.5rem) minmax(0, 1fr) auto;
    align-items: stretch;
    gap: 1rem 1.15rem;
    padding: 1.15rem 1.4rem 1.15rem;
    overflow: hidden;
    border-bottom: 1px solid var(--hs-line);
    background:
      radial-gradient(
        70% 130% at 4% 0%,
        color-mix(in oklab, var(--team-primary) 44%, transparent) 0%,
        transparent 62%
      ),
      radial-gradient(
        52% 115% at 96% 6%,
        color-mix(in oklab, var(--team-secondary) 26%, transparent) 0%,
        transparent 60%
      ),
      linear-gradient(180deg, #161b25 0%, #0d1016 100%);
  }

  .hs-profile-hero::before {
    content: '';
    position: absolute;
    inset: 0 0 auto 0;
    height: 3px;
    background: linear-gradient(
      90deg,
      var(--team-primary) 0%,
      color-mix(in oklab, var(--team-primary) 60%, #ffffff) 46%,
      color-mix(in oklab, var(--team-secondary) 65%, transparent) 100%
    );
  }

  .hs-profile-portrait {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    min-height: 13.5rem;
    overflow: hidden;
    border: 1px solid rgb(243 241 235 / 0.14);
    border-bottom: 3px solid var(--team-primary);
    border-radius: 0.4rem;
    background:
      linear-gradient(155deg, rgb(255 255 255 / 0.07) 0%, transparent 42%),
      radial-gradient(
        88% 74% at 50% 96%,
        color-mix(in oklab, var(--team-primary) 52%, #1d2330) 0%,
        transparent 76%
      ),
      #0d1118;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.08),
      0 18px 34px -22px rgb(0 0 0 / 0.9);
  }

  .hs-profile-watermark {
    position: absolute;
    top: 0.25rem;
    right: 0.1rem;
    left: 0;
    overflow: hidden;
    color: rgb(243 241 235 / 0.08);
    font-family: var(--hs-font-display);
    font-size: clamp(3.4rem, 6vw, 5.2rem);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 0.9;
    text-align: center;
    user-select: none;
  }

  .hs-profile-grid {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgb(243 241 235 / 0.04) 1px, transparent 1px),
      linear-gradient(90deg, rgb(243 241 235 / 0.04) 1px, transparent 1px);
    background-size: 1.45rem 1.45rem;
    mask-image: linear-gradient(180deg, rgb(0 0 0 / 0.85) 0%, transparent 82%);
    pointer-events: none;
  }

  .hs-profile-cutout {
    position: relative;
    z-index: 1;
    display: flex;
    width: 100%;
    height: 13.1rem;
    align-items: flex-end;
    justify-content: center;
    padding-bottom: 0.3rem;
  }

  .hs-profile-cutout :global(.hs-portrait) {
    width: 100%;
    height: 100%;
    max-height: 100%;
  }

  .hs-profile-role {
    position: absolute;
    z-index: 2;
    bottom: 0.45rem;
    left: 0.45rem;
    padding: 0.16rem 0.45rem;
    border: 1px solid rgb(243 241 235 / 0.22);
    border-radius: 0.16rem;
    background: rgb(9 11 15 / 0.84);
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    line-height: 1.15;
    text-transform: uppercase;
  }

  .hs-profile-role[data-highlight='true'] {
    border-color: var(--hs-select);
    background: var(--hs-select);
    color: var(--hs-select-ink);
  }

  .hs-profile-id {
    display: grid;
    min-width: 0;
    align-content: center;
    gap: 0.42rem;
  }

  .hs-profile-teamline {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hs-profile-team-logo {
    display: inline-grid;
    place-items: center;
    width: 1.8rem;
    height: 1.8rem;
    border: 1px solid rgb(243 241 235 / 0.16);
    border-radius: 999px;
    background: radial-gradient(circle at 35% 28%, rgb(243 241 235 / 0.2), rgb(9 11 15 / 0.55));
    padding: 0.22rem;
  }

  .hs-profile-team-name {
    color: var(--hs-ink);
    font-weight: 800;
  }

  .hs-profile-team-sep {
    color: var(--hs-dim);
  }

  .hs-profile-name {
    display: flex;
    min-width: 0;
    flex-direction: column;
    margin: 0;
    font-family: var(--hs-font-display);
    font-weight: 800;
    text-transform: uppercase;
  }

  .hs-profile-first {
    color: color-mix(in oklab, var(--team-primary) 38%, #f3f1eb);
    font-size: clamp(1rem, 1.55vw, 1.3rem);
    font-weight: 700;
    letter-spacing: 0.065em;
    line-height: 1;
  }

  .hs-profile-surname {
    overflow-wrap: anywhere;
    color: var(--hs-ink);
    font-size: clamp(2.35rem, 4.6vw, 3.9rem);
    letter-spacing: -0.022em;
    line-height: 0.84;
    text-shadow: 0 12px 28px rgb(0 0 0 / 0.5);
  }

  .hs-profile-tags {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem;
  }

  .hs-profile-tag {
    display: inline-flex;
    align-items: center;
    padding: 0.16rem 0.42rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.18rem;
    background: rgb(9 11 15 / 0.55);
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.01em;
    line-height: 1.2;
  }

  .hs-profile-tag[data-tone='lime'] {
    border-color: var(--hs-select);
    background: var(--hs-select);
    color: var(--hs-select-ink);
  }

  .hs-profile-tag[data-tone='red'] {
    border-color: rgb(239 77 77 / 0.45);
    background: rgb(239 77 77 / 0.18);
    color: #fca5a5;
  }

  .hs-profile-tag[data-tone='gold'] {
    border-color: color-mix(in oklab, var(--hs-gold) 60%, transparent);
    background: color-mix(in oklab, var(--hs-gold) 18%, transparent);
    color: var(--hs-gold-bright);
  }

  .hs-profile-vitals {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.85rem;
    margin: 0;
  }

  .hs-profile-vitals > div {
    display: inline-flex;
    align-items: baseline;
    gap: 0.28rem;
  }

  .hs-profile-vitals dt {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.08em;
  }

  .hs-profile-vitals dd {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .hs-profile-rating {
    display: grid;
    align-self: center;
    justify-items: center;
    gap: 0.65rem;
    min-width: 8.75rem;
    padding-left: 1.15rem;
    border-left: 1px solid var(--hs-line-soft);
  }

  .hs-profile-ovr :global(.hs-ovr-ring[data-size='lg']) {
    width: 6rem;
    height: 6rem;
    padding: 0.36rem;
  }

  .hs-profile-ovr :global(.hs-ovr-ring[data-size='lg'] strong) {
    font-size: 2.3rem;
  }

  .hs-profile-splits {
    display: grid;
    width: 100%;
    gap: 0.38rem;
  }

  .hs-profile-split {
    display: grid;
    gap: 0.2rem;
  }

  .hs-profile-split-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hs-profile-split-head span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.1em;
  }

  .hs-profile-split-head strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .hs-profile-split-track,
  .hs-profile-potential-track,
  .hs-profile-patience-track {
    display: block;
    height: 0.34rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.11);
  }

  .hs-profile-split-track i,
  .hs-profile-potential-track i,
  .hs-profile-patience-track i {
    display: block;
    height: 100%;
    border-radius: inherit;
    transition: width 220ms ease;
  }

  .hs-profile-body {
    display: grid;
    grid-template-columns: minmax(0, 1.18fr) minmax(0, 1fr);
    grid-template-areas:
      'ratings production'
      'ratings outlook'
      'contract outlook';
    align-items: stretch;
    gap: 0.9rem;
    padding: 0.95rem 1.15rem 1.15rem;
  }

  .hs-profile-panel {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 0.85rem 0.95rem 0.9rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.4rem;
    background: linear-gradient(180deg, rgb(21 25 34 / 0.94) 0%, rgb(11 14 19 / 0.97) 100%);
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.055),
      0 18px 36px -30px rgb(0 0 0 / 0.95);
  }

  .hs-profile-ratings {
    grid-area: ratings;
  }

  .hs-profile-production {
    grid-area: production;
  }

  .hs-profile-outlook {
    grid-area: outlook;
  }

  .hs-profile-contract {
    grid-area: contract;
  }

  .hs-profile-panel-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.35rem 0.75rem;
    padding-bottom: 0.55rem;
    margin-bottom: 0.65rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-profile-panel-title {
    margin: 0.08rem 0 0;
    font-family: var(--hs-font-display);
    font-size: 1.28rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 1;
    text-transform: uppercase;
  }

  .hs-profile-panel-meta {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hs-profile-panel-meta[data-tone='positive'] {
    color: var(--hs-good);
  }

  .hs-profile-rating-cols {
    display: grid;
    flex: 1;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-content: start;
    gap: 0.95rem 1.05rem;
  }

  .hs-profile-rating-col {
    display: grid;
    align-content: start;
    gap: 0.95rem;
    min-width: 0;
  }

  .hs-profile-rating-group {
    min-width: 0;
  }

  .hs-profile-group-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hs-profile-group-head h4 {
    margin: 0;
    color: var(--hs-rim-text);
    font-family: var(--hs-font-display);
    font-size: 1.02rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    line-height: 1;
    text-transform: uppercase;
  }

  .hs-profile-group-avg {
    display: inline-grid;
    place-items: center;
    min-width: 2rem;
    padding: 0.1rem 0.36rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.2rem;
    background: rgb(9 11 15 / 0.6);
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.65rem;
    font-weight: 800;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
  }

  .hs-profile-rating-list {
    display: grid;
    gap: 0.36rem;
    margin: 0.45rem 0 0;
    padding: 0;
    list-style: none;
  }

  .hs-profile-rating-row {
    display: grid;
    grid-template-columns: minmax(0, 6.6rem) minmax(0, 1fr) 1.65rem;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .hs-profile-rating-label {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.65rem;
    font-weight: 500;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-profile-rating-track {
    display: block;
    height: 0.42rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(6 8 12 / 0.85);
    box-shadow: inset 0 0 0 1px rgb(243 241 235 / 0.045);
  }

  .hs-profile-rating-track i {
    display: block;
    height: 100%;
    border-radius: inherit;
    transition: width 260ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .hs-profile-rating-value {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.74rem;
    font-weight: 800;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .hs-profile-prod-headline {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.4rem;
  }

  .hs-profile-prod-feature {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
    padding: 0.5rem 0.55rem 0.45rem;
    border: 1px solid var(--hs-line-soft);
    border-top: 2px solid color-mix(in oklab, var(--team-primary) 78%, #ffffff);
    border-radius: 0.3rem;
    background:
      radial-gradient(
        120% 140% at 0% 0%,
        color-mix(in oklab, var(--team-primary) 16%, transparent) 0%,
        transparent 62%
      ),
      rgb(8 10 14 / 0.58);
  }

  .hs-profile-prod-feature strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.55rem, 2.4vw, 2rem);
    font-weight: 800;
    letter-spacing: -0.015em;
    line-height: 0.9;
    font-variant-numeric: tabular-nums;
  }

  .hs-profile-prod-feature span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.08em;
  }

  .hs-profile-prod-secondary {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.35rem;
    margin-top: 0.4rem;
  }

  .hs-profile-prod-secondary > div {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
    padding: 0.34rem 0.42rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.26rem;
    background: rgb(8 10 14 / 0.38);
  }

  .hs-profile-prod-secondary span {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.5rem;
    font-weight: 700;
    letter-spacing: 0.07em;
  }

  .hs-profile-prod-secondary strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .hs-profile-shooting {
    display: grid;
    gap: 0.36rem;
    margin-top: 0.7rem;
    padding-top: 0.65rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-profile-shooting-row {
    display: grid;
    grid-template-columns: 2.15rem minmax(0, 1fr) 3.25rem;
    align-items: center;
    gap: 0.5rem;
  }

  .hs-profile-shooting-label {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.04em;
  }

  .hs-profile-shooting-track {
    display: block;
    height: 0.34rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(6 8 12 / 0.85);
  }

  .hs-profile-shooting-track i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--team-primary) 62%, #ffffff) 0%,
      var(--team-primary) 100%
    );
    transition: width 260ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .hs-profile-shooting-row strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-weight: 800;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .hs-profile-prod-empty {
    display: grid;
    flex: 1;
    place-items: center;
    align-content: center;
    gap: 0.2rem;
    padding: 1.15rem 0.75rem;
    border: 1px dashed var(--hs-line-strong);
    border-radius: 0.32rem;
    background: rgb(8 10 14 / 0.35);
    text-align: center;
  }

  .hs-profile-prod-empty strong {
    font-family: var(--hs-font-display);
    font-size: 1.15rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }

  .hs-profile-prod-empty p {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.75rem;
  }

  .hs-profile-potential {
    display: grid;
    gap: 0.32rem;
    padding: 0.5rem 0.58rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.3rem;
    background: rgb(8 10 14 / 0.45);
  }

  .hs-profile-potential-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hs-profile-potential-head span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .hs-profile-potential-head strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    font-variant-numeric: tabular-nums;
  }

  .hs-profile-potential-head i {
    color: var(--hs-dim);
    font-style: normal;
  }

  .hs-profile-potential-track {
    position: relative;
    overflow: visible;
    height: 0.4rem;
  }

  .hs-profile-potential-track i {
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--team-primary) 60%, #ffffff) 0%,
      var(--team-primary) 100%
    );
  }

  .hs-profile-potential-track b {
    position: absolute;
    top: -0.18rem;
    bottom: -0.18rem;
    width: 2px;
    border-radius: 999px;
    background: var(--hs-ink);
    box-shadow: 0 0 8px rgb(255 255 255 / 0.55);
    transform: translateX(-50%);
  }

  .hs-profile-facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.55rem 0.85rem;
    margin: 0.7rem 0 0;
  }

  .hs-profile-facts > div {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
  }

  .hs-profile-facts dt {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .hs-profile-facts dd {
    margin: 0;
    overflow-wrap: anywhere;
    color: var(--hs-ink);
    font-size: 0.82rem;
    font-weight: 700;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
  }

  .hs-profile-facts-compact {
    margin-top: 0.6rem;
  }

  .hs-profile-patience {
    display: grid;
    gap: 0.28rem;
    margin-top: auto;
    padding-top: 0.75rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-profile-outlook .hs-profile-facts {
    margin-bottom: 0.75rem;
  }

  .hs-profile-patience-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hs-profile-patience-head span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .hs-profile-patience-head strong {
    font-family: var(--hs-font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .hs-profile-patience-head strong[data-tone='positive'] {
    color: var(--hs-good);
  }

  .hs-profile-patience-head strong[data-tone='warning'] {
    color: var(--hs-warn);
  }

  .hs-profile-patience-head strong[data-tone='negative'] {
    color: var(--hs-bad);
  }

  .hs-profile-morale-line {
    margin: 0.15rem 0 0;
    color: var(--hs-muted);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .hs-profile-morale-line[data-tone='positive'] {
    color: var(--hs-good);
  }

  .hs-profile-morale-line[data-tone='negative'] {
    color: var(--hs-bad);
  }

  .hs-profile-morale-line[data-tone='warning'] {
    color: var(--hs-warn);
  }

  .hs-profile-contract-hero {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.5rem 0.9rem;
    padding: 0.5rem 0.58rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.3rem;
    background:
      radial-gradient(
        120% 150% at 100% 0%,
        color-mix(in oklab, var(--team-secondary) 14%, transparent) 0%,
        transparent 62%
      ),
      rgb(8 10 14 / 0.45);
  }

  .hs-profile-contract-hero > div {
    display: grid;
    gap: 0.12rem;
  }

  .hs-profile-contract-hero span {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .hs-profile-contract-hero strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.65rem;
    font-weight: 800;
    letter-spacing: -0.01em;
    line-height: 0.95;
    font-variant-numeric: tabular-nums;
  }

  .hs-profile-contract-hero .hs-profile-contract-years {
    font-family: var(--hs-font-body);
    font-size: 0.86rem;
    font-weight: 700;
    letter-spacing: 0;
    line-height: 1.25;
  }

  @media (max-width: 900px) {
    .hs-profile-body {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas:
        'ratings'
        'production'
        'outlook'
        'contract';
    }

    .hs-profile-outlook .hs-profile-facts {
      margin-bottom: 0;
    }
  }

  @media (max-width: 720px) {
    .hs-profile-hero {
      grid-template-columns: 8rem minmax(0, 1fr);
      gap: 0.8rem 0.9rem;
      padding: 0.95rem;
    }

    .hs-profile-portrait {
      min-height: 10.5rem;
    }

    .hs-profile-cutout {
      height: 10.1rem;
    }

    .hs-profile-rating {
      grid-column: 1 / -1;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 1.25rem;
      padding: 0.65rem 0 0;
      border-top: 1px solid var(--hs-line-soft);
      border-left: 0;
    }

    .hs-profile-splits {
      max-width: 17rem;
      flex: 1;
    }

    .hs-profile-body {
      padding: 0.8rem;
    }
  }

  @media (max-width: 620px) {
    .hs-profile-rating-cols {
      grid-template-columns: minmax(0, 1fr);
    }

    .hs-profile-hero {
      grid-template-columns: minmax(0, 1fr);
    }

    .hs-profile-portrait {
      width: 100%;
      max-width: 13rem;
      margin-inline: auto;
      min-height: 12.5rem;
    }

    .hs-profile-cutout {
      height: 12.1rem;
    }

    .hs-profile-id {
      justify-items: center;
      text-align: center;
    }

    .hs-profile-teamline,
    .hs-profile-tags,
    .hs-profile-vitals {
      justify-content: center;
    }

    .hs-profile-name {
      align-items: center;
    }

    .hs-profile-rating {
      flex-wrap: wrap;
    }

    .hs-profile-prod-secondary {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 420px) {
    .hs-profile-body {
      padding: 0.65rem;
      gap: 0.65rem;
    }

    .hs-profile-panel {
      padding: 0.72rem 0.75rem 0.78rem;
    }

    .hs-profile-panel-title {
      font-size: 1.15rem;
    }

    .hs-profile-prod-feature strong {
      font-size: 1.45rem;
    }

    .hs-profile-name {
      align-items: center;
    }

    .hs-profile-surname {
      font-size: clamp(2.1rem, 11vw, 2.9rem);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-profile-split-track i,
    .hs-profile-rating-track i,
    .hs-profile-shooting-track i {
      transition: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-profile-hero {
      gap: 1.22rem 1.403rem;
      padding: 1.403rem 1.708rem 1.403rem;
    }
    .hs-profile-cutout {
      padding-bottom: 0.366rem;
    }
    .hs-profile-role {
      padding: 0.1952rem 0.549rem;
      font-size: 0.7937rem;
    }
    .hs-profile-id {
      gap: 0.5124rem;
    }
    .hs-profile-teamline {
      gap: 0.488rem;
      font-size: 0.8731rem;
    }
    .hs-profile-team-logo {
      width: 2.232rem;
      height: 2.232rem;
      padding: 0.2684rem;
    }
    .hs-profile-tags {
      gap: 0.366rem;
    }
    .hs-profile-tag {
      padding: 0.1952rem 0.5124rem;
      font-size: 0.8731rem;
    }
    .hs-profile-vitals {
      gap: 0.305rem 1.037rem;
    }
    .hs-profile-vitals > div {
      gap: 0.3416rem;
    }
    .hs-profile-vitals dt {
      font-size: 0.7425rem;
    }
    .hs-profile-vitals dd {
      font-size: 0.9144rem;
    }
    .hs-profile-rating {
      gap: 0.793rem;
      padding-left: 1.403rem;
    }
    .hs-profile-ovr :global(.hs-ovr-ring[data-size='lg']) {
      width: 7.44rem;
      height: 7.44rem;
      padding: 0.4392rem;
    }
    .hs-profile-splits {
      gap: 0.4636rem;
    }
    .hs-profile-split {
      gap: 0.244rem;
    }
    .hs-profile-split-head {
      gap: 0.61rem;
    }
    .hs-profile-split-head span {
      font-size: 0.7425rem;
    }
    .hs-profile-split-head strong {
      font-size: 1.239rem;
    }
    .hs-profile-body {
      gap: 1.098rem;
      padding: 1.159rem 1.403rem 1.403rem;
    }
    .hs-profile-panel {
      padding: 1.037rem 1.159rem 1.098rem;
    }
    .hs-profile-panel-head {
      gap: 0.427rem 0.915rem;
      padding-bottom: 0.671rem;
    }
    .hs-profile-panel-title {
      font-size: 1.4336rem;
    }
    .hs-profile-panel-meta {
      font-size: 0.7937rem;
    }
    .hs-profile-rating-cols {
      gap: 1.159rem 1.281rem;
    }
    .hs-profile-rating-col {
      gap: 1.159rem;
    }
    .hs-profile-group-head {
      gap: 0.61rem;
    }
    .hs-profile-group-head h4 {
      font-size: 1.2036rem;
    }
    .hs-profile-group-avg {
      padding: 0.122rem 0.4392rem;
      font-size: 0.8255rem;
    }
    .hs-profile-rating-list {
      gap: 0.4392rem;
    }
    .hs-profile-rating-row {
      gap: 0.427rem;
    }
    .hs-profile-rating-label {
      font-size: 0.8255rem;
    }
    .hs-profile-rating-value {
      font-size: 0.9398rem;
    }
    .hs-profile-prod-headline {
      gap: 0.488rem;
    }
    .hs-profile-prod-feature {
      gap: 0.1464rem;
      padding: 0.61rem 0.671rem 0.549rem;
    }
    .hs-profile-prod-feature span {
      font-size: 0.7425rem;
    }
    .hs-profile-prod-secondary {
      gap: 0.427rem;
    }
    .hs-profile-prod-secondary > div {
      gap: 0.0976rem;
      padding: 0.4148rem 0.5124rem;
    }
    .hs-profile-prod-secondary span {
      font-size: 0.66rem;
    }
    .hs-profile-prod-secondary strong {
      font-size: 1.18rem;
    }
    .hs-profile-shooting {
      gap: 0.4392rem;
      padding-top: 0.793rem;
    }
    .hs-profile-shooting-row {
      gap: 0.61rem;
    }
    .hs-profile-shooting-label {
      font-size: 0.7937rem;
    }
    .hs-profile-shooting-row strong {
      font-size: 0.9144rem;
    }
    .hs-profile-prod-empty {
      gap: 0.244rem;
      padding: 1.403rem 0.915rem;
    }
    .hs-profile-prod-empty strong {
      font-size: 1.288rem;
    }
    .hs-profile-prod-empty p {
      font-size: 0.915rem;
    }
    .hs-profile-potential {
      gap: 0.3904rem;
      padding: 0.61rem 0.7076rem;
    }
    .hs-profile-potential-head {
      gap: 0.61rem;
    }
    .hs-profile-potential-head span {
      font-size: 0.7425rem;
    }
    .hs-profile-potential-head strong {
      font-size: 1.239rem;
    }
    .hs-profile-facts {
      gap: 0.671rem 1.037rem;
    }
    .hs-profile-facts > div {
      gap: 0.0976rem;
    }
    .hs-profile-facts dt {
      font-size: 0.7425rem;
    }
    .hs-profile-facts dd {
      font-size: 1.0004rem;
    }
    .hs-profile-patience {
      gap: 0.3416rem;
      padding-top: 0.915rem;
    }
    .hs-profile-patience-head {
      gap: 0.61rem;
    }
    .hs-profile-patience-head span {
      font-size: 0.7425rem;
    }
    .hs-profile-patience-head strong {
      font-size: 1.288rem;
    }
    .hs-profile-morale-line {
      font-size: 0.9144rem;
    }
    .hs-profile-contract-hero {
      gap: 0.61rem 1.098rem;
      padding: 0.61rem 0.7076rem;
    }
    .hs-profile-contract-hero > div {
      gap: 0.1464rem;
    }
    .hs-profile-contract-hero span {
      font-size: 0.7425rem;
    }
    .hs-profile-contract-hero strong {
      font-size: 1.7655rem;
    }
    .hs-profile-contract-hero .hs-profile-contract-years {
      font-size: 1.0492rem;
    }
  }
</style>
