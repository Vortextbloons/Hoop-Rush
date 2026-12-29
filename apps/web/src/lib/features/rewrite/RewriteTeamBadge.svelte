<script lang="ts">
  import type { RewriteTeam } from '@hoop-rush/data-contracts';
  import { teamAccentStyle } from './rewrite-presentation.js';

  let {
    team,
    size = 'md',
    class: className = '',
  }: {
    team: Pick<RewriteTeam, 'abbreviation' | 'colors'>;
    size?: 'sm' | 'md' | 'lg';
    class?: string;
  } = $props();
</script>

<span
  class={['rw-team-badge', className]}
  data-size={size}
  style={teamAccentStyle(team)}
  aria-hidden="true"
>
  <span class="rw-team-badge-stripe"></span>
  <span class="rw-team-badge-text">{team.abbreviation}</span>
</span>

<style>
  .rw-team-badge {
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
      color-mix(in oklab, var(--rw-team-primary) 72%, #0c0d10) 0%,
      color-mix(in oklab, var(--rw-team-primary) 34%, #0c0d10) 100%
    );
    color: #f8f9fb;
    font-family: var(--font-display);
    font-weight: 800;
    letter-spacing: 0.05em;
    line-height: 1;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.1);
  }

  .rw-team-badge[data-size='sm'] {
    width: 1.75rem;
    height: 1.75rem;
    font-size: 0.68rem;
  }

  .rw-team-badge[data-size='md'] {
    width: 2.5rem;
    height: 2.5rem;
    font-size: 0.92rem;
  }

  .rw-team-badge[data-size='lg'] {
    width: 3.5rem;
    height: 3.5rem;
    font-size: 1.25rem;
  }

  .rw-team-badge-stripe {
    position: absolute;
    inset: auto 0 0 0;
    height: 16%;
    background: var(--rw-team-secondary);
    opacity: 0.95;
  }

  .rw-team-badge-text {
    position: relative;
    z-index: 1;
    transform: translateY(-4%);
    text-shadow: 0 1px 3px rgb(0 0 0 / 0.55);
  }
</style>
