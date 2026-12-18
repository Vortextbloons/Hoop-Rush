<script lang="ts">
  import { TrendingUp } from '@lucide/svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HoopLegacyPanelHead from './HoopLegacyPanelHead.svelte';
  import type { HoopLegacyDevelopmentRecapView } from './hoop-legacy-view.js';

  let { recap }: { readonly recap: HoopLegacyDevelopmentRecapView } = $props();
</script>

<Panel as="section" padding="md" aria-label="Midseason training result">
  <HoopLegacyPanelHead
    kicker="In-season training · result"
    title={`${recap.skillLabel} ${recap.pointsLabel}`}
    titleVariant="sm800"
    badgeTone={recap.applied ? 'positive' : 'neutral'}
    badgeLabel={recap.reasonLabel}
  />

  <div class="mt-4 grid gap-3 sm:grid-cols-2">
    <div class="hl-card">
      <span class="hl-kick"
        ><TrendingUp size={15} aria-hidden="true" class="mr-1 inline" /> Overall</span
      >
      <p class="mt-1 font-display text-3xl font-black">{recap.overallLabel}</p>
      <p class="hl-note" data-steady={recap.unchangedOverall}>
        {recap.unchangedOverall ? 'Rounded OVR held steady' : 'Overall moved with the skill'}
      </p>
    </div>
    <div class="hl-card">
      <span class="hl-kick">{recap.skillLabel}</span>
      <p class="mt-1 font-display text-3xl font-black">
        {recap.before} → {recap.after}
      </p>
      <p class="hl-note">Cap {recap.cap}</p>
    </div>
  </div>

  <p class="hl-copy">{recap.note}</p>
  <p class="hl-note">Saved with this game and carried into the next one.</p>
</Panel>
