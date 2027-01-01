<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import { Newspaper } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import FranchiseUniverseWirePost from './FranchiseUniverseWirePost.svelte';
  import { useUniverseController } from './universe-context.js';
  import { findWireTeam, wirePostAgeLabelFor } from './universe-wire-social.ts';

  /**
   * Two Wire posts on Home: enough to feel the league talking without
   * turning the dashboard into the feed. The full timeline lives in the
   * permanent Wire drawer.
   */
  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();
  const highlights = $derived((controller.wireFeed?.posts ?? []).slice(0, 2));
</script>

{#if highlights.length > 0}
  <Panel as="section" padding="md" class="hs-glass grid gap-2.5" aria-label="Wire highlights">
    <div class="flex items-center justify-between gap-2">
      <p class="hs-label m-0 inline-flex items-center gap-1.5">
        <Newspaper size={14} aria-hidden="true" /> Around the league
      </p>
      <Button size="sm" tone="ghost" onclick={() => controller.setWireOpen(true)}>Open the Wire</Button>
    </div>
    <div class="grid gap-2.5">
      {#each highlights as post, index (`${post.sparkId ?? 'post'}-${index}`)}
        <FranchiseUniverseWirePost
          {post}
          team={findWireTeam(run.teams, post.teamName)}
          seasonKey={run.seasonKey}
          timestamp={wirePostAgeLabelFor(post, run)}
          threaded={index < highlights.length - 1}
          interactionRunId={run.runId}
          onPlayerSelect={(playerName) => {
            const player = [...run.players, ...run.freeAgentPlayers].find((entry) => entry.displayName === playerName);
            if (player !== undefined) controller.openPlayerProfile(player.playerId);
          }}
        />
      {/each}
    </div>
  </Panel>
{/if}
