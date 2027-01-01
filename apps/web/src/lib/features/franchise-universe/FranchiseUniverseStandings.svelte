<script lang="ts">
  import { untrack } from 'svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import type { UniverseStandingRowView, UniverseState, FranchiseUniverseTeam } from '@hoop-rush/data-contracts';
  import { NBA_CONFERENCE_PLAYOFF_TEAMS } from '@hoop-rush/data-contracts';
  import { ChevronRight } from '@lucide/svelte';
  import ConferenceStandingsTable from '#lib/components/basketball/ConferenceStandingsTable.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import FranchiseUniversePowerBoard from './FranchiseUniversePowerBoard.svelte';
  import FranchiseUniverseSectionPanel from './FranchiseUniverseSectionPanel.svelte';
  import { cutoffContextOf, formatGamesBehind, formatStreak, formatWinPct, streakToneOf, type CutoffContext } from './universe-league.ts';
  import { teamColorsOf, teamIdentityOf, userTeamOf } from './universe-presentation.js';
  import { standingsTellOf } from './universe-flavor.js';
  import { isRecord, readViewPrefs, viewPrefKey, writeViewPrefs } from './universe-view-prefs.js';

  let {
    run,
    east,
    west,
    selectedTeamId: _selectedTeamId = null,
    onTeamSelect,
  }: {
    run: UniverseState;
    east: readonly UniverseStandingRowView[];
    west: readonly UniverseStandingRowView[];
    selectedTeamId?: string | null;
    onTeamSelect: (teamId: string) => void;
  } = $props();

  const teamById = $derived(new Map<string, FranchiseUniverseTeam>(run.teams.map((t) => [t.teamId, t])));
  const userTeam = $derived(userTeamOf(run));
  const userContext = $derived.by((): CutoffContext | null => {
    const rows = userTeam.conference === 'east' ? east : west;
    return cutoffContextOf(rows, run.userTeamId, NBA_CONFERENCE_PLAYOFF_TEAMS);
  });
  const userTell = $derived.by((): string | null => {
    const rows = userTeam.conference === 'east' ? east : west;
    const tell = standingsTellOf(rows, run.userTeamId, NBA_CONFERENCE_PLAYOFF_TEAMS);
    // The chase line duplicates the GB-of-the-cutoff copy below; only the
    // clinch/elimination/pace tells add new information to the strip.
    if (tell === null || tell.includes(' GB of the')) return null;
    return tell;
  });

  // Remember the mobile conference tab; desktop shows both regardless.
  const STANDINGS_PREFS_KEY = viewPrefKey('standings');
  const standingsPrefs = readViewPrefs<{ mobileConference: 'west' | 'east' | null }>(
    STANDINGS_PREFS_KEY,
    { mobileConference: null },
    (raw) => {
      if (!isRecord(raw)) return null;
      const storedConference = raw.mobileConference;
      return { mobileConference: storedConference === 'west' || storedConference === 'east' ? storedConference : null };
    },
  );

  let mobileConference = $state<'west' | 'east'>(standingsPrefs.mobileConference ?? untrack(() => userTeam.conference));

  $effect(() => {
    writeViewPrefs(STANDINGS_PREFS_KEY, { mobileConference });
  });

  function teamForRow(row: {
    readonly teamId: string;
    readonly displayName: string;
    readonly abbreviation?: string;
    readonly conference: 'east' | 'west';
  }): FranchiseUniverseTeam {
    return (
      teamById.get(row.teamId) ?? {
        teamId: row.teamId as FranchiseUniverseTeam['teamId'],
        displayName: row.displayName,
        abbreviation: row.abbreviation ?? row.teamId,
        conference: row.conference,
        gmPersonality: 'balanced',
      }
    );
  }

  // Before a single game is played every team is tied 0–0: seeds are the
  // raw ordering, not a picture. Say so plainly instead of celebrating a
  // zero-game conference lead or a playoff berth nobody has earned.
  const seasonStarted = $derived([...east, ...west].some((row) => row.wins + row.losses > 0));

  function pictureLine(context: CutoffContext): string {
    if (!seasonStarted) {
      return "Season hasn't started yet";
    }
    if (context.gamesBehindLeader !== null && context.gamesBehindLeader <= 0) {
      return 'Top of the conference';
    }
    const otherSide = context.cutoffTeamAbbreviation ?? 'the cut line';
    if (context.inPlayoffs) {
      return context.cutoffGap !== null
        ? `${formatGamesBehind(context.cutoffGap)} games ahead of ${otherSide} (9th)`
        : 'In the playoff picture';
    }
    return context.cutoffGap !== null
      ? `${formatGamesBehind(context.cutoffGap)} GB of ${otherSide} (${String(NBA_CONFERENCE_PLAYOFF_TEAMS)}th)`
      : 'Outside the playoff picture';
  }
</script>

{#snippet teamLogoCell(row: { readonly teamId: string; readonly displayName: string; readonly conference: 'east' | 'west' })}
  <TeamLogo team={teamIdentityOf(teamForRow(row))} seasonKey={run.seasonKey} size="xs" />
{/snippet}

{#snippet conferencePanel(label: string, rows: readonly UniverseStandingRowView[], panelClass: string)}
  <FranchiseUniverseSectionPanel padding="sm" class={['hs-glass hs-standings-panel', panelClass]} title={label}>
    {#snippet actions()}
      {#if seasonStarted}
        <span class="text-xs text-[var(--hs-muted)]">Top {NBA_CONFERENCE_PLAYOFF_TEAMS} qualify</span>
      {:else}
        <span class="text-xs text-[var(--hs-muted)]">Preseason</span>
      {/if}
    {/snippet}
    {#if rows.length === 0}
      <p class="m-0 py-3 text-sm text-[var(--hs-muted)]">No standings yet this season.</p>
    {:else}
      {@const leader = rows[0]}
      <ConferenceStandingsTable
        conferenceLabel=""
        caption={`${label} standings`}
        rows={rows.map(({ abbreviation: _abbreviation, ...rest }) => rest)}
        userTeamId={run.userTeamId}
        {onTeamSelect}
        viewportClass=""
        extraColumns={[
          { key: 'pct', label: 'Pct', hideBelow: 'md', value: (row) => formatWinPct(row.winPct) },
          {
            key: 'gb',
            label: 'GB',
            value: (row) =>
              seasonStarted && leader !== undefined && row.seed !== 1
                ? ((leader.wins - row.wins + (row.losses - leader.losses)) / 2).toFixed(1)
                : '—',
          },
          {
            key: 'streak',
            label: 'Strk',
            hideBelow: 'sm',
            value: (row) => (row.streak === 0 ? '—' : formatStreak(row.streak)),
            tone: (row) => (row.streak > 0 ? 'positive' : row.streak < 0 ? 'negative' : 'muted'),
          },
        ]}
        teamLogo={teamLogoCell}
      />
    {/if}
  </FranchiseUniverseSectionPanel>
{/snippet}

<div class="hs-enter-fast grid gap-4">
  {#if userContext !== null}
    {@const context = userContext}
    {@const team = teamForRow(context.row)}
    <Button
      variant="surface"
      class="hs-glass hs-glass-rim hs-picture-strip"
      style={`--team-primary:${teamColorsOf(team.teamId).primary}`}
      aria-label={`View your team, ${team.displayName}, roster and stats`}
      aria-haspopup="dialog"
      onclick={() => onTeamSelect(team.teamId)}
    >
      <span class="hs-logo-plate shrink-0">
        <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="sm" />
      </span>
      <span class="min-w-0 flex-1 text-left">
        <span class="hs-kicker block">{seasonStarted ? 'Your picture' : 'Preseason outlook'} · {run.seasonKey}</span>
        <strong class="hs-picture-name font-display font-extrabold uppercase truncate">
          {#if seasonStarted}#{context.row.seed}
          {/if}{team.displayName}
        </strong>
        <span class="block text-xs text-[var(--hs-muted)]">
          {pictureLine(context)}{#if seasonStarted && userTell !== null}
            · {userTell}
          {/if}
        </span>
      </span>
      <span class="text-right">
        <span class="hs-num block text-2xl font-extrabold">
          {#key `${context.row.wins}-${context.row.losses}`}
            <span class="hs-value-pop">{context.row.wins}–{context.row.losses}</span>
          {/key}
        </span>
        <span class="flex items-center justify-end gap-1.5">
          <Badge tone={streakToneOf(context.row.streak)}>{formatStreak(context.row.streak)}</Badge>
          {#if seasonStarted}
            <Badge tone={context.inPlayoffs ? 'positive' : 'neutral'}>
              {context.inPlayoffs ? 'In playoffs' : 'Out'}
            </Badge>
          {:else}
            <Badge tone="neutral">Preseason</Badge>
          {/if}
        </span>
      </span>
      <ChevronRight size={18} class="hs-row-chevron shrink-0" aria-hidden="true" />
    </Button>
  {/if}

  <div class="hs-conf-toggle lg:hidden">
    <SegmentedControl
      label="Conference"
      value={mobileConference}
      onchange={(next) => (mobileConference = next)}
      options={[
        { value: 'west', label: 'Western' },
        { value: 'east', label: 'Eastern' },
      ]}
      size="md"
    />
    {#if mobileConference !== userTeam.conference}
      <Button size="sm" tone="secondary" class="mt-2 w-full" onclick={() => (mobileConference = userTeam.conference)}>
        Jump to {userTeam.abbreviation}
      </Button>
    {/if}
  </div>

  {#key mobileConference}
    <div class="hs-enter-fast grid items-start gap-4 lg:grid-cols-2">
      {@render conferencePanel('Western Conference', west, mobileConference === 'west' ? '' : 'hidden lg:block')}
      {@render conferencePanel('Eastern Conference', east, mobileConference === 'east' ? '' : 'hidden lg:block')}
    </div>
  {/key}

  <FranchiseUniversePowerBoard {run} {onTeamSelect} />
</div>

<style>
  :global(.hs-picture-strip) {
    display: flex;
    width: 100%;
    min-width: 0;
    align-items: center;
    gap: 0.8rem;
    padding: 0.85rem 1rem;
    cursor: pointer;
    text-align: left;
    color: var(--hs-ink);
    touch-action: manipulation;
  }

  :global(.hs-picture-strip:focus-visible) {
    outline: 2px solid var(--hs-rim);
    outline-offset: 2px;
  }

  .hs-picture-name {
    display: block;
    font-size: clamp(1.25rem, 3vw, 1.6rem);
    line-height: 1.05;
    letter-spacing: 0.01em;
  }

  .hs-conf-toggle :global(.ui-segmented) {
    display: flex;
    width: 100%;
  }

  .hs-conf-toggle :global(.ui-segmented button) {
    flex: 1 1 0;
    min-height: 2.75rem;
  }

  :global(.hs-standings-panel) {
    min-width: 0;
  }

  :global(.hs-row-chevron) {
    color: var(--hs-dim);
    transition:
      transform 120ms ease,
      color 120ms ease;
  }

  :global(.hs-picture-strip:hover) :global(.hs-row-chevron) {
    color: var(--hs-ink);
    transform: translateX(2px);
  }

  @media (max-width: 480px) {
    :global(.hs-picture-strip) {
      gap: 0.6rem;
      padding: 0.7rem 0.8rem;
    }

    .hs-picture-name {
      font-size: 1.15rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.hs-row-chevron) {
      transition: none;
    }
  }
</style>
