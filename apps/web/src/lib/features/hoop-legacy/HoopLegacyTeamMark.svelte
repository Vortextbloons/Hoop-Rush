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
    variant,
    mode = 'standard',
    compact = false,
  }: {
    readonly team: HoopLegacyTeamView;
    readonly manifest: HoopRushManifest | null;
    readonly className?: string;
    readonly variant: HoopLegacyTeamMarkVariant;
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
  const fallbackClass = $derived(
    variant === 'career'
      ? `hl-tm-fallback--career ${className}`.trim()
      : variant === 'gamecast'
        ? `hl-tm-fallback--gamecast ${className}`.trim()
        : variant === 'season'
          ? `hl-tm-fallback--season${compact ? ' hl-tm-fallback--compact' : ''}`
          : variant === 'playoff'
            ? 'hl-tm-fallback--playoff'
            : variant === 'history'
              ? 'hl-tm-fallback--history'
              : variant === 'summary'
                ? 'hl-tm-fallback--summary'
                : 'hl-tm-fallback--offer',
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
  <span class="hl-tm-neutral--offer">{team.abbreviation}</span>
{:else if showFallback}
  <span class={fallbackClass} aria-hidden={variant === 'offer' ? undefined : 'true'}
    >{team.abbreviation}</span
  >
{/if}

<style>
  .hl-tm-fallback--career {
    display: inline-grid;
    width: 2.25rem;
    height: 2.25rem;
    place-items: center;
    border: 1px dashed color-mix(in srgb, var(--hl-muted) 65%, transparent);
    border-radius: 0.3rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
  }

  .hl-tm-fallback--career.hl-matchup-logo {
    width: 3rem;
    height: 3rem;
  }

  .hl-tm-fallback--career.hl-gameday-athlete-logo {
    width: 2rem;
    height: 2rem;
  }

  .hl-tm-fallback--career.hl-final-logo {
    width: 2.75rem;
    height: 2.75rem;
  }

  .hl-tm-fallback--gamecast {
    display: inline-grid;
    flex: 0 0 auto;
    place-items: center;
    border: 1px dashed color-mix(in srgb, var(--hl-muted) 65%, transparent);
    border-radius: 0.3rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
  }

  .hl-tm-fallback--season {
    display: inline-grid;
    width: 1.6rem;
    height: 1.6rem;
    flex: 0 0 auto;
    place-items: center;
    border: 1px dashed color-mix(in srgb, var(--hl-muted) 60%, transparent);
    border-radius: 0.3rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 700;
  }

  .hl-tm-fallback--compact {
    width: 1.15rem;
    height: 1.15rem;
  }

  .hl-tm-fallback--playoff {
    display: inline-grid;
    width: 3rem;
    height: 3rem;
    place-items: center;
    border: 1px dashed var(--hl-line-strong);
    border-radius: 0.5rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.8rem;
    font-weight: 800;
  }

  .hl-tm-fallback--history {
    display: inline-grid;
    min-width: 1.3rem;
    height: 1.3rem;
    place-items: center;
    border: 1px dashed color-mix(in srgb, var(--hl-muted) 65%, transparent);
    border-radius: 0.25rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-weight: 700;
  }

  .hl-tm-fallback--summary {
    display: inline-grid;
    min-width: 2.1rem;
    height: 2.1rem;
    place-items: center;
    border: 1px dashed color-mix(in srgb, var(--hl-muted) 65%, transparent);
    border-radius: 0.35rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
  }

  .hl-tm-fallback--offer,
  .hl-tm-neutral--offer {
    display: grid;
    width: 1.85rem;
    height: 1.85rem;
    place-items: center;
    border-radius: 0.35rem;
    background: var(--hl-surface-3);
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
  }

  .hl-tm-neutral--offer {
    border: 1px dashed color-mix(in srgb, var(--hl-muted) 65%, transparent);
    border-radius: 0.25rem;
    color: var(--hl-muted);
    font-size: 0.5rem;
  }

  @media (max-width: 560px) {
    .hl-tm-fallback--career.hl-matchup-logo {
      width: 2.4rem;
      height: 2.4rem;
    }

    .hl-tm-fallback--playoff {
      width: 2.2rem;
      height: 2.2rem;
    }
  }

  @media (max-width: 380px) {
    .hl-tm-fallback--career.hl-final-logo {
      width: 2.2rem;
      height: 2.2rem;
    }
  }
</style>
