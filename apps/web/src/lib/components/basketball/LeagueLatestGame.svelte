<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import GameScoreboard from '#lib/components/GameScoreboard.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { LeagueTeamIdentity } from './league-team.js';

  interface LatestGameTeam {
    readonly key: string;
    readonly label: string;
    readonly score: number | string;
    readonly winner?: boolean;
  }

  let {
    heading,
    ariaLabel,
    teams,
    scoreboardLabel,
    hasResult,
    emptyText = null,
    manifest = null,
    identityForKey = null,
    status: statusSnippet = null,
    badge: badgeSnippet = null,
  }: {
    heading: string;
    ariaLabel: string;
    teams: readonly [LatestGameTeam, LatestGameTeam];
    scoreboardLabel: string;
    hasResult: boolean;
    emptyText?: string | null;
    manifest?: HoopRushManifest | null;
    identityForKey?: ((key: string) => LeagueTeamIdentity | null) | null;
    status?: Snippet | null;
    badge?: Snippet | null;
  } = $props();
</script>

<Panel as="section" padding="sm" aria-label={ariaLabel} class="border-line-strong">
  {#if hasResult}
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <p class="ui-label" data-tone="muted">{heading}</p>
      {@render badgeSnippet?.()}
    </div>
    <GameScoreboard {teams} label={scoreboardLabel} class="mt-2" status={statusSnippet}>
      {#snippet team(entry: LatestGameTeam)}
        {@const identity = identityForKey?.(entry.key) ?? null}
        <div class="ui-scoreboard-team" data-align="center" data-winner={entry.winner === true}>
          {#if identity !== null && manifest !== null}
            <TeamLogo
              {manifest}
              franchiseId={identity.franchiseId}
              teamExternalId={identity.teamExternalId}
              alt=""
              className="mx-auto mb-1 h-9 w-9"
              eager
            />
          {/if}
          <span class="ui-scoreboard-label">{entry.label}</span>
          {#key entry.score}<strong class="ui-scoreboard-score">{entry.score}</strong>{/key}
        </div>
      {/snippet}
    </GameScoreboard>
  {:else if emptyText !== null}
    <p class="text-xs leading-relaxed text-muted-foreground">{emptyText}</p>
  {/if}
</Panel>
