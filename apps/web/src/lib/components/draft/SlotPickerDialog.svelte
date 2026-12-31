<script lang="ts">
  import type { HoopRushManifest, PlayersIndexEntry } from '@hoop-rush/data-contracts';
  import type { LineupRepositionMove, LineupRepositionPlan } from '@hoop-rush/engine';
  import { Dialog } from 'bits-ui';
  import DraftSlotConfirmRow from '#lib/components/basketball/draft/DraftSlotConfirmRow.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import {
    ratingBadges,
    type DraftPresentation,
    type RatingBadgeLabel,
  } from '#lib/draft-presentation.js';
  import {
    SLOT_INDEXES,
    SLOT_LABELS,
    SLOT_NAMES,
    canFillSlot,
    planPlayerMove,
  } from '#lib/draft-slots.js';
  import { formatPositions } from '#lib/player-positions.js';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  type IndexRow = PlayersIndexEntry;
  const BADGE_TITLES: Record<RatingBadgeLabel, string> = {
    O: 'Overall',
  };
  let {
    player = null,
    slots = [],
    manifest = null,
    presentation = null,
    allowDisplacement = false,
    onplace = undefined,
    onclose,
  }: {
    player?: IndexRow | null;
    slots?: (IndexRow | null)[];
    manifest?: HoopRushManifest | null;
    presentation?: DraftPresentation | null;
    allowDisplacement?: boolean;
    onplace?: (player: IndexRow, slotIndex: number) => void;
    onclose: () => void;
  } = $props();

  const open = $derived(player !== null);

  type PickerOption = {
    index: number;
    incumbent: IndexRow | null;
    state: 'open' | 'self' | 'displace' | 'swap' | 'blocked' | 'cant-play';
    plan: LineupRepositionPlan | null;
    ariaLabel: string;
  };
  function secondaryMovesFor(
    plan: LineupRepositionPlan | null,
    subjectPlayerId: string,
  ): LineupRepositionMove[] {
    return plan?.moves.filter((move) => move.playerId !== subjectPlayerId) ?? [];
  }
  function moveLabel(move: LineupRepositionMove): string {
    const movedPlayer = slots.find((candidate) => candidate?.playerId === move.playerId);
    return `${movedPlayer?.displayName ?? move.playerId} → ${SLOT_LABELS[move.toSlot]}`;
  }
  const pickerOptions = $derived.by((): PickerOption[] => {
    const subject = player;
    if (!subject) return [];
    const subjectSlot = slots.findIndex((p) => p !== null && p.playerId === subject.playerId);
    return SLOT_INDEXES.map((i) => {
      const incumbent = slots[i] ?? null;
      const slotName = `${SLOT_NAMES[i]} slot ${i + 1}`;
      if (!canFillSlot(subject, i)) {
        return {
          index: i,
          incumbent,
          state: 'cant-play',
          plan: null,
          ariaLabel: `${subject.displayName} cannot play ${slotName}`,
        };
      }
      const plan = planPlayerMove(slots, subject, i);
      const secondaryMoves = secondaryMovesFor(plan, subject.playerId);
      if (!incumbent) {
        return {
          index: i,
          incumbent: null,
          state: 'open',
          plan,
          ariaLabel: `Place ${subject.displayName} at ${slotName}`,
        };
      }
      if (incumbent.playerId === subject.playerId) {
        return {
          index: i,
          incumbent,
          state: 'self',
          plan,
          ariaLabel: `${subject.displayName} already at ${slotName}`,
        };
      }
      if (allowDisplacement && plan !== null) {
        return {
          index: i,
          incumbent,
          state: 'displace',
          plan,
          ariaLabel: `Place ${subject.displayName} at ${slotName}, moving ${secondaryMoves.map(moveLabel).join(', ')}`,
        };
      }
      if (!allowDisplacement && subjectSlot !== -1 && plan !== null && plan.moves.length <= 2) {
        return {
          index: i,
          incumbent,
          state: 'swap',
          plan,
          ariaLabel: `Swap ${subject.displayName} with ${incumbent.displayName} at ${slotName}`,
        };
      }
      return {
        index: i,
        incumbent,
        state: 'blocked',
        plan: null,
        ariaLabel: `${slotName} occupied by ${incumbent.displayName}`,
      };
    });
  });
  const subjectPlaced = $derived.by(() => {
    const subject = player;
    return subject !== null && slots.some((slot) => slot?.playerId === subject.playerId);
  });
  function placePlayer(subject: IndexRow, slotIndex: number) {
    onplace?.(subject, slotIndex);
  }
</script>

<DialogShell
  {open}
  onOpenChange={(next) => {
    if (!next) onclose();
  }}
  size="sm"
  grabHandle
  closeLabel="Cancel"
  contentClass="max-h-[92dvh] overscroll-contain"
>
  {#snippet header()}
    {#if player && manifest}
      {@const subject = player}
      <div class="flex min-w-0 items-center gap-3">
        <PlayerPortrait
          player={subject}
          {manifest}
          size="sm"
          fallbackInitials={subject.firstName[0]! + subject.lastName[0]!}
        />
        <div class="min-w-0">
          <Dialog.Title
            class="font-display truncate text-lg font-extrabold tracking-tight uppercase"
          >
            {subject.displayName}
          </Dialog.Title>
          <p class="font-mono text-[11px] text-muted-foreground">
            {subject.seasonKey} · {formatPositions(subject.positionsPlayable)}
            {#if presentation !== null}
              {#each ratingBadges(subject, presentation) as badge (badge.label)}
                <span class="rounded bg-surface-3 px-1.5 py-0.5" title={BADGE_TITLES[badge.label]}>
                  · {`${badge.label} ${badge.value}`}
                </span>
              {/each}
            {/if}
          </p>
        </div>
      </div>
    {/if}
  {/snippet}

  {#if player}
    {@const subject = player}
    <p class="mt-3 font-mono text-[11px] tracking-wide text-muted-foreground uppercase">
      {subjectPlaced ? 'Move to a position' : 'Choose a position'}
    </p>

    <div class="mt-2 flex flex-col gap-2">
      {#each pickerOptions as opt (opt.index)}
        {@const label = SLOT_LABELS[opt.index] ?? ''}
        {@const secondaryMoves = secondaryMovesFor(opt.plan, subject.playerId)}
        <DraftSlotConfirmRow
          slotLabel={label}
          state={opt.state}
          ariaLabel={opt.ariaLabel}
          incumbent={opt.incumbent === null
            ? null
            : {
                name: opt.incumbent.displayName,
                meta: `${opt.incumbent.seasonKey} · ${formatPositions(opt.incumbent.positionsPlayable)}`,
              }}
          emptyLabel={opt.state === 'open' ? `Open ${label} slot` : (SLOT_NAMES[opt.index] ?? '')}
          movesLabel={opt.state === 'displace' && opt.plan !== null
            ? `Moves ${secondaryMoves.length} player${secondaryMoves.length === 1 ? '' : 's'}: ${secondaryMoves.map(moveLabel).join(', ')}`
            : null}
          onSelect={() => placePlayer(subject, opt.index)}
        />
      {/each}
    </div>
  {/if}
</DialogShell>
