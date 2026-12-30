<script lang="ts">
  import type { HotSeatRotationProjection } from '@hoop-rush/data-contracts';
  import { ClipboardCheck } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import HotSeatOverallRing from './HotSeatOverallRing.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';

  let {
    projection,
  }: {
    projection: HotSeatRotationProjection;
  } = $props();

  const starterSet = $derived(new Set(projection.starters));
  const starterRows = $derived(
    projection.starters
      .map((playerId) => projection.players.find((player) => player.playerId === playerId))
      .filter(
        (player): player is HotSeatRotationProjection['players'][number] => player !== undefined,
      ),
  );
  const otherRows = $derived(
    projection.players.filter((player) => !starterSet.has(player.playerId)),
  );
</script>

<section class="hs-preview hs-deck grid content-start gap-3 p-3" aria-label="Game plan preview">
  <div class="flex flex-wrap items-start justify-between gap-2">
    <div>
      <p class="hs-kicker text-[var(--hs-rim-text)]">Game plan preview</p>
      <h3 class="m-0 font-display text-[1.35rem] leading-none font-extrabold uppercase">
        What the sim will run
      </h3>
    </div>
    <Badge tone={projection.minuteTotal === 240 ? 'positive' : 'accent'}>
      {projection.minuteTotal} min total
    </Badge>
  </div>

  <p class="m-0 flex items-start gap-1.5 text-[0.72rem] leading-snug text-[var(--hs-muted)]">
    <ClipboardCheck
      size={13}
      class="mt-0.5 shrink-0 text-[var(--hs-rim-text)]"
      aria-hidden="true"
    />
    <span
      >Uses the same minute and starting-five logic as game simulation. Injured or resting starters
      are auto-replaced, and returning players respect their minutes limits.</span
    >
  </p>

  {#if projection.warnings.length > 0}
    <Alert tone="warning" title="Rotation notes">
      <ul class="m-0 list-disc space-y-1 pl-4 text-xs">
        {#each projection.warnings as warning (warning)}
          <li>{warning}</li>
        {/each}
      </ul>
    </Alert>
  {/if}

  <div class="grid gap-1.5" aria-label="Projected starters">
    <p class="hs-kicker">Projected starters</p>
    {#each starterRows as row (row.playerId)}
      <div class="hs-preview-row" data-starter="true">
        <span class="h-7 w-7 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]">
          <HotSeatPortrait playerId={row.playerId} displayName={row.displayName} variant="circle" />
        </span>
        <div class="min-w-0 flex-1">
          <strong class="block truncate text-[0.75rem] leading-tight font-bold">
            {row.displayName}
          </strong>
          <span
            class="flex flex-wrap items-center gap-1.5 font-mono text-[0.625rem] text-[var(--hs-muted)]"
          >
            Starter
            <HotSeatOverallRing overall={row.overall} size="xs" />
            {#if row.injured}· <b class="text-[#fca5a5]">Out</b>{/if}
            {#if row.resting}· <b class="text-[#fcd34d]">Rest</b>{/if}
            {#if (row.returnGamesRemaining ?? 0) > 0}· <b class="text-[#fcd34d]"
                >Return {row.minutesLimit ?? 0}m</b
              >{/if}
            {#if row.developmentFocus}· <b class="text-[var(--hs-gold-bright)]">Focus</b>{/if}
          </span>
        </div>
        <span class="hs-preview-min">{row.projectedMinutes}<small>m</small></span>
      </div>
    {/each}
  </div>

  {#if otherRows.length > 0}
    <div class="grid gap-1.5" aria-label="Projected reserves">
      <p class="hs-kicker">Reserve rotation</p>
      {#each otherRows as row (row.playerId)}
        <div class="hs-preview-row">
          <span class="h-7 w-7 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]">
            <HotSeatPortrait
              playerId={row.playerId}
              displayName={row.displayName}
              variant="circle"
            />
          </span>
          <div class="min-w-0 flex-1">
            <strong class="block truncate text-[0.75rem] leading-tight font-bold">
              {row.displayName}
            </strong>
            <span
              class="flex flex-wrap items-center gap-1.5 font-mono text-[0.625rem] text-[var(--hs-muted)]"
            >
              Reserve
              <HotSeatOverallRing overall={row.overall} size="xs" />
              {#if row.injured}· <b class="text-[#fca5a5]">Out</b>{/if}
              {#if row.resting}· <b class="text-[#fcd34d]">Rest</b>{/if}
              {#if (row.returnGamesRemaining ?? 0) > 0}· <b class="text-[#fcd34d]"
                  >Return {row.minutesLimit ?? 0}m</b
                >{/if}
              {#if row.developmentFocus}· <b class="text-[var(--hs-gold-bright)]">Focus</b>{/if}
            </span>
            <span class="mt-1 flex items-center gap-1.5">
              <span class="font-mono text-[0.5625rem] text-[var(--hs-muted)]">Fatigue</span>
              <Meter
                value={row.fatigue}
                min={0}
                max={100}
                size="sm"
                tone={row.fatigue >= 70 ? 'negative' : row.fatigue >= 45 ? 'warning' : 'positive'}
                ariaLabel={`Fatigue for ${row.displayName}`}
                class="max-w-24"
              />
              <span class="font-mono text-[0.5625rem] text-[var(--hs-muted)]">
                {Math.round(row.fatigue)}
              </span>
            </span>
          </div>
          <span class="hs-preview-min" data-zero={row.projectedMinutes === 0 ? 'true' : undefined}>
            {row.projectedMinutes}<small>m</small>
          </span>
        </div>
      {/each}
    </div>
  {/if}
</section>

<style>
  .hs-preview {
    border-top: 2px solid color-mix(in oklab, var(--hs-rim) 82%, #f3f1eb);
    background:
      radial-gradient(
        85% 70% at 8% 0%,
        color-mix(in oklab, var(--hs-rim) 14%, transparent) 0%,
        transparent 66%
      ),
      var(--hs-surface-1);
  }

  .hs-preview-row {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.5rem;
    padding: 0.4rem 0.45rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.24rem;
    background: rgb(10 12 17 / 0.55);
  }

  .hs-preview-row[data-starter='true'] {
    border-left: 3px solid var(--hs-rim);
    background: color-mix(in oklab, var(--hs-rim) 7%, rgb(10 12 17 / 0.62));
  }

  .hs-preview-min {
    flex: none;
    min-width: 2rem;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .hs-preview-min small {
    margin-left: 0.05rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.5625rem;
    font-weight: 600;
  }

  .hs-preview-min[data-zero='true'] {
    color: var(--hs-dim);
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-preview-row {
      gap: 0.61rem;
      padding: 0.488rem 0.549rem;
    }
    .hs-preview-min {
      font-size: 1.512rem;
    }
    .hs-preview-min small {
      font-size: 0.7425rem;
    }
  }
</style>
