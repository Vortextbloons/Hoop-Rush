<script lang="ts">
  import Button from '../../components/ui/Button.svelte';
  import DialogShell from '../../components/ui/DialogShell.svelte';
  import PlayerPortrait from '../../components/basketball/PlayerPortrait.svelte';
  import { SLOT_LABELS, type CandidateRow, type SlotIndex } from './arcade-view-models.ts';

  let {
    open = $bindable(false),
    candidate = null,
    occupied = new Set(),
    busy = false,
    onPick,
  }: {
    open?: boolean;
    candidate?: CandidateRow | null;
    occupied?: ReadonlySet<number>;
    busy?: boolean;
    onPick: (slotIndex: SlotIndex) => void;
  } = $props();
</script>

<DialogShell bind:open title={candidate ? `Put ${candidate.displayName} where?` : 'Choose a slot'} size="sm">
  {#if candidate}
    <div class="who">
      <PlayerPortrait
        displayName={candidate.displayName}
        playerId={candidate.playerId}
        playerVersionId={candidate.playerVersionId}
        size="lg"
        decorative
      />
      <p>
        <strong>{candidate.displayName}</strong><br /><span class="muted"
          >{candidate.positionsLabel} · {candidate.seasonKey} · OVR {candidate.overall}</span
        >
      </p>
    </div>
    <div class="slots">
      {#each [0, 1, 2, 3, 4] as i (i)}
        {@const legal = candidate.legalSlots.includes(i as SlotIndex)}
        {@const taken = occupied.has(i)}
        {@const disabled = !legal || taken}
        <Button
          tone="primary"
          disabled={disabled || busy}
          aria-disabled={disabled || undefined}
          title={taken ? 'Slot already filled' : legal ? '' : 'This player cannot play here'}
          onclick={() => onPick(i as SlotIndex)}
        >
          {SLOT_LABELS[i]} ({['PG', 'SG', 'SF', 'PF', 'C'][i]}){taken ? ' — filled' : legal ? '' : " — can't play"}
        </Button>
      {/each}
    </div>
  {/if}
</DialogShell>

<style>
  .who {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-bottom: 1rem;
  }
  .who p {
    margin: 0;
  }
  .muted {
    color: var(--color-muted-foreground);
  }
  .slots {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
</style>
