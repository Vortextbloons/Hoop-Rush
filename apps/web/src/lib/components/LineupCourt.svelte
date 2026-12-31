<script
  lang="ts"
  generics="T extends Pick<PeakPlayerSeason, 'playerId' | 'displayName' | 'firstName' | 'lastName' | 'playerExternalId' | 'altIds'>"
>
  import Button from '#lib/components/ui/Button.svelte';
  import type { HoopRushManifest, PeakPlayerSeason } from '@hoop-rush/data-contracts';
  import PlayerPortrait from './basketball/PlayerPortrait.svelte';
  import IconButton from './ui/IconButton.svelte';
  import CourtCanvas from './basketball/CourtCanvas.svelte';
  import { SLOT_LABELS } from '#lib/player-positions.js';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  let {
    slots,
    manifest,
    ready,
    allowRemove = true,
    onmove,
    onremove,
  }: {
    slots: (T | null)[];
    manifest: HoopRushManifest;
    ready: boolean;
    allowRemove?: boolean;
    onmove: (player: T) => void;
    onremove: (index: number) => void;
  } = $props();
  const filledCount = $derived(slots.filter((p) => p !== null).length);
  let announcement = $state('');
  let previousSlots: (string | null)[] | null = null;
  $effect(() => {
    const current = slots.map((player) => (player ? player.playerId : null));
    if (previousSlots === null) {
      previousSlots = current;
      return;
    }
    const moved = current.findIndex(
      (playerId, index) =>
        playerId !== null &&
        playerId !== previousSlots![index] &&
        previousSlots!.includes(playerId),
    );
    if (moved >= 0) {
      const playerId = current[moved]!;
      const from = previousSlots.indexOf(playerId);
      const player = slots[moved];
      if (player && from >= 0) {
        announcement = `Moved ${player.displayName} from ${SLOT_LABELS[from]} to ${SLOT_LABELS[moved]}.`;
      }
    } else {
      const added = current.findIndex(
        (playerId, index) => playerId !== null && previousSlots![index] === null,
      );
      const removed = previousSlots.findIndex(
        (playerId, index) => playerId !== null && current[index] === null,
      );
      if (added >= 0 && slots[added]) {
        announcement = `Placed ${slots[added]!.displayName} at ${SLOT_LABELS[added]}.`;
      } else if (removed >= 0) {
        announcement = `Removed player from ${SLOT_LABELS[removed]}.`;
      }
    }
    previousSlots = current;
  });
</script>

<div id="your-five" class="scroll-mt-4 px-0 sm:px-0">
  <p class="sr-only" role="status" aria-live="polite">{announcement}</p>
  <SectionHeading class="px-3 py-2.5 sm:px-1 sm:py-3" title="Your five" size="sm" align="center">
    {#snippet actions()}
      <span
        class="shrink-0 font-mono text-[11px] tracking-[0.14em] text-muted-foreground uppercase"
      >
        {filledCount}/5
      </span>
    {/snippet}
  </SectionHeading>
  <div class="px-1.5 sm:p-3">
    <CourtCanvas
      ariaLabel="Your five on the court"
      slotIdPrefix="court-slot-"
      style="--court-radius-mobile: 0; --court-min-height-lg: 480px"
    >
      {#snippet slot({ index, label })}
        {@const player = slots[index] ?? null}
        {#if player}
          <span class="relative block">
            <Button
              variant="surface"
              aria-label={`Move ${player.displayName} to another position`}
              onclick={() => onmove(player)}
              class="block h-14 w-14 rounded-full border-[3px] border-white/90 bg-[#20242c] shadow-[0_6px_16px_rgba(35,19,5,0.3)] outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring lg:h-16 lg:w-16"
            >
              <PlayerPortrait
                {player}
                {manifest}
                size="court"
                fallbackInitials={player.firstName[0]! + player.lastName[0]!}
              />
            </Button>
            <span
              class="absolute top-[-4px] left-[-6px] rounded bg-primary px-1 py-px font-mono text-[11px] font-bold text-primary-foreground"
            >
              {label}
            </span>
            {#if allowRemove}
              <IconButton
                label={`Remove ${player.displayName}`}
                onclick={() => onremove(index)}
                class="absolute bottom-[calc(100%+4px)] left-1/2 z-10 min-h-11 min-w-11 -translate-x-1/2 border-border bg-background text-sm font-bold shadow-md"
              >
                ×
              </IconButton>
            {/if}
          </span>
          <span class="slot-name">{player.displayName}</span>
        {:else}
          <span
            class="grid h-14 w-14 place-items-center rounded-full border-2 border-dashed border-white/80 font-display text-xl font-bold text-white/80 lg:h-16 lg:w-16"
          >
            +
          </span>
          <span class="slot-name">Open {label}</span>
        {/if}
      {/snippet}
    </CourtCanvas>
  </div>
</div>

<style>
  .slot-name {
    display: block;
    margin-top: 5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: #241406;
    font-family: var(--font-display);
    font-size: 11px;
    font-weight: 800;
    line-height: 1.1;
  }
  @media (min-width: 640px) {
    .slot-name {
      font-size: 11px;
    }
  }
</style>
