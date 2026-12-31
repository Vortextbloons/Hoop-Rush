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
    imagePosition?: string;
  } & Omit<HTMLAttributes<HTMLElement>, 'title' | 'onclick'> = $props();

  const rootData = $derived({
    'data-disabled': disabled ? 'true' : undefined,
    'data-selected': selected ? 'true' : undefined,
    'data-has-image': imageSrc !== null ? 'true' : undefined,
    'data-tone': tone,
  });
</script>

{#snippet cardMedia()}
  {#if imageSrc !== null}
    <span class="ui-mode-card-media">
      <img src={imageSrc} alt="" loading="lazy" style="object-position:{imagePosition}" />
    </span>
  {/if}
  {#if icon !== null}
    <span class="ui-mode-card-icon">{@render icon()}</span>
  {/if}
{/snippet}

{#snippet cardBody()}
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
{/snippet}

{#snippet ctaLabel()}
  {cta}
  <span class="ui-mode-card-cta-arrow" aria-hidden="true">→</span>
{/snippet}

{#snippet content()}
  {@render cardMedia()}
  {@render cardBody()}
  <span class="ui-mode-card-cta">
    {@render ctaLabel()}
  </span>
{/snippet}

{#if footer !== null}
  <div
    {...rest}
    class={['ui-panel', 'ui-mode-card', className]}
    {...rootData}
    data-has-footer="true"
  >
    {#snippet action(main: boolean)}
      {@const classes = main ? 'ui-mode-card-main' : 'ui-mode-card-cta'}
      {#snippet label()}
        {#if main}{@render cardMedia()}{@render cardBody()}{:else}{@render ctaLabel()}{/if}
      {/snippet}
      {#if !disabled && href !== null}
        <a class={classes} {href} {onclick}>{@render label()}</a>
      {:else if !disabled && onclick !== undefined}
        <button class={classes} type="button" aria-pressed={selected} {onclick}
          >{@render label()}</button
        >
      {:else}
        <span class={classes} aria-disabled={disabled}>{@render label()}</span>
      {/if}
    {/snippet}
    {@render action(true)}
    <div class="ui-mode-card-bar">
      {@render action(false)}
      <div class="ui-mode-card-footer">{@render footer()}</div>
    </div>
  </div>
{:else if disabled}
  <div {...rest} class={['ui-panel', 'ui-mode-card', className]} {...rootData} aria-disabled="true">
    {@render content()}
  </div>
{:else if href !== null}
  <a {...rest} {href} class={['ui-panel', 'ui-mode-card', className]} {...rootData} {onclick}>
    {@render content()}
  </a>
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
