<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { StoryMoment } from './report-presentation.js';

  let {
    moments,
    emptyCopy = 'No notable story moments were recorded.',
    class: className = '',
    ...rest
  }: {
    moments: readonly StoryMoment[];
    emptyCopy?: string;
  } & HTMLAttributes<HTMLOListElement> = $props();
</script>

{#if moments.length === 0}
  <p class="bcast-empty">{emptyCopy}</p>
{:else}
  <ol {...rest} class={['bcast-moments', className]}>
    {#each moments as moment, index (index)}
      <li>
        <span class="bcast-moment-when">{moment.when}</span>
        <div>
          <p class="bcast-moment-title">{moment.title}</p>
          <p class="bcast-moment-detail">{moment.detail}</p>
        </div>
      </li>
    {/each}
  </ol>
{/if}

<style>
  .bcast-empty {
    margin: 0;
    color: #959ca9;
    font-size: 0.8rem;
  }

  .bcast-moments {
    display: grid;
    gap: 0.7rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .bcast-moments li {
    display: grid;
    gap: 0.18rem;
    min-width: 0;
  }

  .bcast-moment-when {
    color: #7c8494;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .bcast-moment-title {
    margin: 0;
    color: #f8f9fb;
    font-family: var(--font-display);
    font-size: 1.08rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .bcast-moment-detail {
    margin: 0.15rem 0 0;
    color: #959ca9;
    font-size: 0.75rem;
    line-height: 1.5;
  }
</style>
