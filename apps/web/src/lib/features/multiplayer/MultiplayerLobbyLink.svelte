<script lang="ts">
  import { onMount } from 'svelte';
  import { resolve } from '$app/paths';
  import { ArrowRight, Repeat, Users } from '@lucide/svelte';
  import { loadLobbyId } from './multiplayer-lobby';
  import { getLobbyCoordinator } from './lobby-context.svelte.js';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import Button from '#lib/components/ui/Button.svelte';

  let { roomId, completed = false }: { roomId: string; completed?: boolean } = $props();
  const coordinator = getLobbyCoordinator();
  let lobbyId = $state<string | null>(null);
  let playingAgain = $state(false);
  let mounted = false;
  const lobby = $derived(
    coordinator.snapshot.lobby?.id === lobbyId ? coordinator.snapshot.lobby : null,
  );
  const error = $derived(coordinator.snapshot.error);
  const isHost = $derived(lobby?.participantId === 'p1');
  const canPlayAgain = $derived(
    completed &&
      isHost &&
      lobby?.canStart === true &&
      lobby.guestJoined === true &&
      coordinator.snapshot.busy === false &&
      coordinator.lastMatch !== null,
  );
  onMount(() => {
    mounted = true;
    lobbyId = loadLobbyId(roomId);
    coordinator.attachRoom(roomId);
    return () => {
      mounted = false;
    };
  });

  async function playAgain(): Promise<void> {
    if (!mounted || playingAgain) return;
    playingAgain = true;
    try {
      await coordinator.playAgain(() => mounted);
    } finally {
      if (mounted) playingAgain = false;
    }
  }
</script>

{#snippet connectionError()}
  {#if error}
    <p class="basis-full text-[13px] leading-[1.6] text-muted-foreground" role="status">{error}</p>
  {/if}
{/snippet}

{#if lobbyId}
  {#if completed}
    <section
      class="my-6 flex flex-wrap items-center gap-5 rounded-2xl border border-primary bg-surface-1 p-6 shadow-[inset_4px_0_var(--color-primary)] max-[640px]:gap-3.5 max-[640px]:p-5"
      aria-label="Play together again"
    >
      <div
        class="hidden size-[52px] shrink-0 place-items-center rounded-[14px] bg-primary/12 text-primary min-[641px]:grid"
      >
        <Users size={24} aria-hidden="true" />
      </div>
      <div class="min-w-0 flex-1 max-[640px]:basis-full">
        <p class="text-[10px] font-extrabold tracking-[0.12em] text-primary uppercase">
          Same room · Next game
        </p>
        <h2 class="my-1.5 font-display text-[clamp(20px,3vw,27px)] font-extrabold">
          {lobby?.participantId === 'p2' ? 'Waiting for your host' : 'Keep the matchup going.'}
        </h2>
        <p class="text-[13px] leading-[1.6] text-muted-foreground">
          {lobby?.participantId === 'p2'
            ? 'Your host can start the same match again or choose a different one.'
            : coordinator.lastMatch !== null
              ? 'Play the same settings again, or change the mode in your lobby.'
              : 'Return to your lobby to pick your next mode.'}
        </p>
        {#if lobby}
          <div class="mt-3 flex flex-wrap gap-4 text-[11px] text-muted-foreground">
            <span>
              ROOM <strong class="ml-1.5 font-mono tracking-[0.14em] text-foreground">
                {lobby.code}
              </strong>
            </span>
            <span>{lobby.guestJoined ? '2 players in room' : 'Waiting for your opponent'}</span>
          </div>
        {/if}
      </div>
      <div
        class="flex basis-full flex-wrap justify-end gap-2.5 max-[640px]:flex-col min-[720px]:basis-auto"
      >
        {#if canPlayAgain}
          <Button class="max-[640px]:w-full" disabled={playingAgain} onclick={playAgain}>
            <Repeat size={17} aria-hidden="true" />
            {playingAgain ? 'Starting…' : 'Play again'}
          </Button>
        {/if}
        <ActionLink
          href={resolve(`/multiplayer?lobby=${lobbyId}`)}
          tone="secondary"
          class="max-[640px]:w-full"
        >
          {lobby?.participantId === 'p2' ? 'Return to lobby' : 'Change mode'}
          <ArrowRight size={18} aria-hidden="true" />
        </ActionLink>
      </div>
      {@render connectionError()}
    </section>
  {:else}
    <a
      class="inline-flex items-center gap-3 rounded-[10px] border border-border bg-surface-1 px-3.5 py-2.5 text-[13px] font-bold whitespace-nowrap text-foreground hover:border-primary"
      href={resolve(`/multiplayer?lobby=${lobbyId}`)}
      aria-label="Back to room lobby"
    >
      <Users size={17} aria-hidden="true" />
      <span>
        Room lobby{#if lobby}<small
            class="block font-mono text-[11px] tracking-[0.14em] text-muted-foreground"
          >
            {lobby.code}
          </small>{/if}
      </span>
      <ArrowRight size={15} aria-hidden="true" />
    </a>
    {@render connectionError()}
  {/if}
{/if}
