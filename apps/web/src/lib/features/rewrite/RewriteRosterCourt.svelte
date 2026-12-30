<script lang="ts">
  import type { RewritePlayer, RewriteRunState } from '@hoop-rush/data-contracts';
  import { CircleDot } from '@lucide/svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import CourtCanvas from '#lib/components/basketball/CourtCanvas.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';

  let {
    run,
    starters,
    health,
    expectedMinutes,
    selectedPlayerId,
    onSelect,
  }: {
    run: RewriteRunState;
    starters: readonly (RewritePlayer | null)[];
    health: RewriteRunState['health'][string] | undefined;
    expectedMinutes: Record<string, number>;
    selectedPlayerId: string | null;
    onSelect: (playerId: string) => void;
  } = $props();
</script>

<!-- Court View -->
<Panel as="section" padding="sm" aria-labelledby="rw-court-title">
  <div
    class="mb-3 flex items-start justify-between gap-3 [&_h3]:mt-0.5 [&_h3]:font-display [&_h3]:text-[1.35rem] [&_h3]:leading-none [&_h3]:font-extrabold [&_h3]:uppercase"
  >
    <div>
      <p class="bcast-kicker">AUTO STARTING FIVE</p>
      <h3
        id="rw-court-title"
        class="mt-0.5 font-display text-[1.35rem] leading-none font-extrabold uppercase"
      >
        On the Floor
      </h3>
    </div>
    <span
      class="grid h-[1.9rem] w-[1.9rem] place-items-center rounded-[0.2rem] border border-[var(--rw-line)] bg-[#111218] text-[var(--rw-muted)]"
      aria-hidden="true"
    >
      <CircleDot size={16} />
    </span>
  </div>
  <div class="overflow-hidden rounded">
    <CourtCanvas
      ariaLabel="Projected starting five on the court"
      style="--court-radius: 0.35rem; --court-min-height: 360px; --court-min-height-sm: 440px; --court-slot-width: clamp(58px, 23vw, 90px); --court-slot-width-sm: 112px; --court-band-inset: 12%; --court-line: rgba(255,255,255,0.58); --court-key-line: rgba(255,255,255,0.46);"
    >
      {#snippet slot({ index, label })}
        {@const player = starters[index] ?? null}
        {#if player}
          {@const healthEntry = health?.players[player.playerId]}
          {@const tier = run.coaching.tiers[player.playerId] ?? 'rotation'}
          <button
            type="button"
            class="grid cursor-pointer justify-items-center gap-1 border-0 bg-transparent p-0 text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.8)]"
            data-out={(healthEntry?.injuryGamesRemaining ?? 0) > 0 ? 'true' : undefined}
            data-selected={selectedPlayerId === player.playerId ? 'true' : undefined}
            aria-label={`Inspect ${player.displayName}`}
            onclick={() => onSelect(player.playerId)}
          >
            <div
              class="relative grid place-items-center [&>em]:absolute [&>em]:-top-[0.45rem] [&>em]:-left-2 [&>em]:rounded-[0.14rem] [&>em]:bg-[#d4f536] [&>em]:px-1 [&>em]:py-0.5 [&>em]:font-mono [&>em]:text-[0.6875rem] [&>em]:font-extrabold [&>em]:text-[#0b0d10] [&>em]:not-italic [&>em]:[text-shadow:none]"
            >
              <PlayerFace
                {player}
                size="court"
                ring={selectedPlayerId === player.playerId ? 'lime' : 'strong'}
                eager
                legacyMask
              />
              <em>{label}</em>
            </div>
            <span
              class="max-w-[6.8rem] overflow-hidden font-display text-[0.82rem] font-extrabold whitespace-nowrap uppercase text-ellipsis"
            >
              {player.displayName}
            </span>
            <span class="font-mono text-[0.6875rem] font-bold text-[#f8f9fb]">
              {player.summaryRatings.overallRating} OVR · {Math.round(
                expectedMinutes[player.playerId] ?? 0,
              )}M
            </span>
            {#if (healthEntry?.injuryGamesRemaining ?? 0) > 0}
              <span
                class="rounded-[0.12rem] px-1 py-0.5 font-mono text-[0.6875rem] font-extrabold [text-shadow:none] bg-red-500 text-white"
              >
                OUT {healthEntry?.injuryGamesRemaining}
              </span>
            {:else if tier === 'star'}
              <span
                class="rounded-[0.12rem] px-1 py-0.5 font-mono text-[0.6875rem] font-extrabold [text-shadow:none] bg-[#d4f536] text-[#0b0d10]"
              >
                STAR
              </span>
            {/if}
          </button>
        {:else}
          <div
            class="grid cursor-pointer justify-items-center gap-1 border-0 bg-transparent p-0 text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.8)]"
          >
            <div
              class="relative grid place-items-center [&>em]:absolute [&>em]:-top-[0.45rem] [&>em]:-left-2 [&>em]:rounded-[0.14rem] [&>em]:bg-[#d4f536] [&>em]:px-1 [&>em]:py-0.5 [&>em]:font-mono [&>em]:text-[0.6875rem] [&>em]:font-extrabold [&>em]:text-[#0b0d10] [&>em]:not-italic [&>em]:[text-shadow:none]"
            >
              <span>+</span><em>{label}</em>
            </div>
          </div>
        {/if}
      {/snippet}
    </CourtCanvas>
  </div>
  <p
    class="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[0.72rem] text-[var(--rw-muted)]"
  >
    Starters are set automatically from your minute tiers and positional fit. Tap any starter to
    inspect their attributes above.
  </p>
</Panel>
