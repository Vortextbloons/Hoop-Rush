<script lang="ts">
  import type { TeamIdentity } from '#lib/assets/shared-art.js';

  let {
    abbreviation = undefined,
    primaryColor = undefined,
    secondaryColor = undefined,
    team = undefined,
    size = 'md',
    class: className = '',
  }: {
    abbreviation?: string;
    primaryColor?: string;
    secondaryColor?: string;
    /** Structural team supplying abbreviation/colors when not given explicitly. */
    team?: Pick<TeamIdentity, 'abbreviation' | 'colors'> | null;
    size?: 'sm' | 'md' | 'lg';
    class?: string;
  } = $props();

  const effectiveAbbreviation = $derived(abbreviation ?? team?.abbreviation ?? '');
  const badgeStyle = $derived(
    `--team-badge-primary:${primaryColor ?? team?.colors.primary ?? ''};--team-badge-secondary:${secondaryColor ?? team?.colors.secondary ?? ''};`,
  );
</script>

<span class={['team-badge', className]} data-size={size} style={badgeStyle} aria-hidden="true">
  <span class="team-badge-stripe"></span>
  <span class="team-badge-text">{effectiveAbbreviation}</span>
</span>

<style>
  .team-badge {
    position: relative;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border: 1px solid rgb(255 255 255 / 0.14);
    border-radius: 0.25rem;
    background: linear-gradient(
      145deg,
      color-mix(in oklab, var(--team-badge-primary) 72%, #0c0d10) 0%,
      color-mix(in oklab, var(--team-badge-primary) 34%, #0c0d10) 100%
    );
    color: #f8f9fb;
    font-family: var(--font-display);
    font-weight: 800;
    letter-spacing: 0.05em;
    line-height: 1;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.1);
  }

  .team-badge[data-size='sm'] {
    width: 1.75rem;
    height: 1.75rem;
    font-size: 0.6875rem;
  }

  .team-badge[data-size='md'] {
    width: 2.5rem;
    height: 2.5rem;
    font-size: 0.92rem;
  }

  .team-badge[data-size='lg'] {
    width: 3.5rem;
    height: 3.5rem;
    font-size: 1.25rem;
  }

  .team-badge-stripe {
    position: absolute;
    inset: auto 0 0 0;
    height: 16%;
    background: var(--team-badge-secondary);
    opacity: 0.95;
  }

  .team-badge-text {
    position: relative;
    z-index: 1;
    transform: translateY(-4%);
    text-shadow: 0 1px 3px rgb(0 0 0 / 0.55);
  }
</style>
