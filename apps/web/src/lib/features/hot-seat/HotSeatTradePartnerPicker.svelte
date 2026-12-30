<script lang="ts">
  import type { HotSeatTeam } from '@hoop-rush/data-contracts';
  import { Check, ChevronLeft, ChevronRight } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import IconButton from '#lib/components/ui/IconButton.svelte';
  import { gmPersonalityLabel, teamColorsOf, teamIdentityOf } from './hot-seat-presentation.js';

  let {
    teams,
    selectedTeamId,
    seasonKey,
    onSelect,
    title = 'Trade partner',
    note = 'Pick the front office across the table. Switching teams clears the incoming package.',
  }: {
    teams: readonly HotSeatTeam[];
    selectedTeamId: string;
    seasonKey: string;
    onSelect: (teamId: string) => void;
    title?: string;
    note?: string;
  } = $props();

  let railEl = $state<HTMLDivElement | null>(null);

  function scrollRail(direction: 1 | -1): void {
    if (railEl === null) return;
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    railEl.scrollBy({
      left: direction * Math.max(railEl.clientWidth * 0.72, 240),
      behavior: reduce ? 'auto' : 'smooth',
    });
  }
</script>

<section class="partner-picker" aria-label="Trade partner">
  <div class="partner-picker-head">
    {#if title || note}
      <div class="min-w-0">
        {#if title}<p class="hs-kicker">{title}</p>{/if}
        {#if note}<p class="partner-picker-note">{note}</p>{/if}
      </div>
    {/if}
    {#if teams.length > 0}
      <div class="partner-picker-nav">
        <IconButton label="Scroll trade partners left" size="sm" onclick={() => scrollRail(-1)}>
          <ChevronLeft size={16} aria-hidden="true" />
        </IconButton>
        <IconButton label="Scroll trade partners right" size="sm" onclick={() => scrollRail(1)}>
          <ChevronRight size={16} aria-hidden="true" />
        </IconButton>
      </div>
    {/if}
  </div>

  {#if teams.length === 0}
    <p class="partner-picker-empty">
      No rival front offices are available in this franchise. Open a franchise with at least one
      rival team to build a deal.
    </p>
  {:else}
    <div bind:this={railEl} class="partner-rail" role="group" aria-label="Choose a trade partner">
      {#each teams as team (team.teamId)}
        {@const active = team.teamId === selectedTeamId}
        {@const colors = teamColorsOf(team.teamId)}
        <button
          type="button"
          class="partner-tile"
          aria-pressed={active}
          aria-label={`Trade with ${team.displayName}, ${gmPersonalityLabel(team.gmPersonality)} GM`}
          title={team.displayName}
          style={`--team-primary:${colors.primary};--team-secondary:${colors.secondary};`}
          onclick={() => onSelect(team.teamId)}
        >
          <span class="partner-tile-logo" aria-hidden="true">
            <TeamLogo team={teamIdentityOf(team)} {seasonKey} size="sm" />
          </span>
          <span class="partner-tile-copy">
            <strong>{team.displayName}</strong>
            <span>{gmPersonalityLabel(team.gmPersonality)} GM</span>
          </span>
          {#if active}
            <span class="partner-tile-check" aria-hidden="true">
              <Check size={11} strokeWidth={3.2} />
            </span>
          {/if}
        </button>
      {/each}
    </div>
  {/if}
</section>

<style>
  .partner-picker {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
  }

  .partner-picker-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.75rem;
    min-width: 0;
  }

  .partner-picker-note {
    margin: 0.18rem 0 0;
    max-width: 68ch;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.7rem;
    line-height: 1.35;
  }

  .partner-picker-nav {
    display: inline-flex;
    flex: none;
    gap: 0.35rem;
    margin-left: auto;
  }

  .partner-rail {
    display: flex;
    gap: 0.45rem;
    min-width: 0;
    padding: 0.15rem 0.15rem 0.5rem;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scroll-snap-type: x proximity;
    scrollbar-color: color-mix(in oklab, var(--trade-gold, #ffda46) 38%, #374151) transparent;
    scrollbar-width: thin;
  }

  .partner-tile {
    position: relative;
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 0.55rem;
    width: 11rem;
    min-width: 0;
    min-height: 3.25rem;
    padding: 0.42rem 0.55rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.4rem;
    background:
      radial-gradient(
        110% 130% at 0% 0%,
        color-mix(in oklab, var(--team-primary) 16%, transparent) 0%,
        transparent 64%
      ),
      linear-gradient(180deg, rgb(19 24 32 / 0.9) 0%, rgb(10 13 18 / 0.8) 100%);
    color: var(--hs-ink, #f3f1eb);
    font: inherit;
    text-align: left;
    cursor: pointer;
    scroll-snap-align: start;
    outline: none;
    transition:
      border-color 140ms ease,
      background-color 140ms ease,
      box-shadow 140ms ease;
  }

  .partner-tile:hover {
    border-color: color-mix(in oklab, var(--team-primary) 52%, rgb(243 241 235 / 0.3));
  }

  .partner-tile:focus-visible {
    outline: 2px solid var(--trade-gold, #ffda46);
    outline-offset: 2px;
  }

  .partner-tile[aria-pressed='true'] {
    border-color: var(--trade-gold, #ffda46);
    background:
      radial-gradient(
        120% 150% at 0% 0%,
        color-mix(in oklab, var(--team-primary) 36%, transparent) 0%,
        transparent 70%
      ),
      linear-gradient(180deg, rgb(255 218 70 / 0.16) 0%, rgb(15 16 14 / 0.9) 100%);
    box-shadow:
      inset 0 0 0 1px rgb(255 218 70 / 0.32),
      0 10px 22px -16px rgb(255 218 70 / 0.62);
  }

  .partner-tile-logo {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.15rem;
    height: 2.15rem;
    padding: 0.18rem;
    border: 1px solid rgb(243 241 235 / 0.14);
    border-radius: 999px;
    background: radial-gradient(circle at 36% 28%, #263044, #10141c 86%);
  }

  .partner-tile[aria-pressed='true'] .partner-tile-logo {
    border-color: color-mix(in oklab, var(--trade-gold, #ffda46) 58%, #ffffff);
    background: radial-gradient(circle at 36% 28%, #37301a, #12110c 86%);
  }

  .partner-tile-copy {
    display: grid;
    flex: 1 1 auto;
    gap: 0.08rem;
    min-width: 0;
  }

  .partner-tile-copy strong {
    overflow: hidden;
    font-size: 0.76rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .partner-tile-copy span {
    overflow: hidden;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.62rem;
    font-weight: 600;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .partner-tile[aria-pressed='true'] .partner-tile-copy strong {
    color: #ffec9e;
  }

  .partner-tile-check {
    position: absolute;
    top: 0.32rem;
    right: 0.32rem;
    display: grid;
    place-items: center;
    width: 1.05rem;
    height: 1.05rem;
    border-radius: 999px;
    background: var(--trade-gold, #ffda46);
    color: var(--trade-gold-ink, #090b0f);
  }

  .partner-picker-empty {
    margin: 0;
    padding: 0.7rem 0.8rem;
    border: 1px dashed var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.35rem;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.75rem;
    line-height: 1.4;
  }

  @media (max-width: 520px) {
    .partner-tile {
      width: 10.25rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .partner-tile {
      transition: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .partner-picker {
      gap: 0.671rem;
    }
    .partner-picker-head {
      gap: 0.915rem;
    }
    .partner-picker-note {
      font-size: 0.889rem;
    }
    .partner-picker-nav {
      gap: 0.427rem;
    }
    .partner-rail {
      gap: 0.549rem;
      padding: 0.183rem 0.183rem 0.61rem;
    }
    .partner-tile {
      gap: 0.671rem;
      padding: 0.5124rem 0.671rem;
    }
    .partner-tile-logo {
      width: 2.666rem;
      height: 2.666rem;
      padding: 0.2196rem;
    }
    .partner-tile-copy {
      gap: 0.0976rem;
    }
    .partner-tile-copy strong {
      font-size: 0.9272rem;
    }
    .partner-tile-copy span {
      font-size: 0.8184rem;
    }
    .partner-picker-empty {
      padding: 0.854rem 0.976rem;
      font-size: 0.915rem;
    }
  }
</style>
