<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import type { Snippet } from 'svelte';
  import { Check, Lock, Plus } from '@lucide/svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import PickIcon from './PickIcon.svelte';
  import type { TradePieceOptionView } from './trade-view.ts';

  let {
    piece,
    selected,
    disabled = false,
    ariaLabel = undefined,
    tagLabelOf = (tag: string) => tag,
    avatar = undefined,
    onToggle,
    onViewPlayer = undefined,
  }: {
    piece: TradePieceOptionView;
    selected: boolean;
    disabled?: boolean;
    ariaLabel?: string | undefined;
    tagLabelOf?: (tag: string) => string;
    avatar?: Snippet | undefined;
    onToggle: () => void;
    /**
     * Opens the player's profile. When set for a player piece, the portrait
     * becomes its own button (clicking it views the player instead of
     * toggling the piece); the rest of the row still toggles selection.
     */
    onViewPlayer?: (() => void) | undefined;
  } = $props();

  const resolvedAriaLabel = $derived(
    ariaLabel ??
      `${selected ? 'Remove' : 'Add'} ${piece.label}, ${piece.meta}${
        piece.locked && piece.lockLabel !== null ? `, ${piece.lockLabel}` : ''
      }${piece.frozen ? ', frozen by the second-apron penalty' : ''}`,
  );
  const showProfileButton = $derived(onViewPlayer !== undefined && piece.kind === 'player');
</script>

{#snippet avatarContent()}
  {#if avatar !== undefined}
    {@render avatar()}
  {:else if piece.playerId !== null}
    <PlayerPortrait playerId={piece.playerId} displayName={piece.label} appearance={piece.appearance} variant="circle" />
  {:else}
    <PickIcon
      kind={piece.kind === 'swap' ? 'swap' : piece.kind === 'live-pick' ? 'live-pick' : 'pick'}
      round={piece.round ?? 1}
      draftYear={piece.draftYear ?? null}
      topText={piece.kind === 'live-pick' ? (piece.label.split(' ')[0] ?? 'LIVE') : null}
      bottomText={piece.kind === 'live-pick' ? piece.trailingLabel : null}
      {selected}
      frozen={piece.frozen}
      size="md"
    />
  {/if}
{/snippet}

{#snippet bodyContent()}
  <span class="trade-piece-body">
    <strong class="trade-piece-name">{piece.label}</strong>
    <span class="trade-piece-meta">{piece.meta}</span>
    {#if piece.statLine}
      <span class="trade-piece-statline">{piece.statLine}</span>
    {/if}
    {#if piece.locked && piece.lockLabel !== null}
      <span class="trade-piece-lock">
        <Lock size={11} strokeWidth={2.4} aria-hidden="true" />
        {piece.lockLabel}
      </span>
    {/if}
    {#if piece.frozen}
      <span class="trade-piece-frozen">
        <Lock size={11} strokeWidth={2.4} aria-hidden="true" />
        Frozen · 2nd apron penalty
      </span>
    {/if}
    {#if piece.tags.length > 0}
      <span class="trade-piece-tags" aria-label={`Market tags: ${piece.tags.map(tagLabelOf).join(', ')}`}>
        {#each piece.tags.slice(0, 3) as tag (tag)}
          <span class="trade-piece-tag" data-tag={tag}>{tagLabelOf(tag)}</span>
        {/each}
      </span>
    {/if}
  </span>
{/snippet}

{#snippet trailingContent()}
  <span class="trade-piece-trailing">
    {#if piece.kind === 'player' && piece.overall !== null}
      <RatingRing overall={piece.overall} size="sm" />
    {:else if piece.trailingLabel !== null}
      <span class="trade-piece-trailing-label">{piece.trailingLabel}</span>
    {/if}
    <span class="trade-piece-action" aria-hidden="true">
      {#if piece.locked}
        <Lock size={13} strokeWidth={2.6} />
      {:else if selected}
        <Check size={13} strokeWidth={3} />
      {:else}
        <Plus size={13} strokeWidth={2.6} />
      {/if}
    </span>
  </span>
{/snippet}

{#if showProfileButton}
  <div
    class="trade-piece-row"
    data-kind={piece.kind}
    data-selected={selected ? 'true' : undefined}
    data-locked={piece.locked ? 'true' : undefined}
    data-disabled={disabled ? 'true' : undefined}
  >
    <button
      type="button"
      class="trade-piece-avatar-btn"
      aria-label={`View ${piece.label} profile`}
      title={`View ${piece.label} profile`}
      onclick={() => onViewPlayer?.()}
    >
      <span class="trade-piece-avatar" aria-hidden="true">
        {@render avatarContent()}
      </span>
    </button>
    <button
      type="button"
      class="trade-piece-row-toggle"
      aria-pressed={selected}
      aria-label={resolvedAriaLabel}
      title={piece.locked && piece.lockLabel !== null ? piece.lockLabel : undefined}
      disabled={piece.locked || disabled}
      onclick={onToggle}
    >
      {@render bodyContent()}
      {@render trailingContent()}
    </button>
  </div>
{:else}
  <Button
    variant="surface"
    class="trade-piece-row"
    data-kind={piece.kind}
    data-selected={selected ? 'true' : undefined}
    data-locked={piece.locked ? 'true' : undefined}
    aria-pressed={selected}
    aria-label={resolvedAriaLabel}
    title={piece.locked && piece.lockLabel !== null ? piece.lockLabel : undefined}
    disabled={piece.locked || disabled}
    onclick={onToggle}
  >
    <span class="trade-piece-avatar" aria-hidden="true">
      {@render avatarContent()}
    </span>
    {@render bodyContent()}
    {@render trailingContent()}
  </Button>
{/if}

<style>
  :global(.trade-piece-row) {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    width: 100%;
    min-width: 0;
    min-height: 2.85rem;
    padding: 0.42rem 0.55rem;
    border: 1px solid var(--trade-line, var(--hs-line, rgb(243 241 235 / 0.11)));
    border-radius: var(--trade-radius, 0.3rem);
    background: linear-gradient(180deg, var(--trade-row-top, rgb(17 21 28 / 0.86)), var(--trade-row-bottom, rgb(9 12 16 / 0.7)));
    color: var(--trade-ink, var(--hs-ink, #f3f1eb));
    font: inherit;
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      border-color 140ms ease,
      background-color 140ms ease,
      color 140ms ease,
      box-shadow 140ms ease;
  }

  :global(.trade-piece-row:hover:not(:disabled):not([data-locked='true'])) {
    border-color: color-mix(in oklab, var(--trade-gold, #ffda46) 68%, var(--trade-line, rgb(255 255 255 / 0.11)));
    background: linear-gradient(180deg, rgb(34 34 27 / 0.92) 0%, rgb(18 17 11 / 0.82) 100%);
  }

  :global(.trade-piece-row:focus-visible) {
    outline: 2px solid var(--trade-gold, #ffda46);
    outline-offset: 2px;
  }

  :global(.trade-piece-row[data-selected='true']) {
    border-color: var(--trade-gold, #ffda46);
    background: linear-gradient(180deg, #ffe36e 0%, var(--trade-gold, #ffda46) 100%);
    color: var(--trade-gold-ink, #090b0f);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.44),
      0 8px 20px -14px rgb(255 218 70 / 0.78);
  }

  :global(.trade-piece-row[data-selected='true']:hover:not(:disabled)) {
    border-color: #fff0ad;
    background: linear-gradient(180deg, #ffeb96 0%, #ffe15c 100%);
  }

  :global(.trade-piece-row:disabled),
  :global(.trade-piece-row[data-disabled='true']) {
    opacity: 0.6;
    cursor: not-allowed;
  }

  /* Profile branch: the row shell keeps the chrome above while the portrait
     is its own button and the remainder toggles selection. */
  .trade-piece-avatar-btn {
    display: grid;
    flex: none;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }

  .trade-piece-avatar-btn:hover .trade-piece-avatar {
    border-color: var(--trade-gold, #ffda46);
  }

  .trade-piece-avatar-btn:focus-visible {
    outline: 2px solid var(--trade-gold, #ffda46);
    outline-offset: 2px;
  }

  :global(.trade-piece-row-toggle) {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  :global(.trade-piece-row-toggle:disabled) {
    cursor: not-allowed;
  }

  :global(.trade-piece-row-toggle:focus-visible) {
    outline: 2px solid var(--trade-gold, #ffda46);
    outline-offset: 2px;
    border-radius: 0.3rem;
  }

  :global(.trade-piece-row[data-locked='true']) {
    cursor: not-allowed;
  }

  .trade-piece-avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.2rem;
    height: 2.2rem;
    overflow: hidden;
    border: 1px solid rgb(243 241 235 / 0.16);
    border-radius: 999px;
    background: #141922;
    color: var(--trade-muted, var(--hs-muted, #a8b0be));
  }

  .trade-piece-avatar :global(.hs-portrait) {
    width: 100%;
    height: 100%;
  }

  :global(.trade-piece-row[data-kind='pick']) .trade-piece-avatar,
  :global(.trade-piece-row[data-kind='swap']) .trade-piece-avatar,
  :global(.trade-piece-row[data-kind='live-pick']) .trade-piece-avatar {
    width: auto;
    height: auto;
    overflow: visible;
    border: 0;
    border-radius: 0;
    background: transparent;
  }

  :global(.trade-piece-row[data-selected='true'][data-kind='player']) .trade-piece-avatar {
    border-color: rgb(21 18 4 / 0.55);
    background: #171204;
    color: var(--trade-gold, #ffda46);
  }

  .trade-piece-body {
    display: grid;
    flex: 1 1 auto;
    min-width: 0;
    gap: 0.08rem;
  }

  .trade-piece-name {
    overflow: hidden;
    font-size: 0.8125rem;
    font-weight: 700;
    line-height: 1.18;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .trade-piece-meta {
    overflow: hidden;
    color: var(--trade-muted, var(--hs-muted, #a8b0be));
    font-family: var(--hs-font-body, 'Inter', system-ui, sans-serif);
    font-size: 0.65rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :global(.trade-piece-row[data-selected='true']) .trade-piece-meta {
    color: rgb(21 18 4 / 0.78);
  }

  .trade-piece-statline {
    overflow: hidden;
    color: var(--hs-dim, #8b95a7);
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.62rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :global(.trade-piece-row[data-selected='true']) .trade-piece-statline {
    color: rgb(21 18 4 / 0.72);
  }

  .trade-piece-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.28rem;
    margin-top: 0.18rem;
  }

  .trade-piece-tag {
    padding: 0.08rem 0.38rem;
    border: 1px solid color-mix(in oklab, var(--trade-gold, #ffda46) 45%, transparent);
    border-radius: 999px;
    background: rgb(255 218 70 / 0.12);
    color: #ffec9e;
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .trade-piece-tag[data-tag='untouchable'],
  .trade-piece-tag[data-tag='franchise-core'] {
    border-color: rgb(120 192 240 / 0.5);
    background: rgb(120 192 240 / 0.14);
    color: #bfe3fb;
  }

  .trade-piece-tag[data-tag='rival-interest'] {
    border-color: rgb(240 168 58 / 0.55);
    background: rgb(240 168 58 / 0.16);
    color: #ffd9a3;
  }

  .trade-piece-tag[data-tag='expiring'] {
    border-color: rgb(248 113 113 / 0.48);
    background: rgb(248 113 113 / 0.14);
    color: #fecaca;
  }

  .trade-piece-tag[data-tag='player-opt'],
  .trade-piece-tag[data-tag='team-opt'] {
    border-color: rgb(167 139 250 / 0.45);
    background: rgb(167 139 250 / 0.12);
    color: #ddd6fe;
  }

  .trade-piece-tag[data-tag='rookie'] {
    border-color: rgb(52 211 153 / 0.45);
    background: rgb(52 211 153 / 0.12);
    color: #a7f3d0;
  }

  :global(.trade-piece-row[data-selected='true']) .trade-piece-tag {
    border-color: rgb(21 18 4 / 0.4);
    background: rgb(21 18 4 / 0.14);
    color: #171204;
  }

  .trade-piece-lock,
  .trade-piece-frozen {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
    margin-top: 0.18rem;
    width: fit-content;
    padding: 0.08rem 0.38rem;
    border-radius: 999px;
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.3;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .trade-piece-lock {
    border: 1px solid rgb(255 218 70 / 0.4);
    background: rgb(255 218 70 / 0.12);
    color: var(--hs-gold-bright, #ffec9e);
  }

  .trade-piece-frozen {
    border: 1px solid rgb(120 192 240 / 0.5);
    background: rgb(120 192 240 / 0.14);
    color: #bfe3fb;
  }

  :global(.trade-piece-row[data-selected='true']) .trade-piece-lock,
  :global(.trade-piece-row[data-selected='true']) .trade-piece-frozen {
    border-color: rgb(21 18 4 / 0.4);
    background: rgb(21 18 4 / 0.14);
    color: #171204;
  }

  .trade-piece-trailing {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.5rem;
  }

  .trade-piece-trailing-label {
    color: var(--trade-muted, var(--hs-muted, #a8b0be));
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.62rem;
    font-weight: 700;
    text-align: right;
    white-space: nowrap;
  }

  :global(.trade-piece-row[data-selected='true']) .trade-piece-trailing-label {
    color: rgb(21 18 4 / 0.78);
  }

  .trade-piece-action {
    display: grid;
    place-items: center;
    width: 1.55rem;
    height: 1.55rem;
    border: 1px solid rgb(243 241 235 / 0.18);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.05);
    color: var(--trade-muted, var(--hs-muted, #a8b0be));
  }

  :global(.trade-piece-row[data-selected='true']) .trade-piece-action {
    border-color: #171204;
    background: #171204;
    color: var(--trade-gold, #ffda46);
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.trade-piece-row) {
      transition: none;
    }
  }

  @media (min-width: 1024px) {
    :global(.trade-piece-row) {
      gap: 0.793rem;
      padding: 0.5124rem 0.671rem;
    }
    .trade-piece-avatar {
      width: 2.728rem;
      height: 2.728rem;
    }
    .trade-piece-body {
      gap: 0.0976rem;
    }
    .trade-piece-name {
      font-size: 0.9912rem;
    }
    .trade-piece-meta {
      font-size: 0.8255rem;
    }
    .trade-piece-trailing {
      gap: 0.61rem;
    }
    .trade-piece-action {
      width: 1.922rem;
      height: 1.922rem;
    }
  }
</style>
