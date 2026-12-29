<script lang="ts">
  import type {
    DraftDuelCard,
    HoopRushManifest,
    PlayersIndexEntry,
  } from '@hoop-rush/data-contracts';
  import type { LineupRepositionMove, LineupRepositionPlan } from '@hoop-rush/engine';
  import { canPlay, slotRequirement } from '@hoop-rush/engine';
  import { ArrowRight, Check, Lock, Plus } from '@lucide/svelte';
  import { Dialog } from 'bits-ui';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import PositionOptionRow from '#lib/components/PositionOptionRow.svelte';
  import { initialsOf } from '#lib/branding.js';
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
  import PlayerFace from '#lib/components/PlayerFace.svelte';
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
    card = null,
    roster = [],
    legalSlots = null,
    moving = false,
    moveLabels = {},
    onplace = undefined,
    onplaceSlot = undefined,
    onclose,
  }: {
    player?: IndexRow | null;
    slots?: (IndexRow | null)[];
    manifest?: HoopRushManifest | null;
    presentation?: DraftPresentation | null;
    allowDisplacement?: boolean;
    /** Duel mode (DraftDuelCard subject). Supplying `legalSlots` selects it. */
    card?: DraftDuelCard | null;
    roster?: (DraftDuelCard | null)[];
    legalSlots?: number[] | null;
    moving?: boolean;
    moveLabels?: Record<number, string>;
    onplace?: (player: IndexRow, slotIndex: number) => void;
    onplaceSlot?: (slotIndex: number) => void;
    onclose: () => void;
  } = $props();

  /** Duel callers pass `legalSlots` (possibly empty); classic callers omit it. */
  const isDuel = $derived(legalSlots !== null);
  const open = $derived(isDuel ? card !== null : player !== null);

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
  function toneOf(state: PickerOption['state']): 'open' | 'move' | 'self' | 'muted' {
    if (state === 'open') return 'open';
    if (state === 'displace' || state === 'swap') return 'move';
    if (state === 'self') return 'self';
    return 'muted';
  }

  type DuelOption = {
    index: number;
    label: string;
    incumbent: DraftDuelCard | null;
    state: 'open' | 'move' | 'occupied' | 'cant-play' | 'unsafe' | 'self';
    ariaLabel: string;
  };
  const duelOptions = $derived.by((): DuelOption[] => {
    const subject = card;
    if (!subject) return [];
    const legal = legalSlots ?? [];
    return SLOT_INDEXES.map((index) => {
      const label = SLOT_LABELS[index];
      const slotName = `${SLOT_NAMES[index]} slot ${index + 1}`;
      const incumbent = roster[index] ?? null;
      if (incumbent?.playerVersionId === subject.playerVersionId) {
        return {
          index,
          label,
          incumbent,
          state: 'self' as const,
          ariaLabel: `${subject.displayName} already at ${slotName}`,
        };
      }
      if (!canPlay(subject.positions, slotRequirement(index))) {
        return {
          index,
          label,
          incumbent,
          state: 'cant-play' as const,
          ariaLabel: `${subject.displayName} cannot play ${slotName}`,
        };
      }
      if (legal.includes(index)) {
        if (incumbent) {
          return {
            index,
            label,
            incumbent,
            state: 'move' as const,
            ariaLabel: `Move ${subject.displayName} to ${slotName}, moving ${incumbent.displayName}`,
          };
        }
        return {
          index,
          label,
          incumbent: null,
          state: 'open' as const,
          ariaLabel: `${moving ? 'Move' : 'Place'} ${subject.displayName} at ${slotName}`,
        };
      }
      if (incumbent) {
        return {
          index,
          label,
          incumbent,
          state: 'occupied' as const,
          ariaLabel: `${slotName} is occupied by ${incumbent.displayName}`,
        };
      }
      return {
        index,
        label,
        incumbent: null,
        state: 'unsafe' as const,
        ariaLabel: `Placing ${subject.displayName} at ${slotName} would risk the lineup`,
      };
    });
  });
  const duelInitials = $derived(initialsOf(card?.displayName ?? ''));
  function duelStateText(state: DuelOption['state']): string {
    if (state === 'occupied') return 'Occupied';
    if (state === 'cant-play') return "Can't play";
    if (state === 'self') return 'Current';
    return "Can't complete";
  }
  function duelToneOf(state: DuelOption['state']): 'open' | 'move' | 'self' | 'muted' {
    if (state === 'open') return 'open';
    if (state === 'move') return 'move';
    if (state === 'self') return 'self';
    return 'muted';
  }
  function duelSelectable(state: DuelOption['state']): boolean {
    return state === 'open' || state === 'move';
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
    {#if isDuel}
      {#if card}
        {@const subject = card}
        <div class="flex min-w-0 items-center gap-3">
          {#if manifest && subject.playerExternalId}
            <PlayerFace
              player={{
                playerId: subject.playerId,
                playerExternalId: subject.playerExternalId,
                altIds: null,
              }}
              {manifest}
              size="sm"
              fallbackInitials={duelInitials}
            />
          {:else}
            <span
              class="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-surface-3 font-display text-xs font-extrabold text-muted-foreground"
            >
              {duelInitials}
            </span>
          {/if}
          <div class="min-w-0">
            <Dialog.Title
              class="font-display truncate text-lg font-extrabold tracking-tight uppercase"
            >
              {subject.displayName}
            </Dialog.Title>
            <p class="font-mono text-[10px] text-muted-foreground">
              {subject.seasonKey} · {formatPositions(subject.positions)}
            </p>
          </div>
        </div>
      {/if}
    {:else if player && manifest}
      {@const subject = player}
      <div class="flex min-w-0 items-center gap-3">
        <PlayerFace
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
          <p class="font-mono text-[10px] text-muted-foreground">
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

  {#if isDuel}
    {#if card}
      <p class="mt-3 font-mono text-[10px] tracking-wide text-muted-foreground uppercase">
        {moving ? 'Move to a position' : 'Choose a position'}
      </p>

      <div class="mt-2 flex flex-col gap-2">
        {#each duelOptions as option (option.index)}
          <PositionOptionRow
            slotLabel={option.label}
            ariaLabel={option.ariaLabel}
            disabled={!duelSelectable(option.state)}
            tone={duelToneOf(option.state)}
            incumbent={option.incumbent === null
              ? null
              : {
                  name: option.incumbent.displayName,
                  meta: `${option.incumbent.seasonKey} · ${formatPositions(option.incumbent.positions)}`,
                }}
            emptyLabel={option.state === 'open'
              ? `Open ${option.label} slot`
              : (SLOT_NAMES[option.index] ?? '')}
            onSelect={() => onplaceSlot?.(option.index)}
          >
            {#snippet trailing()}
              {#if option.state === 'self'}
                <Check class="h-4 w-4 text-primary" />
                <span class="font-mono text-[10px] tracking-wide uppercase">Current</span>
              {:else if option.state === 'move'}
                <ArrowRight class="h-4 w-4 shrink-0 text-accent" />
                <span class="font-mono text-[10px] tracking-wide uppercase text-accent">
                  {moveLabels[option.index] ?? 'Move'}
                </span>
              {:else if option.state === 'open'}
                <Plus class="h-4 w-4 text-primary" />
              {:else if option.state === 'occupied'}
                <Lock class="h-4 w-4" />
                <span class="font-mono text-[10px] tracking-wide uppercase">Occupied</span>
              {:else}
                <span class="font-mono text-[10px] tracking-wide uppercase">
                  {duelStateText(option.state)}
                </span>
              {/if}
            {/snippet}
          </PositionOptionRow>
        {/each}
      </div>
    {/if}
  {:else if player}
    {@const subject = player}
    <p class="mt-3 font-mono text-[10px] tracking-wide text-muted-foreground uppercase">
      {subjectPlaced ? 'Move to a position' : 'Choose a position'}
    </p>

    <div class="mt-2 flex flex-col gap-2">
      {#each pickerOptions as opt (opt.index)}
        {@const label = SLOT_LABELS[opt.index] ?? ''}
        <PositionOptionRow
          slotLabel={label}
          ariaLabel={opt.ariaLabel}
          disabled={opt.state === 'self' || opt.state === 'blocked' || opt.state === 'cant-play'}
          tone={toneOf(opt.state)}
          incumbent={opt.incumbent === null
            ? null
            : {
                name: opt.incumbent.displayName,
                meta: `${opt.incumbent.seasonKey} · ${formatPositions(opt.incumbent.positionsPlayable)}`,
              }}
          emptyLabel={opt.state === 'open' ? `Open ${label} slot` : (SLOT_NAMES[opt.index] ?? '')}
          onSelect={() => placePlayer(subject, opt.index)}
        >
          {#snippet trailing()}
            {#if opt.state === 'self'}
              <Check class="h-4 w-4 text-primary" />
              <span class="font-mono text-[10px] tracking-wide uppercase">Current</span>
            {:else if opt.state === 'displace' && opt.plan !== null}
              {@const secondaryMoves = secondaryMovesFor(opt.plan, subject.playerId)}
              <ArrowRight class="h-4 w-4 shrink-0 text-accent" />
              <span class="font-mono text-[10px] tracking-wide uppercase text-accent">
                Moves {secondaryMoves.length} player{secondaryMoves.length === 1 ? '' : 's'}:
                {secondaryMoves.map(moveLabel).join(', ')}
              </span>
            {:else if opt.state === 'swap'}
              <ArrowRight class="h-4 w-4 shrink-0 text-accent" />
              <span class="font-mono text-[10px] tracking-wide uppercase text-accent">Swap</span>
            {:else if opt.state === 'blocked'}
              <Lock class="h-4 w-4 shrink-0" />
              <span class="font-mono text-[10px] tracking-wide uppercase">Occupied</span>
            {:else if opt.state === 'cant-play'}
              <span class="font-mono text-[10px] tracking-wide uppercase">Can't play</span>
            {:else}
              <Plus class="h-4 w-4 shrink-0 text-primary" />
            {/if}
          {/snippet}
        </PositionOptionRow>
      {/each}
    </div>
  {/if}
</DialogShell>
