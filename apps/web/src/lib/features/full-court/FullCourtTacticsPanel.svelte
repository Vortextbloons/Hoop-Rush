<script lang="ts">
  import type { FullCourtTactics, SimulationPlayer } from '@hoop-rush/data-contracts';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import {
    fullCourtTacticsSummary,
    historicalThreePointShare,
  } from './full-court-coaching-presenter.ts';
  import type { FullCourtShotEmphasis } from './full-court-coaching-editor.ts';

  const PACE_OPTIONS = [
    { value: 'slow', label: 'Slow' },
    { value: 'balanced', label: 'Balanced' },
    { value: 'fast', label: 'Fast' },
  ] as const satisfies readonly { value: FullCourtTactics['pace']; label: string }[];
  const OFFENSE_OPTIONS = [
    { value: 'balanced', label: 'Balanced' },
    { value: 'perimeter', label: 'Perimeter' },
    { value: 'interior', label: 'Interior' },
  ] as const satisfies readonly { value: FullCourtShotEmphasis; label: string }[];
  const DEFENSE_OPTIONS = [
    { value: 'balanced', label: 'Balanced' },
    { value: 'pressure', label: 'Pressure' },
    { value: 'protect-paint', label: 'Protect paint' },
  ] as const satisfies readonly { value: FullCourtTactics['defense']; label: string }[];

  let {
    tactics,
    opponent = null,
    leagueThreePointShare = null,
    readOnly = false,
    locked,
    onPace,
    onShotEmphasis,
    onBallMovement,
    onDefense,
  }: {
    tactics: FullCourtTactics;
    opponent?: { displayName: string; roster: readonly SimulationPlayer[] } | null;
    leagueThreePointShare?: number | null;
    readOnly?: boolean;
    locked: boolean;
    onPace: (pace: FullCourtTactics['pace']) => void;
    onShotEmphasis: (offense: FullCourtShotEmphasis) => void;
    onBallMovement: (enabled: boolean) => void;
    onDefense: (defense: FullCourtTactics['defense']) => void;
  } = $props();

  const opponentThreePointShare = $derived(
    opponent === null ? null : historicalThreePointShare(opponent.roster),
  );
  const opponentThreePointRead = $derived(
    opponentThreePointShare === null || leagueThreePointShare === null
      ? null
      : Math.round(opponentThreePointShare) - Math.round(leagueThreePointShare),
  );
</script>

<Panel as="section" padding="sm" aria-label="Style">
  <SectionHeading
    level={4}
    size="sm"
    title="Team tactics"
    description={fullCourtTacticsSummary(tactics)}
  />
  <div class="mt-3 grid gap-2">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <span class="text-sm font-semibold">Pace</span>
      <SegmentedControl
        label="Pace"
        value={tactics.pace}
        options={PACE_OPTIONS.map((option) => ({ ...option, disabled: locked }))}
        onchange={onPace}
      />
    </div>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <span class="text-sm font-semibold">Shot emphasis</span>
      <SegmentedControl
        label="Shot emphasis"
        value={tactics.offense === 'ball-movement' ? 'balanced' : tactics.offense}
        options={OFFENSE_OPTIONS.map((option) => ({ ...option, disabled: locked }))}
        onchange={onShotEmphasis}
      />
    </div>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <label class="flex items-start gap-2">
        <input
          type="checkbox"
          class="mt-1 accent-primary"
          disabled={locked}
          checked={tactics.ballMovement === true || tactics.offense === 'ball-movement'}
          onchange={(event) => onBallMovement(event.currentTarget.checked)}
        />
        <span>
          <span class="block text-sm font-semibold">Move the ball</span>
          <span class="text-xs text-muted-foreground"
            >More passing and assists, with more turnover risk.</span
          >
        </span>
      </label>
    </div>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <span class="text-sm font-semibold">Defense</span>
      <SegmentedControl
        label="Defense"
        value={tactics.defense}
        options={DEFENSE_OPTIONS.map((option) => ({ ...option, disabled: locked }))}
        onchange={onDefense}
      />
    </div>
  </div>
  <p class="mt-2 text-xs text-muted-foreground">
    {tactics.defense === 'pressure'
      ? 'Force more steals at the cost of energy and defensive rebounds.'
      : tactics.defense === 'protect-paint'
        ? 'Give up more outside shots to protect the rim and secure rebounds.'
        : 'Use each player’s usual defensive tendencies.'}
  </p>
  {#if !readOnly && opponent !== null && opponentThreePointShare !== null}
    <p class="mt-1 text-xs text-muted-foreground">
      {opponent.displayName} &middot; {Math.round(opponentThreePointShare)}% historical three-point
      share
      {#if opponentThreePointRead !== null}
        {#if opponentThreePointRead === 0}
          &middot; matches the league average
        {:else}
          &middot; {Math.abs(opponentThreePointRead)} pts
          {opponentThreePointRead > 0 ? 'above' : 'below'} the league average
        {/if}
      {/if}
    </p>
  {/if}
</Panel>
