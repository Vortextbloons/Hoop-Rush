<script lang="ts">
  import { UNIVERSE_EDITION_FRANCHISES } from '@hoop-rush/data-contracts';
  import { teamAccentColor } from '../../format.ts';

  let {
    franchiseId = null,
    teamId = null,
    abbreviation = null,
    displayName = null,
    accent = null,
    size = 'md',
    class: className = '',
  }: {
    franchiseId?: string | null;
    teamId?: string | null;
    abbreviation?: string | null;
    displayName?: string | null;
    /** CSS color override; defaults to a deterministic hue from the team id. */
    accent?: string | null;
    size?: 'sm' | 'md' | 'lg';
    class?: string;
  } = $props();

  const id = $derived(franchiseId ?? teamId ?? '');
  const franchise = $derived(UNIVERSE_EDITION_FRANCHISES.find((entry) => entry.franchiseId === id) ?? null);
  const label = $derived((abbreviation ?? franchise?.abbreviation ?? displayName ?? id.slice(0, 3)).toUpperCase());
  const color = $derived(accent ?? (id !== '' ? teamAccentColor(id) : 'var(--color-primary)'));
  const title = $derived(displayName ?? franchise?.displayName ?? label);
</script>

<span class={['team-badge', className]} data-size={size} style="--team-accent: {color}" role="img" aria-label={title} {title}>
  <span aria-hidden="true">{label}</span>
</span>

<style>
  .team-badge {
    --team-accent: var(--color-primary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    min-width: 2.5rem;
    padding: 0.25rem 0.5rem;
    border: 1px solid color-mix(in oklab, var(--team-accent) 65%, transparent);
    border-radius: var(--radius-sm);
    background: color-mix(in oklab, var(--team-accent) 22%, var(--color-surface-2));
    color: color-mix(in oklab, var(--team-accent) 45%, white);
    font-family: var(--font-display);
    font-size: 0.8125rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    line-height: 1;
    white-space: nowrap;
  }
  .team-badge[data-size='sm'] {
    min-width: 2rem;
    padding: 0.1875rem 0.375rem;
    font-size: 0.6875rem;
  }
  .team-badge[data-size='lg'] {
    min-width: 3.5rem;
    padding: 0.4375rem 0.75rem;
    font-size: 1.0625rem;
  }
</style>
