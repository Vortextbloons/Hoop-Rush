<script lang="ts">
  import type { CapRushSourcePlayer, SimulationPlayer } from '@hoop-rush/data-contracts';
  import { fullCourtLineupFitReport } from '@hoop-rush/engine';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import FullCourtMinutesBoard from './FullCourtMinutesBoard.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import {
    FULL_COURT_MINUTE_TOTAL,
    fullCourtMinuteSummary,
    fullCourtRotationSummary,
    type FullCourtCoachingDraft,
    type FullCourtRotationMode,
    type FullCourtTeamMinutesView,
  } from './full-court-coaching-presenter.ts';
  import { LINEUP_FINDING_LABELS } from './full-court-scout-labels';

  let {
    draft,
    minutes,
    displayedMinutes,
    minutesTone,
    minutesGap,
    editingRotation,
    readOnly,
    locked,
    hasStaggerScorers,
    scoutedRoster = null,
    lockedMinutes,
    art = null,
    roster,
    onOpenPlayer,
    activeWorkspace,
    onRotationModeChange,
    onStaggerStarsChange,
    onMinutesChange,
    onToggleMinuteLock,
    onSitPlayer,
    onSelectStarter,
    onToggleClosingFive,
    onClosingFiveChange,
    onAutofillMinutes,
    onRebalanceMinutes,
  }: {
    draft: FullCourtCoachingDraft;
    minutes: FullCourtTeamMinutesView;
    displayedMinutes: number;
    minutesTone: (under: 'accent' | 'neutral') => 'positive' | 'negative' | 'accent' | 'neutral';
    minutesGap: number;
    editingRotation: boolean;
    readOnly: boolean;
    locked: boolean;
    hasStaggerScorers: boolean;
    scoutedRoster?: readonly CapRushSourcePlayer[] | null;
    lockedMinutes: readonly string[];
    art?: FullCourtArt | null;
    roster: readonly SimulationPlayer[];
    onOpenPlayer?: (playerId: string) => void;
    activeWorkspace: 'plan' | 'rotation';
    onRotationModeChange: (mode: FullCourtRotationMode) => void;
    onStaggerStarsChange: (enabled: boolean) => void;
    onMinutesChange: (playerId: string, minutes: number) => void;
    onToggleMinuteLock: (playerId: string) => void;
    onSitPlayer: (playerId: string) => void;
    onSelectStarter: (slot: number, playerId: string) => void;
    onToggleClosingFive?: (enabled: boolean) => void;
    onClosingFiveChange: (playerIds: string[]) => void;
    onAutofillMinutes: () => void;
    onRebalanceMinutes: () => void;
  } = $props();

  const ROTATION_OPTIONS = [
    { value: 'automatic', label: 'Staff plan' },
    { value: 'custom', label: 'My plan' },
  ] as const satisfies readonly { value: FullCourtRotationMode; label: string }[];
  const rotationSummary = $derived(fullCourtRotationSummary(minutes));
  const minuteGroups = $derived([
    { label: 'Starters', rows: minutes.starters, total: minutes.starterMinutes },
    { label: 'Bench', rows: minutes.bench, total: minutes.benchMinutes },
  ]);
  function lineupStrengths(playerIds: readonly string[]) {
    return scoutedRoster === null
      ? []
      : fullCourtLineupFitReport(
          scoutedRoster.filter((player) => playerIds.includes(player.playerId)),
        ).strengths;
  }
  const starterStrengths = $derived(lineupStrengths(draft.startingFive));
</script>

<div
  id="coaching-panel-rotation"
  role="tabpanel"
  aria-labelledby="coaching-tab-rotation"
  class={activeWorkspace === 'rotation' ? 'mt-3 grid gap-3' : 'hidden'}
>
  <Panel as="section" padding="sm" aria-label="Lineup and minutes">
    <SectionHeading level={4} size="sm" title="Lineup and minutes">
      {#snippet actions()}
        {#if readOnly}
          <Badge tone={editingRotation ? 'primary' : 'neutral'}>
            {editingRotation ? 'My plan' : 'Staff plan'}
          </Badge>
        {:else}
          <SegmentedControl
            label="Rotation source"
            value={draft.rotationMode}
            options={ROTATION_OPTIONS.map((option) => ({
              ...option,
              disabled: locked,
            }))}
            onchange={onRotationModeChange}
          />
        {/if}
      {/snippet}
    </SectionHeading>

    <StatGrid columns={4} mobile={2} class="mt-3">
      {#each [{ label: 'Players used', value: rotationSummary.rows.length, note: `${displayedMinutes} planned minutes` }, { label: 'Heavy-minute players', value: rotationSummary.heavyCount, note: '40 or more planned minutes' }, { label: 'Fatigue-capped', value: rotationSummary.cappedCount, note: rotationSummary.cappedCount === 0 ? 'Targets hold up' : 'Projected 3+ min below target' }, { label: 'Availability', value: rotationSummary.headline, note: rotationSummary.note }] as tile (tile.label)}
        <StatTile label={tile.label} size="sm" surface="tile" value={tile.value} note={tile.note} />
      {/each}
    </StatGrid>

    {#if !readOnly}
      <label class="flex items-start gap-2">
        <input
          type="checkbox"
          class="mt-0.5 size-4 shrink-0 accent-primary"
          checked={draft.staggerStars}
          disabled={locked}
          onchange={(event) => onStaggerStarsChange(event.currentTarget.checked)}
        />
        <span class="min-w-0">
          <span class="block text-sm font-semibold">Stagger stars</span>
          <span class="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
            Keep at least one primary or secondary option on the floor when available. Foul-outs,
            injuries, and exhaustion still take priority.
          </span>
          {#if !hasStaggerScorers}
            <span class="mt-1 block text-[11px] font-semibold text-accent">
              Assign a primary or secondary option to use this preference.
            </span>
          {/if}
        </span>
      </label>
    {/if}
    {#if starterStrengths.length > 0}
      <div class="mt-3 flex flex-wrap gap-1.5" aria-label="Starting five strengths">
        {#each starterStrengths as strength (strength.code)}
          <Badge tone="neutral">
            Starting five · {LINEUP_FINDING_LABELS[strength.code]}
          </Badge>
        {/each}
      </div>
    {/if}

    <div class="mt-4 border-t border-line-soft pt-3" aria-label="Minutes" role="group">
      <SectionHeading level={4} size="sm" title="Minutes">
        {#snippet actions()}
          {#if !readOnly && editingRotation}
            <Button tone="secondary" size="sm" disabled={locked} onclick={onAutofillMinutes}>
              Autofill minutes
            </Button>
            <Button
              tone="secondary"
              size="sm"
              disabled={locked || minutesGap === 0}
              onclick={() => {
                onRebalanceMinutes();
              }}
            >
              Rebalance minutes
            </Button>
          {/if}
          <Badge tone={minutesTone('neutral')}>
            {displayedMinutes} / {FULL_COURT_MINUTE_TOTAL} min
          </Badge>
        {/snippet}
      </SectionHeading>
      {#if !editingRotation && !readOnly}
        <p class="mt-1 text-[11px] leading-snug text-muted-foreground">
          The staff plan is active. Switch to <strong>My plan</strong> to edit starters, minutes, and
          the closing five.
        </p>
      {/if}
      <FullCourtMinutesBoard
        groups={minuteGroups}
        summary={fullCourtMinuteSummary(displayedMinutes)}
        {displayedMinutes}
        locked={locked || !editingRotation}
        readOnly={readOnly || !editingRotation}
        lockedIds={lockedMinutes}
        {art}
        {onOpenPlayer}
        onMinutes={onMinutesChange}
        onToggleLock={onToggleMinuteLock}
        onSit={onSitPlayer}
        {roster}
        {onSelectStarter}
        closingFive={draft.closingFive}
        onToggleClosingFive={editingRotation ? onToggleClosingFive : undefined}
        {onClosingFiveChange}
      />
    </div>
  </Panel>
</div>
