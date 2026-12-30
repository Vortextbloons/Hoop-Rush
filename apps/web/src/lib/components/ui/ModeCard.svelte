<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  let {
    href = null,
    title,
    description,
    imageSrc = null,
    icon = null,
    facts = [],
    cta,
    progress = null,
    disabled = false,
    selected = false,
    onclick = undefined,
    footer = null,
    eyebrow = null,
    tone = 'default',
    featured = false,
    imagePosition = '50% 50%',
    class: className = '',
    ...rest
  }: {
    href?: string | null;
    title: string;
    description: string;
    imageSrc?: string | null;
    icon?: Snippet | null;
    facts?: readonly { label: string; icon?: Snippet }[];
    cta: string;
    progress?: string | null;
    disabled?: boolean;
    selected?: boolean;
    onclick?: (() => void) | undefined;
    footer?: Snippet | null;
    eyebrow?: string | null;
    tone?: 'default' | 'broadcast' | 'gold';
    featured?: boolean;
    imagePosition?: string;
  } & Omit<HTMLAttributes<HTMLElement>, 'title' | 'onclick'> = $props();

  const rootData = {
    'data-disabled': disabled ? 'true' : undefined,
    'data-selected': selected ? 'true' : undefined,
    'data-has-image': imageSrc !== null ? 'true' : undefined,
    'data-tone': tone,
    'data-featured': featured ? 'true' : undefined,
  };
</script>

{#snippet content()}
  {#if imageSrc !== null}
    <span class="ui-mode-card-media">
      <img src={imageSrc} alt="" loading="lazy" style="object-position:{imagePosition}" />
    </span>
  {/if}
  {#if icon !== null}
    <span class="ui-mode-card-icon">{@render icon()}</span>
  {/if}
  <span class="ui-mode-card-body">
    {#if eyebrow !== null}
      <span class="ui-mode-card-eyebrow">{eyebrow}</span>
    {/if}
    <span class="ui-mode-card-title">{title}</span>
    <span class="ui-mode-card-description">{description}</span>
    {#if progress !== null}
      <span class="ui-mode-card-progress">{progress}</span>
    {/if}
    {#if facts.length > 0}
      <span class="ui-mode-card-facts">
        {#each facts as fact (fact.label)}
          <span class="ui-mode-card-fact">
            {#if fact.icon !== undefined}{@render fact.icon()}{/if}
            {fact.label}
          </span>
        {/each}
      </span>
    {/if}
  </span>
  <span class="ui-mode-card-cta">
    {cta}
    <span class="ui-mode-card-cta-arrow" aria-hidden="true">→</span>
  </span>
{/snippet}

{#if footer !== null}
  <div
    {...rest}
    class={['ui-panel', 'ui-mode-card', className]}
    {...rootData}
    data-has-footer="true"
  >
    {#if disabled}
      <div class="ui-mode-card-main" aria-disabled="true">
        {@render content()}
      </div>
    {:else if href !== null}
      <!-- eslint-disable svelte/no-navigation-without-resolve -- forwarded, already-resolved href -->
      <a class="ui-mode-card-main" {href} {onclick}>
        {@render content()}
      </a>
      <!-- eslint-enable svelte/no-navigation-without-resolve -->
    {:else if onclick !== undefined}
      <button class="ui-mode-card-main" type="button" aria-pressed={selected} {onclick}>
        {@render content()}
      </button>
    {:else}
      <div class="ui-mode-card-main">{@render content()}</div>
    {/if}
    <div class="ui-mode-card-footer">{@render footer()}</div>
  </div>
{:else if disabled}
  <div {...rest} class={['ui-panel', 'ui-mode-card', className]} {...rootData} aria-disabled="true">
    {@render content()}
  </div>
{:else if href !== null}
  <!-- eslint-disable svelte/no-navigation-without-resolve -- forwarded, already-resolved href -->
  <a {...rest} {href} class={['ui-panel', 'ui-mode-card', className]} {...rootData} {onclick}>
    {@render content()}
  </a>
  <!-- eslint-enable svelte/no-navigation-without-resolve -->
{:else if onclick !== undefined}
  <button
    {...rest}
    type="button"
    class={['ui-panel', 'ui-mode-card', className]}
    {...rootData}
    aria-pressed={selected}
    {onclick}
  >
    {@render content()}
  </button>
{:else}
  <div {...rest} class={['ui-panel', 'ui-mode-card', className]} {...rootData}>
    {@render content()}
  </div>
{/if}

<style>
  /* Photo-backed editorial tile. Scoped overrides layer on top of the
     foundations .ui-mode-card styles; class hooks are unchanged. */
  .ui-mode-card {
    border-radius: var(--ui-panel-radius, 0.875rem);
    background: var(--ui-panel-bg, var(--color-surface-2));
  }

  .ui-mode-card[data-has-image='true'] {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    min-height: 15.5rem;
    background: var(--color-surface-2);
  }

  .ui-mode-card[data-featured='true'] {
    min-height: 19rem;
  }

  .ui-mode-card[data-has-image='true'] .ui-mode-card-main {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    flex: 1;
    min-height: inherit;
  }

  .ui-mode-card[data-selected='true'] {
    box-shadow: inset 3px 0 0 var(--color-primary);
  }

  .ui-mode-card-media {
    position: absolute;
    inset: 0;
    aspect-ratio: auto;
  }

  .ui-mode-card[data-has-footer='true'] .ui-mode-card-media {
    position: absolute;
  }

  .ui-mode-card-media img {
    transition: transform 360ms ease;
  }

  .ui-mode-card:is(a, button):hover .ui-mode-card-media img,
  .ui-mode-card-main:is(a, button):hover .ui-mode-card-media img {
    transform: scale(1.035);
  }

  .ui-mode-card-media::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(
      to top,
      rgb(4 6 10 / 0.93) 0%,
      rgb(4 6 10 / 0.82) 40%,
      rgb(4 6 10 / 0.28) 68%,
      rgb(4 6 10 / 0.38) 100%
    );
  }

  .ui-mode-card[data-disabled='true'] .ui-mode-card-media img {
    filter: grayscale(0.35) brightness(0.72);
  }

  .ui-mode-card[data-has-image='true'] .ui-mode-card-icon {
    position: absolute;
    top: 0.75rem;
    left: 0.75rem;
    z-index: 2;
    width: 2.25rem;
    height: 2.25rem;
    margin: 0;
    border: 1px solid rgb(255 255 255 / 0.22);
    border-radius: var(--ui-control-radius-sm, 0.625rem);
    background: rgb(4 6 10 / 0.55);
    color: var(--color-foreground);
    backdrop-filter: blur(6px);
  }

  .ui-mode-card[data-has-image='true'] .ui-mode-card-body {
    position: relative;
    z-index: 1;
    gap: 0.4rem;
    padding: 1rem 1rem 0.55rem;
    color: var(--color-foreground);
  }

  .ui-mode-card[data-featured='true'] .ui-mode-card-title {
    font-size: 2.5rem;
  }

  .ui-mode-card[data-has-image='true'] .ui-mode-card-title {
    font-size: 1.65rem;
    line-height: 0.98;
    letter-spacing: 0;
    text-shadow: 0 1px 12px rgb(0 0 0 / 0.45);
  }

  .ui-mode-card-eyebrow {
    color: var(--color-primary);
    font-family: var(--font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.2em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .ui-mode-card[data-has-image='true'] .ui-mode-card-description {
    display: -webkit-box;
    overflow: hidden;
    color: hsl(40 18% 90%);
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  .ui-mode-card[data-featured='true'] .ui-mode-card-description {
    max-width: 34rem;
    font-size: 0.9375rem;
  }

  .ui-mode-card[data-has-image='true'] .ui-mode-card-progress {
    color: var(--color-accent);
  }

  .ui-mode-card[data-has-image='true'] .ui-mode-card-fact {
    padding: 0.12rem 0.45rem;
    border: 1px solid rgb(255 255 255 / 0.18);
    border-radius: var(--ui-control-radius-sm, 0.625rem);
    background: rgb(4 6 10 / 0.5);
    color: hsl(40 14% 84%);
  }

  .ui-mode-card-cta {
    position: relative;
    z-index: 1;
    margin-top: auto;
    border-top: 1px solid var(--color-line-soft);
    font-size: 0.95rem;
  }

  .ui-mode-card[data-has-image='true'] .ui-mode-card-cta {
    border-top-color: rgb(255 255 255 / 0.16);
    background: rgb(4 6 10 / 0.42);
    backdrop-filter: blur(4px);
  }

  .ui-mode-card-cta-arrow {
    transition: transform 180ms ease;
  }

  .ui-mode-card:is(a, button):hover .ui-mode-card-cta-arrow,
  .ui-mode-card-main:is(a, button):hover .ui-mode-card-cta-arrow {
    transform: translateX(3px);
  }

  .ui-mode-card[data-tone='broadcast'] .ui-mode-card-cta,
  .ui-mode-card[data-tone='broadcast'] .ui-mode-card-eyebrow,
  .ui-mode-card[data-tone='broadcast'] .ui-mode-card-progress {
    color: var(--bcast-signal, #d4f536);
  }

  .ui-mode-card[data-tone='broadcast'][data-selected='true'] {
    box-shadow: inset 3px 0 0 var(--bcast-signal, #d4f536);
  }

  .ui-mode-card[data-tone='gold'] .ui-mode-card-cta,
  .ui-mode-card[data-tone='gold'] .ui-mode-card-eyebrow {
    color: var(--color-accent);
  }

  .ui-mode-card[data-has-footer='true'] .ui-mode-card-footer {
    top: 0.65rem;
    right: 0.65rem;
    bottom: auto;
    padding: 0.1rem 0.45rem;
    border: 1px solid rgb(255 255 255 / 0.16);
    border-radius: var(--ui-control-radius-sm, 0.625rem);
    background: rgb(4 6 10 / 0.55);
    backdrop-filter: blur(6px);
  }

  .ui-mode-card[data-has-footer='true'] .ui-mode-card-cta {
    padding-right: 1rem;
  }

  @media (prefers-reduced-motion: reduce) {
    .ui-mode-card-media img,
    .ui-mode-card-cta-arrow {
      transition: none;
    }
    .ui-mode-card:is(a, button):hover .ui-mode-card-media img,
    .ui-mode-card-main:is(a, button):hover .ui-mode-card-media img {
      transform: none;
    }
  }
</style>
