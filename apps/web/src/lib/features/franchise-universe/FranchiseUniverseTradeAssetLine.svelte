<script lang="ts">
  import { Lock } from '@lucide/svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import PickIcon from '#lib/components/basketball/trade/PickIcon.svelte';
  import { tradeBlockTagLabel, type TradeAssetLine } from './universe-trade-pieces.ts';

  let {
    line,
    compact = false,
    onViewPlayer = null,
  }: {
    line: TradeAssetLine;
    compact?: boolean;
    /** When set, a player line's portrait/name opens that player's profile. */
    onViewPlayer?: ((playerId: string) => void) | null;
  } = $props();

  const tags = $derived(line.kind === 'player' ? (line.tags ?? []) : []);
  const canViewPlayer = $derived(onViewPlayer !== null && line.kind === 'player' && line.playerId !== null);
  const viewPlayerId = $derived(canViewPlayer && line.kind === 'player' ? line.playerId : null);
  const showTrailing = $derived(line.kind === 'player' && line.overall !== null);
  // Render " · "-separated meta/stat segments as unbreakable units so
  // wrapping happens cleanly between segments, never after a separator
  // dot or inside a value like "top-3".
  const metaParts = $derived(line.meta.split(' · ').filter((part) => part !== ''));
  const statParts = $derived(line.kind === 'player' && line.statLine ? line.statLine.split(' · ').filter((part) => part !== '') : []);
</script>

{#snippet avatar()}
  {#if line.kind === 'player' && line.playerId !== null}
    <span class="trade-asset-avatar" aria-hidden="true">
      <PlayerPortrait playerId={line.playerId} displayName={line.label} appearance={line.appearance} variant="circle" />
    </span>
  {:else if line.kind === 'pick'}
    <PickIcon
      kind={line.pickKind ?? 'pick'}
      round={line.round ?? 1}
      draftYear={line.draftYear ?? null}
      accent={line.accentColor ?? null}
      size={compact ? 'sm' : 'md'}
    />
  {:else}
    <PickIcon size={compact ? 'sm' : 'md'} />
  {/if}
{/snippet}

<li class="trade-asset-line" data-compact={compact ? 'true' : undefined}>
  {#if canViewPlayer}
    <button
      type="button"
      class="trade-asset-profile-btn"
      aria-label={`View ${line.label} profile`}
      title={`View ${line.label} profile`}
      onclick={() => (viewPlayerId !== null ? onViewPlayer?.(viewPlayerId) : undefined)}
    >
      {@render avatar()}
      <strong class="trade-asset-name">{line.label}</strong>
    </button>
  {:else}
    {@render avatar()}
  {/if}
  <span class="trade-asset-copy">
    {#if !canViewPlayer}
      <strong>{line.label}</strong>
    {/if}
    <span class="trade-asset-meta trade-asset-parts">
      {#each metaParts as part, index (index)}
        {#if index > 0}<span class="trade-asset-part-sep" aria-hidden="true">·</span>{/if}
        <span class="trade-asset-part">{part}</span>
      {/each}
    </span>
    {#if statParts.length > 0}
      <span class="trade-asset-statline trade-asset-parts">
        {#each statParts as part, index (index)}
          {#if index > 0}<span class="trade-asset-part-sep" aria-hidden="true">·</span>{/if}
          <span class="trade-asset-part">{part}</span>
        {/each}
      </span>
    {/if}
    {#if line.kind === 'player' && line.locked}
      <span class="trade-asset-lock">
        <Lock size={11} strokeWidth={2.4} aria-hidden="true" />
        {line.lockLabel ?? 'No-trade'}
      </span>
    {/if}
    {#if tags.length > 0}
      <span class="trade-asset-tags" aria-label={`Market tags: ${tags.map(tradeBlockTagLabel).join(', ')}`}>
        {#each tags.slice(0, 3) as tag (tag)}
          <span class="trade-asset-tag" data-tag={tag}>{tradeBlockTagLabel(tag)}</span>
        {/each}
      </span>
    {/if}
  </span>
  {#if showTrailing}
    <span class="trade-asset-trailing">
      {#if line.kind === 'player' && line.overall !== null}
        <RatingRing overall={line.overall} size="sm" />
      {/if}
    </span>
  {/if}
</li>

<style>
  .trade-asset-line {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
  }

  .trade-asset-avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.2rem;
    height: 2.2rem;
    overflow: hidden;
    border: 1px solid rgb(243 241 235 / 0.16);
    border-radius: 999px;
    background: radial-gradient(circle at 38% 26%, #2a3344 0%, #12161e 86%);
    box-shadow: 0 6px 14px -10px rgb(0 0 0 / 0.9);
  }

  .trade-asset-copy {
    display: grid;
    flex: 1 1 auto;
    gap: 0.14rem;
    min-width: 0;
  }

  .trade-asset-copy strong,
  .trade-asset-name {
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 0.84rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Clickable player identity: portrait + name open the profile dialog. */
  .trade-asset-profile-btn {
    display: flex;
    flex: none;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
    padding: 0;
    border: 0;
    border-radius: 0.3rem;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .trade-asset-profile-btn:hover .trade-asset-name {
    text-decoration: underline dotted var(--hs-gold-bright, #ffda46) 1.5px;
    text-underline-offset: 3px;
  }

  .trade-asset-profile-btn:hover .trade-asset-avatar {
    border-color: var(--hs-gold, #ffda46);
  }

  .trade-asset-profile-btn:focus-visible {
    outline: 2px solid var(--hs-gold, #ffda46);
    outline-offset: 2px;
  }

  .trade-asset-parts {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: 0.42em;
    row-gap: 0.08rem;
  }

  .trade-asset-part {
    white-space: nowrap;
  }

  .trade-asset-part-sep {
    color: var(--hs-dim, #8b95a7);
  }

  .trade-asset-meta {
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.3;
  }

  .trade-asset-statline {
    color: var(--hs-dim, #8b95a7);
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.62rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.25;
  }

  .trade-asset-lock {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
    margin-top: 0.18rem;
    width: fit-content;
    padding: 0.08rem 0.38rem;
    border: 1px solid rgb(255 218 70 / 0.4);
    border-radius: 999px;
    background: rgb(255 218 70 / 0.12);
    color: var(--hs-gold-bright, var(--hs-gold-pale));
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.3;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .trade-asset-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.28rem;
    margin-top: 0.18rem;
  }

  .trade-asset-tag {
    padding: 0.08rem 0.38rem;
    border: 1px solid color-mix(in oklab, var(--trade-gold, #ffda46) 45%, transparent);
    border-radius: 999px;
    background: rgb(255 218 70 / 0.12);
    color: var(--hs-gold-pale);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.3;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .trade-asset-tag[data-tag='untouchable'],
  .trade-asset-tag[data-tag='franchise-core'] {
    border-color: rgb(120 192 240 / 0.5);
    background: rgb(120 192 240 / 0.14);
    color: #bfe3fb;
  }

  .trade-asset-tag[data-tag='rival-interest'] {
    border-color: rgb(240 168 58 / 0.55);
    background: rgb(240 168 58 / 0.16);
    color: #ffd9a3;
  }

  .trade-asset-tag[data-tag='expiring'] {
    border-color: rgb(248 113 113 / 0.48);
    background: rgb(248 113 113 / 0.14);
    color: #fecaca;
  }

  .trade-asset-tag[data-tag='player-opt'],
  .trade-asset-tag[data-tag='team-opt'] {
    border-color: rgb(167 139 250 / 0.45);
    background: rgb(167 139 250 / 0.12);
    color: #ddd6fe;
  }

  .trade-asset-tag[data-tag='rookie'] {
    border-color: rgb(52 211 153 / 0.45);
    background: rgb(52 211 153 / 0.12);
    color: #a7f3d0;
  }

  .trade-asset-trailing {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
  }

  .trade-asset-line[data-compact='true'] {
    gap: 0.45rem;
  }

  .trade-asset-line[data-compact='true'] .trade-asset-avatar {
    width: 1.9rem;
    height: 1.9rem;
  }

  .trade-asset-line[data-compact='true'] .trade-asset-copy strong,
  .trade-asset-line[data-compact='true'] .trade-asset-name {
    font-size: 0.76rem;
  }

  .trade-asset-line[data-compact='true'] .trade-asset-profile-btn {
    gap: 0.45rem;
  }

  .trade-asset-line[data-compact='true'] .trade-asset-meta {
    font-size: 0.64rem;
  }

  @media (min-width: 1024px) {
    .trade-asset-line {
      gap: 0.671rem;
    }
    .trade-asset-avatar {
      width: 2.66rem;
      height: 2.66rem;
    }
    .trade-asset-copy {
      gap: 0.1708rem;
    }
    .trade-asset-copy strong,
    .trade-asset-name {
      font-size: 1.0004rem;
    }
    .trade-asset-meta {
      font-size: 0.8255rem;
    }
    .trade-asset-statline {
      font-size: 0.7564rem;
    }
    .trade-asset-tag,
    .trade-asset-lock {
      font-size: 0.732rem;
    }
    .trade-asset-line[data-compact='true'] {
      gap: 0.549rem;
    }
    .trade-asset-line[data-compact='true'] .trade-asset-avatar {
      width: 2.28rem;
      height: 2.28rem;
    }
    .trade-asset-line[data-compact='true'] .trade-asset-copy strong,
    .trade-asset-line[data-compact='true'] .trade-asset-name {
      font-size: 0.9272rem;
    }
    .trade-asset-line[data-compact='true'] .trade-asset-meta {
      font-size: 0.7808rem;
    }
  }
</style>
