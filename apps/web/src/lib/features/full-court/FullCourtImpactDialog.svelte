<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { FULL_COURT_IMPACT_MIN_POSSESSIONS, type FullCourtImpactRow } from '@hoop-rush/engine';
  import Badge from '#lib/components/ui/Badge.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import FullCourtPortrait from './FullCourtPortrait.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import {
    formatImpact,
    formatMinutes,
    formatPossessions,
    formatRate,
  } from './full-court-impact-view.ts';

  let {
    open,
    onOpenChange,
    view,
    art = null,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    view: FullCourtImpactRow;
    art?: FullCourtArt | null;
  } = $props();

  const splits = $derived([
    { key: 'on', label: 'On court', sample: view.on },
    { key: 'off', label: 'Off court', sample: view.off },
  ]);
</script>

<DialogShell
  {open}
  {onOpenChange}
  layout="center"
  size="xl"
  closeLabel="Close player impact report"
  headerClass="mb-4"
  contentClass="max-h-[90vh] overflow-y-auto"
>
  {#snippet header()}
    <div class="flex flex-wrap items-center gap-3">
      <FullCourtPortrait player={view.player} {art} size="md" />
      <div class="min-w-0">
        <Dialog.Title class="text-xl font-semibold">{view.player.displayName}</Dialog.Title>
        <Dialog.Description class="text-sm text-muted-foreground">
          On-court splits · {view.games}
          {view.games === 1 ? 'game' : 'games'} · {formatMinutes(view.on.minutes)} minutes on court
        </Dialog.Description>
      </div>
      <Badge tone={view.on.sampleMet ? 'primary' : 'neutral'} class="ml-auto shrink-0">
        {view.on.sampleMet ? 'Sample met' : 'Small sample'}
      </Badge>
    </div>
  {/snippet}

  <div class="grid gap-4">
    <div class="overflow-x-auto rounded-lg border border-line-soft">
      <table class="w-full text-sm">
        <thead>
          <tr class="border-b border-line-soft text-left text-xs text-muted-foreground">
            <th class="px-3 py-2 font-semibold">Split</th>
            <th class="px-3 py-2 text-right font-semibold">MIN</th>
            <th class="px-3 py-2 text-right font-semibold">POSS</th>
            <th class="px-3 py-2 text-right font-semibold">+/−</th>
            <th class="px-3 py-2 text-right font-semibold">ORTG</th>
            <th class="px-3 py-2 text-right font-semibold">DRTG</th>
            <th class="px-3 py-2 text-right font-semibold">NET</th>
          </tr>
        </thead>
        <tbody>
          {#each splits as split (split.key)}
            <tr class="border-b border-line-soft last:border-b-0">
              <th class="px-3 py-2 text-left font-semibold">{split.label}</th>
              <td class="px-3 py-2 text-right tabular-nums">
                {formatMinutes(split.sample.minutes)}
              </td>
              <td class="px-3 py-2 text-right tabular-nums">
                {formatPossessions(split.sample.possessions)}
              </td>
              <td
                class={[
                  'px-3 py-2 text-right tabular-nums',
                  {
                    'text-positive': split.sample.plusMinus > 0,
                    'text-negative': split.sample.plusMinus < 0,
                  },
                ]}
              >
                {split.sample.possessions === 0 ? '—' : formatImpact(split.sample.plusMinus, 0)}
              </td>
              <td class="px-3 py-2 text-right tabular-nums">
                {formatRate(split.sample.offense)}
              </td>
              <td class="px-3 py-2 text-right tabular-nums">
                {formatRate(split.sample.defense)}
              </td>
              <td
                class={[
                  'px-3 py-2 text-right font-bold tabular-nums',
                  {
                    'text-positive': (split.sample.net ?? 0) > 0,
                    'text-negative': (split.sample.net ?? 0) < 0,
                  },
                ]}
              >
                {formatRate(split.sample.net)}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    <dl class="grid grid-cols-2 gap-3 border-t border-line-soft pt-3 text-sm">
      <div>
        <dt class="text-muted-foreground">On/off net</dt>
        <dd class="font-semibold tabular-nums">
          {view.onOff === null ? '—' : formatImpact(view.onOff)}
        </dd>
      </div>
      <div>
        <dt class="text-muted-foreground">Possessions</dt>
        <dd class="font-semibold tabular-nums">
          {formatPossessions(view.on.possessions)} on · {formatPossessions(view.off.possessions)} off
        </dd>
      </div>
    </dl>

    {#if !view.on.sampleMet}
      <p class="text-xs text-muted-foreground">
        On-court sample is below {FULL_COURT_IMPACT_MIN_POSSESSIONS} possessions, so these rates are provisional.
      </p>
    {/if}
    {#if view.off.possessions === 0}
      <p class="text-xs text-muted-foreground">
        No off-court possessions were recorded for this player in these games.
      </p>
    {:else if !view.off.sampleMet}
      <p class="text-xs text-muted-foreground">
        Off-court sample is below {FULL_COURT_IMPACT_MIN_POSSESSIONS} possessions; on/off is provisional.
      </p>
    {/if}

    <p class="text-xs text-muted-foreground">
      Observed on/off splits from recorded five-man lineups in games with complete lineup facts.
      Minutes and possessions are on-court totals; +/− is points for minus points against. ORTG and
      DRTG are points scored and allowed per 100 possessions; NET is ORTG minus DRTG. Off-court
      totals use the other recorded lineups from those same games. These are raw results, not
      adjusted estimates or projections.
    </p>
  </div>
</DialogShell>
