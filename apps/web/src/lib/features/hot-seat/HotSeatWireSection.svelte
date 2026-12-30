<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * One labeled block of the Hoop Wire feed (headlines, rumor mill, patience
   * alerts, GM ledger): kicker heading plus the section's feed items. The
   * Wire drawer composes its filters from these sections.
   */
  let {
    title,
    ariaLabel,
    gapClass = 'gap-2',
    children = null,
  }: {
    title: string;
    ariaLabel: string;
    gapClass?: string;
    children?: Snippet | null;
  } = $props();
</script>

<section class={['grid', gapClass]} aria-label={ariaLabel}>
  <p class="hs-kicker">{title}</p>
  {@render children?.()}
</section>
