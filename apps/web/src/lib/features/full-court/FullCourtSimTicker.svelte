<script lang="ts">
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import SimTicker from '#lib/components/screens/SimTicker.svelte';
  import type { FullCourtSimTick } from './full-court-controller.svelte.js';

  let {
    ticks,
    userTeamId,
    teams,
    manifest,
  }: {
    ticks: readonly FullCourtSimTick[];
    userTeamId: string;
    teams: ReadonlyMap<string, { readonly displayName: string }>;
    manifest: HoopRushManifest | null;
  } = $props();
</script>

<SimTicker {ticks} {userTeamId} {teams} {manifest} />
