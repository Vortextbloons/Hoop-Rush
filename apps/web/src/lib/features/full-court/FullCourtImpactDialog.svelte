<script lang="ts">
  import { Dialog } from 'bits-ui';
  import type { FullCourtImpactRow } from '@hoop-rush/engine';
  import Badge from '#lib/components/ui/Badge.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import FullCourtPortrait from './FullCourtPortrait.svelte';
  import FullCourtImpactCharts from './FullCourtImpactCharts.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import { formatImpact } from './full-court-impact-view.ts';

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
</script>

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
    <div class="flex flex-wrap items-center gap-3">
      <FullCourtPortrait player={view.player} {art} size="md" />
      <div class="min-w-0">
        <Dialog.Title class="text-xl font-semibold">{view.player.displayName}</Dialog.Title>
        <Dialog.Description class="text-sm text-muted-foreground">
          Impact report · {view.games}
          {view.games === 1 ? 'game' : 'games'} · {view.possessions.toLocaleString()} possessions
        </Dialog.Description>
      </div>
      <Badge tone={view.sampleMet ? 'primary' : 'neutral'} class="ml-auto shrink-0">
        {view.sampleMet ? 'Qualified sample' : 'Provisional'}
      </Badge>
    </div>
  {/snippet}

  <div class="grid gap-4">
    <FullCourtImpactCharts
      index={view.index}
      offense={view.offense}
      defense={view.defense}
      factors={view.factors}
      form={view.form}
    />

    <dl class="grid grid-cols-2 gap-3 border-t border-line-soft pt-3 text-sm">
      <div>
        <dt class="text-muted-foreground">Season value</dt>
        <dd class="font-semibold tabular-nums">{formatImpact(view.seasonValue, 0)} pts</dd>
      </div>
      <div>
        <dt class="text-muted-foreground">Raw on/off</dt>
        <dd class="font-semibold tabular-nums">
          {view.onOff === null ? '—' : formatImpact(view.onOff)}
        </dd>
      </div>
    </dl>
    <p class="text-xs text-muted-foreground">
      Impact estimates points added or lost per 100 possessions versus an average rotation player.
      Season value applies that rate to all recorded possessions. Raw on/off compares team net
      rating with the player on and off the floor in games they played.
    </p>
  </div>
</DialogShell>
