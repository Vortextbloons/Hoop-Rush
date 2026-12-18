<script lang="ts">
  import type { Snippet } from 'svelte';
  import { formatAverage } from '#lib/format.js';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';

  let {
    pointsFor,
    pointsAgainst,
    games,
    ariaLabel,
    eyebrow = 'Team',
    title = 'Your season so far',
    actions: actionsSnippet = null,
    children = null,
  }: {
    pointsFor: number;
    pointsAgainst: number;
    games: number;
    ariaLabel: string;
    eyebrow?: string;
    title?: string;
    actions?: Snippet | null;
    children?: Snippet | null;
  } = $props();

  const net = $derived(pointsFor - pointsAgainst);
  const diffTone = $derived(net > 0 ? 'primary' : net < 0 ? 'negative' : 'muted');
  const signedPerGame = $derived.by(() => {
    if (games === 0) return '—';
    const average = net / games;
    return average > 0 ? `+${average.toFixed(1)}` : average.toFixed(1);
  });
  const signedNet = $derived(net > 0 ? `+${String(net)}` : String(net));
</script>

<Panel as="section" padding="md" aria-label={ariaLabel}>
  <SectionHeading {eyebrow} {title} level={2} size="md">
    {#snippet actions()}
      {@render actionsSnippet?.()}
    {/snippet}
  </SectionHeading>
  {#if games === 0}
    <p class="mt-2 text-xs text-muted-foreground">No played games yet.</p>
  {/if}
  <StatGrid class="mt-4" columns={4} mobile={2}>
    <StatTile
      label="Points / game"
      size="md"
      surface="tile"
      value={formatAverage(pointsFor, games)}
    />
    <StatTile
      label="Opponent points / game"
      size="md"
      surface="tile"
      value={formatAverage(pointsAgainst, games)}
    />
    <StatTile label="Average diff" size="md" surface="tile" tone={diffTone} value={signedPerGame} />
    <StatTile label="Net points" size="md" surface="tile" tone={diffTone} value={signedNet} />
  </StatGrid>
  {@render children?.()}
</Panel>
