<script lang="ts">
  let {
    overall,
    variant,
    ariaLabel = undefined,
  }: {
    readonly overall: number | string;
    readonly variant: 'draft' | 'athlete' | 'fa' | 'player' | 'action';
    readonly ariaLabel?: string;
  } = $props();

  const chipClass = $derived(
    {
      draft: 'hl-draft-overall',
      athlete: 'hl-athlete-overall',
      fa: 'hl-free-agency-overall',
      player: 'hl-player-ovr',
      action: 'hl-action-ovr',
    }[variant],
  );
</script>

<span class={`${chipClass} hl-ovr-chip--${variant}`} aria-label={ariaLabel}>
  <strong>{overall}</strong>
  <span>OVR</span>
</span>

<style>
  .hl-draft-overall,
  .hl-athlete-overall,
  .hl-free-agency-overall,
  .hl-player-ovr,
  .hl-action-ovr {
    display: grid;
    justify-items: center;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 60%, var(--hl-line));
    background: color-mix(in srgb, var(--hl-navy) 82%, transparent);
  }

  .hl-draft-overall strong,
  .hl-athlete-overall strong,
  .hl-free-agency-overall strong,
  .hl-player-ovr strong,
  .hl-action-ovr strong {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-weight: 900;
    line-height: 0.9;
  }

  .hl-draft-overall {
    position: absolute;
    right: 0.7rem;
    bottom: 0.7rem;
    z-index: 2;
    padding: 0.35rem 0.55rem;
    border-radius: 0.55rem;
    animation: hl-draft-chip 500ms ease-out 220ms both;
  }

  .hl-draft-overall strong {
    font-size: 1.5rem;
  }

  @keyframes hl-draft-chip {
    from {
      opacity: 0;
      transform: scale(0.85);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  .hl-athlete-overall {
    position: absolute;
    right: 0.65rem;
    bottom: 0.65rem;
    z-index: 2;
    padding: 0.35rem 0.55rem;
    border-radius: 0.55rem;
  }

  .hl-athlete-overall strong {
    font-size: 1.5rem;
  }

  .hl-athlete-overall span {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    letter-spacing: 0.1em;
  }

  .hl-free-agency-overall {
    flex: 0 0 auto;
    padding: 0.3rem 0.5rem;
    border-radius: 0.5rem;
  }

  .hl-free-agency-overall strong {
    font-size: 1.3rem;
  }

  .hl-player-ovr {
    position: absolute;
    right: 0.6rem;
    bottom: 0.6rem;
    padding: 0.3rem 0.5rem;
    border-radius: 0.5rem;
  }

  .hl-player-ovr strong {
    font-size: 1.6rem;
  }

  .hl-player-ovr span {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.48rem;
    letter-spacing: 0.1em;
  }

  .hl-action-ovr {
    flex: none;
    padding: 0.25rem 0.45rem;
    border-radius: 0.5rem;
  }

  .hl-action-ovr strong {
    font-size: 1.05rem;
  }

  .hl-action-ovr span {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.45rem;
    letter-spacing: 0.1em;
  }

  @media (prefers-reduced-motion: reduce) {
    .hl-draft-overall {
      animation: none;
    }
  }
</style>
