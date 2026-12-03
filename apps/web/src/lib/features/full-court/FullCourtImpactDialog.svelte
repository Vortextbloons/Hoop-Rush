<script lang="ts">
  import { Dialog } from 'bits-ui';
  import Badge from '#lib/components/ui/Badge.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import FullCourtPortrait from './FullCourtPortrait.svelte';
  import FullCourtImpactCharts from './FullCourtImpactCharts.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import type { FullCourtImpactView } from './full-court-impact-view.ts';

  let {
    open,
    onOpenChange,
    view,
    art = null,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    view: FullCourtImpactView | null;
    art?: FullCourtArt | null;
  } = $props();
</script>

{#if view !== null}
  <DialogShell
    {open}
    {onOpenChange}
    layout="center"
    size="xl"
    closeLabel="Close impact report"
    headerClass="mb-4"
    contentClass="max-h-[90vh] overflow-y-auto"
  >
    {#snippet header()}
      <div class="flex items-center gap-3">
        <FullCourtPortrait player={view} {art} size="md" />
        <div class="min-w-0">
          <Dialog.Title class="text-xl font-semibold">{view.displayName}</Dialog.Title>
          <Dialog.Description class="text-sm text-muted-foreground">
            Impact report · {view.games}
            {view.games === 1 ? 'game' : 'games'} · {view.possessions.toLocaleString()} possessions
          </Dialog.Description>
        </div>
        <Badge tone={view.sampleMet ? 'primary' : 'neutral'} class="ml-auto shrink-0">
          {view.sampleMet ? 'Qualified sample' : 'Limited sample'}
        </Badge>
      </div>
    {/snippet}

    <div class="grid gap-4">
      <p class="text-sm leading-relaxed text-muted-foreground">{view.summary}</p>

      <FullCourtImpactCharts
        index={view.index}
        offense={view.offense}
        defense={view.defense}
        twoWay={view.twoWay}
        factors={view.factors}
        form={view.form}
      />

      <div class="border-t border-line-soft pt-3 text-xs text-muted-foreground">
        <p>
          The index is the average of lineup-adjusted offense and defense. On/off is reported for
          context but carries no weight. Ratings shrink toward league average when the sample is
          small; 50 is an average player. Six-factor bars show production against the league
          baseline, not raw counting stats.
        </p>
      </div>
    </div>
  </DialogShell>
{/if}
