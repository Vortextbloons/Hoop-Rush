<script lang="ts">
  import { Dialog } from 'bits-ui';
  import type { FranchiseUniverseTeam } from '@hoop-rush/data-contracts';
  import { Check, ChevronDown, Search, X } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import {
    capTierLabel,
    capTierTone,
    formatMoneyForScenario,
    gmPersonalityLabel,
    gmPersonalityTone,
    teamColorsOf,
    teamIdentityOf,
  } from './universe-presentation.js';
  import { teamRecordLabelOf, type TeamRecord } from './universe-trade.js';
  import type { RivalIntel } from './universe-rival-intel.ts';

  let {
    teams,
    selectedTeamId,
    seasonKey,
    onSelect,
    title = 'Trade partner',
    note = '',
    teamRecords = undefined,
    capTierByTeamId = undefined,
    payrollByTeamId = undefined,
    scenarioId = undefined,
    hotTeamIds = undefined,
    intelByTeamId = undefined,
    trigger = 'button',
    open: openProp = undefined,
    onOpenChange = undefined,
  }: {
    teams: readonly FranchiseUniverseTeam[];
    selectedTeamId: string;
    seasonKey: string;
    onSelect: (teamId: string) => void;
    title?: string;
    note?: string;
    teamRecords?: ReadonlyMap<string, TeamRecord> | undefined;
    capTierByTeamId?: ReadonlyMap<string, string> | undefined;
    /** Current payroll per team, shown on each tile when provided. */
    payrollByTeamId?: ReadonlyMap<string, number> | undefined;
    scenarioId?: string | undefined;
    hotTeamIds?: ReadonlySet<string> | undefined;
    /** Rival front-office briefing per team, shown on tiles and the selected partner. */
    intelByTeamId?: ReadonlyMap<string, RivalIntel> | undefined;
    /** 'none' renders no inline trigger — the caller opens the dialog itself. */
    trigger?: 'button' | 'none';
    /** Controlled open state; falls back to internal state when omitted. */
    open?: boolean | undefined;
    onOpenChange?: ((open: boolean) => void) | undefined;
  } = $props();

  let internalOpen = $state(false);
  const pickerOpen = $derived(openProp ?? internalOpen);
  let search = $state('');
  let conference = $state<'all' | 'east' | 'west'>('all');

  const selectedTeam = $derived(teams.find((team) => team.teamId === selectedTeamId) ?? null);
  const selectedColors = $derived(selectedTeam === null ? null : teamColorsOf(selectedTeam.teamId));
  const selectedCapTier = $derived(selectedTeam === null ? null : (capTierByTeamId?.get(selectedTeam.teamId) ?? null));
  const description = $derived(
    note !== ''
      ? note
      : `Every front office, with its current payroll and cap position. Pick a new ${title.toLowerCase()} to rebuild the deal against them.`,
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

  function handleOpenChange(open: boolean): void {
    if (onOpenChange !== undefined) {
      onOpenChange(open);
    } else {
      internalOpen = open;
    }
    if (!open) {
      search = '';
      conference = 'all';
    }
  }

  function pickTeam(teamId: string): void {
    onSelect(teamId);
    handleOpenChange(false);
  }
</script>

{#if trigger === 'button'}
  <section class="partner-picker" aria-label={title}>
    <div class="partner-picker-top">
      {#if selectedTeam !== null && selectedColors !== null}
        <Button
          variant="surface"
          class="partner-current"
          aria-haspopup="dialog"
          style={`--team-primary:${selectedColors.primary};--team-secondary:${selectedColors.secondary};`}
          onclick={() => handleOpenChange(true)}
        >
          <span class="partner-current-logo" aria-hidden="true">
            <TeamLogo team={teamIdentityOf(selectedTeam)} {seasonKey} size="sm" />
          </span>
          <span class="partner-current-copy">
            <span class="hs-kicker">{title}</span>
            <strong>
              {selectedTeam.displayName}
              <span class="partner-current-abbr hs-type-label font-bold">{selectedTeam.abbreviation}</span>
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
          <span class="partner-current-toggle inline-flex flex-none items-center hs-type-ui font-bold">
            <span>Switch</span>
            <ChevronDown size={15} aria-hidden="true" />
          </span>
        </Button>
      {:else if teams.length === 0}
        <p class="partner-picker-empty">No rival front offices are available in this franchise.</p>
      {:else}
        <Button size="sm" tone="secondary" onclick={() => handleOpenChange(true)}>
          Choose {title.toLowerCase()}
        </Button>
      {/if}

      {#if note && teams.length > 0}
        <p class="partner-picker-note">{note}</p>
      {/if}
    </div>

    {#if selectedTeam !== null}
      {@const intel = intelByTeamId?.get(selectedTeam.teamId)}
      {#if intel !== undefined}
        <div class="partner-intel" aria-label={`Front-office briefing for ${selectedTeam.displayName}`}>
          <p class="partner-intel-head">
            {selectedTeam.abbreviation} — {intel.headline}
          </p>
          {#each intel.lines as line (line)}
            <p class="partner-intel-line">{line}</p>
          {/each}
        </div>
      {/if}
    {/if}
  </section>
{/if}

<DialogShell
  open={pickerOpen}
  onOpenChange={handleOpenChange}
  size="xl"
  layout="sheet"
  grabHandle
  maxWidth="min(58rem, calc(100vw - 1rem))"
  width="min(58rem, calc(100vw - 1rem))"
  closeLabel={`Close ${title.toLowerCase()} picker`}
  contentClass="hs-theme hs-dialog partner-picker-dialog"
  overlayClass="hs-dialog-overlay"
>
  {#snippet header()}
    <div class="partner-dialog-head">
      <p class="hs-kicker">{title}</p>
      <Dialog.Title class="partner-dialog-title">Switch {title.toLowerCase()}</Dialog.Title>
      <Dialog.Description class="partner-dialog-description">
        {description}
      </Dialog.Description>
    </div>
  {/snippet}

  <div class="partner-drawer-bar">
    <label class="partner-search">
      <Search size={14} aria-hidden="true" />
      <input type="search" bind:value={search} placeholder="Search team, city, or GM style…" aria-label="Search trade partners" />
      {#if search !== ''}
        <Button variant="surface" class="partner-search-clear" aria-label="Clear team search" onclick={() => (search = '')}>
          <X size={13} aria-hidden="true" />
        </Button>
      {/if}
    </label>

    <SegmentedControl
      label="Filter by conference"
      value={conference}
      onchange={(next) => (conference = next)}
      options={[
        { value: 'all', label: 'All (' + String(teams.length) + ')' },
        { value: 'east', label: 'East' },
        { value: 'west', label: 'West' },
      ]}
    />
  </div>

  {#if filteredTeams.length === 0}
    <p class="partner-picker-empty">No teams match “{search}”.</p>
  {:else}
    <div class="partner-grid" role="group" aria-label="Available teams">
      {#each filteredTeams as team (team.teamId)}
        {@const active = team.teamId === selectedTeamId}
        {@const colors = teamColorsOf(team.teamId)}
        {@const capTier = capTierByTeamId?.get(team.teamId) ?? null}
        {@const payroll = payrollByTeamId?.get(team.teamId)}
        {@const isHot = hotTeamIds?.has(team.teamId) ?? false}
        {@const intel = intelByTeamId?.get(team.teamId)}
        <Button
          variant="surface"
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
              {#if payroll !== undefined}
                <span aria-hidden="true">·</span>
                <span>{formatMoneyForScenario(payroll, scenarioId)} payroll</span>
              {/if}
            </span>
            <span class="partner-tile-gm">
              <Badge tone={gmPersonalityTone(team.gmPersonality)}>
                {gmPersonalityLabel(team.gmPersonality)} GM
              </Badge>
            </span>
            {#if intel !== undefined}
              <span class="partner-tile-intel" data-urgency={intel.urgency} title={intel.lines.join(' ')}>
                {intel.headline}{intel.lines[0] !== undefined ? ` · ${intel.lines[0]}` : ''}
              </span>
            {/if}
          </span>
          {#if active}
            <span class="partner-tile-check" aria-hidden="true">
              <Check size={11} strokeWidth={3.2} />
            </span>
          {/if}
        </Button>
      {/each}
    </div>
  {/if}
</DialogShell>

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

  :global(.partner-current) {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    width: 100%;
    min-width: 0;
    padding: 0.65rem 0.85rem;
    border: 1px solid color-mix(in oklab, var(--team-primary, var(--hs-rim)) 48%, var(--hs-line));
    border-radius: 0.45rem;
    background:
      radial-gradient(70% 140% at 0% 0%, color-mix(in oklab, var(--team-primary, var(--hs-rim)) 24%, transparent), transparent 68%),
      linear-gradient(180deg, rgb(18 22 30 / 0.94), rgb(10 13 18 / 0.88));
    color: var(--hs-ink, #f3f1eb);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color 140ms ease,
      box-shadow 140ms ease;
  }

  :global(.partner-current:hover) {
    border-color: color-mix(in oklab, var(--trade-gold, #ffda46) 65%, var(--team-primary));
  }

  :global(.partner-current:focus-visible) {
    outline: 2px solid var(--trade-gold, #ffda46);
    outline-offset: 2px;
  }

  .partner-current-logo {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.65rem;
    height: 2.65rem;
  }

  .partner-current-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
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
    gap: 0.3rem;
    padding: 0.38rem 0.68rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.14));
    border-radius: 0.35rem;
    background: rgb(243 241 235 / 0.06);
    color: var(--hs-ink, #f3f1eb);
  }

  .partner-picker-note {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.72rem;
    line-height: 1.35;
  }

  .partner-intel {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.45rem;
    background: rgb(10 13 18 / 0.72);
  }

  .partner-intel-head {
    margin: 0;
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 0.95rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }

  .partner-intel-line {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.72rem;
    line-height: 1.35;
  }

  .partner-tile-intel {
    display: -webkit-box;
    overflow: hidden;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.66rem;
    line-height: 1.3;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }

  .partner-tile-intel[data-urgency='seller'] {
    color: var(--trade-gold, #ffda46);
  }

  .partner-tile-intel[data-urgency='buyer'] {
    color: #7dd3fc;
  }

  :global(.partner-picker-dialog) {
    border-radius: 0.6rem;
    background: radial-gradient(60% 40% at 0% 0%, rgb(255 218 70 / 0.06), transparent 54%), #0b0f16;
    border-color: color-mix(in oklab, var(--hs-rim, #007ac1) 38%, rgb(243 241 235 / 0.18));
    max-height: 92dvh;
    overflow-x: hidden;
    overscroll-behavior: contain;
  }

  .partner-dialog-head {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
    padding-right: 2.25rem;
  }

  :global(.partner-dialog-title) {
    margin: 0;
    overflow: hidden;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: clamp(1.45rem, 3vw, 1.9rem);
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 0.95;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  :global(.partner-dialog-description) {
    margin: 0.3rem 0 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.84rem;
    line-height: 1.45;
  }

  .partner-drawer-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    margin-top: 0.85rem;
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

  :global(.partner-search-clear) {
    display: grid;
    place-items: center;
    padding: 0.15rem;
    border: 0;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.08);
    color: var(--hs-muted, #a8b0be);
    cursor: pointer;
  }

  .partner-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(14.5rem, 1fr));
    gap: 0.45rem;
    max-height: 52dvh;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-right: 0.2rem;
    margin-top: 0.7rem;
  }

  :global(.partner-tile) {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
    padding: 0.52rem 0.62rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.1));
    border-radius: 0.4rem;
    background:
      radial-gradient(110% 130% at 0% 0%, color-mix(in oklab, var(--team-primary) 16%, transparent) 0%, transparent 66%),
      linear-gradient(180deg, rgb(19 24 32 / 0.9) 0%, rgb(10 13 18 / 0.85) 100%);
    color: var(--hs-ink, #f3f1eb);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color 140ms ease,
      background-color 140ms ease;
  }

  :global(.partner-tile:hover) {
    border-color: color-mix(in oklab, var(--team-primary) 55%, rgb(243 241 235 / 0.3));
  }

  :global(.partner-tile:focus-visible) {
    outline: 2px solid var(--trade-gold, #ffda46);
    outline-offset: 2px;
  }

  :global(.partner-tile[aria-pressed='true']) {
    border-color: var(--trade-gold, #ffda46);
    background:
      radial-gradient(120% 150% at 0% 0%, color-mix(in oklab, var(--team-primary) 34%, transparent) 0%, transparent 70%),
      linear-gradient(180deg, rgb(255 218 70 / 0.15) 0%, rgb(15 16 14 / 0.92) 100%);
  }

  .partner-tile-logo {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.2rem;
    height: 2.2rem;
  }

  .partner-tile-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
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
    margin: 0.7rem 0 0;
    padding: 0.75rem;
    border: 1px dashed var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.35rem;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.8rem;
    line-height: 1.4;
  }

  @media (max-width: 639px) {
    :global(.partner-dialog-title) {
      white-space: normal;
    }

    .partner-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
