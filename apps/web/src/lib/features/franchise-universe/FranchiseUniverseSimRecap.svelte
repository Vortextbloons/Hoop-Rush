<script lang="ts">
  import { Newspaper, RotateCcw, Stethoscope, TrendingUp, X } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import { useUniverseController } from './universe-context.js';
  import type { UniverseSimRecap } from './universe-sim-recap.js';

  let { recap }: { recap: UniverseSimRecap } = $props();

  const controller = useUniverseController();

  function linesOf(rows: readonly string[]): string[] {
    return [...rows];
  }
</script>

<Panel as="section" padding="md" class="hs-glass hs-glass-rim grid gap-3" aria-labelledby="hs-sim-recap-heading">
  <div class="flex flex-wrap items-start justify-between gap-2">
    <SectionHeading
      level={3}
      eyebrow="Since you last looked"
      eyebrowTone="muted"
      title={`Last ${String(recap.gamesSimulated)} game${recap.gamesSimulated === 1 ? '' : 's'}`}
      headingId="hs-sim-recap-heading"
      class="min-w-0"
    />
    <div class="flex flex-wrap items-center gap-2">
      <Badge tone="neutral">{recap.recordLine}</Badge>
      {#if recap.seedLine !== null}
        <Badge tone="accent">{recap.seedLine}</Badge>
      {/if}
      <Button size="sm" tone="ghost" onclick={() => controller.dismissSimRecap()} aria-label="Dismiss simulation recap">
        <X size={14} aria-hidden="true" /> Dismiss
      </Button>
    </div>
  </div>

  {#if recap.trending.length > 0}
    <div class="grid gap-1">
      <p class="hs-label m-0 inline-flex items-center gap-1.5 text-[var(--hs-good)]">
        <TrendingUp size={13} aria-hidden="true" /> Trending up
      </p>
      {#each linesOf(recap.trending) as line (line)}
        <p class="m-0 text-sm text-[var(--hs-ink)]">{line}</p>
      {/each}
    </div>
  {/if}

  {#if recap.rotation.length > 0}
    <div class="grid gap-1">
      <p class="hs-label m-0 inline-flex items-center gap-1.5 text-[var(--hs-rim-text)]">
        <RotateCcw size={13} aria-hidden="true" /> Rotation
      </p>
      {#each linesOf(recap.rotation) as line (line)}
        <p class="m-0 text-sm text-[var(--hs-muted)]">{line}</p>
      {/each}
    </div>
  {/if}

  {#if recap.medical.length > 0}
    <div class="grid gap-1">
      <p class="hs-label m-0 inline-flex items-center gap-1.5 text-[var(--hs-warn)]">
        <Stethoscope size={13} aria-hidden="true" /> Medical
      </p>
      {#each linesOf(recap.medical) as line (line)}
        <p class="m-0 text-sm text-[var(--hs-muted)]">{line}</p>
      {/each}
    </div>
  {/if}

  {#if recap.aroundLeague.length > 0}
    <div class="grid gap-1">
      <p class="hs-label m-0 inline-flex items-center gap-1.5 text-[var(--hs-rim-text)]">
        <Newspaper size={13} aria-hidden="true" /> Around the league
      </p>
      {#each linesOf(recap.aroundLeague) as line (line)}
        <p class="m-0 text-sm text-[var(--hs-muted)]">{line}</p>
      {/each}
    </div>
  {/if}

  {#if recap.offers.length > 0}
    <div class="grid gap-1">
      <p class="hs-label m-0 text-[var(--hs-rim-text)]">Trade inbox</p>
      {#each linesOf(recap.offers) as line (line)}
        <p class="m-0 text-sm text-[var(--hs-muted)]">{line}</p>
      {/each}
    </div>
  {/if}

  {#if recap.attention.length > 0}
    <div class="grid gap-1">
      <p class="hs-label m-0 text-[var(--hs-warn)]">Needs attention</p>
      {#each linesOf(recap.attention) as line (line)}
        <p class="m-0 text-sm text-[var(--hs-ink)]">{line}</p>
      {/each}
    </div>
  {/if}
</Panel>
