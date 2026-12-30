<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { Crown } from '@lucide/svelte';
  import AwardCard from './AwardCard.svelte';

  let {
    label = null,
    subtitle = null,
    name = null,
    team = null,
    position = null,
    stats = [],
    portrait = null,
    logo = null,
    icon = null,
    tone = 'default',
    emptyCopy = 'No MVP recorded for this run.',
    class: className = '',
    ...rest
  }: {
    label?: string | null;
    subtitle?: string | null;
    name?: string | null;
    team?: string | null;
    position?: string | null;
    stats?: readonly { label: string; value: string | number }[];
    portrait?: Snippet | null;
    logo?: Snippet | null;
    icon?: Snippet | null;
    tone?: 'default' | 'primary' | 'accent';
    emptyCopy?: string;
  } & HTMLAttributes<HTMLElement> = $props();

  const visibleStats = $derived(stats.slice(0, 4));
  const statLine = $derived(visibleStats.map((stat) => `${stat.value} ${stat.label}`).join(' · '));
  const metaLine = $derived(
    [team, position].filter((part): part is string => part !== null && part.length > 0).join(' · '),
  );
  const empty = $derived(name === null || name.trim().length === 0);
  const cardTitle = $derived(label ?? 'Award');
</script>

<AwardCard
  {...rest}
  class={['ui-mvp-card', className]}
  title={cardTitle}
  {subtitle}
  sealLabel={empty ? 'Pending' : 'Winner'}
  sealPending={empty}
  decided={!empty}
  userHighlight={!empty && tone === 'primary'}
  pendingCopy={empty ? emptyCopy : null}
>
  {#if !empty}
    <div class="ui-mvp-award-winner">
      {#if portrait !== null}
        <div class="ui-mvp-card-portrait-wrap">
          <div class="ui-mvp-card-portrait-crop">{@render portrait()}</div>
        </div>
      {:else if icon !== null}
        <span class="ui-mvp-award-icon" aria-hidden="true">{@render icon()}</span>
      {:else}
        <span class="ui-mvp-award-icon" aria-hidden="true">
          <Crown size={18} />
        </span>
      {/if}
      <div class="min-w-0 flex-1">
        {#if metaLine.length > 0}
          <span class="ui-mvp-award-meta">
            {#if logo !== null}
              <span class="ui-mvp-award-logo" aria-hidden="true">{@render logo()}</span>
            {/if}
            <span class="truncate">{metaLine}</span>
          </span>
        {/if}
        <p class="ui-mvp-award-name">{name}</p>
        {#if statLine.length > 0}
          <p class="ui-mvp-award-stats">{statLine}</p>
        {/if}
      </div>
    </div>
  {/if}
</AwardCard>

<style>
  .ui-mvp-award-winner {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
    margin-top: 0.75rem;
    padding: 0.625rem 0.75rem;
    border-left: 2px solid #f5b82e;
    background: rgb(255 255 255 / 0.035);
    color: #f5b82e;
  }

  .ui-mvp-card-portrait-wrap {
    position: relative;
    flex: none;
    width: 3.75rem;
    height: 3.75rem;
  }

  .ui-mvp-card-portrait-crop {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    border: 1px solid rgb(245 184 46 / 0.35);
    border-radius: 9999px;
    background: #1b1d26;
    font-size: 1.05rem;
  }

  .ui-mvp-card-portrait-crop :global(> *) {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center top;
  }

  .ui-mvp-award-icon {
    display: grid;
    flex: none;
    width: 2.5rem;
    height: 2.5rem;
    place-items: center;
    border: 1px solid rgb(245 184 46 / 0.35);
    border-radius: 0.25rem;
    background: rgb(245 184 46 / 0.08);
    color: #f5b82e;
  }

  .ui-mvp-award-meta {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    max-width: 100%;
    color: #f5b82e;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    line-height: 1.25;
    text-transform: uppercase;
  }

  .ui-mvp-award-logo {
    display: inline-grid;
    flex: none;
    width: 1rem;
    height: 1rem;
    place-items: center;
  }

  .ui-mvp-award-name {
    margin: 0.15rem 0 0;
    color: #fff7e8;
    font-family: var(--font-display);
    font-size: clamp(1.35rem, 2.5vw, 1.7rem);
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 0.98;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .ui-mvp-award-stats {
    margin: 0.25rem 0 0;
    color: #dcdfe6;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.45;
  }
</style>
