<script lang="ts">
  import type {
    FullCourtBlueprint,
    FullCourtCoachingPlan,
    FullCourtTactics,
    SimulationPlayer,
  } from '@hoop-rush/data-contracts';
  import type { SaveFullCourtBlueprintOptions } from '@hoop-rush/application/full-court';
  import type { FullCourtBlueprintBindingPreview } from '@hoop-rush/engine';
  import { Hand, Send, Target } from '@lucide/svelte';
  import type { LucideIcon } from '@lucide/svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import FullCourtBlueprintPicker from './FullCourtBlueprintPicker.svelte';
  import FullCourtHierarchyCards from './FullCourtHierarchyCards.svelte';
  import FullCourtRoleCards from './FullCourtRoleCards.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import {
    FULL_COURT_DEFENSE_LABELS,
    FULL_COURT_OFFENSE_LABELS,
    FULL_COURT_PACE_LABELS,
    activeRotationForBlueprint,
    fullCourtPassingReadSummaries,
    fullCourtTacticsSummary,
    historicalThreePointShare,
    type FullCourtCoachingDraft,
    type FullCourtOffensiveHierarchyDraft,
  } from './full-court-coaching-presenter.ts';

  type PlaymakingRole = 'handler' | 'target0' | 'target1';

  let {
    draft,
    roster,
    defaultRotation,
    art = null,
    locked,
    readOnly,
    opponent = null,
    leagueThreePointShare = null,
    activeWorkspace,
    readHandler = $bindable(),
    hasStaggerScorers,
    onPaceChange,
    onDefenseChange,
    onShotEmphasisChange,
    onBallMovementChange,
    onApplyTactics,
    onApplyBlueprint,
    onHierarchyRoleChange,
    onPlaymakingRoleChange,
    onListBlueprints,
    onSaveBlueprint,
    onRemoveBlueprint,
  }: {
    draft: FullCourtCoachingDraft;
    roster: readonly SimulationPlayer[];
    defaultRotation: NonNullable<FullCourtCoachingPlan['rotation']>;
    art?: FullCourtArt | null;
    locked: boolean;
    readOnly: boolean;
    opponent?: { displayName: string; roster: readonly SimulationPlayer[] } | null;
    leagueThreePointShare?: number | null;
    activeWorkspace: 'plan' | 'rotation';
    readHandler?: string;
    hasStaggerScorers: boolean;
    onPaceChange: (value: string) => void;
    onDefenseChange: (value: string) => void;
    onShotEmphasisChange: (value: string) => void;
    onBallMovementChange: (enabled: boolean) => void;
    onApplyTactics: (tactics: FullCourtTactics, label: string) => void;
    onApplyBlueprint: (
      blueprint: FullCourtBlueprint,
      preview: FullCourtBlueprintBindingPreview,
    ) => void;
    onHierarchyRoleChange: (
      role: keyof FullCourtOffensiveHierarchyDraft,
      playerId: string | null,
    ) => void;
    onPlaymakingRoleChange: (role: PlaymakingRole, playerId: string | null) => void;
    onListBlueprints?: () => Promise<FullCourtBlueprint[]>;
    onSaveBlueprint?: (
      name: string,
      tactics: FullCourtTactics,
      options?: SaveFullCourtBlueprintOptions,
    ) => Promise<FullCourtBlueprint>;
    onRemoveBlueprint?: (name: string) => Promise<void>;
  } = $props();

  const labelOptions = (labels: Readonly<Record<string, string>>) =>
    Object.entries(labels).map(([value, label]) => ({ value, label }));
  const PACE_OPTIONS = labelOptions(FULL_COURT_PACE_LABELS);
  const OFFENSE_OPTIONS = labelOptions(FULL_COURT_OFFENSE_LABELS).filter(
    (option) => option.value !== 'ball-movement',
  );
  const DEFENSE_OPTIONS = labelOptions(FULL_COURT_DEFENSE_LABELS);
  const HIERARCHY_ROLES = [
    { key: 'primaryPlayerId', label: 'Primary option' },
    { key: 'secondaryPlayerId', label: 'Second option' },
    { key: 'floorGeneralPlayerId', label: 'Floor general' },
  ] as const satisfies readonly {
    key: keyof FullCourtOffensiveHierarchyDraft;
    label: string;
  }[];
  const PLAYMAKING_ROLES = [
    {
      key: 'handler',
      label: 'Ball handler',
      hint: 'Runs the offense and looks for the first passing target.',
      icon: Hand,
      emptyText: 'Choose a player',
    },
    {
      key: 'target0',
      label: 'Top passing target',
      hint: 'Gets the strongest preference when the handler looks to pass.',
      disabledHint: 'Choose a ball handler first.',
      icon: Target,
      emptyText: 'Use player tendencies',
    },
    {
      key: 'target1',
      label: 'Second passing target',
      hint: 'The fallback read when the top target is covered.',
      disabledHint: 'Choose a top passing target first.',
      icon: Send,
      emptyText: 'Use player tendencies',
    },
  ] as const satisfies readonly {
    key: PlaymakingRole;
    label: string;
    hint: string;
    disabledHint?: string;
    icon: LucideIcon;
    emptyText: string;
  }[];
  const ballMovementOn = $derived(
    draft.tactics.ballMovement === true || draft.tactics.offense === 'ball-movement',
  );
  const defenseHint = $derived(
    draft.tactics.defense === 'pressure'
      ? 'Force more steals at the cost of energy and defensive rebounds.'
      : draft.tactics.defense === 'protect-paint'
        ? 'Give up more outside shots to protect the rim and secure rebounds.'
        : "Use each player's usual defensive tendencies.",
  );
  const blueprintRotation = $derived(activeRotationForBlueprint(draft, defaultRotation));
  const passingReadSummaries = $derived(fullCourtPassingReadSummaries(draft, roster));
  const reads = $derived(draft.passingReads?.[readHandler ?? ''] ?? []);
  const playmakingValues = $derived<Partial<Record<PlaymakingRole, string | null>>>({
    handler: !readHandler ? null : readHandler,
    target0: reads[0] ?? null,
    target1: reads[1] ?? null,
  });
  const playmakingDisabled = $derived<readonly PlaymakingRole[]>(
    !readHandler ? ['target0', 'target1'] : reads.length === 0 ? ['target1'] : [],
  );
  function passingExclusions(role: PlaymakingRole): readonly string[] {
    if (role === 'handler') return [];
    const other = reads[role === 'target0' ? 1 : 0];
    return [readHandler, other].filter((id): id is string => id !== undefined && id !== '');
  }
  const opponentThreePointShare = $derived(
    opponent === null ? null : historicalThreePointShare(opponent.roster),
  );
  const opponentThreePointRead = $derived(
    opponentThreePointShare === null || leagueThreePointShare === null
      ? null
      : Math.round(opponentThreePointShare) - Math.round(leagueThreePointShare),
  );
  const playerNames = $derived(
    new Map<string, string>(roster.map((player) => [player.playerId, player.displayName])),
  );
  const lineupNames = (ids: readonly string[]) =>
    ids.map((id) => playerNames.get(id) ?? 'Unavailable player').join(', ');
</script>

{#snippet tacticRow(
  label: string,
  value: string,
  options: readonly { value: string; label: string }[],
  onchange: (value: string) => void,
  hint: string | null = null,
)}
  <div
    class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 first:pt-0 last:pb-0"
  >
    <div class="min-w-0">
      <span class="block text-sm font-semibold">{label}</span>
      {#if hint !== null}
        <span class="mt-0.5 block text-xs leading-snug text-muted-foreground">{hint}</span>
      {/if}
    </div>
    <SegmentedControl
      {label}
      {value}
      options={options.map((option) => ({ ...option, disabled: locked }))}
      {onchange}
    />
  </div>
{/snippet}

<div
  id="coaching-panel-plan"
  role="tabpanel"
  aria-labelledby="coaching-tab-plan"
  class={activeWorkspace === 'plan' ? 'mt-3 grid gap-3' : 'hidden'}
>
  <Panel as="section" padding="md" class="flex flex-col" aria-label="Team tactics">
    <SectionHeading
      level={4}
      size="sm"
      title="Team tactics"
      description={fullCourtTacticsSummary(draft.tactics)}
    />
    <div class="mt-3 flex flex-col divide-y divide-line-soft">
      {@render tacticRow('Pace', draft.tactics.pace, PACE_OPTIONS, onPaceChange)}
      {@render tacticRow(
        'Shot emphasis',
        draft.tactics.offense === 'ball-movement' ? 'balanced' : draft.tactics.offense,
        OFFENSE_OPTIONS,
        onShotEmphasisChange,
      )}
      <label
        class="flex cursor-pointer items-center justify-between gap-4 py-2.5 select-none {locked
          ? 'cursor-not-allowed opacity-60'
          : ''}"
      >
        <span class="min-w-0">
          <span class="block text-sm font-semibold">Move the ball</span>
          <span class="mt-0.5 block text-xs leading-snug text-muted-foreground">
            More passing and assists, with slightly more turnover risk.
          </span>
        </span>
        <span class="relative inline-flex h-6 w-11 shrink-0 items-center">
          <input
            type="checkbox"
            class="peer sr-only"
            disabled={locked}
            checked={ballMovementOn}
            onchange={(event) => onBallMovementChange(event.currentTarget.checked)}
          />
          <span
            class="h-6 w-11 rounded-full border border-line-strong bg-surface-3 transition-colors peer-checked:border-primary peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring"
            aria-hidden="true"
          ></span>
          <span
            class="pointer-events-none absolute left-0.5 h-5 w-5 rounded-full bg-foreground shadow transition-transform peer-checked:translate-x-5 peer-checked:bg-primary-foreground"
            aria-hidden="true"
          ></span>
        </span>
      </label>
      {@render tacticRow(
        'Defense',
        draft.tactics.defense,
        DEFENSE_OPTIONS,
        onDefenseChange,
        defenseHint,
      )}
    </div>
    {#if !readOnly && opponent !== null && opponentThreePointShare !== null}
      <p class="mt-2 border-t border-line-soft pt-2 text-xs text-muted-foreground">
        {opponent.displayName} &middot; {Math.round(opponentThreePointShare)}% historical
        three-point share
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
    {#if !readOnly}
      <div class="mt-4 border-t border-line-soft pt-4">
        <FullCourtBlueprintPicker
          tactics={draft.tactics}
          {roster}
          rotation={blueprintRotation}
          hierarchy={draft.hierarchy}
          disabled={locked}
          {onApplyTactics}
          {onApplyBlueprint}
          {onListBlueprints}
          {onSaveBlueprint}
          {onRemoveBlueprint}
        />
      </div>
    {/if}
  </Panel>
  {#if readOnly}
    <Panel as="section" padding="md" aria-label="Saved game plan">
      <SectionHeading
        level={4}
        size="sm"
        title="Game plan"
        description="Saved roles and passing reads."
      />
      <dl class="mt-3 grid gap-3 text-sm sm:grid-cols-2">
        {#each HIERARCHY_ROLES as role (role.key)}
          {@const id = draft.hierarchy[role.key]}
          <div>
            <dt class="text-muted-foreground">{role.label}</dt>
            <dd class="font-semibold">{id === null ? 'Staff choice' : lineupNames([id])}</dd>
          </div>
        {/each}
        <div>
          <dt class="text-muted-foreground">Star rotation</dt>
          <dd>
            {draft.staggerStars && hasStaggerScorers
              ? 'Keep a leading scorer on the floor when possible'
              : 'Normal substitutions'}
          </dd>
        </div>
      </dl>
      <div class="mt-3 border-t border-line-soft pt-3">
        <p class="ui-label">Passing reads</p>
        {#if passingReadSummaries.length > 0}
          <ul class="mt-1.5 grid list-none gap-1 p-0 text-sm">
            {#each passingReadSummaries as entry (entry.handler)}
              <li>{entry.handlerName} &rarr; {entry.targetNames.join(', ')}</li>
            {/each}
          </ul>
        {:else}
          <p class="mt-1 text-sm text-muted-foreground">Players follow their tendencies.</p>
        {/if}
      </div>
    </Panel>
  {:else}
    <Panel as="section" padding="md" aria-label="Scoring hierarchy">
      <SectionHeading
        level={4}
        size="sm"
        title="Scoring hierarchy"
        description="Choose who the offense plays through, in order."
      />
      <FullCourtHierarchyCards
        hierarchy={draft.hierarchy}
        {roster}
        {art}
        {locked}
        onChange={onHierarchyRoleChange}
      />
    </Panel>
    <Panel as="section" padding="md" aria-label="Playmaking">
      <SectionHeading
        level={4}
        size="sm"
        title="Playmaking"
        description="Choose the ball handler, then the reads he looks for."
      />
      <FullCourtRoleCards
        roles={PLAYMAKING_ROLES}
        values={playmakingValues}
        {roster}
        {art}
        {locked}
        disabledKeys={playmakingDisabled}
        excludedIds={passingExclusions}
        onChange={onPlaymakingRoleChange}
      />
      <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p class="text-xs text-muted-foreground">
          The top target gets the strongest preference. Players still follow their tendencies.
        </p>
        {#if passingReadSummaries.length > 0}
          <div class="flex flex-wrap items-center gap-1.5" aria-label="Saved passing reads">
            <span class="ui-micro">Saved reads</span>
            {#each passingReadSummaries as entry (entry.handler)}
              <button
                type="button"
                class="min-h-8 rounded-full border px-3 py-1 text-xs font-medium transition-colors {readHandler ===
                entry.handler
                  ? 'border-primary bg-primary/12 text-primary'
                  : 'border-line-soft bg-surface-2 text-muted-foreground hover:border-line-strong hover:text-foreground'}"
                aria-pressed={readHandler === entry.handler}
                onclick={() => (readHandler = entry.handler)}
              >
                {entry.handlerName} &rarr; {entry.targetNames.join(', ')}
              </button>
            {/each}
          </div>
        {/if}
      </div>
    </Panel>
  {/if}
</div>
