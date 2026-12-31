<script lang="ts">
  import type {
    HotSeatStandingRowView,
    HotSeatState,
    HotSeatTeam,
  } from '@hoop-rush/data-contracts';
  import { NBA_CONFERENCE_PLAYOFF_TEAMS } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import type { PlayerStatsSort } from '#lib/components/player-stats-table.js';
  import HotSeatPlayerProfileDialog from './HotSeatPlayerProfileDialog.svelte';
  import HotSeatPlayerProduction from './HotSeatPlayerProduction.svelte';
  import {
    cutoffContextOf,
    formatGamesBehind,
    formatSignedDiffPerGame,
    formatStreak,
    formatWinPct,
    rosterOfPlayers,
    rotationAverageOverall,
    teamSplitsOf,
  } from './hot-seat-league.ts';
  import {
    capTierLabel,
    capTierTone,
    formatMoneyForScenario,
    gmPersonalityLabel,
    isDarkLogoTeam,
    teamCapPresentationOf,
    teamColorsOf,
    teamIdentityOf,
  } from './hot-seat-presentation.js';
  import { flavorMapOf, standingsTellOf, teamFlavorOf } from './hot-seat-flavor.js';

  let {
    run,
    team,
    standing = null,
    conferenceRows = [],
    onTradeWithTeam = undefined,
  }: {
    run: HotSeatState;
    team: HotSeatTeam;
    standing?: HotSeatStandingRowView | null;
    conferenceRows?: readonly HotSeatStandingRowView[];
    /** Opens the Trade Room with this team preselected as the partner (rival sheets only). */
    onTradeWithTeam?: (teamId: string) => void;
  } = $props();

  const scenarioId = $derived(run.header.scenarioId);
  const colors = $derived(teamColorsOf(team.teamId));
  const isUserTeam = $derived(team.teamId === run.userTeamId);
  const conferenceLabel = $derived(
    team.conference === 'east' ? 'Eastern Conference' : 'Western Conference',
  );

  const roster = $derived(rosterOfPlayers(run.players, team.teamId));
  const healthPlayers = $derived(run.season.health[team.teamId]?.players ?? {});
  const splits = $derived(teamSplitsOf(run.season.games, run.teams, team.teamId));
  const capPresentation = $derived(teamCapPresentationOf(run, team.teamId));
  const payroll = $derived(capPresentation.payrollDollars);
  const payrollTier = $derived(capPresentation.tier);
  const topAverage = $derived(rotationAverageOverall(roster, 8));
  const context = $derived(
    standing !== null
      ? cutoffContextOf(conferenceRows, team.teamId, NBA_CONFERENCE_PLAYOFF_TEAMS)
      : null,
  );
  const flavorByPlayerId = $derived(flavorMapOf(run));
  const teamFlavor = $derived(teamFlavorOf(run, team.teamId));
  const standingsTell = $derived(
    standing === null
      ? null
      : standingsTellOf(conferenceRows, team.teamId, NBA_CONFERENCE_PLAYOFF_TEAMS),
  );

  const gamesBehindValue = $derived(
    context === null || context.gamesBehindLeader === null
      ? '—'
      : context.gamesBehindLeader <= 0
        ? '1st'
        : formatGamesBehind(context.gamesBehindLeader),
  );
  const gamesBehindNote = $derived(
    context?.leader !== undefined && context?.leader !== null
      ? context.gamesBehindLeader !== null && context.gamesBehindLeader <= 0
        ? 'Conference leader'
        : `Behind ${context.leader.abbreviation}`
      : null,
  );
  const pointDiffValue = $derived(
    standing !== null
      ? `${standing.pointDifferential > 0 ? '+' : standing.pointDifferential < 0 ? '−' : ''}${Math.abs(standing.pointDifferential)}`
      : '—',
  );
  const pointDiffNote = $derived(
    standing !== null ? `${formatSignedDiffPerGame(standing)} per game` : null,
  );
  const streakValue = $derived(standing !== null ? formatStreak(standing.streak) : '—');
  const streakNote = $derived(
    splits.played > 0 ? `Last 10: ${splits.last10Wins}–${splits.last10Losses}` : null,
  );
  const topAverageValue = $derived(topAverage !== null ? String(Math.round(topAverage)) : '—');

  // Segmented presets map onto the shared table's column sorts; a header
  // click outside the presets leaves the segmented control unpressed.
  const sortPresetByMode: Readonly<Record<string, string>> = {
    minutes: 'min',
    rating: 'ovr',
    scoring: 'pts',
    salary: 'salary',
  };
  const sortModeByKey: Readonly<Record<string, string>> = {
    min: 'minutes',
    ovr: 'rating',
    pts: 'scoring',
    salary: 'salary',
  };
  const sortOptions: readonly { value: string; label: string }[] = [
    { value: 'minutes', label: 'Minutes' },
    { value: 'rating', label: 'Rating' },
    { value: 'scoring', label: 'Scoring' },
    { value: 'salary', label: 'Salary' },
  ];
  let rosterSort = $state<PlayerStatsSort>({ key: 'min', dir: 'desc' });
  const sortMode = $derived(sortModeByKey[rosterSort.key] ?? '');

  let profilePlayerId = $state<string | null>(null);
  const profilePlayer = $derived(
    profilePlayerId === null
      ? null
      : (roster.find((player) => player.playerId === profilePlayerId) ?? null),
  );
</script>

<div
  class="hs-team-sheet grid min-w-0 text-[var(--hs-ink)]"
  style={`--team-primary:${colors.primary};--team-secondary:${colors.secondary}`}
>
  <header class="hs-team-hero">
    <div class="hs-team-hero-id">
      <span class={['hs-team-logo shrink-0', isDarkLogoTeam(team.teamId) && 'hs-logo-plate']}>
        <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="lg" eager />
      </span>
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-1.5">
          <h3 class="hs-team-name m-0">{team.displayName}</h3>
          {#if isUserTeam}
            <Badge tone="primary">You</Badge>
          {/if}
          {#if standing !== null}
            <Badge tone={standing.qualified ? 'positive' : 'neutral'}>
              #{standing.seed} · {standing.qualified ? 'Playoffs' : 'Out'}
            </Badge>
          {/if}
        </div>
        <p class="hs-team-meta text-[var(--hs-muted)] hs-type-ui">
          {conferenceLabel} · {gmPersonalityLabel(team.gmPersonality)} front office
        </p>
        {#if teamFlavor.identityLine !== null || teamFlavor.constructionLine !== null}
          <p class="hs-team-flavor">
            {#if teamFlavor.identityLine !== null}{teamFlavor.identityLine}{/if}
            {#if teamFlavor.identityLine !== null && teamFlavor.constructionLine !== null}
              <span class="hs-team-context-sep" aria-hidden="true">·</span>
            {/if}
            {#if teamFlavor.constructionLine !== null}{teamFlavor.constructionLine}{/if}
          </p>
        {/if}
        {#if standing !== null}
          <div class="hs-team-record">
            <span
              class="hs-team-record-value text-[var(--hs-ink)] font-display font-extrabold tabular-nums"
              >{standing.wins}–{standing.losses}</span
            >
            <span
              class="hs-team-record-note min-w-0 text-[var(--hs-muted)] hs-type-ui tabular-nums"
            >
              {formatWinPct(standing.winPct)} win pct · {standing.gamesPlayed} played{#if standingsTell !== null}
                · {standingsTell}
              {/if}
            </span>
          </div>
        {/if}
      </div>
    </div>

    <div class="hs-team-pulse" aria-label="Team form">
      <div class="hs-team-pulse-cell">
        <span>Games behind</span>
        <strong>{gamesBehindValue}</strong>
        {#if gamesBehindNote !== null}
          <em>{gamesBehindNote}</em>
        {/if}
      </div>
      <div class="hs-team-pulse-cell">
        <span>Point diff</span>
        <strong
          data-negative={standing !== null && standing.pointDifferential < 0 ? 'true' : undefined}
          data-positive={standing !== null && standing.pointDifferential > 0 ? 'true' : undefined}
        >
          {pointDiffValue}
        </strong>
        {#if pointDiffNote !== null}
          <em>{pointDiffNote}</em>
        {/if}
      </div>
      <div class="hs-team-pulse-cell">
        <span>Streak</span>
        <strong
          data-negative={standing !== null && standing.streak < 0 ? 'true' : undefined}
          data-positive={standing !== null && standing.streak > 0 ? 'true' : undefined}
        >
          {streakValue}
        </strong>
        {#if streakNote !== null}
          <em>{streakNote}</em>
        {/if}
      </div>
      <div class="hs-team-pulse-cell">
        <span>Top-8 avg</span>
        <strong>{topAverageValue}</strong>
        <em>Overall rating</em>
      </div>
    </div>

    {#if onTradeWithTeam !== undefined && isUserTeam === false}
      <div class="hs-team-hero-actions">
        <Button size="sm" tone="primary" onclick={() => onTradeWithTeam(team.teamId)}>
          <ArrowLeftRight size={14} aria-hidden="true" /> Trade with {team.abbreviation}
        </Button>
      </div>
    {/if}
  </header>

  <section class="hs-team-roster" aria-label={`${team.displayName} roster`}>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="hs-team-roster-title m-0 font-display font-extrabold uppercase">
        <h4 class="hs-heading m-0">Roster</h4>
        <p class="m-0 mt-0.5 text-xs text-[var(--hs-muted)]">
          {roster.length} players · Payroll {formatMoneyForScenario(payroll, scenarioId)} · Cap
          {formatMoneyForScenario(capPresentation.lines.capLineDollars, scenarioId)}
        </p>
      </div>
      <div class="hs-team-roster-tools">
        <Badge tone={capTierTone(payrollTier)}>{capTierLabel(payrollTier)}</Badge>
        <SegmentedControl
          label="Sort roster"
          value={sortMode}
          onchange={(next) => {
            const key = sortPresetByMode[next];
            if (key !== undefined) rosterSort = { key, dir: 'desc' };
          }}
          options={sortOptions}
        />
      </div>
    </div>

    <HotSeatPlayerProduction
      {run}
      players={roster}
      {healthPlayers}
      {flavorByPlayerId}
      onOpenProfile={(playerId) => (profilePlayerId = playerId)}
      sort={rosterSort}
      onSortChange={(next) => (rosterSort = next)}
      ariaLabel={`${team.displayName} roster production`}
      note="Tap a player for their full profile. Tap a column to sort."
    />
  </section>
</div>

<HotSeatPlayerProfileDialog
  {run}
  player={profilePlayer}
  zLayer="top"
  onClose={() => (profilePlayerId = null)}
/>

<style>
  .hs-team-sheet {
    gap: 0.7rem;
    font-family: var(--hs-font-body);
  }
  .hs-team-hero {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(20.5rem, 25rem);
    grid-template-areas:
      'identity pulse'
      'identity actions';
    gap: 0.65rem 1rem;
    padding: 0.95rem 1.05rem;
    border: 1px solid color-mix(in oklab, var(--team-primary) 45%, var(--hs-line));
    border-radius: var(--hs-radius);
    background:
      linear-gradient(
        120deg,
        color-mix(in oklab, var(--team-primary) 30%, transparent),
        transparent 58%
      ),
      linear-gradient(135deg, rgb(23 28 38 / 0.95), rgb(10 13 18 / 0.95));
  }
  .hs-team-hero-id {
    display: flex;
    grid-area: identity;
    align-self: center;
    align-items: flex-start;
    gap: 0.8rem;
    min-width: 0;
  }
  .hs-team-logo {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 4.25rem;
    height: 4.25rem;
    margin-top: 0.1rem;
  }

  .hs-team-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
  }
  .hs-team-name {
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: clamp(1.5rem, 3vw, 1.9rem);
    font-weight: 800;
    line-height: 1.02;
    text-transform: uppercase;
    text-wrap: balance;
  }
  .hs-team-meta {
    margin: 0.25rem 0 0;
  }
  .hs-team-flavor {
    margin: 0.15rem 0 0;
    max-width: 42rem;
    color: color-mix(in oklab, var(--team-primary) 35%, var(--hs-muted));
    font-size: 0.76rem;
    font-weight: 650;
    line-height: 1.4;
  }
  .hs-team-context-sep {
    color: var(--hs-dim);
  }
  /* Record reads inline with the meta line — left-aligned under the name,
     never floating to the right edge of the identity block. */
  .hs-team-record {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.7rem;
    margin: 0.35rem 0 0;
    line-height: 1;
  }
  .hs-team-record-value {
    font-size: 1.55rem;
  }
  .hs-team-record-note {
    flex: 1 1 11rem;
    font-weight: 550;
    line-height: 1.45;
  }
  /* Trade CTA stacks under the pulse tiles in the hero's bottom-right —
     the primary action's corner — sharing the identity block's height
     instead of adding a mostly-empty row below it. */
  .hs-team-hero-actions {
    display: flex;
    grid-area: actions;
    align-self: end;
    justify-content: flex-end;
  }
  .hs-team-hero-actions :global(.ui-btn) {
    min-height: 2.5rem;
    padding-inline: 1rem;
    font-size: 0.85rem;
  }
  .hs-team-pulse {
    display: grid;
    grid-area: pulse;
    align-self: center;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.45rem 0.95rem;
  }
  /* Borderless readouts — hairline dividers between stats instead of
     dark wells, so the numbers sit in the hero rather than on boxes. */
  .hs-team-pulse-cell {
    display: grid;
    gap: 0.12rem;
    padding: 0.1rem 0;
  }
  .hs-team-pulse-cell + .hs-team-pulse-cell {
    padding-left: 0.95rem;
    border-left: 1px solid color-mix(in oklab, var(--team-primary) 30%, var(--hs-line));
  }
  .hs-team-pulse-cell span {
    color: var(--hs-dim);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .hs-team-pulse-cell strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.22rem;
    line-height: 1.05;
    font-variant-numeric: tabular-nums;
  }
  .hs-team-pulse-cell strong[data-negative='true'] {
    color: #fca5a5;
  }
  .hs-team-pulse-cell strong[data-positive='true'] {
    color: #86efac;
  }
  .hs-team-pulse-cell em {
    color: var(--hs-muted);
    font-size: 0.72rem;
    font-style: normal;
    line-height: 1.35;
  }
  .hs-team-roster {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
  }
  .hs-team-roster-title {
    font-size: 1.45rem;
  }
  .hs-team-roster-tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }
  .hs-team-roster-tools :global(.ui-segmented) {
    max-width: 100%;
    overflow-x: auto;
  }
  :global(.ui-dialog-sheet.hs-team-sheet-dialog) {
    width: min(64rem, calc(100vw - 2rem)) !important;
    max-width: min(64rem, calc(100vw - 2rem)) !important;
    max-height: 92dvh;
  }
  :global(.ui-dialog-sheet.hs-team-sheet-dialog .hs-team-sheet-wrap) {
    min-width: 0;
  }
  @media (max-width: 900px) {
    .hs-team-hero {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas:
        'identity'
        'pulse'
        'actions';
      row-gap: 0.8rem;
    }
    .hs-team-hero-actions {
      align-self: stretch;
    }
  }
  @media (max-width: 720px) {
    .hs-team-pulse {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.55rem 0.9rem;
    }
    .hs-team-pulse-cell + .hs-team-pulse-cell {
      padding-left: 0;
      border-left: 0;
    }
    .hs-team-pulse-cell:nth-child(even) {
      padding-left: 0.9rem;
      border-left: 1px solid color-mix(in oklab, var(--team-primary) 30%, var(--hs-line));
    }
    .hs-team-pulse-cell:nth-child(n + 3) {
      padding-top: 0.55rem;
      border-top: 1px solid color-mix(in oklab, var(--team-primary) 30%, var(--hs-line));
    }
    .hs-team-logo {
      width: 3.4rem;
      height: 3.4rem;
    }
    .hs-team-hero {
      padding: 0.85rem 0.9rem;
    }
    .hs-team-hero-id {
      gap: 0.7rem;
    }
    /* Trade CTA becomes a full-width thumb target on its own row. */
    .hs-team-hero-actions :global(.ui-btn) {
      width: 100%;
      min-height: 2.75rem;
    }
  }
</style>
