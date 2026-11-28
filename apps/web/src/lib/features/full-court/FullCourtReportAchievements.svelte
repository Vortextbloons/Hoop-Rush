<script lang="ts">
  import type { FullCourtAchievementCategory } from '@hoop-rush/data-contracts';
  import { Trophy } from '@lucide/svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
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
</script>

<div class="achievements-view">
  <section class="achievements-hero">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p class="ui-label">Season achievements</p>
        <h2 class="mt-1 font-display text-3xl font-extrabold tracking-tight">
          {entry.achievements.length}
          <span class="text-lg font-semibold text-muted-foreground">earned</span>
        </h2>
        <p class="mt-1 max-w-xl text-sm text-muted-foreground">
          Depth, rotations, adversity, and the systems that carried this run.
        </p>
      </div>
      <Trophy class="size-8 text-accent" aria-hidden="true" />
    </div>
    <AchievementReveal bindingId={`full-court:${runId}`} />
  </section>

  {#if entry.achievements.length === 0}
    <Panel padding="md">
      <p class="text-sm text-muted-foreground">No season achievements were earned in this run.</p>
    </Panel>
  {:else}
    {#each groups as group (group.category)}
      <section>
        <h3 class="achievement-group-title">{group.label}</h3>
        <ul class="achievement-grid">
          {#each group.achievements as achievement (achievement.id)}
            {@const definition = achievementCatalog[achievement.id]}
            {@const Icon = definition.icon}
            <li class="achievement-card" data-rarity={achievement.rarity}>
              <span class="achievement-icon">
                <Icon class="size-5" />
              </span>
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5">
                  <h4 class="achievement-name">{achievement.name}</h4>
                  <span class="achievement-rarity">{achievement.rarity}</span>
                </div>
                <p class="achievement-evidence">
                  {achievement.evidence ?? achievement.description}
                </p>
              </div>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  {/if}
</div>

<style>
  .achievements-view {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .achievements-hero {
    padding: 1rem;
    border: 1px solid color-mix(in srgb, var(--color-accent) 30%, var(--color-line-soft));
    border-radius: 0.9rem;
    background:
      radial-gradient(
        120% 140% at 90% -20%,
        color-mix(in srgb, var(--color-accent) 14%, transparent),
        transparent 60%
      ),
      var(--color-surface-1);
  }

  .achievement-group-title {
    margin: 0.25rem 0 0.5rem;
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--color-muted-foreground);
  }

  .achievement-grid {
    display: grid;
    gap: 0.6rem;
  }

  @media (min-width: 720px) {
    .achievement-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .achievement-card {
    display: flex;
    gap: 0.7rem;
    align-items: flex-start;
    padding: 0.8rem;
    border: 1px solid color-mix(in srgb, var(--achievement-accent) 22%, var(--color-line-soft));
    border-radius: 0.75rem;
    background:
      linear-gradient(
        145deg,
        color-mix(in srgb, var(--achievement-accent) 7%, transparent),
        transparent 70%
      ),
      var(--color-surface-1);
  }

  .achievement-card[data-rarity='rare'] {
    --achievement-accent: hsl(152 55% 55%);
  }

  .achievement-card[data-rarity='epic'] {
    --achievement-accent: hsl(199 90% 64%);
  }

  .achievement-card[data-rarity='legendary'] {
    --achievement-accent: var(--color-accent);
  }

  .achievement-card[data-rarity='mythic'] {
    --achievement-accent: hsl(274 85% 68%);
  }

  .achievement-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    border: 1px solid color-mix(in srgb, var(--achievement-accent) 45%, transparent);
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--achievement-accent) 12%, transparent);
    color: var(--achievement-accent);
  }

  .achievement-name {
    margin: 0;
    font-family: var(--font-display);
    font-size: 0.98rem;
    font-weight: 700;
    line-height: 1.2;
  }

  .achievement-rarity {
    padding: 0.05rem 0.4rem;
    border: 1px solid color-mix(in srgb, var(--achievement-accent) 45%, transparent);
    border-radius: 999px;
    background: color-mix(in srgb, var(--achievement-accent) 10%, transparent);
    color: var(--achievement-accent);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .achievement-evidence {
    margin: 0.25rem 0 0;
    font-size: 0.8rem;
    line-height: 1.45;
    color: var(--color-muted-foreground);
  }
</style>
