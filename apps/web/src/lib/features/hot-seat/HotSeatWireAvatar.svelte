<script lang="ts">
  import type { HotSeatTeam, WirePersona } from '@hoop-rush/data-contracts';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import { teamIdentityOf } from './hot-seat-presentation.js';

  let {
    persona = null,
    team = null,
    seasonKey = undefined,
    initials = '',
    color = undefined,
    size = 'md',
  }: {
    persona?: WirePersona | null;
    team?: HotSeatTeam | null;
    seasonKey?: string | undefined;
    initials?: string;
    color?: string | undefined;
    size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  } = $props();
</script>

<span
  class="hs-wa"
  data-size={size}
  data-persona={persona ?? undefined}
  style={color ? `--hs-wa-color: ${color}` : undefined}
  aria-hidden="true"
>
  {#if team !== null}
    <span class="hs-wa-team">
      <TeamLogo team={teamIdentityOf(team)} {seasonKey} size="xs" />
    </span>
  {:else if persona === 'insider'}
    <svg class="hs-wa-art" viewBox="0 0 64 64" focusable="false">
      <circle
        cx="32"
        cy="26"
        r="27"
        fill="none"
        stroke="#fff"
        stroke-opacity="0.16"
        stroke-width="1.2"
      />
      <circle
        cx="32"
        cy="26"
        r="21"
        fill="none"
        stroke="#fff"
        stroke-opacity="0.12"
        stroke-width="1"
      />
      <path d="M9 64c1.5-11 10-16.5 23-16.5S53.5 53 55 64z" fill="#0c2438" />
      <path d="M22 49l6-3.5 4 6-5.5 12.5H17z" fill="#133854" />
      <path d="M42 49l-6-3.5-4 6 5.5 12.5H47z" fill="#133854" />
      <path d="M26 47l6 5 6-5 3 17H23z" fill="#f3f1eb" />
      <path d="M32 52l2.4 4.2-2.4 8-2.4-8z" fill="#38bdf8" />
      <path d="M27.5 42h9v8.2c-2.8 1.6-6.2 1.6-9 0z" fill="#e0a87b" />
      <ellipse cx="32" cy="29.5" rx="10.6" ry="12.4" fill="#f2c49d" />
      <circle cx="21.3" cy="31" r="2.2" fill="#e9b88e" />
      <circle cx="42.7" cy="31" r="2.2" fill="#e9b88e" />
      <path
        d="M20.6 29.5c-.8-7.4 3.6-12.8 11.4-12.8 7.8 0 11.8 4.8 11.4 12.2-2-4.4-4.8-6.2-8.6-6.4-3.8-.2-8.4 1-11 4.4-.9 1.1-1.9 2-3.2 2.6z"
        fill="#221915"
      />
      <path
        d="M26.4 28.7c1.4-.8 3-.8 4.3-.1M33.5 28.6c1.4-.7 3-.7 4.3.1"
        fill="none"
        stroke="#3a2a21"
        stroke-width="1.4"
        stroke-linecap="round"
      />
      <ellipse cx="28.5" cy="31.3" rx="1.25" ry="1.5" fill="#1f1712" />
      <ellipse cx="35.5" cy="31.3" rx="1.25" ry="1.5" fill="#1f1712" />
      <circle cx="28.9" cy="30.8" r="0.4" fill="#fff" />
      <circle cx="35.9" cy="30.8" r="0.4" fill="#fff" />
      <path
        d="M32 32.4c.5 1.4 1 2.4 0 3.1"
        fill="none"
        stroke="#c68f66"
        stroke-width="1.1"
        stroke-linecap="round"
      />
      <path
        d="M28.8 37.7c2 1.6 4.4 1.6 6.4 0"
        fill="none"
        stroke="#8c4f3b"
        stroke-width="1.5"
        stroke-linecap="round"
      />
      <path
        d="M43 30.8c2.4.4 3 2 2.4 4.6-.6 2.6-2.4 3.6-2.6 6.8"
        fill="none"
        stroke="#bae6fd"
        stroke-width="1.4"
        stroke-linecap="round"
      />
      <circle cx="43.3" cy="30.6" r="1.5" fill="#e0f2fe" />
    </svg>
  {:else if persona === 'hot-take'}
    <svg class="hs-wa-art" viewBox="0 0 64 64" focusable="false">
      <path d="M4 10l52 44M60 6L8 54" stroke="#fff" stroke-opacity="0.1" stroke-width="2" />
      <path d="M8 64c1.8-11.4 10-17 24-17s22.2 5.6 24 17z" fill="#7f1d1d" />
      <path d="M21 50l5-4 6 5 6-5 5 4-4 5H25z" fill="#fef3c7" />
      <path d="M26 51l6 7 6-7" fill="none" stroke="#b45309" stroke-width="1.3" />
      <path
        d="M27 52c3 3.4 7 3.4 10 0"
        fill="none"
        stroke="#fbbf24"
        stroke-width="1.6"
        stroke-dasharray="2 1.8"
        stroke-linecap="round"
      />
      <path d="M28 43h8v7.4c-2.6 1.4-5.4 1.4-8 0z" fill="#c98b5e" />
      <ellipse cx="32" cy="29.5" rx="10.4" ry="12.2" fill="#d99a6c" />
      <circle cx="21.4" cy="31" r="2.1" fill="#c98b5e" />
      <circle cx="42.6" cy="31" r="2.1" fill="#c98b5e" />
      <path
        d="M21.5 27.8c-.4-6.8 4-11.2 10.5-11.2s11 4.4 10.6 11.2c-1.8-3.2-4.4-4.6-7.4-4.8-3.6-.2-8 .8-10.4 3.4-.8.9-1.9 1.4-3.3 1.4z"
        fill="#1c1917"
      />
      <path
        d="M26 27.2c1.4-1 3.2-1 4.5-.2M33.5 27c1.4-.8 3.2-.8 4.5.2"
        fill="none"
        stroke="#1c1917"
        stroke-width="1.5"
        stroke-linecap="round"
      />
      <ellipse cx="28.5" cy="30.4" rx="1.3" ry="1.6" fill="#1c1917" />
      <ellipse cx="35.5" cy="30.4" rx="1.3" ry="1.6" fill="#1c1917" />
      <ellipse cx="32" cy="38" rx="3.6" ry="2.8" fill="#4a1616" />
      <path
        d="M29.6 36.6h4.8"
        stroke="#fff"
        stroke-opacity="0.9"
        stroke-width="1.4"
        stroke-linecap="round"
      />
      <circle cx="42.4" cy="35" r="1.2" fill="#fbbf24" />
      <path d="M45.2 40.2l3 3" stroke="#0f172a" stroke-width="2.2" stroke-linecap="round" />
      <circle cx="49.2" cy="45" r="3" fill="#1f2937" stroke="#f87171" stroke-width="1.2" />
    </svg>
  {:else if persona === 'stat-nerd'}
    <svg class="hs-wa-art" viewBox="0 0 64 64" focusable="false">
      <g fill="#fff" fill-opacity="0.16">
        <rect x="5" y="41" width="5" height="14" rx="1.5" />
        <rect x="12" y="33" width="5" height="22" rx="1.5" />
        <rect x="47" y="35" width="5" height="20" rx="1.5" />
        <rect x="54" y="43" width="5" height="12" rx="1.5" />
      </g>
      <path d="M8 64c1.6-11 10-16.6 24-16.6S54.4 53 56 64z" fill="#4c1d95" />
      <path
        d="M22 50c2.4-3.4 6-5.2 10-5.2s7.6 1.8 10 5.2c-2.8 2.4-6.2 3.6-10 3.6s-7.2-1.2-10-3.6z"
        fill="#5b21b6"
      />
      <path d="M28 54v10M36 54v10" stroke="#ddd6fe" stroke-width="1.4" stroke-linecap="round" />
      <path d="M28 43h8v7.4c-2.6 1.4-5.4 1.4-8 0z" fill="#d9a47c" />
      <g fill="#2d1b14">
        <circle cx="21.4" cy="25" r="5" />
        <circle cx="26" cy="19" r="5.2" />
        <circle cx="32.4" cy="16.4" r="5.4" />
        <circle cx="38.8" cy="19" r="5.1" />
        <circle cx="42.4" cy="25" r="4.6" />
      </g>
      <ellipse cx="32" cy="30" rx="10.2" ry="12" fill="#e8b48f" />
      <g fill="#2d1b14">
        <circle cx="23.4" cy="20.6" r="4.2" />
        <circle cx="29" cy="17.2" r="4.4" />
        <circle cx="35.2" cy="17.4" r="4.2" />
        <circle cx="40.4" cy="21" r="3.8" />
        <circle cx="20.8" cy="30.6" r="2.3" />
        <circle cx="43.2" cy="30.6" r="2.3" />
      </g>
      <ellipse cx="28.4" cy="30.7" rx="1.1" ry="1.35" fill="#1f1712" />
      <ellipse cx="35.6" cy="30.7" rx="1.1" ry="1.35" fill="#1f1712" />
      <g fill="none" stroke="#fde68a" stroke-width="1.5">
        <circle cx="28.3" cy="30.8" r="4.1" />
        <circle cx="35.7" cy="30.8" r="4.1" />
        <path d="M32.4 30.8h-1.4M24.2 30.4l-2.2-.6M39.8 30.4l2.2-.6" />
      </g>
      <path
        d="M29 37.8c1.8 1.4 4.2 1.4 6 0"
        fill="none"
        stroke="#8c4f3b"
        stroke-width="1.4"
        stroke-linecap="round"
      />
    </svg>
  {:else if persona === 'petty-fan'}
    <svg class="hs-wa-art" viewBox="0 0 64 64" focusable="false">
      <path d="M2 45h60M8 53h48" stroke="#fff" stroke-opacity="0.13" stroke-width="1.5" />
      <path d="M8 64c1.6-10.6 10-16.2 24-16.2S54.4 53.4 56 64z" fill="#b45309" />
      <path
        d="M25 49c2.2 3.2 4.6 4.8 7 4.8s4.8-1.6 7-4.8"
        fill="none"
        stroke="#fef3c7"
        stroke-width="2"
      />
      <path d="M26 48l6 5 6-5 3 5H23z" fill="#fef3c7" />
      <path d="M28 43h8v7.2c-2.6 1.4-5.4 1.4-8 0z" fill="#dca77f" />
      <ellipse cx="32" cy="29.5" rx="10.3" ry="12" fill="#f2c6a0" />
      <circle cx="21.5" cy="31" r="2" fill="#e4b48c" />
      <circle cx="42.5" cy="31" r="2" fill="#e4b48c" />
      <path d="M20.4 27c-.4-7 4-11.6 11.6-11.6S44 20 43.6 27z" fill="#fde68a" />
      <path
        d="M20.4 26.4h23.2l8 3.6c.8.4.6 1.5-.4 1.5H21.4c-1.4-1.4-1.6-3.4-1-5.1z"
        fill="#f59e0b"
      />
      <path d="M32 15.4v10.8" stroke="#f59e0b" stroke-width="1.2" />
      <circle cx="32" cy="21" r="2.4" fill="#b45309" />
      <path
        d="M25.2 31.6c1.8-.9 3.8-.7 5 .4M33.8 32c1.2-1.1 3.2-1.3 5-.4"
        fill="none"
        stroke="#3a2a21"
        stroke-width="1.7"
        stroke-linecap="round"
      />
      <g fill="#1c1917">
        <ellipse cx="28.4" cy="33.4" rx="2.1" ry="1.5" />
        <ellipse cx="35.6" cy="33.4" rx="2.1" ry="1.5" />
        <path d="M30.4 33.4h3.2" stroke="#1c1917" stroke-width="1" />
      </g>
      <path d="M27.6 38.4c2.8 2.6 6 2.6 8.8 0-2.6-.6-6.2-.6-8.8 0z" fill="#4a1616" />
      <path d="M29.2 39.1h5.6" stroke="#fff" stroke-width="1.2" stroke-linecap="round" />
    </svg>
  {:else if persona === 'player-quote'}
    <svg class="hs-wa-art" viewBox="0 0 64 64" focusable="false">
      <path
        d="M11 64V31a21 21 0 0 1 42 0v33"
        fill="none"
        stroke="#fff"
        stroke-opacity="0.14"
        stroke-width="2.4"
      />
      <path d="M8 64c1.6-11 10-16.6 24-16.6S54.4 53 56 64z" fill="#14532d" />
      <path d="M20 50c1.6-4.4 6-7 12-7s10.4 2.6 12 7c-3 2-7.2 3-12 3s-9-1-12-3z" fill="#166534" />
      <path d="M28 55v9M36 55v9" stroke="#dcfce7" stroke-width="1.4" stroke-linecap="round" />
      <path d="M28 43h8v7.2c-2.6 1.4-5.4 1.4-8 0z" fill="#6b4226" />
      <ellipse cx="32" cy="29.5" rx="10.2" ry="12.2" fill="#8b5a36" />
      <circle cx="21.6" cy="31" r="2" fill="#7c4a2d" />
      <circle cx="42.4" cy="31" r="2" fill="#7c4a2d" />
      <path
        d="M21.6 26c-.4-6 4.2-10 10.4-10s10.8 4 10.4 10c-1.4-2.6-4-4-7.2-4.2-4-.2-9.2.8-11.8 2.8-.6.5-1.2.9-1.8 1.4z"
        fill="#1c1917"
      />
      <path
        d="M21.2 24.8c6.4-3.2 15.2-3.2 21.6 0l-.4 2.6c-6.2-2.8-14.6-2.8-20.8 0z"
        fill="#f3f1eb"
      />
      <path d="M22.2 26.6c6-2.4 13.6-2.4 19.6 0" stroke="#22c55e" stroke-width="1" fill="none" />
      <path
        d="M23 32.6c.6 6.4 3.8 10 9 10s8.4-3.6 9-10c-1.6 4.4-4.6 7.2-9 7.2s-7.4-2.8-9-7.2z"
        fill="#1c1917"
        fill-opacity="0.9"
      />
      <path
        d="M26.3 30.2c1.3-.6 2.8-.6 4 0M33.7 30.2c1.2-.6 2.7-.6 4 0"
        fill="none"
        stroke="#1c1917"
        stroke-width="1.5"
        stroke-linecap="round"
      />
      <ellipse cx="28.4" cy="32.2" rx="1.15" ry="1.35" fill="#120d0a" />
      <ellipse cx="35.6" cy="32.2" rx="1.15" ry="1.35" fill="#120d0a" />
      <path
        d="M29.4 39.8c1.7 1.2 3.5 1.2 5.2 0"
        fill="none"
        stroke="#e7c9ac"
        stroke-width="1.3"
        stroke-linecap="round"
      />
      <path d="M45.6 42.4l5.2 6.4" stroke="#0f172a" stroke-width="2.6" stroke-linecap="round" />
      <rect
        x="43.2"
        y="37.8"
        width="6.4"
        height="8"
        rx="3.2"
        transform="rotate(-38 46.4 41.8)"
        fill="#e5e7eb"
        stroke="#0f172a"
        stroke-width="1.2"
      />
      <rect
        x="44.4"
        y="37.4"
        width="4"
        height="4"
        rx="2"
        transform="rotate(-38 46.4 39.4)"
        fill="#4ade80"
        opacity="0.9"
      />
    </svg>
  {:else if persona === 'captain-obvious'}
    <svg class="hs-wa-art" viewBox="0 0 64 64" focusable="false">
      <g stroke="#fff" stroke-opacity="0.14" stroke-width="1.4">
        <path d="M5 10h12M5 15h16M5 20h10M47 10h12M43 15h16M49 20h10" />
      </g>
      <path d="M8 64c1.6-11 10-16.8 24-16.8S54.4 53 56 64z" fill="#1e293b" />
      <path d="M23 49l6-3.6 3 4.4-5.2 14.2H17z" fill="#334155" />
      <path d="M41 49l-6-3.6-3 4.4 5.2 14.2H47z" fill="#334155" />
      <path d="M26 47l6 5 6-5 3 17H23z" fill="#f1f5f9" />
      <path d="M32 53l2.2 3.8-2.2 7.4-2.2-7.4z" fill="#64748b" />
      <path d="M30.6 53h2.8M30.4 56.4h3.2" stroke="#cbd5e1" stroke-width="0.9" />
      <circle cx="24.4" cy="56" r="1.2" fill="#fbbf24" />
      <path d="M28 43h8v7.2c-2.6 1.4-5.4 1.4-8 0z" fill="#d8a47c" />
      <ellipse cx="32" cy="29.5" rx="10.2" ry="12.2" fill="#ecc19c" />
      <circle cx="21.6" cy="31" r="2" fill="#ddb08a" />
      <circle cx="42.4" cy="31" r="2" fill="#ddb08a" />
      <path
        d="M21 28c-.6-7 4-11.6 11-11.6S43.6 21 43 28c-2-4.2-4.6-6.2-8-6.6-2.6-.3-5.4.4-8 2-2 1.2-3.8 2-6 2.6z"
        fill="#9ca3af"
      />
      <path d="M24.6 22.4c4-2.6 10.8-2.6 14.8 0" fill="none" stroke="#e5e7eb" stroke-width="1.2" />
      <path
        d="M26.4 28.8c1.4-.7 3-.7 4.3 0M33.5 28.8c1.3-.7 2.9-.7 4.3 0"
        fill="none"
        stroke="#4b5563"
        stroke-width="1.5"
        stroke-linecap="round"
      />
      <ellipse cx="28.5" cy="31.4" rx="1.2" ry="1.45" fill="#1f2937" />
      <ellipse cx="35.5" cy="31.4" rx="1.2" ry="1.45" fill="#1f2937" />
      <path
        d="M32 32.6c.4 1.3.8 2.2 0 2.9"
        fill="none"
        stroke="#c08a63"
        stroke-width="1.1"
        stroke-linecap="round"
      />
      <path
        d="M29 37.8c1.8 1.4 4.2 1.4 6 0"
        fill="none"
        stroke="#7c4a36"
        stroke-width="1.5"
        stroke-linecap="round"
      />
      <path
        d="M47.4 40.4c2.2 1.4 2.8 4.4 1.4 6.6"
        fill="none"
        stroke="#cbd5e1"
        stroke-width="1.8"
        stroke-linecap="round"
      />
      <rect
        x="45.4"
        y="34.4"
        width="3.8"
        height="6.6"
        rx="1.9"
        transform="rotate(18 47.3 37.7)"
        fill="#cbd5e1"
        stroke="#475569"
        stroke-width="0.8"
      />
    </svg>
  {:else}
    <span class="hs-wa-initials">{initials}</span>
  {/if}
</span>

<style>
  .hs-wa {
    --hs-wa-color: var(--hs-rim, #38bdf8);
    position: relative;
    display: inline-grid;
    flex: none;
    place-items: center;
    width: var(--hs-wa-size, 2.35rem);
    height: var(--hs-wa-size, 2.35rem);
    overflow: hidden;
    border-radius: 999px;
    background: linear-gradient(
      145deg,
      color-mix(in oklab, var(--hs-wa-color) 86%, #f3f1eb) 0%,
      var(--hs-wa-color) 52%,
      color-mix(in oklab, var(--hs-wa-color) 58%, #080a0e) 100%
    );
    box-shadow:
      0 0 0 2px color-mix(in oklab, var(--hs-wa-color) 44%, transparent),
      inset 0 1px 0 rgb(255 255 255 / 0.32);
    color: #0b0c10;
  }

  .hs-wa[data-size='xs'] {
    --hs-wa-size: 1.75rem;
  }

  .hs-wa[data-size='sm'] {
    --hs-wa-size: 2rem;
  }

  .hs-wa[data-size='md'] {
    --hs-wa-size: 2.35rem;
  }

  .hs-wa[data-size='lg'] {
    --hs-wa-size: 2.75rem;
  }

  .hs-wa[data-size='xl'] {
    --hs-wa-size: 3.4rem;
  }

  .hs-wa[data-persona='insider'] {
    --hs-wa-color: #38bdf8;
  }

  .hs-wa[data-persona='hot-take'] {
    --hs-wa-color: #ef4444;
  }

  .hs-wa[data-persona='stat-nerd'] {
    --hs-wa-color: #a78bfa;
  }

  .hs-wa[data-persona='petty-fan'] {
    --hs-wa-color: #f59e0b;
  }

  .hs-wa[data-persona='player-quote'] {
    --hs-wa-color: #22c55e;
  }

  .hs-wa[data-persona='captain-obvious'] {
    --hs-wa-color: #94a3b8;
  }

  .hs-wa-art {
    display: block;
    width: 100%;
    height: 100%;
  }

  .hs-wa-team {
    display: grid;
    width: 100%;
    height: 100%;
    place-items: center;
    padding: 0.25rem;
    background: radial-gradient(
      circle at 34% 28%,
      rgb(243 241 235 / 0.26) 0%,
      rgb(210 219 233 / 0.1) 55%,
      rgb(10 13 19 / 0.92) 100%
    );
  }

  .hs-wa-team :global(.team-logo[data-size='xs']) {
    width: 78%;
    height: 78%;
  }

  .hs-wa-initials {
    font-family: var(--hs-font-display, 'Barlow Condensed', sans-serif);
    font-size: 0.72em;
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1;
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-wa-team {
      padding: 0.305rem;
    }
  }
</style>
