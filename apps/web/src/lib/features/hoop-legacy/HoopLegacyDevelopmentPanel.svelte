<script lang="ts">
  import { TrendingUp } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { HoopLegacyDevelopmentRecapView } from './hoop-legacy-view.js';

  let { recap }: { readonly recap: HoopLegacyDevelopmentRecapView } = $props();
</script>

<Panel
  as="section"
  padding="md"
  class="hl-development-recap"
  aria-label="Midseason training result"
>
  <div class="hl-panel-head">
    <div>
      <p class="hl-kicker">In-season training · result</p>
      <h3>{recap.skillLabel} {recap.pointsLabel}</h3>
    </div>
    <Badge tone={recap.applied ? 'positive' : 'neutral'}>{recap.reasonLabel}</Badge>
  </div>

  <div class="hl-development-score">
    <div class="hl-development-ovr">
      <span><TrendingUp size={15} aria-hidden="true" /> Overall</span>
      <strong>{recap.overallLabel}</strong>
      <small data-steady={recap.unchangedOverall}>
        {recap.unchangedOverall ? 'Rounded OVR held steady' : 'Overall moved with the skill'}
      </small>
    </div>
    <div class="hl-development-skill">
      <span>{recap.skillLabel}</span>
      <strong>{recap.before} → {recap.after}</strong>
      <small>Cap {recap.cap}</small>
    </div>
  </div>

  <p class="hl-development-note">{recap.note}</p>
  <p class="hl-development-source">Saved with this game and carried into the next one.</p>
</Panel>

<style>
  :global(.hl-development-recap) {
    border-color: color-mix(in srgb, var(--hl-gold) 38%, var(--hl-line));
    background:
      linear-gradient(140deg, color-mix(in srgb, var(--hl-gold) 8%, transparent), transparent 58%),
      var(--hl-panel);
  }

  .hl-kicker {
    color: var(--hl-focus);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .hl-panel-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hl-panel-head h3 {
    margin: 0.2rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .hl-development-score {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    gap: 0.6rem;
    margin-top: 0.8rem;
  }

  .hl-development-score > div {
    display: grid;
    gap: 0.15rem;
    padding: 0.7rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--hl-navy) 45%, transparent);
  }

  .hl-development-ovr {
    border-color: color-mix(in srgb, var(--hl-gold) 45%, var(--hl-line));
  }

  .hl-development-score span {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    color: var(--hl-muted);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hl-development-score strong {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.3rem;
    font-variant-numeric: tabular-nums;
    font-weight: 900;
  }

  .hl-development-skill strong {
    color: var(--hl-paper);
  }

  .hl-development-score small {
    color: var(--hl-muted);
    font-size: 0.68rem;
  }

  .hl-development-score small[data-steady='true'] {
    color: var(--hl-gold);
  }

  .hl-development-note,
  .hl-development-source {
    margin: 0.7rem 0 0;
    color: var(--hl-muted);
    font-size: 0.76rem;
    line-height: 1.5;
  }

  .hl-development-source {
    font-size: 0.68rem;
  }
</style>
