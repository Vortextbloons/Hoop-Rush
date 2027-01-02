<script lang="ts">
  import type { Snippet } from 'svelte';
  import Badge from '../ui/Badge.svelte';
  import TeamBadge from './TeamBadge.svelte';
  import { formatRecord } from '../../format.ts';

  let {
    displayName,
    abbreviation = null,
    franchiseId = null,
    conference = null,
    wins = null,
    losses = null,
    isUserTeam = false,
    subtitle = null,
    level = 2,
    actions = null,
    class: className = '',
  }: {
    displayName: string;
    abbreviation?: string | null;
    franchiseId?: string | null;
    conference?: string | null;
    wins?: number | null;
    losses?: number | null;
    isUserTeam?: boolean;
    subtitle?: string | null;
    level?: 1 | 2 | 3;
    actions?: Snippet | null;
    class?: string;
  } = $props();

  const record = $derived(wins !== null && losses !== null ? formatRecord(wins, losses) : null);
  const conferenceLabel = $derived(
    conference === 'east' ? 'Eastern Conference' : conference === 'west' ? 'Western Conference' : conference,
  );
</script>

<header class={['team-header', className]}>
  <TeamBadge {franchiseId} teamId={franchiseId} {abbreviation} {displayName} size="lg" class="team-header-badge" />
  <div class="team-header-text min-w-0">
    <div class="flex flex-wrap items-center gap-2">
      {#if level === 1}
        <h1 class="team-header-title font-display text-3xl font-extrabold tracking-tight uppercase">
          {displayName}
        </h1>
      {:else if level === 2}
        <h2 class="team-header-title font-display text-2xl font-bold tracking-tight uppercase">
          {displayName}
        </h2>
      {:else}
        <h3 class="team-header-title font-display text-xl font-bold tracking-tight uppercase">
          {displayName}
        </h3>
      {/if}
      {#if isUserTeam}<Badge tone="primary">Your team</Badge>{/if}
      {#if record !== null}<Badge tone="neutral">{record}</Badge>{/if}
    </div>
    {#if subtitle !== null || conferenceLabel !== null}
      <p class="team-header-subtitle mt-1 text-sm text-muted-foreground">
        {[conferenceLabel, subtitle].filter((part) => part !== null && part !== '').join(' · ')}
      </p>
    {/if}
  </div>
  {#if actions !== null}
    <div class="team-header-actions flex flex-wrap items-center gap-2">{@render actions()}</div>
  {/if}
</header>

<style>
  .team-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.875rem;
    min-width: 0;
  }

  :global(.team-header-badge) {
    flex-shrink: 0;
  }

  .team-header-text {
    flex: 1 1 13rem;
    min-width: 0;
  }

  .team-header-title {
    min-width: 0;
    overflow-wrap: anywhere;
    text-wrap: balance;
    line-height: 1.15;
  }

  .team-header-subtitle {
    overflow-wrap: anywhere;
    text-wrap: balance;
  }

  .team-header-actions {
    flex-shrink: 0;
    min-width: 0;
  }
</style>
