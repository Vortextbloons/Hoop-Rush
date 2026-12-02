<script lang="ts">
  import { ArrowRight, HeartPulse, TrendingUp } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import type { HoopLegacyTrainingCampView } from './hoop-legacy-view.js';

  let {
    camp,
    onDismiss,
  }: {
    camp: HoopLegacyTrainingCampView;
    onDismiss: () => void | Promise<void>;
  } = $props();
</script>

<Panel as="section" padding="lg" class="hl-camp" aria-label="Training camp report">
  <div class="hl-camp-head">
    <div>
      <p class="hl-kicker">Offseason · {camp.seasonLabel}</p>
      <h2 class="hl-camp-title">{camp.headline}</h2>
      <p class="hl-camp-copy">{camp.description}</p>
    </div>
    <Badge tone="accent">{camp.planLabel}</Badge>
  </div>

  <div class="hl-camp-scoreboard">
    <div class="hl-camp-stat hl-camp-stat-main">
      <span><TrendingUp size={15} aria-hidden="true" /> Overall</span>
      <strong>{camp.overallBefore} <span aria-hidden="true">→</span> {camp.overallAfter}</strong>
      <small>{camp.ageBefore} → {camp.ageAfter} years old</small>
    </div>
    <div class="hl-camp-stat">
      <span><HeartPulse size={15} aria-hidden="true" /> Health</span>
      <strong data-tone={camp.healthAfter.tone}>{camp.healthAfter.label}</strong>
      <small>{camp.healthBefore.label} before camp</small>
    </div>
    <div class="hl-camp-stat">
      <span>Role</span>
      <strong>{camp.roleAfterLabel}</strong>
      <small>{camp.roleBeforeLabel} before camp</small>
    </div>
    <div class="hl-camp-stat">
      <span>Development</span>
      <strong>{camp.pointsSpent} points spent</strong>
      <small>{camp.pointsEarned} earned · {camp.pointsRemaining} left</small>
    </div>
  </div>

  <p class="hl-camp-depth">{camp.depthLabel} {camp.recoveryLabel}.</p>

  {#if camp.skills.length > 0}
    <section class="hl-camp-block" aria-label="Targeted skills">
      <SectionHeading eyebrow="What you trained" title="Skill work" level={3} size="sm" />
      <div class="hl-camp-table-wrap">
        <table class="hl-camp-table">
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
    <p class="hl-camp-changes">
      Actual changes:
      {#each camp.ratingChanges as change, index (change.label)}
        {index > 0 ? ' · ' : ''}{change.label} {change.before} → {change.after}
      {/each}
    </p>
  {:else}
    <p class="hl-camp-changes">
      No ratings moved in this camp. Recovery and role work carried the summer.
    </p>
  {/if}

  <p class="hl-camp-why"><strong>Why this summer</strong>{camp.rationale}</p>
  <p class="hl-camp-why"><strong>What it cost</strong>{camp.tradeoff}</p>

  <div class="hl-camp-actions">
    <Button tone="primary" onclick={() => void onDismiss()}>
      Continue to the season
      <ArrowRight size={16} aria-hidden="true" />
    </Button>
  </div>
</Panel>

<style>
  :global(.hl-camp) {
    border-color: #2b4560;
    background:
      linear-gradient(150deg, color-mix(in srgb, var(--hl-gold) 9%, transparent), transparent 52%),
      var(--hl-panel);
  }

  .hl-kicker {
    color: var(--hl-focus);
    font-family: var(--font-sans);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .hl-camp-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .hl-camp-title {
    margin: 0.2rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: clamp(1.6rem, 3.2vw, 2.2rem);
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 0.98;
    text-transform: uppercase;
  }

  .hl-camp-copy {
    max-width: 58rem;
    margin: 0.45rem 0 0;
    color: var(--hl-muted);
    font-size: 0.82rem;
    line-height: 1.5;
  }

  .hl-camp-scoreboard {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    gap: 0.6rem;
    margin-top: 1rem;
  }

  .hl-camp-stat {
    display: grid;
    gap: 0.15rem;
    padding: 0.7rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--hl-navy) 45%, transparent);
  }

  .hl-camp-stat-main {
    border-color: color-mix(in srgb, var(--hl-gold) 45%, var(--hl-line));
  }

  .hl-camp-stat > span {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    color: var(--hl-muted);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hl-camp-stat strong {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-variant-numeric: tabular-nums;
    font-weight: 800;
  }

  .hl-camp-stat strong[data-tone='unavailable'] {
    color: var(--hl-negative);
  }

  .hl-camp-stat strong[data-tone='fatigued'] {
    color: var(--hl-gold);
  }

  .hl-camp-stat small {
    color: var(--hl-muted);
    font-size: 0.68rem;
  }

  .hl-camp-depth,
  .hl-camp-changes,
  .hl-camp-why {
    margin: 0.7rem 0 0;
    color: var(--hl-muted);
    font-size: 0.76rem;
    line-height: 1.5;
  }

  .hl-camp-block {
    margin-top: 0.8rem;
  }

  .hl-camp-table-wrap {
    overflow-x: auto;
    margin-top: 0.5rem;
  }

  .hl-camp-table {
    width: 100%;
    min-width: 22rem;
    border-collapse: collapse;
    font-size: 0.76rem;
    font-variant-numeric: tabular-nums;
  }

  .hl-camp-table th,
  .hl-camp-table td {
    padding: 0.4rem 0.5rem;
    border-bottom: 1px solid var(--hl-line);
    text-align: left;
  }

  .hl-camp-table thead th {
    color: var(--hl-muted);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hl-camp-table tbody th {
    color: var(--hl-paper);
    font-weight: 600;
  }

  .hl-camp-table td[data-improved='true'] {
    color: var(--hl-positive);
    font-weight: 700;
  }

  .hl-camp-table small {
    color: var(--hl-muted);
  }

  .hl-camp-why {
    display: grid;
    gap: 0.1rem;
  }

  .hl-camp-why strong {
    color: var(--hl-paper);
    font-size: 0.7rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hl-camp-actions {
    display: flex;
    flex-wrap: wrap;
    margin-top: 1rem;
  }
</style>
