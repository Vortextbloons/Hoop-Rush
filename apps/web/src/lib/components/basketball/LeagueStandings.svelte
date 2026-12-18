<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import ConferenceStandingsTable from './ConferenceStandingsTable.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';

  interface LeagueStandingsTable {
    readonly key: string;
    readonly label: string;
    readonly caption: string;
    readonly rows: readonly {
      readonly teamId: string;
      readonly displayName: string;
      readonly wins: number;
      readonly losses: number;
      readonly pointDifferential: number;
      readonly seed: number;
      readonly qualified: boolean;
    }[];
  }

  let {
    tables,
    eyebrow,
    title,
    description = null,
    ariaLabel = title,
    seedLabel = null,
    userTeamId = null,
    manifest = null,
    onTeamSelect = null,
    actions: actionsSnippet = null,
  }: {
    tables: readonly LeagueStandingsTable[];
    eyebrow: string;
    title: string;
    description?: string | null;
    ariaLabel?: string;
    seedLabel?: string | null;
    userTeamId?: string | null;
    manifest?: HoopRushManifest | null;
    onTeamSelect?: ((teamId: string) => void) | null;
    actions?: Snippet | null;
  } = $props();
</script>

<Panel as="section" padding="none" class="p-4 sm:p-6" aria-label={ariaLabel}>
  <SectionHeading {eyebrow} {title} size="md" {description}>
    {#snippet actions()}
      {#if seedLabel !== null}
        <p
          class="rounded-full border border-primary/40 bg-primary/10 px-3 py-1 font-mono text-[10px] font-bold text-primary uppercase"
        >
          {seedLabel}
        </p>
      {/if}
      {@render actionsSnippet?.()}
    {/snippet}
  </SectionHeading>

  <div class="mt-4 grid gap-4 lg:grid-cols-2">
    {#each tables as table (table.key)}
      <ConferenceStandingsTable
        conferenceLabel={table.label}
        caption={table.caption}
        rows={table.rows}
        {userTeamId}
        {onTeamSelect}
        {manifest}
      />
    {/each}
  </div>
</Panel>
