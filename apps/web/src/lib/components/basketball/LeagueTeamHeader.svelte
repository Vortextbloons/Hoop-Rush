<script lang="ts">
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import type { LeagueTeamIdentity } from './league-team.js';

  let {
    displayName,
    metaLabel = null,
    manifest = null,
    identity = null,
    isUserTeam = false,
    userBadgeLabel = 'Your team',
    recordLabel = null,
    recordTone = 'neutral',
    headingLevel = 3,
    fallbackInitials = null,
  }: {
    displayName: string;
    metaLabel?: string | null;
    manifest?: HoopRushManifest | null;
    identity?: LeagueTeamIdentity | null;
    isUserTeam?: boolean;
    userBadgeLabel?: string;
    recordLabel?: string | null;
    recordTone?: 'primary' | 'neutral';
    headingLevel?: 2 | 3;
    fallbackInitials?: string | null;
  } = $props();
</script>

<div class="flex flex-wrap items-center justify-between gap-3">
  <div class="flex min-w-0 items-center gap-3">
    {#if manifest !== null && identity !== null}
      <TeamLogo
        {manifest}
        franchiseId={identity.franchiseId}
        teamExternalId={identity.teamExternalId}
        alt=""
        className="h-10 w-10 shrink-0"
      />
    {:else if fallbackInitials !== null}
      <span
        class="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-surface-3 font-display text-sm font-extrabold"
        aria-hidden="true"
      >
        {fallbackInitials}
      </span>
    {/if}
    <div class="min-w-0">
      {#if metaLabel !== null}
        <p class="ui-label" data-tone="muted">{metaLabel}</p>
      {/if}
      <div class="flex flex-wrap items-center gap-2">
        {#if headingLevel === 2}
          <h2 class="font-display truncate text-xl font-extrabold tracking-tight uppercase">
            {displayName}
          </h2>
        {:else}
          <h3 class="font-display truncate text-xl font-extrabold tracking-tight uppercase">
            {displayName}
          </h3>
        {/if}
        {#if isUserTeam}
          <Badge tone="primary">{userBadgeLabel}</Badge>
        {/if}
      </div>
    </div>
  </div>
  {#if recordLabel !== null}
    <Badge tone={recordTone}>{recordLabel}</Badge>
  {/if}
</div>
