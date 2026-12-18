<script lang="ts">
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import type { HoopLegacyTeamView } from './hoop-legacy-view.js';

  export type HoopLegacyTeamMarkVariant =
    'career' | 'gamecast' | 'season' | 'playoff' | 'history' | 'summary' | 'offer';
  export type HoopLegacyTeamMarkMode = 'standard' | 'draft-offer' | 'fa-offer' | 'draft-outcome';

  let {
    team,
    manifest,
    className = '',
    variant = 'season',
    mode = 'standard',
    compact = false,
  }: {
    readonly team: HoopLegacyTeamView;
    readonly manifest: HoopRushManifest | null;
    readonly className?: string;
    readonly variant?: HoopLegacyTeamMarkVariant;
    readonly mode?: HoopLegacyTeamMarkMode;
    readonly compact?: boolean;
  } = $props();

  const showLogo = $derived(
    mode === 'draft-offer' || mode === 'draft-outcome'
      ? manifest !== null && !team.neutral
      : manifest !== null && Boolean(team.teamExternalId) && !team.neutral,
  );
  const showNeutral = $derived(
    !showLogo &&
      (mode === 'fa-offer'
        ? Boolean(team.neutral)
        : mode === 'draft-offer'
          ? manifest !== null && Boolean(team.neutral)
          : mode === 'draft-outcome'
            ? Boolean(team.neutral)
            : false),
  );
  const showFallback = $derived(!showLogo && !showNeutral && mode !== 'draft-outcome');
  const sizeClass = $derived(
    variant === 'playoff'
      ? 'hl-mark--lg'
      : variant === 'season'
        ? compact
          ? 'hl-mark--compact'
          : ''
        : variant === 'history'
          ? ''
          : 'hl-mark--md',
  );
</script>

{#if showLogo && manifest !== null}
  <TeamLogo
    {manifest}
    franchiseId={team.id}
    teamExternalId={team.teamExternalId ?? ''}
    logoCandidates={[...(team.logoCandidates ?? [])]}
    {className}
    eager={mode === 'standard'}
  />
{:else if showNeutral}
  <span class="hl-mark {sizeClass} {className}">{team.abbreviation}</span>
{:else if showFallback}
  <span
    class="hl-mark {sizeClass} {className}"
    aria-hidden={variant === 'offer' ? undefined : 'true'}>{team.abbreviation}</span
  >
{/if}
