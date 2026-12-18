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

  const classes = $derived(
    mode === 'fa-offer'
      ? {
          label: 'hl-fa-offer',
          input: 'hl-fa-offer-input',
          mark: 'hl-fa-offer-mark',
          copy: 'hl-fa-offer-copy',
          state: 'hl-fa-offer-state',
          logo: 'hl-fa-logo',
        }
      : {
          label: 'hl-offer',
          input: 'hl-offer-input',
          mark: 'hl-offer-mark',
          copy: 'hl-offer-copy',
          state: 'hl-offer-state',
          logo: 'hl-draft-logo',
        },
  );
</script>

<label class={classes.label} data-selected={selected}>
  <input
    class={classes.input}
    type="radio"
    {name}
    {value}
    checked={selected}
    {disabled}
    {onchange}
  />
  <span class={classes.mark} aria-hidden="true">
    <HoopLegacyTeamMark {team} {manifest} className={classes.logo} variant="offer" {mode} />
  </span>
  <span class={classes.copy}>
    {@render children()}
  </span>
  <span class={classes.state}>
    {#if selected}
      <Check size={14} aria-hidden="true" />
      Selected
    {:else}
      Select
    {/if}
  </span>
</label>

<style>
  .hl-offer,
  .hl-fa-offer {
    position: relative;
    display: flex;
    min-height: 3.5rem;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.7rem;
    padding: 0.65rem 0.8rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.75rem;
    background: color-mix(in srgb, var(--hl-navy) 30%, transparent);
    cursor: pointer;
  }

  .hl-offer[data-selected='true'],
  .hl-fa-offer[data-selected='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 60%, var(--hl-line));
    background: color-mix(in srgb, var(--hl-gold) 8%, var(--hl-panel));
  }

  .hl-offer:has(.hl-offer-input:focus-visible),
  .hl-fa-offer:has(.hl-fa-offer-input:focus-visible) {
    outline: 3px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-offer-input,
  .hl-fa-offer-input {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    opacity: 0;
    pointer-events: none;
  }

  .hl-offer-copy,
  .hl-fa-offer-copy {
    display: grid;
    min-width: 0;
    flex: 1;
    gap: 0.08rem;
  }

  .hl-offer-state,
  .hl-fa-offer-state {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hl-offer[data-selected='true'] .hl-offer-state,
  .hl-fa-offer[data-selected='true'] .hl-fa-offer-state {
    color: var(--hl-gold);
  }

  .hl-offer-mark {
    display: grid;
    width: 2rem;
    height: 2rem;
    flex: none;
    place-items: center;
  }

  .hl-fa-offer-mark {
    display: grid;
    width: 2.2rem;
    height: 2.2rem;
    flex: none;
    place-items: center;
  }

  @media (max-width: 560px) {
    .hl-offer-state {
      flex-basis: 100%;
      padding-left: 2.7rem;
    }

    .hl-fa-offer-state {
      flex-basis: 100%;
      padding-left: 2.9rem;
    }
  }
</style>
