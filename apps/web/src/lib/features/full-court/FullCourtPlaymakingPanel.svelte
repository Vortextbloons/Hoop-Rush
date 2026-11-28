<script lang="ts">
  import type { CapRushSourcePlayer, SimulationPlayer } from '@hoop-rush/data-contracts';
  import { fullCourtLineupFitReport } from '@hoop-rush/engine';
  import { Hand, Send, Target } from '@lucide/svelte';
  import type { LucideIcon } from '@lucide/svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import { LINEUP_FINDING_LABELS } from './full-court-scout-labels';
  import type { FullCourtArt } from './full-court-art.ts';
  import {
    fullCourtConfiguredPassingReads,
    fullCourtUnitRolesForLineup,
    type FullCourtCoachingDraft,
    type FullCourtNamedUnitDraft,
    type FullCourtOffensiveHierarchyDraft,
  } from './full-court-coaching-presenter.ts';
  import type { FullCourtPlaymakingRole } from './full-court-coaching-editor.ts';
  import FullCourtHierarchyCards from './FullCourtHierarchyCards.svelte';
  import FullCourtRoleCards from './FullCourtRoleCards.svelte';

  const SELECT_CLASS =
    'mt-1 min-h-11 w-full min-w-0 rounded-lg border border-line-soft bg-surface-2 px-2.5 text-sm font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
  const UNIT_ROLE_KEYS = ['floorGeneralPlayerId', 'primaryPlayerId'] as const;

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
      icon: Target,
      emptyText: 'Use player tendencies',
    },
    {
      key: 'target1',
      label: 'Second passing target',
      hint: 'The fallback read when the top target is covered.',
      icon: Send,
      emptyText: 'Use player tendencies',
    },
  ] as const satisfies readonly {
    key: FullCourtPlaymakingRole;
    label: string;
    hint: string;
    icon: LucideIcon;
    emptyText: string;
  }[];

  let {
    hierarchy,
    passingReads,
    readHandler,
    units,
    unitRoles,
    roster,
    scoutedRoster = null,
    art = null,
    locked,
    onHierarchyRole,
    onPlaymakingRole,
    onSelectHandler,
    onUnitRole,
  }: {
    hierarchy: FullCourtOffensiveHierarchyDraft;
    passingReads: FullCourtCoachingDraft['passingReads'];
    readHandler: string;
    units: readonly FullCourtNamedUnitDraft[];
    unitRoles: FullCourtCoachingDraft['unitRoles'];
    roster: readonly SimulationPlayer[];
    scoutedRoster?: readonly CapRushSourcePlayer[] | null;
    art?: FullCourtArt | null;
    locked: boolean;
    onHierarchyRole: (
      role: keyof FullCourtOffensiveHierarchyDraft,
      playerId: string | null,
    ) => void;
    onPlaymakingRole: (role: FullCourtPlaymakingRole, playerId: string | null) => void;
    onSelectHandler: (handler: string) => void;
    onUnitRole: (
      index: number,
      role: 'primaryPlayerId' | 'floorGeneralPlayerId',
      playerId: string,
    ) => void;
  } = $props();

  const playerNames = $derived(
    new Map<string, string>(roster.map((player) => [player.playerId, player.displayName])),
  );
  const reads = $derived(passingReads?.[readHandler] ?? []);
  const configuredPassingReads = $derived(
    fullCourtConfiguredPassingReads(passingReads, playerNames),
  );
  const playmakingValues = $derived<Partial<Record<FullCourtPlaymakingRole, string | null>>>({
    handler: readHandler === '' ? null : readHandler,
    target0: reads[0] ?? null,
    target1: reads[1] ?? null,
  });
  const playmakingDisabled = $derived<readonly FullCourtPlaymakingRole[]>(
    readHandler === '' ? ['target0', 'target1'] : reads.length === 0 ? ['target1'] : [],
  );

  function passingExclusions(role: FullCourtPlaymakingRole): readonly string[] {
    if (role === 'handler') return [];
    const other = reads[role === 'target0' ? 1 : 0];
    return [readHandler, other].filter((id): id is string => id !== undefined && id !== '');
  }

  function unitRoleValue(
    unit: FullCourtNamedUnitDraft,
    key: 'primaryPlayerId' | 'floorGeneralPlayerId',
  ): string {
    return fullCourtUnitRolesForLineup(unitRoles, unit.playerIds)?.[key] ?? '';
  }
</script>

<Panel as="section" padding="sm" aria-label="Offensive roles">
  <SectionHeading
    level={4}
    size="sm"
    title="Scoring hierarchy"
    description="Choose who the offense plays through, in order."
  />
  <FullCourtHierarchyCards {hierarchy} {roster} {art} {locked} onChange={onHierarchyRole} />
</Panel>
<Panel as="section" padding="sm" aria-label="Offensive roles">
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
    onChange={onPlaymakingRole}
  />
  <p class="mt-2 text-xs text-muted-foreground">
    The top target gets the strongest preference. Players still follow their tendencies.
  </p>
  {#if configuredPassingReads.length > 0}
    <div class="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Saved passing reads">
      <span class="ui-micro">Saved reads</span>
      {#each configuredPassingReads as entry (entry.handler)}
        <button
          type="button"
          class="rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors {readHandler ===
          entry.handler
            ? 'border-primary bg-primary/10 text-primary'
            : 'border-line-soft bg-surface-1 text-muted-foreground hover:text-foreground'}"
          aria-pressed={readHandler === entry.handler}
          onclick={() => onSelectHandler(entry.handler)}
        >
          {entry.handlerName} &rarr; {entry.targetNames.join(', ')}
        </button>
      {/each}
    </div>
  {/if}
  {#each units as unit, index (index)}
    <fieldset class="mt-4 grid gap-2 md:grid-cols-2">
      <legend class="text-sm font-semibold">{unit.name}</legend>
      {#if scoutedRoster !== null}
        {@const strengths = fullCourtLineupFitReport(
          scoutedRoster.filter((player) => unit.playerIds.includes(player.playerId)),
        ).strengths}
        {#if strengths.length}
          <p class="text-xs text-muted-foreground md:col-span-2">
            {strengths.map((strength) => LINEUP_FINDING_LABELS[strength.code]).join(', ')}
          </p>
        {/if}
      {/if}
      {#each UNIT_ROLE_KEYS as role (role)}
        <label class="grid gap-1">
          <span class="text-xs"
            >{role === 'primaryPlayerId' ? 'Scoring priority' : 'Initiator'}</span
          >
          <select
            class={SELECT_CLASS}
            disabled={locked}
            value={unitRoleValue(unit, role)}
            onchange={(event) => onUnitRole(index, role, event.currentTarget.value)}
          >
            <option value="">Use team role</option>
            {#each unit.playerIds as id (id)}
              <option value={id}>{playerNames.get(id)}</option>
            {/each}
          </select>
        </label>
      {/each}
    </fieldset>
  {/each}
  <div class="mt-4 rounded-lg border border-line-soft bg-surface-1 px-3 py-2.5"></div>
</Panel>
