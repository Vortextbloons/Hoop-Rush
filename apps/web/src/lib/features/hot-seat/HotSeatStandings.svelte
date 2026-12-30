<script lang="ts">
  import type {
    HotSeatStandingRowView,
    HotSeatState,
    HotSeatTeam,
  } from '@hoop-rush/data-contracts';
  import { NBA_CONFERENCE_PLAYOFF_TEAMS } from '@hoop-rush/data-contracts';
  import { ChevronRight } from '@lucide/svelte';
  import { flip } from 'svelte/animate';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import HotSeatPowerBoard from './HotSeatPowerBoard.svelte';
  import HotSeatSectionPanel from './HotSeatSectionPanel.svelte';
  import {
    cutoffContextOf,
    formatGamesBehind,
    formatStreak,
    formatWinPct,
    streakToneOf,
    type CutoffContext,
  } from './hot-seat-league.ts';
  import { flipDurationMs } from './hot-seat-motion.js';
  import { teamColorsOf, teamIdentityOf, userTeamOf } from './hot-seat-presentation.js';
  import { standingsTellOf } from './hot-seat-flavor.js';

  const flipDuration = flipDurationMs();

  let {
    run,
    east,
    west,
    selectedTeamId = null,
    onTeamSelect,
  }: {
    run: HotSeatState;
    east: readonly HotSeatStandingRowView[];
    west: readonly HotSeatStandingRowView[];
    selectedTeamId?: string | null;
    onTeamSelect: (teamId: string) => void;
  } = $props();

  const teamById = $derived(new Map<string, HotSeatTeam>(run.teams.map((t) => [t.teamId, t])));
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

  let mobileConference = $state<'west' | 'east'>(userTeamOf(run).conference);

  function teamForRow(row: HotSeatStandingRowView): HotSeatTeam {
    return (
      teamById.get(row.teamId) ?? {
        teamId: row.teamId,
        displayName: row.displayName,
        abbreviation: row.abbreviation,
        conference: row.conference,
        gmPersonality: 'balanced',
      }
    );
  }

  function pictureLine(context: CutoffContext): string {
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

{#snippet conferencePanel(
  label: string,
  rows: readonly HotSeatStandingRowView[],
  panelClass: string,
)}
  <HotSeatSectionPanel
    padding="sm"
    class={['hs-glass hs-standings-panel', panelClass]}
    title={label}
  >
    {#snippet actions()}
      <span class="text-xs text-[var(--hs-muted)]">
        Top {NBA_CONFERENCE_PLAYOFF_TEAMS} qualify
      </span>
    {/snippet}

    <div class="hs-standings-head" aria-hidden="true">
      <span class="text-center">#</span>
      <span>Team</span>
      <span class="text-right">W–L</span>
      <span class="text-right">Diff</span>
      <span></span>
    </div>

    <div class="grid">
      {#each rows as row (row.teamId)}
        {@const team = teamForRow(row)}
        {@const colors = teamColorsOf(row.teamId)}
        {@const leader = rows[0]}
        {@const gb =
          leader !== undefined && row.seed !== 1
            ? ((leader.wins - row.wins + (row.losses - leader.losses)) / 2).toFixed(1)
            : null}
        <div animate:flip={{ duration: flipDuration }} class="min-w-0">
          {#if row.seed === NBA_CONFERENCE_PLAYOFF_TEAMS + 1}
            <div class="hs-cutoff" role="presentation">
              <span class="hs-cutoff-line"></span>
              <span class="hs-cutoff-label">Playoff cutoff</span>
              <span class="hs-cutoff-line"></span>
            </div>
          {/if}
          <button
            type="button"
            class="hs-standing-row"
            data-user={row.teamId === run.userTeamId ? 'true' : undefined}
            data-qualified={row.qualified ? 'true' : undefined}
            data-selected={selectedTeamId === row.teamId ? 'true' : undefined}
            style={`--team-primary:${colors.primary}`}
            aria-label={`View ${row.displayName} roster and stats`}
            aria-haspopup="dialog"
            onclick={() => onTeamSelect(row.teamId)}
          >
            <span class="hs-seed-medallion" data-qualified={row.qualified ? 'true' : undefined}>
              {row.seed}
            </span>
            <span class="hs-logo-plate shrink-0 p-1">
              <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="xs" />
            </span>
            <span class="min-w-0 text-left">
              <span class="flex min-w-0 items-center gap-1.5">
                <strong class="hs-standing-name">{row.displayName}</strong>
                {#if row.teamId === run.userTeamId}
                  <Badge tone="primary" class="shrink-0">You</Badge>
                {/if}
              </span>
              <span class="hs-standing-meta">
                {formatWinPct(row.winPct)}{#if gb !== null}
                  · {gb} GB{/if}{#if row.streak !== 0}
                  · <span class={row.streak > 0 ? 'text-[var(--hs-good)]' : 'text-[var(--hs-bad)]'}>
                    {formatStreak(row.streak)}
                  </span>{/if}
              </span>
            </span>
            <span class="hs-standing-record">
              <strong>{row.wins}</strong><span class="text-[var(--hs-dim)]">–</span><span
                class="text-[var(--hs-muted)]"
              >
                {row.losses}
              </span>
            </span>
            <span
              class="hs-standing-diff"
              data-tone={row.pointDifferential > 0
                ? 'positive'
                : row.pointDifferential < 0
                  ? 'negative'
                  : 'muted'}
            >
              {row.pointDifferential > 0 ? '+' : row.pointDifferential < 0 ? '−' : ''}{Math.abs(
                row.pointDifferential,
              )}
            </span>
            <ChevronRight size={16} class="hs-row-chevron" aria-hidden="true" />
          </button>
        </div>
      {/each}
      {#if rows.length === 0}
        <p class="m-0 py-3 text-sm text-[var(--hs-muted)]">No standings yet this season.</p>
      {/if}
    </div>

    <p class="hs-standings-foot">
      Diff is total point differential — tap a team for its roster and per-game margin.
    </p>
  </HotSeatSectionPanel>
{/snippet}

<div class="hs-enter-fast grid gap-4">
  {#if userContext !== null}
    {@const context = userContext}
    {@const team = teamForRow(context.row)}
    <button
      type="button"
      class="hs-glass hs-glass-rim hs-picture-strip"
      style={`--team-primary:${teamColorsOf(team.teamId).primary}`}
      aria-label={`View your team, ${team.displayName}, roster and stats`}
      aria-haspopup="dialog"
      onclick={() => onTeamSelect(team.teamId)}
    >
      <span class="hs-logo-plate shrink-0 p-1.5">
        <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="sm" />
      </span>
      <span class="min-w-0 flex-1 text-left">
        <span class="hs-kicker block">Your picture · {run.seasonKey}</span>
        <strong class="hs-picture-name">
          #{context.row.seed}
          {team.displayName}
        </strong>
        <span class="block text-xs text-[var(--hs-muted)]">
          {pictureLine(context)}{#if userTell !== null}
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
          <Badge tone={context.inPlayoffs ? 'positive' : 'neutral'}>
            {context.inPlayoffs ? 'In playoffs' : 'Out'}
          </Badge>
        </span>
      </span>
      <ChevronRight size={18} class="hs-row-chevron shrink-0" aria-hidden="true" />
    </button>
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
  </div>

  {#key mobileConference}
    <div class="hs-enter-fast grid items-start gap-4 lg:grid-cols-2">
      {@render conferencePanel(
        'Western Conference',
        west,
        mobileConference === 'west' ? '' : 'hidden lg:block',
      )}
      {@render conferencePanel(
        'Eastern Conference',
        east,
        mobileConference === 'east' ? '' : 'hidden lg:block',
      )}
    </div>
  {/key}

  <p class="m-0 text-center text-xs text-[var(--hs-muted)] sm:text-left">
    Tap any team to see its roster, player ratings, contracts, and season stats.
  </p>

  <HotSeatPowerBoard {run} {onTeamSelect} />
</div>

<style>
  .hs-picture-strip {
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

  .hs-picture-strip:focus-visible {
    outline: 2px solid var(--hs-rim);
    outline-offset: 2px;
  }

  .hs-picture-name {
    display: block;
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: clamp(1.25rem, 3vw, 1.6rem);
    font-weight: 800;
    line-height: 1.05;
    letter-spacing: 0.01em;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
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

  .hs-standings-head,
  .hs-standing-row {
    display: grid;
    grid-template-columns: 1.8rem auto minmax(0, 1fr) auto 3rem 1rem;
    align-items: center;
    column-gap: 0.55rem;
  }

  .hs-standings-head {
    padding: 0.55rem 0.4rem 0.3rem;
    border-bottom: 1px solid var(--hs-line);
    color: var(--hs-dim);
    font-family: var(--hs-font-body);
    font-size: var(--hs-text-micro);
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hs-standing-row {
    min-height: 3.4rem;
    width: 100%;
    padding: 0.45rem 0.4rem;
    border: 0;
    border-bottom: 1px solid var(--hs-line-soft);
    border-left: 3px solid transparent;
    background: transparent;
    color: var(--hs-ink);
    cursor: pointer;
    touch-action: manipulation;
    transition:
      background-color 160ms ease,
      border-color 160ms ease;
  }

  .hs-standing-row:last-child {
    border-bottom: 0;
  }

  .hs-standing-row:hover {
    background: color-mix(in oklab, var(--team-primary) 10%, transparent);
  }

  .hs-standing-row:focus-visible {
    outline: 2px solid var(--hs-rim);
    outline-offset: -2px;
  }

  .hs-standing-row[data-user='true'] {
    border-left-color: var(--team-primary);
    background: color-mix(in oklab, var(--team-primary) 12%, transparent);
  }

  .hs-standing-row[data-selected='true'] {
    background: color-mix(in oklab, var(--team-primary) 20%, transparent);
  }

  .hs-seed-medallion {
    display: grid;
    place-items: center;
    width: 1.8rem;
    height: 1.8rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    color: var(--hs-dim);
    font-family: var(--hs-font-display);
    font-size: 0.95rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    background: var(--hs-surface-well);
    transition:
      background-color 200ms ease,
      border-color 200ms ease,
      color 200ms ease;
  }

  .hs-seed-medallion[data-qualified='true'] {
    border-color: color-mix(in oklab, var(--team-primary) 65%, transparent);
    background: color-mix(in oklab, var(--team-primary) 28%, var(--hs-surface-1));
    color: var(--hs-ink);
  }

  .hs-standing-name {
    overflow: hidden;
    font-size: 0.9375rem;
    font-weight: 650;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-standing-row[data-user='true'] .hs-standing-name {
    color: var(--hs-rim-text);
    font-weight: 800;
  }

  .hs-standing-meta {
    display: block;
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-standing-record {
    font-family: var(--hs-font-display);
    font-size: 1.15rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .hs-standing-diff {
    font-family: var(--hs-font-body);
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
    text-align: right;
    white-space: nowrap;
  }

  .hs-standing-diff[data-tone='positive'] {
    color: var(--hs-good);
  }

  .hs-standing-diff[data-tone='negative'] {
    color: var(--hs-bad);
  }

  .hs-standing-diff[data-tone='muted'] {
    color: var(--hs-muted);
  }

  :global(.hs-row-chevron) {
    color: var(--hs-dim);
    transition:
      transform 120ms ease,
      color 120ms ease;
  }

  .hs-standing-row:hover :global(.hs-row-chevron),
  .hs-picture-strip:hover :global(.hs-row-chevron) {
    color: var(--hs-ink);
    transform: translateX(2px);
  }

  .hs-cutoff {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.5rem 0.4rem 0.35rem;
  }

  .hs-cutoff-line {
    height: 1px;
    flex: 1;
    background: repeating-linear-gradient(90deg, var(--hs-line-strong) 0 6px, transparent 6px 11px);
  }

  .hs-cutoff-label {
    color: var(--hs-muted);
    font-size: var(--hs-text-micro);
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-standings-foot {
    margin: 0.7rem 0 0;
    border-top: 1px solid var(--hs-line-soft);
    padding-top: 0.6rem;
    color: var(--hs-dim);
    font-size: 0.75rem;
    line-height: 1.4;
  }

  @media (max-width: 480px) {
    .hs-picture-strip {
      gap: 0.6rem;
      padding: 0.7rem 0.8rem;
    }

    .hs-picture-name {
      font-size: 1.15rem;
    }
  }

  @media (max-width: 400px) {
    .hs-standings-head,
    .hs-standing-row {
      grid-template-columns: 1.6rem auto minmax(0, 1fr) auto 2.6rem 0.9rem;
      column-gap: 0.4rem;
    }

    .hs-seed-medallion {
      width: 1.6rem;
      height: 1.6rem;
      font-size: 0.85rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-standing-row,
    :global(.hs-row-chevron) {
      transition: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-picture-strip {
      gap: 0.976rem;
      padding: 1.037rem 1.22rem;
    }
    .hs-standings-head,
    .hs-standing-row {
      column-gap: 0.671rem;
    }
    .hs-standings-head {
      padding: 0.671rem 0.488rem 0.366rem;
    }
    .hs-standing-row {
      padding: 0.549rem 0.488rem;
    }
    .hs-seed-medallion {
      width: 2.232rem;
      height: 2.232rem;
      font-size: 1.121rem;
    }
    .hs-standing-name {
      font-size: 1.1062rem;
    }
    .hs-standing-meta {
      font-size: 0.915rem;
    }
    .hs-standing-record {
      font-size: 1.288rem;
    }
    .hs-standing-diff {
      font-size: 0.9912rem;
    }
    .hs-cutoff {
      gap: 0.732rem;
      padding: 0.61rem 0.488rem 0.427rem;
    }
    .hs-standings-foot {
      padding-top: 0.732rem;
      font-size: 0.915rem;
    }
  }
</style>
