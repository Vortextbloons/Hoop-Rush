<script lang="ts" generics="T extends string">
  import type { Snippet } from 'svelte';
  import { tick } from 'svelte';
  import Tabs, { type TabOption } from './Tabs.svelte';
  import { revealTabPanel } from '#lib/ui/motion.js';

  let {
    label,
    value,
    options,
    onchange,
    variant = 'underline',
    fullWidth = false,
    idPrefix,
    class: className = '',
    tabsClass = '',
    panelClass = '',
    panelTabindex = undefined,
    reveal = true,
    revealStickyOffset = 12,
    revealWideStickyOffset = undefined,
    revealWideMinWidth = 1080,
    children,
  }: {
    label: string;
    value: T;
    options: readonly TabOption<T>[];
    onchange: (value: T) => void;
    variant?: 'underline' | 'pill';
    fullWidth?: boolean;
    idPrefix: string;
    class?: string;
    tabsClass?: string;
    panelClass?: string;
    panelTabindex?: number | undefined;
    reveal?: boolean;
    revealStickyOffset?: number;
    revealWideStickyOffset?: number;
    revealWideMinWidth?: number;
    children: Snippet;
  } = $props();

  let lastValue: T = value;
  $effect(() => {
    const next = value;
    if (next === lastValue) return;
    lastValue = next;
    if (!reveal) return;
    const panelId = `${idPrefix}-panel-${next}`;
    void tick().then(() =>
      revealTabPanel(panelId, {
        stickyOffset: revealStickyOffset,
        ...(revealWideStickyOffset === undefined
          ? {}
          : { wideStickyOffset: revealWideStickyOffset, wideMinWidth: revealWideMinWidth }),
      }),
    );
  });
</script>

<div class={['ui-tab-host', className]}>
  <Tabs {label} {value} {options} {onchange} {variant} {fullWidth} {idPrefix} class={tabsClass} />
  {#key value}
    <div
      role="tabpanel"
      id={`${idPrefix}-panel-${value}`}
      aria-labelledby={`${idPrefix}-tab-${value}`}
      class={['ui-tab-panel ui-enter', panelClass]}
      tabindex={panelTabindex}
    >
      {@render children()}
    </div>
  {/key}
</div>

<style>
  .ui-tab-host {
    display: grid;
    min-width: 0;
    gap: 0.75rem;
  }
</style>
