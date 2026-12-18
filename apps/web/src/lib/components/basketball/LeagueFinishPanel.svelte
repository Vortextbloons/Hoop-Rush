<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Trophy } from '@lucide/svelte';
  import Panel from '#lib/components/ui/Panel.svelte';

  let {
    championName,
    label,
    copy,
    isUserChampion = false,
    logo = null,
    badges = null,
    children = null,
    ariaLabel = 'Postseason result',
  }: {
    championName: string;
    label: string;
    copy: string;
    isUserChampion?: boolean;
    logo?: Snippet | null;
    badges?: Snippet | null;
    children?: Snippet | null;
    ariaLabel?: string;
  } = $props();
</script>

<Panel
  as="section"
  padding="md"
  class={isUserChampion ? 'border-accent/50 bg-accent/10' : ''}
  aria-label={ariaLabel}
>
  <div class="flex flex-wrap items-center gap-4">
    {#if logo !== null}
      {@render logo()}
    {:else}
      <Trophy
        size={34}
        class="shrink-0 {isUserChampion ? 'text-accent' : 'text-muted-foreground'}"
        aria-hidden="true"
      />
    {/if}
    <div class="min-w-0 flex-1">
      <p class="ui-label {isUserChampion ? 'text-accent' : 'text-muted-foreground'}">
        {label}
      </p>
      <h2 class="font-display mt-1 text-3xl font-extrabold tracking-tight uppercase">
        {championName}
      </h2>
      <p class="mt-1 text-sm text-muted-foreground">{copy}</p>
      {#if badges !== null}
        <div class="mt-1.5 flex flex-wrap gap-1.5">{@render badges()}</div>
      {/if}
    </div>
  </div>
  {@render children?.()}
</Panel>
