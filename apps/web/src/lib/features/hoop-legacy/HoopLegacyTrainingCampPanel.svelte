<script lang="ts">
  import { ArrowRight, HeartPulse, TrendingUp } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import HoopLegacyPanelHead from './HoopLegacyPanelHead.svelte';
  import type { HoopLegacyTrainingCampView } from './hoop-legacy-view.js';

  let {
    camp,
    onDismiss,
  }: {
    camp: HoopLegacyTrainingCampView;
    onDismiss: () => void | Promise<void>;
  } = $props();

  const stats = $derived([
    {
      label: 'Overall',
      icon: TrendingUp,
      value: `${String(camp.overallBefore)} → ${String(camp.overallAfter)}`,
      note: `${String(camp.ageBefore)} → ${String(camp.ageAfter)} years old`,
    },
    {
      label: 'Health',
      icon: HeartPulse,
      value: camp.healthAfter.label,
      tone: camp.healthAfter.tone,
      note: `${camp.healthBefore.label} before camp`,
    },
    { label: 'Role', value: camp.roleAfterLabel, note: `${camp.roleBeforeLabel} before camp` },
    {
      label: 'Development',
      value: `${String(camp.pointsSpent)} points spent`,
      note: `${String(camp.pointsEarned)} earned · ${String(camp.pointsRemaining)} left`,
    },
  ]);
</script>

<Panel as="section" padding="lg" aria-label="Training camp report">
  <HoopLegacyPanelHead
    kicker={`Offseason · ${camp.seasonLabel}`}
    title={camp.headline}
    level={2}
    titleVariant="camp"
    roomy
    badgeTone="accent"
    badgeLabel={camp.planLabel}
  >
    <p class="hl-copy">{camp.description}</p>
  </HoopLegacyPanelHead>

  <div class="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
    {#each stats as stat (stat.label)}
      <div class="hl-card">
        <span class="hl-kick">
          {#if stat.icon}
            {@const Icon = stat.icon}
            <Icon size={15} aria-hidden="true" class="mr-1 inline" />
          {/if}
          {stat.label}
        </span>
        <p class="mt-1 font-display text-2xl font-black" data-tone={stat.tone}>{stat.value}</p>
        <p class="hl-note">{stat.note}</p>
      </div>
    {/each}
  </div>

  <p class="hl-copy">{camp.depthLabel} {camp.recoveryLabel}.</p>

  {#if camp.skills.length > 0}
    <section class="mt-5" aria-label="Targeted skills">
      <SectionHeading eyebrow="What you trained" title="Skill work" level={3} size="sm" />
      <div class="hl-scroll mt-3">
        <table class="hl-table">
          <caption class="sr-only">Targeted skill work</caption>
          <thead>
            <tr>
              <th scope="col">Skill</th>
              <th scope="col">Before</th>
              <th scope="col">After</th>
              <th scope="col">Cap</th>
            </tr>
          </thead>
          <tbody>
            {#each camp.skills as skill (skill.label)}
              <tr>
                <th scope="row">{skill.label}</th>
                <td>{skill.before}</td>
                <td data-improved={skill.improved}>{skill.after}</td>
                <td>{skill.cap} <small>({skill.headroomBefore} room)</small></td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  {/if}

  {#if camp.ratingChanges.length > 0}
    <p class="hl-copy">
      Actual changes:
      {#each camp.ratingChanges as change, index (change.label)}
        {index > 0 ? ' · ' : ''}{change.label} {change.before} → {change.after}
      {/each}
    </p>
  {:else}
    <p class="hl-copy">No ratings moved in this camp. Recovery and role work carried the summer.</p>
  {/if}

  <p class="hl-copy">
    <strong class="text-[var(--hl-paper)]">Why this summer</strong>
    {camp.rationale}
  </p>
  <p class="hl-copy">
    <strong class="text-[var(--hl-paper)]">What it cost</strong>
    {camp.tradeoff}
  </p>

  <div class="hl-actions">
    <Button tone="primary" onclick={() => void onDismiss()}>
      Continue to the season
      <ArrowRight size={16} aria-hidden="true" />
    </Button>
  </div>
</Panel>
