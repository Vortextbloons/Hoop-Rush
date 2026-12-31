<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    dark = false,
    size = 'sm',
    class: className = '',
    children,
  }: {
    /** Light plate behind dark-background crests; pass `isDarkLogoTeam(teamId)`. */
    dark?: boolean;
    size?: 'xs' | 'sm' | 'md' | 'lg';
    class?: string;
    children?: Snippet;
  } = $props();
</script>

<span
  class={['ui-draft-team-plate', className]}
  data-size={size}
  data-plate={dark ? 'true' : undefined}
>
  {@render children?.()}
</span>

<style>
  .ui-draft-team-plate {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 2.35rem;
    height: 2.35rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.1));
    border-radius: 999px;
    background: radial-gradient(circle at 36% 28%, rgb(243 241 235 / 0.14), rgb(8 10 14 / 0.3));
  }
  .ui-draft-team-plate[data-size='xs'] {
    width: 2rem;
    height: 2rem;
  }
  .ui-draft-team-plate[data-size='md'] {
    width: 3rem;
    height: 3rem;
  }
  .ui-draft-team-plate[data-size='lg'] {
    width: 2.6rem;
    height: 2.6rem;
  }
  .ui-draft-team-plate[data-plate='true'] {
    border-color: rgb(255 255 255 / 0.4);
    background: #e7ebf2;
  }
  .ui-draft-team-plate :global(.team-logo) {
    width: 68%;
    height: 68%;
  }
</style>
