<script lang="ts">
  import type { HotSeatTeam } from '@hoop-rush/data-contracts';
  import { Check, ChevronDown, ChevronUp, Search, X } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import {
    capTierLabel,
    capTierTone,
    gmPersonalityLabel,
    gmPersonalityTone,
    teamColorsOf,
    teamIdentityOf,
  } from './hot-seat-presentation.js';
  import { teamRecordLabelOf, type TeamRecord } from './hot-seat-trade.js';

  let {
    teams,
    selectedTeamId,
    seasonKey,
    onSelect,
    title = 'Trade partner',
    note = '',
    teamRecords = undefined,
    capTierByTeamId = undefined,
    hotTeamIds = undefined,
  }: {
    teams: readonly HotSeatTeam[];
    selectedTeamId: string;
    seasonKey: string;
    onSelect: (teamId: string) => void;
    title?: string;
    note?: string;
    teamRecords?: ReadonlyMap<string, TeamRecord> | undefined;
    capTierByTeamId?: ReadonlyMap<string, string> | undefined;
    hotTeamIds?: ReadonlySet<string> | undefined;
  } = $props();

  let expanded = $state(false);
  let search = $state('');
  let conference = $state<'all' | 'east' | 'west'>('all');

  const selectedTeam = $derived(teams.find((team) => team.teamId === selectedTeamId) ?? null);
  const selectedColors = $derived(
    selectedTeam === null ? null : teamColorsOf(selectedTeam.teamId),
  );
  const selectedCapTier = $derived(
    selectedTeam === null ? null : (capTierByTeamId?.get(selectedTeam.teamId) ?? null),
  );

  const filteredTeams = $derived.by(() => {
    const q = search.trim().toLowerCase();
    return teams.filter((team) => {
      if (conference !== 'all' && team.conference !== conference) return false;
      if (q === '') return true;
      return (
        team.displayName.toLowerCase().includes(q) ||
        team.abbreviation.toLowerCase().includes(q) ||
        gmPersonalityLabel(team.gmPersonality).toLowerCase().includes(q)
      );
    });
  });

  function pickTeam(teamId: string): void {
    onSelect(teamId);
    expanded = false;
    search = '';
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && expanded) {
      expanded = false;
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section
  class="partner-picker"
  aria-label={title}
  onkeydown={handleKeydown}
>
  <div class="partner-picker-top">
    {#if selectedTeam !== null && selectedColors !== null}
      <button
        type="button"
        class="partner-current"
        aria-expanded={expanded}
        style={`--team-primary:${selectedColors.primary};--team-secondary:${selectedColors.secondary};`}
        onclick={() => (expanded = !expanded)}
      >
        <span class="partner-current-logo" aria-hidden="true">
          <TeamLogo team={teamIdentityOf(selectedTeam)} {seasonKey} size="sm" />
        </span>
        <span class="partner-current-copy">
          <span class="hs-kicker">{title}</span>
          <strong>
            {selectedTeam.displayName}
            <span class="partner-current-abbr">{selectedTeam.abbreviation}</span>
          </strong>
          <span class="partner-current-meta">
            {#if teamRecords !== undefined}
              <span>{teamRecordLabelOf(teamRecords.get(selectedTeam.teamId))}</span>
              <span aria-hidden="true">·</span>
            {/if}
            <span class="partner-current-gm">
              {gmPersonalityLabel(selectedTeam.gmPersonality)} GM
            </span>
            {#if selectedCapTier !== null}
              <Badge tone={capTierTone(selectedCapTier)}>{capTierLabel(selectedCapTier)}</Badge>
            {/if}
            {#if hotTeamIds?.has(selectedTeam.teamId)}
              <Badge tone="accent">Active buzz</Badge>
            {/if}
          </span>
        </span>
        <span class="partner-current-toggle">
          <span>{expanded ? 'Close' : 'Switch'}</span>
          {#if expanded}
            <ChevronUp size={15} aria-hidden="true" />
          {:else}
            <ChevronDown size={15} aria-hidden="true" />
          {/if}
        </span>
      </button>
    {:else if teams.length === 0}
      <p class="partner-picker-empty">
        No rival front offices are available in this franchise.
      </p>
    {:else}
      <Button size="sm" tone="secondary" onclick={() => (expanded = !expanded)}>
        Choose {title.toLowerCase()}
      </Button>
    {/if}

    {#if note}
      <p class="partner-picker-note">{note}</p>
    {/if}
  </div>

  {#if expanded && teams.length > 0}
    <div class="partner-drawer" role="region" aria-label={`Select ${title.toLowerCase()}`}>
      <div class="partner-drawer-bar">
        <label class="partner-search">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            bind:value={search}
            placeholder="Search team, city, or GM style…"
            aria-label="Search trade partners"
          />
          {#if search !== ''}
            <button
              type="button"
              class="partner-search-clear"
              aria-label="Clear team search"
              onclick={() => (search = '')}
            >
              <X size={13} aria-hidden="true" />
            </button>
          {/if}
        </label>

        <div class="partner-conf-pills" role="group" aria-label="Filter by conference">
          {#each ['all', 'east', 'west'] as const as conf (conf)}
            <button
              type="button"
              class="partner-conf-pill"
              aria-pressed={conference === conf}
              onclick={() => (conference = conf)}
            >
              {conf === 'all' ? 'All (29)' : conf === 'east' ? 'East' : 'West'}
            </button>
          {/each}
        </div>
      </div>

      {#if filteredTeams.length === 0}
        <p class="partner-picker-empty">No teams match “{search}”.</p>
      {:else}
        <div class="partner-grid" role="group" aria-label="Available teams">
          {#each filteredTeams as team (team.teamId)}
            {@const active = team.teamId === selectedTeamId}
            {@const colors = teamColorsOf(team.teamId)}
            {@const capTier = capTierByTeamId?.get(team.teamId) ?? null}
            {@const isHot = hotTeamIds?.has(team.teamId) ?? false}
            <button
              type="button"
              class="partner-tile"
              aria-pressed={active}
              style={`--team-primary:${colors.primary};--team-secondary:${colors.secondary};`}
              onclick={() => pickTeam(team.teamId)}
            >
              <span class="partner-tile-logo" aria-hidden="true">
                <TeamLogo team={teamIdentityOf(team)} {seasonKey} size="sm" />
              </span>
              <span class="partner-tile-copy">
                <span class="partner-tile-name-row">
                  <strong>{team.displayName}</strong>
                  {#if isHot}
                    <span class="partner-hot-dot" title="Active offer or rumor"></span>
                  {/if}
                </span>
                <span class="partner-tile-sub">
                  <span>{team.abbreviation}</span>
                  {#if teamRecords !== undefined}
                    <span aria-hidden="true">·</span>
                    <span>{teamRecordLabelOf(teamRecords.get(team.teamId))}</span>
                  {/if}
                  {#if capTier !== null}
                    <span aria-hidden="true">·</span>
                    <span>{capTierLabel(capTier)}</span>
                  {/if}
                </span>
                <span class="partner-tile-gm">
                  <Badge tone={gmPersonalityTone(team.gmPersonality)}>
                    {gmPersonalityLabel(team.gmPersonality)}
                  </Badge>
                </span>
              </span>
              {#if active}
                <span class="partner-tile-check" aria-hidden="true">
                  <Check size={11} strokeWidth={3.2} />
                </span>
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
</section>

<style>
  .partner-picker {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
  }

  .partner-picker-top {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }

  .partner-current {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    width: 100%;
    min-width: 0;
    padding: 0.65rem 0.85rem;
    border: 1px solid color-mix(in oklab, var(--team-primary, var(--hs-rim)) 48%, var(--hs-line));
    border-radius: 0.45rem;
    background:
      radial-gradient(
        70% 140% at 0% 0%,
        color-mix(in oklab, var(--team-primary, var(--hs-rim)) 24%, transparent),
        transparent 68%
      ),
      linear-gradient(180deg, rgb(18 22 30 / 0.94), rgb(10 13 18 / 0.88));
    color: var(--hs-ink, #f3f1eb);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color 140ms ease,
      box-shadow 140ms ease;
  }

  .partner-current:hover {
    border-color: color-mix(in oklab, var(--trade-gold, #ffda46) 65%, var(--team-primary));
  }

  .partner-current:focus-visible {
    outline: 2px solid var(--trade-gold, #ffda46);
    outline-offset: 2px;
  }

  .partner-current-logo {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.65rem;
    height: 2.65rem;
    padding: 0.25rem;
    border: 1px solid rgb(243 241 235 / 0.16);
    border-radius: 999px;
    background: radial-gradient(circle at 35% 28%, #263044, #10141c 86%);
  }

  .partner-current-copy {
    display: grid;
    flex: 1 1 auto;
    gap: 0.15rem;
    min-width: 0;
  }

  .partner-current-copy strong {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.45rem;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .partner-current-abbr {
    color: var(--hs-muted, #a8b0be);
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.72rem;
    font-weight: 700;
  }

  .partner-current-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.74rem;
    font-variant-numeric: tabular-nums;
  }

  .partner-current-gm {
    color: var(--hs-ink, #f3f1eb);
    font-weight: 600;
  }

  .partner-current-toggle {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.3rem;
    padding: 0.38rem 0.68rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.14));
    border-radius: 0.35rem;
    background: rgb(243 241 235 / 0.06);
    color: var(--hs-ink, #f3f1eb);
    font-size: 0.76rem;
    font-weight: 700;
  }

  .partner-picker-note {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.72rem;
    line-height: 1.35;
  }

  .partner-drawer {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.75rem;
    border: 1px solid color-mix(in oklab, var(--trade-gold, #ffda46) 32%, var(--hs-line));
    border-radius: 0.5rem;
    background: rgb(10 13 18 / 0.94);
    box-shadow: 0 22px 48px -24px rgb(0 0 0 / 0.92);
  }

  .partner-drawer-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }

  .partner-search {
    display: flex;
    flex: 1 1 14rem;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
    padding: 0.45rem 0.65rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.14));
    border-radius: 0.35rem;
    background: rgb(6 8 12 / 0.85);
    color: var(--hs-muted, #a8b0be);
  }

  .partner-search:focus-within {
    border-color: var(--trade-gold, #ffda46);
  }

  .partner-search input {
    flex: 1 1 auto;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--hs-ink, #f3f1eb);
    font: inherit;
    font-size: 0.82rem;
    outline: none;
  }

  .partner-search-clear {
    display: grid;
    place-items: center;
    padding: 0.15rem;
    border: 0;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.08);
    color: var(--hs-muted, #a8b0be);
    cursor: pointer;
  }

  .partner-conf-pills {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }

  .partner-conf-pill {
    min-height: 2rem;
    padding: 0.28rem 0.68rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.14));
    border-radius: 999px;
    background: rgb(243 241 235 / 0.04);
    color: var(--hs-muted, #a8b0be);
    font: inherit;
    font-size: 0.72rem;
    font-weight: 700;
    cursor: pointer;
  }

  .partner-conf-pill[aria-pressed='true'] {
    border-color: var(--trade-gold, #ffda46);
    background: var(--trade-gold, #ffda46);
    color: var(--trade-gold-ink, #090b0f);
  }

  .partner-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(14.5rem, 1fr));
    gap: 0.45rem;
    max-height: 22rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-right: 0.2rem;
  }

  .partner-tile {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
    padding: 0.52rem 0.62rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.1));
    border-radius: 0.4rem;
    background:
      radial-gradient(
        110% 130% at 0% 0%,
        color-mix(in oklab, var(--team-primary) 16%, transparent) 0%,
        transparent 66%
      ),
      linear-gradient(180deg, rgb(19 24 32 / 0.9) 0%, rgb(10 13 18 / 0.85) 100%);
    color: var(--hs-ink, #f3f1eb);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color 140ms ease,
      background-color 140ms ease;
  }

  .partner-tile:hover {
    border-color: color-mix(in oklab, var(--team-primary) 55%, rgb(243 241 235 / 0.3));
  }

  .partner-tile:focus-visible {
    outline: 2px solid var(--trade-gold, #ffda46);
    outline-offset: 2px;
  }

  .partner-tile[aria-pressed='true'] {
    border-color: var(--trade-gold, #ffda46);
    background:
      radial-gradient(
        120% 150% at 0% 0%,
        color-mix(in oklab, var(--team-primary) 34%, transparent) 0%,
        transparent 70%
      ),
      linear-gradient(180deg, rgb(255 218 70 / 0.15) 0%, rgb(15 16 14 / 0.92) 100%);
  }

  .partner-tile-logo {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.2rem;
    height: 2.2rem;
    padding: 0.2rem;
    border: 1px solid rgb(243 241 235 / 0.14);
    border-radius: 999px;
    background: radial-gradient(circle at 36% 28%, #263044, #10141c 86%);
  }

  .partner-tile-copy {
    display: grid;
    flex: 1 1 auto;
    gap: 0.12rem;
    min-width: 0;
  }

  .partner-tile-name-row {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .partner-tile-name-row strong {
    overflow: hidden;
    font-size: 0.82rem;
    font-weight: 700;
    line-height: 1.18;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .partner-hot-dot {
    flex: none;
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 999px;
    background: var(--trade-gold, #ffda46);
    box-shadow: 0 0 8px rgb(255 218 70 / 0.7);
  }

  .partner-tile-sub {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
  }

  .partner-tile-gm {
    display: flex;
    margin-top: 0.08rem;
  }

  .partner-tile-check {
    position: absolute;
    top: 0.32rem;
    right: 0.32rem;
    display: grid;
    place-items: center;
    width: 1.05rem;
    height: 1.05rem;
    border-radius: 999px;
    background: var(--trade-gold, #ffda46);
    color: var(--trade-gold-ink, #090b0f);
  }

  .partner-picker-empty {
    margin: 0;
    padding: 0.75rem;
    border: 1px dashed var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.35rem;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.8rem;
    line-height: 1.4;
  }
</style>
