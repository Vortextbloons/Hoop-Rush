<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    caption,
    headers,
    class: className = '',
    children,
  }: {
    readonly caption: string;
    readonly headers: readonly string[];
    readonly variant?: 'playoff' | 'season' | 'player';
    readonly class?: string;
    readonly children: Snippet;
  } = $props();
</script>

<table class={`hl-table ${className}`.trim()}>
  <caption class="sr-only">{caption}</caption>
  <thead>
    <tr>
      {#each headers as header (header)}
        <th scope="col">{header}</th>
      {/each}
    </tr>
  </thead>
  <tbody>
    {@render children()}
  </tbody>
</table>
