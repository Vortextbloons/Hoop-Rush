<script lang="ts">
  import type { FullCourtCoachingRule } from '@hoop-rush/data-contracts';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import type {
    FullCourtNamedUnitDraft,
    FullCourtOffensiveHierarchyDraft,
  } from './full-court-coaching-presenter.ts';

  const HIERARCHY_ROLES = [
    {
      key: 'primaryPlayerId',
      label: 'Primary option',
      hint: 'Gets the strongest boost to scoring opportunities.',
    },
    {
      key: 'secondaryPlayerId',
      label: 'Second option',
      hint: 'Takes a moderate share behind the primary option.',
    },
    {
      key: 'floorGeneralPlayerId',
      label: 'Floor general',
      hint: 'Starts more possessions and looks to pass. Can also be a scoring option.',
    },
  ] as const satisfies readonly {
    key: keyof FullCourtOffensiveHierarchyDraft;
    label: string;
    hint: string;
  }[];

  let {
    hierarchy,
    units,
    rules,
    staggerStars,
    hasStaggerScorers,
    lineupNames,
  }: {
    hierarchy: FullCourtOffensiveHierarchyDraft;
    units: readonly FullCourtNamedUnitDraft[];
    rules: readonly FullCourtCoachingRule[];
    staggerStars: boolean;
    hasStaggerScorers: boolean;
    lineupNames: (ids: readonly string[]) => string;
  } = $props();
</script>

<Panel as="section" padding="sm" aria-label="Saved situations and roles">
  <SectionHeading level={4} size="sm" title="Game plan" />
  <dl class="mt-3 grid gap-3 text-sm sm:grid-cols-2">
    {#each HIERARCHY_ROLES as role (role.key)}
      {@const id = hierarchy[role.key]}
      <div>
        <dt class="text-muted-foreground">{role.label}</dt>
        <dd class="font-semibold">{id === null ? 'Staff choice' : lineupNames([id])}</dd>
      </div>
    {/each}
    <div>
      <dt class="text-muted-foreground">Star rotation</dt>
      <dd>
        {staggerStars && hasStaggerScorers
          ? 'Keep a leading scorer on the floor when possible'
          : 'Normal substitutions'}
      </dd>
    </div>
  </dl>
  <details class="mt-3 rounded-lg border border-line-soft bg-surface-1 p-3">
    <summary class="cursor-pointer text-sm font-semibold">Lineup groups and game situations</summary
    >
    <ul class="mt-2 grid gap-2 text-sm">
      {#each units as unit, index (index)}
        <li><strong>{unit.name}</strong> · {lineupNames(unit.playerIds)}</li>
      {:else}
        <li class="text-muted-foreground">No saved lineup groups.</li>
      {/each}
      {#each rules as rule (rule.ruleId)}
        {#if rule.kind === 'closing-lineup'}
          <li>
            With {Math.floor(rule.secondsRemainingMax / 60)}:{String(
              rule.secondsRemainingMax % 60,
            ).padStart(2, '0')} or less left and the score within {rule.scoreMarginMax} points, use {lineupNames(
              rule.lineup,
            )}.
          </li>
        {:else}
          <li>
            At {rule.foulLimit} fouls, replace {lineupNames([rule.playerId])} with {rule.replacementPlayerId ==
            null
              ? 'a staff-selected substitute'
              : lineupNames([rule.replacementPlayerId])}.
          </li>
        {/if}
      {:else}
        <li class="text-muted-foreground">The staff handles in-game adjustments.</li>
      {/each}
    </ul>
  </details>
</Panel>

<style>
  @media (max-width: 639px) {
    summary {
      min-height: 2.75rem;
      align-content: center;
    }
  }
</style>
