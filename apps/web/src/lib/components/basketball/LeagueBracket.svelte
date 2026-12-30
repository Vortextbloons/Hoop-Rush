<script lang="ts">
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import { franchiseIdentityOf } from '#lib/branding.js';
  import { franchiseStyleOf } from '#lib/franchise-colors.js';
  import PlayoffBracket from './PlayoffBracket.svelte';
  import type { BracketSeries, BracketTeamIdentity } from './playoff-bracket.js';

  interface LeagueBracketEntry {
    readonly teamId: string;
    readonly displayName: string;
    readonly seed: number;
  }

  let {
    series,
    entries,
    manifest = null,
    userTeamId = null,
    ariaLabel = 'Playoff bracket',
    eyebrow = null,
    title = 'Playoff bracket',
    onTeamSelect = null,
    onSeriesSelect = null,
    selectedSeriesId = null,
  }: {
    series: readonly BracketSeries[];
    entries: readonly LeagueBracketEntry[];
    manifest?: HoopRushManifest | null;
    userTeamId?: string | null;
    ariaLabel?: string;
    eyebrow?: string | null;
    title?: string;
    onTeamSelect?: ((teamId: string) => void) | null;
    onSeriesSelect?: ((series: BracketSeries) => void) | null;
    selectedSeriesId?: string | null;
  } = $props();

  const entriesById = $derived(new Map(entries.map((entry) => [entry.teamId, entry])));

  function nameOf(teamId: string): string {
    return entriesById.get(teamId)?.displayName ?? teamId;
  }

  function seedOf(teamId: string): number {
    return entriesById.get(teamId)?.seed ?? 0;
  }

  function identityOf(teamId: string): BracketTeamIdentity | null {
    if (manifest === null) return null;
    const identity = franchiseIdentityOf(manifest, teamId);
    if (identity === null) return null;
    return {
      franchiseId: identity.franchiseId,
      teamExternalId: identity.teamExternalId,
      abbreviation: identity.abbreviation,
    };
  }

  function styleOf(teamId: string): string | null {
    return franchiseStyleOf(teamId);
  }
</script>

<PlayoffBracket
  {series}
  {manifest}
  {userTeamId}
  teamNameOf={nameOf}
  teamSeedOf={seedOf}
  teamIdentityOf={identityOf}
  {ariaLabel}
  {eyebrow}
  {title}
  onTeamSelect={onTeamSelect ?? undefined}
  onSeriesSelect={onSeriesSelect === null ? undefined : (entry) => onSeriesSelect(entry)}
  {selectedSeriesId}
  teamStyleOf={styleOf}
/>
