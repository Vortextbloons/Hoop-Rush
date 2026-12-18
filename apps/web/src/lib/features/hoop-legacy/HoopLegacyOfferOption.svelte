<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Check } from '@lucide/svelte';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import HoopLegacyTeamMark from './HoopLegacyTeamMark.svelte';
  import type { HoopLegacyTeamView } from './hoop-legacy-view.js';

  let {
    team,
    manifest,
    selected,
    name,
    value,
    disabled = undefined,
    mode,
    onchange,
    children,
  }: {
    readonly team: HoopLegacyTeamView;
    readonly manifest: HoopRushManifest | null;
    readonly selected: boolean;
    readonly name: string;
    readonly value: string;
    readonly disabled?: boolean;
    readonly mode: 'draft-offer' | 'fa-offer';
    readonly onchange: () => void;
    readonly children: Snippet;
  } = $props();
</script>

<label class="hl-opt hl-opt--row" data-selected={selected}>
  <input type="radio" {name} {value} checked={selected} {disabled} {onchange} />
  <span aria-hidden="true">
    <HoopLegacyTeamMark {team} {manifest} variant="offer" {mode} />
  </span>
  <span class="hl-opt-copy">
    {@render children()}
  </span>
  <span class="hl-sel-note">
    {#if selected}
      <Check size={14} aria-hidden="true" />
      Selected
    {:else}
      Select
    {/if}
  </span>
</label>
