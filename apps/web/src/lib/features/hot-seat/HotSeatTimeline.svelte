<script lang="ts">
  import type { HotSeatState, HotSeatTeam } from '@hoop-rush/data-contracts';
  import {
    AlertTriangle,
    ArrowLeftRight,
    Check,
    ChevronRight,
    Sparkles,
    Ticket,
  } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import HotSeatPlayerProfileDialog from './HotSeatPlayerProfileDialog.svelte';
  import HotSeatSectionPanel from './HotSeatSectionPanel.svelte';
  import {
    buildHotSeatTimeline,
    type TimelineEvent,
    type TimelineEventKind,
  } from './hot-seat-timeline.ts';
  import { teamColorsOf, variantOfRun } from './hot-seat-presentation.js';
  import { identityForTeam } from './hot-seat-presentation-teams.js';

  let { run }: { run: HotSeatState } = $props();

  const variant = $derived(variantOfRun(run));
  const timelineDescription = $derived(
    variant === 'hot-seat'
      ? 'Trades, draft picks, free-agent moves, and injuries across your Hot Seat run.'
      : variant === 'historical'
        ? 'Trades, draft picks, free-agent moves, and injuries across your historical season.'
        : 'Trades, draft picks, free-agent moves, and injuries across this franchise save.',
  );
  const teamById = $derived(new Map<string, HotSeatTeam>(run.teams.map((t) => [t.teamId, t])));

  type TimelineFilter = 'all' | 'trades' | 'draft' | 'injuries' | 'signings';
  let filter = $state<TimelineFilter>('all');
  let profilePlayerId = $state<string | null>(null);

  const events = $derived(buildHotSeatTimeline(run));
  const counts = $derived.by(() => {
    const trade = events.filter(
      (event) => event.kind === 'trade' || event.kind === 'league-trade',
    ).length;
    const draft = events.filter((event) => event.kind === 'draft').length;
    const injury = events.filter((event) => event.kind === 'injury').length;
    const signing = events.filter(
      (event) => event.kind === 'signing' || event.kind === 'extension' || event.kind === 'option',
    ).length;
    return { all: events.length, trade, draft, injury, signing };
  });
  const visibleEvents = $derived(
    filter === 'all'
      ? events
      : events.filter((event) => {
          if (filter === 'trades') return event.kind === 'trade' || event.kind === 'league-trade';
          if (filter === 'draft') return event.kind === 'draft';
          if (filter === 'injuries') return event.kind === 'injury';
          return event.kind === 'signing' || event.kind === 'extension' || event.kind === 'option';
        }),
  );
  const profilePlayer = $derived(
    profilePlayerId === null
      ? null
      : (run.players.find((player) => player.playerId === profilePlayerId) ?? null),
  );

  const filters: readonly {
    readonly value: TimelineFilter;
    readonly label: string;
    readonly count: () => number;
  }[] = [
    { value: 'all', label: 'All events', count: () => counts.all },
    { value: 'trades', label: 'Trades', count: () => counts.trade },
    { value: 'draft', label: 'Draft', count: () => counts.draft },
    { value: 'injuries', label: 'Injuries', count: () => counts.injury },
    { value: 'signings', label: 'Signings', count: () => counts.signing },
  ];

  function canOpenEvent(event: TimelineEvent): boolean {
    return (
      event.playerId !== null && run.players.some((player) => player.playerId === event.playerId)
    );
  }

  function openEvent(event: TimelineEvent): void {
    if (canOpenEvent(event) && event.playerId !== null) profilePlayerId = event.playerId;
  }

  function isTradeKind(kind: TimelineEventKind): boolean {
    return kind === 'trade' || kind === 'league-trade';
  }
</script>

{#snippet kindIcon(event: TimelineEvent, iconSize: number)}
  {#if isTradeKind(event.kind)}
    <ArrowLeftRight size={iconSize} aria-hidden="true" />
  {:else if event.kind === 'draft'}
    <Ticket size={iconSize} aria-hidden="true" />
  {:else if event.kind === 'injury'}
    <AlertTriangle size={iconSize} aria-hidden="true" />
  {:else if event.kind === 'signing' || event.kind === 'extension'}
    <Sparkles size={iconSize} aria-hidden="true" />
  {:else}
    <Check size={iconSize} aria-hidden="true" />
  {/if}
{/snippet}

{#snippet eventBody(event: TimelineEvent)}
  <span class="hs-timeline-visual">
    {#if event.teamIds.length === 2}
      <span class="hs-timeline-logos" aria-hidden="true">
        {#each event.teamIds as teamId (teamId)}
          <span class="hs-timeline-logo" style={`--logo-color:${teamColorsOf(teamId).primary}`}>
            <TeamLogo
              team={identityForTeam(teamId, teamById.get(teamId))}
              seasonKey={run.seasonKey}
              size="sm"
            />
          </span>
        {/each}
        <ArrowLeftRight size={11} class="hs-timeline-swap" aria-hidden="true" />
      </span>
    {:else if event.teamIds.length === 1}
      <span
        class="hs-timeline-logo"
        style={`--logo-color:${teamColorsOf(event.teamIds[0] ?? '').primary}`}
        aria-hidden="true"
      >
        <TeamLogo
          team={identityForTeam(event.teamIds[0] ?? '', teamById.get(event.teamIds[0] ?? ''))}
          seasonKey={run.seasonKey}
          size="sm"
        />
      </span>
    {:else}
      <span class="hs-timeline-icon" data-kind={event.kind}>
        {@render kindIcon(event, 16)}
      </span>
    {/if}
    {#if event.teamIds.length > 0}
      <span class="hs-timeline-kind-badge" data-kind={event.kind} aria-hidden="true">
        {@render kindIcon(event, 9)}
      </span>
    {/if}
  </span>
  <span class="hs-timeline-card">
    <span class="hs-timeline-card-top">
      <Badge tone={event.tone}>{event.badgeLabel}</Badge>
      {#if event.teamAbbreviation !== null && event.teamIds.length === 0}
        <span class="hs-timeline-team">{event.teamAbbreviation}</span>
      {/if}
      {#if event.involvesUserTeam}
        <span class="hs-timeline-you">Your franchise</span>
      {/if}
      {#if event.context !== null}
        <span class="hs-timeline-context">{event.context}</span>
      {/if}
      {#if canOpenEvent(event)}
        <ChevronRight size={14} class="hs-timeline-chevron" aria-hidden="true" />
      {/if}
    </span>
    <strong class="hs-timeline-title">{event.title}</strong>
    <span class="hs-timeline-detail">{event.detail}</span>
  </span>
{/snippet}

<HotSeatSectionPanel
  class="hs-glass hs-timeline-panel grid content-start gap-3"
  aria-label="Transaction and injury timeline"
  eyebrow="Franchise ledger"
  title="Transaction & injury timeline"
  description={timelineDescription}
>
  {#snippet actions()}
    <Badge tone="neutral">{events.length} total events</Badge>
  {/snippet}

  <div class="ui-chip-strip" role="group" aria-label="Timeline filters">
    {#each filters as item (item.value)}
      <button
        type="button"
        class="ui-chip"
        aria-pressed={filter === item.value}
        onclick={() => (filter = item.value)}
      >
        {item.label}
        {#if item.count() > 0}
          ({item.count()})
        {/if}
      </button>
    {/each}
  </div>

  {#if visibleEvents.length === 0}
    <EmptyState
      surface="none"
      title={events.length === 0 ? 'No timeline events yet' : 'No events in this filter'}
      message={events.length === 0
        ? 'Make a trade, draft a prospect, or play games to start building the transaction and injury timeline.'
        : 'Try another filter to see the rest of the franchise timeline.'}
    />
  {:else}
    <ol class="hs-timeline-list">
      {#each visibleEvents as event (event.id)}
        <li>
          {#if canOpenEvent(event)}
            <button
              type="button"
              class="hs-timeline-row"
              data-user={event.involvesUserTeam ? 'true' : undefined}
              style={event.involvesUserTeam
                ? `--team-primary:${teamColorsOf(run.userTeamId).primary}`
                : undefined}
              aria-label={`View ${event.playerName ?? event.title} player profile`}
              aria-haspopup="dialog"
              onclick={() => openEvent(event)}
            >
              {@render eventBody(event)}
            </button>
          {:else}
            <div
              class="hs-timeline-row"
              data-user={event.involvesUserTeam ? 'true' : undefined}
              style={event.involvesUserTeam
                ? `--team-primary:${teamColorsOf(run.userTeamId).primary}`
                : undefined}
            >
              {@render eventBody(event)}
            </div>
          {/if}
        </li>
      {/each}
    </ol>
  {/if}
</HotSeatSectionPanel>

<HotSeatPlayerProfileDialog {run} player={profilePlayer} onClose={() => (profilePlayerId = null)} />

<style>
  .hs-timeline-list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-timeline-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: start;
    gap: 0.65rem;
    width: 100%;
    min-width: 0;
    padding: 0.45rem 0.1rem;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    touch-action: manipulation;
  }

  button.hs-timeline-row {
    cursor: pointer;
  }

  button.hs-timeline-row:hover .hs-timeline-card {
    background: color-mix(in oklab, var(--team-primary, var(--hs-rim)) 8%, transparent);
  }
  button.hs-timeline-row:hover :global(.hs-timeline-chevron) {
    color: var(--hs-ink);
    transform: translateX(2px);
  }

  /* Team logos lead the row; trades pair both clubs with a swap marker,
     and the kind icon rides as a small badge on the logo plate. */
  .hs-timeline-visual {
    position: relative;
    display: inline-flex;
    flex: none;
    margin-top: 0.15rem;
  }
  .hs-timeline-logos {
    position: relative;
    display: inline-flex;
    align-items: center;
  }
  .hs-timeline-logo {
    display: inline-grid;
    place-items: center;
    width: 2.4rem;
    height: 2.4rem;
  }

  .hs-timeline-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
  }
  .hs-timeline-logos .hs-timeline-logo + .hs-timeline-logo {
    margin-left: -0.4rem;
  }
  :global(.hs-timeline-swap) {
    position: absolute;
    bottom: -0.3rem;
    left: 50%;
    padding: 0.08rem;
    border-radius: 999px;
    background: #10141b;
    color: var(--hs-gold-bright);
    transform: translateX(-50%);
  }
  .hs-timeline-kind-badge {
    position: absolute;
    right: -0.3rem;
    bottom: -0.3rem;
    display: grid;
    place-items: center;
    width: 1.05rem;
    height: 1.05rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: #10141b;
    color: var(--hs-muted);
  }
  .hs-timeline-kind-badge[data-kind='trade'],
  .hs-timeline-kind-badge[data-kind='league-trade'] {
    border-color: color-mix(in oklab, var(--hs-gold) 55%, var(--hs-line));
    color: var(--hs-gold-bright);
  }
  .hs-timeline-kind-badge[data-kind='injury'] {
    border-color: color-mix(in oklab, var(--hs-bad) 50%, var(--hs-line));
    color: #fca5a5;
  }
  .hs-timeline-kind-badge[data-kind='signing'],
  .hs-timeline-kind-badge[data-kind='extension'] {
    border-color: color-mix(in oklab, var(--hs-good) 45%, var(--hs-line));
    color: var(--hs-good);
  }
  .hs-timeline-kind-badge[data-kind='draft'] {
    border-color: color-mix(in oklab, var(--hs-rim) 55%, var(--hs-line));
    color: var(--hs-rim-text);
  }
  :global(.hs-timeline-chevron) {
    flex: none;
    color: var(--hs-dim);
    transition:
      transform 120ms ease,
      color 120ms ease;
  }

  button.hs-timeline-row:focus-visible .hs-timeline-card {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-timeline-icon {
    display: grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    margin-top: 0.2rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: var(--hs-surface-well);
    color: var(--hs-muted);
  }

  .hs-timeline-icon[data-kind='trade'],
  .hs-timeline-icon[data-kind='league-trade'] {
    border-color: color-mix(in oklab, var(--hs-gold) 50%, var(--hs-line));
    color: var(--hs-gold-bright);
  }

  .hs-timeline-icon[data-kind='injury'] {
    border-color: color-mix(in oklab, var(--hs-bad) 46%, var(--hs-line));
    background: color-mix(in oklab, var(--hs-bad) 12%, var(--hs-surface-well));
    color: #fca5a5;
  }

  .hs-timeline-icon[data-kind='signing'],
  .hs-timeline-icon[data-kind='extension'] {
    border-color: color-mix(in oklab, var(--hs-good) 42%, var(--hs-line));
    color: var(--hs-good);
  }

  .hs-timeline-icon[data-kind='draft'] {
    border-color: color-mix(in oklab, var(--hs-rim) 52%, var(--hs-line));
    color: var(--hs-rim-text);
  }

  .hs-timeline-card {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
    padding: 0.3rem 0.35rem 0.55rem;
    border-bottom: 1px solid var(--hs-line-soft);
    transition: background-color 120ms ease;
  }
  .hs-timeline-list li:last-child .hs-timeline-card {
    border-bottom: 0;
  }

  .hs-timeline-row[data-user='true'] .hs-timeline-card {
    border-left: 3px solid var(--team-primary, var(--hs-rim));
  }

  .hs-timeline-card-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.45rem;
  }

  .hs-timeline-team {
    padding: 0.1rem 0.3rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.16rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    font-weight: 700;
  }

  .hs-timeline-you {
    color: var(--hs-rim-text);
    font-size: 0.65rem;
    font-weight: 700;
  }

  .hs-timeline-context {
    margin-left: auto;
    color: var(--hs-dim);
    font-size: 0.65rem;
    font-variant-numeric: tabular-nums;
  }

  .hs-timeline-title {
    font-size: 0.95rem;
    font-weight: 700;
    line-height: 1.25;
  }

  .hs-timeline-detail {
    color: var(--hs-muted);
    font-size: 0.8rem;
    line-height: 1.45;
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-timeline-card {
      transition: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-timeline-row {
      gap: 0.671rem;
      padding: 0.183rem 0.122rem;
    }
    .hs-timeline-icon {
      width: 2.48rem;
      height: 2.48rem;
    }
    .hs-timeline-logo {
      width: 2.75rem;
      height: 2.75rem;
    }
    .hs-timeline-card {
      gap: 0.305rem;
      padding: 0.671rem 0.854rem;
    }
    .hs-timeline-card-top {
      gap: 0.366rem 0.549rem;
    }
    .hs-timeline-team {
      padding: 0.122rem 0.366rem;
      font-size: 0.8184rem;
    }
    .hs-timeline-you {
      font-size: 0.8255rem;
    }
    .hs-timeline-context {
      font-size: 0.8255rem;
    }
    .hs-timeline-title {
      font-size: 1.037rem;
    }
    .hs-timeline-detail {
      font-size: 0.915rem;
    }
  }
</style>
