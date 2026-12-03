<script lang="ts">
  import type {
    FullCourtAchievementCategory,
    FullCourtAchievementRarity,
  } from '@hoop-rush/data-contracts';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import type { BadgeTone } from '#lib/components/ui/types.js';
  import AchievementReveal from '#lib/features/profile/AchievementReveal.svelte';
  import { achievementCatalog } from '#lib/features/profile/achievement-catalog.js';
  import type { FullCourtHistoryEntryView } from './full-court-history-presentation.js';

  let {
    entry,
    runId,
  }: {
    entry: FullCourtHistoryEntryView;
    runId: string;
  } = $props();

  const categoryOrder: readonly FullCourtAchievementCategory[] = [
    'roster',
    'coaching',
    'injuries',
    'championship',
    'front-office',
  ];
  const categoryLabels: Record<FullCourtAchievementCategory, string> = {
    roster: 'Roster construction',
    coaching: 'Coaching & philosophy',
    injuries: 'Injuries & adversity',
    championship: 'Championship runs',
    'front-office': 'Front office',
  };
  const groups = $derived(
    categoryOrder
      .map((category) => ({
        category,
        label: categoryLabels[category],
        achievements: entry.achievements.filter((achievement) => achievement.category === category),
      }))
      .filter((group) => group.achievements.length > 0),
  );

  function toneFor(rarity: FullCourtAchievementRarity): BadgeTone {
    switch (rarity) {
      case 'rare':
        return 'positive';
      case 'epic':
        return 'primary';
      case 'legendary':
      case 'mythic':
        return 'accent';
    }
  }
</script>

<div class="flex flex-col gap-3">
  <Panel as="section" padding="md" aria-label="Season achievements">
    <SectionHeading
      eyebrow="Season achievements"
      title={`${String(entry.achievements.length)} earned`}
      level={2}
      size="md"
      description="Depth, rotations, adversity, and the systems that carried this run."
    />
    <div class="mt-4">
      <AchievementReveal bindingId={`full-court:${runId}`} />
    </div>
  </Panel>

  {#if entry.achievements.length === 0}
    <Panel padding="md">
      <p class="text-sm text-muted-foreground">No season achievements were earned in this run.</p>
    </Panel>
  {:else}
    {#each groups as group (group.category)}
      <Panel as="section" padding="md" aria-label={group.label}>
        <SectionHeading eyebrow="Achievements" title={group.label} level={2} size="sm">
          {#snippet actions()}
            <Badge tone="neutral">{group.achievements.length} earned</Badge>
          {/snippet}
        </SectionHeading>
        <ul class="mt-4 grid gap-2 sm:grid-cols-2">
          {#each group.achievements as achievement (achievement.id)}
            {@const definition = achievementCatalog[achievement.id]}
            {@const Icon = definition.icon}
            <li class="flex items-start gap-3 rounded-lg border border-line-soft bg-surface-1 p-3">
              <span
                class="grid size-9 shrink-0 place-items-center rounded-lg border border-line-soft bg-surface-2 text-accent"
              >
                <Icon class="size-5" />
              </span>
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5">
                  <h3 class="font-display text-sm font-extrabold uppercase">{achievement.name}</h3>
                  <Badge tone={toneFor(achievement.rarity)}>{achievement.rarity}</Badge>
                </div>
                <p class="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {achievement.evidence ?? achievement.description}
                </p>
              </div>
            </li>
          {/each}
        </ul>
      </Panel>
    {/each}
  {/if}
</div>
