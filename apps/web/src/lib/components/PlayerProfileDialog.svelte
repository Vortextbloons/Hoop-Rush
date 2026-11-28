<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HoopRushManifest, PlayersIndexEntry } from '@hoop-rush/data-contracts';
  import PlayerProfileSheet, { type ProfileTab } from './PlayerProfileSheet.svelte';
  import type { PlayerApronView } from '#lib/players/player-apron.js';
  import type { PlayerProfileView } from '#lib/players/player-profile.js';

  let {
    open,
    onOpenChange,
    profile,
    apron = null,
    face = null,
    manifest = null,
    money = null,
    tabs,
    tab = $bindable<ProfileTab>('details'),
    scouting = null,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    profile: PlayerProfileView | null;
    apron?: PlayerApronView | null;
    face?: PlayersIndexEntry | null;
    manifest?: HoopRushManifest | null;
    money?: {
      readonly salaryLabel: string;
      readonly statusLabel: string;
      readonly note: string | null;
    } | null;
    tabs?: readonly ProfileTab[];
    tab?: ProfileTab;
    scouting?: Snippet | null;
  } = $props();

  // A closed dialog returns to Details, so the next player never opens on a
  // stale tab left behind by the previous one.
  $effect(() => {
    if (!open) tab = 'details';
  });
</script>

{#if profile !== null}
  <PlayerProfileSheet
    {profile}
    {open}
    {onOpenChange}
    {apron}
    {face}
    {manifest}
    {money}
    {tabs}
    bind:tab
    {scouting}
  />
{/if}
