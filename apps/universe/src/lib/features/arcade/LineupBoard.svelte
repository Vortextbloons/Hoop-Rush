<script lang="ts">
  import Button from '../../components/ui/Button.svelte';
  import PlayerPortrait from '../../components/basketball/PlayerPortrait.svelte';
  import type { LineupSlotView } from './arcade-view-models.ts';
  import { legalSlotsForPositions } from './arcade-view-models.ts';

  let {
    slots,
    busy = false,
    onMove = undefined,
    onRemove = undefined,
    moveLabel = 'Move',
  }: {
    slots: readonly LineupSlotView[];
    busy?: boolean;
    /** Move the player in a slot to another slot (reposition/reorder). */
    onMove?: ((slot: LineupSlotView, targetSlot: number) => void) | undefined;
    onRemove?: ((slot: LineupSlotView) => void) | undefined;
    moveLabel?: string;
  } = $props();
</script>

<div class="lineup" role="list" aria-label="Your five">
  {#each slots as slot (slot.slotIndex)}
    <article class="slot" role="listitem" data-filled={slot.candidate !== null || undefined}>
      <p class="slot-req">{slot.requirement}<span class="slot-label">{slot.label}</span></p>
      {#if slot.displayName !== null}
        <div class="slot-player">
          <PlayerPortrait
            displayName={slot.displayName}
            playerId={slot.playerId ?? undefined}
            playerVersionId={slot.playerVersionId ?? undefined}
            size="lg"
            decorative
          />
          <div class="min-w-0">
            <p class="slot-name">{slot.displayName}</p>
            {#if slot.candidate}
              <p class="slot-meta">{slot.candidate.positionsLabel} · {slot.candidate.seasonKey} · OVR {slot.candidate.overall}</p>
            {/if}
          </div>
        </div>
        {#if onMove || onRemove}
          <div class="slot-actions">
            {#if onMove && slot.candidate}
              {#each legalSlotsForPositions(slot.candidate.positions).filter((s) => s !== slot.slotIndex) as target (target)}
                <Button
                  variant="chip"
                  size="sm"
                  disabled={busy}
                  onclick={() => onMove?.(slot, target)}
                  aria-label={`${moveLabel} ${slot.displayName} to ${slots[target]?.requirement}`}
                >
                  → {slots[target]?.requirement}
                </Button>
              {/each}
            {/if}
            {#if onRemove}
              <Button variant="chip" size="sm" disabled={busy} onclick={() => onRemove?.(slot)} aria-label={`Remove ${slot.displayName}`}
                >Remove</Button
              >
            {/if}
          </div>
        {/if}
      {:else}
        <p class="slot-empty">Empty — pick a {slot.requirement}.</p>
      {/if}
    </article>
  {/each}
</div>

<style>
  .lineup {
    display: grid;
    gap: 0.625rem;
    grid-template-columns: repeat(auto-fit, minmax(10.5rem, 1fr));
  }
  .slot {
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-panel-radius);
    padding: 0.75rem;
    background: var(--color-surface-1);
    min-width: 0;
  }
  .slot[data-filled] {
    border-color: color-mix(in oklab, var(--mode-accent, var(--color-primary)) 45%, var(--color-line-soft));
  }
  .slot-req {
    margin: 0;
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 1.125rem;
  }
  .slot-label {
    display: block;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--color-muted-foreground);
    letter-spacing: 0.04em;
  }
  .slot-player {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    margin-top: 0.5rem;
    min-width: 0;
  }
  .slot-name {
    margin: 0;
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .slot-meta {
    margin: 0.125rem 0 0;
    color: var(--color-muted-foreground);
    font-size: 0.8125rem;
  }
  .slot-empty {
    color: var(--color-muted-foreground);
    margin: 0.5rem 0 0;
    font-size: 0.9375rem;
  }
  .slot-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    margin-top: 0.625rem;
  }
</style>
