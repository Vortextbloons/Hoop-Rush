<script lang="ts">
  import { onDestroy, onMount, type Snippet } from 'svelte';
  import { resolve } from '$app/paths';
  import { Check, Copy, Link, Users } from '@lucide/svelte';
  import { getLobbyCoordinator } from './lobby-context.svelte.js';
  import { loadLobbyId } from './multiplayer-lobby';
  import { multiplayerInviteLink } from './invite-link';
  import RoomProfiles from '#lib/features/profile/RoomProfiles.svelte';
  import type { PublicProfile } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import ActionRow from '#lib/components/ui/ActionRow.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  let {
    roomId,
    compactMobile = false,
    title,
    summary,
    phase,
    code = null,
    participantId = null,
    members = [],
    connection = 'connected',
    error = null,
    children,
    content,
    lobbyId: suppliedLobbyId = null,
    profileKind = null,
    onProfilesChange,
  }: {
    roomId: string;
    compactMobile?: boolean;
    title: string;
    summary: string;
    phase: string;
    code?: string | null;
    participantId?: string | null;
    members?: readonly { participantId: string; online?: boolean }[];
    connection?: string;
    error?: string | null;
    children?: Snippet;
    content?: Snippet;
    lobbyId?: string | null;
    profileKind?: 'fixed-five' | 'draft-duel' | 'havoc-multiplayer' | null;
    onProfilesChange?: (players: PublicProfile[]) => void;
  } = $props();
  const coordinator = getLobbyCoordinator();
  let lobbyId = $state<string | null>(null);
  let copied = $state<'code' | 'link' | null>(null);
  let copyError = $state<string | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | null = null;
  const lobby = $derived(
    coordinator.snapshot.lobby?.id === lobbyId ? coordinator.snapshot.lobby : null,
  );
  const roomCode = $derived(lobby?.code ?? code);
  onMount(() => {
    lobbyId = suppliedLobbyId ?? loadLobbyId(roomId);
    if (lobbyId) void coordinator.session.attach(lobbyId);
  });
  onDestroy(() => {
    if (copyTimer !== null) clearTimeout(copyTimer);
  });
  async function copy(kind: 'code' | 'link') {
    if (!roomCode) return;
    copyError = null;
    try {
      await navigator.clipboard.writeText(
        kind === 'code'
          ? roomCode
          : new URL(resolve(multiplayerInviteLink(roomCode)), window.location.origin).href,
      );
      copied = kind;
      if (copyTimer !== null) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        copyTimer = null;
        copied = null;
      }, 1500);
    } catch {
      copyError = 'Couldn’t copy. Share the room code shown here.';
    }
  }
</script>

<section
  class="mt-5 mb-6 rounded-xl border border-border border-t-3 border-t-primary bg-card p-6 max-[560px]:p-4.5"
  class:compact-mobile={compactMobile}
>
  <PageHeader
    eyebrow={`Multiplayer · ${phase}`}
    {title}
    description={compactMobile ? null : summary}
  >
    {#snippet actions()}
      {#if roomCode}
        <div
          class="invite grid shrink-0 justify-items-center gap-1 text-center max-[560px]:justify-items-start max-[560px]:text-left"
        >
          <p class="ui-micro">Room code</p>
          <p class="room-code pl-[0.2em] font-mono text-[30px] font-extrabold tracking-[0.2em]">
            {roomCode}
          </p>
          <ActionRow>
            {#snippet primary()}
              <Button
                tone="secondary"
                size="sm"
                class="min-h-11 md:min-h-9"
                onclick={() => copy('code')}
                aria-label={copied === 'code' ? 'Room code copied' : 'Copy room code'}
              >
                {#if copied === 'code'}<Check size={15} />{:else}<Copy size={15} />{/if}
                <span class="code-label">{copied === 'code' ? 'Copied' : 'Copy code'}</span>
                <span class="mobile-code">{roomCode}</span>
              </Button>
            {/snippet}
            {#snippet secondary()}
              <Button
                tone="secondary"
                size="sm"
                class="min-h-11 md:min-h-9"
                onclick={() => copy('link')}
                aria-label={copied === 'link' ? 'Invite link copied' : 'Copy invite link'}
              >
                {#if copied === 'link'}<Check size={15} />{:else}<Link size={15} />{/if}
                {copied === 'link' ? 'Copied' : 'Copy invite link'}
              </Button>
            {/snippet}
          </ActionRow>
          {#if !lobbyId}
            <p class="expiry ui-micro mt-1.5">Room codes expire after 15 minutes.</p>
          {/if}
        </div>
      {/if}
    {/snippet}
  </PageHeader>
  <div class="room-footer mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4">
    <div
      class="seats flex flex-1 flex-wrap items-center gap-3 max-[560px]:basis-full max-[560px]:gap-4"
      aria-label="Room participants"
    >
      {#each ['p1', 'p2'] as seat (seat)}
        {@const member = members.find((entry) => entry.participantId === seat)}
        <span class="seat flex items-center gap-1.5 text-[11px]" class:online={member?.online}>
          <Users
            size={14}
            aria-hidden="true"
            class={member?.online ? 'text-positive' : undefined}
          /><strong>
            {seat === 'p1' ? 'Host' : 'Guest'}{participantId === seat ? ' · You' : ''}
          </strong><small class="text-muted-foreground">
            {member
              ? member.online === true
                ? 'Online'
                : member.online === false
                  ? 'Offline'
                  : 'Joined'
              : 'Open seat'}
          </small>
        </span>
      {/each}
    </div>
    <p class="connection text-xs leading-[1.6] text-muted-foreground" role="status">
      {connection === 'connected'
        ? 'Connected'
        : connection === 'idle'
          ? 'Connecting…'
          : connection === 'error'
            ? 'Connection interrupted'
            : 'Reconnecting…'}
    </p>
    {#if lobbyId}<a
        class="inline-flex min-h-11 items-center px-2 text-xs font-bold hover:text-primary focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-4 md:min-h-9"
        href={resolve(`/multiplayer?lobby=${lobbyId}`)}
      >
        Room lobby →
      </a>{/if}
    {@render children?.()}
  </div>
  {#if error || copyError || (lobbyId && coordinator.snapshot.error)}<Alert tone="danger">
      {error ?? copyError ?? coordinator.snapshot.error}
    </Alert>{/if}
  {#if content}
    <div class="mt-4 min-w-0">{@render content()}</div>
  {/if}
  {#if suppliedLobbyId}
    <RoomProfiles
      topic={`profile-lobby:${suppliedLobbyId}`}
      bindingId={null}
      {participantId}
      {onProfilesChange}
    />
  {:else if profileKind}
    <RoomProfiles
      topic={`profile-${profileKind}:${roomId}`}
      bindingId={`${profileKind}:${roomId}`}
      {participantId}
      {onProfilesChange}
    />
  {/if}
</section>

<style>
  .mobile-code {
    display: none;
  }
  @media (min-width: 768px) {
    .compact-mobile {
      padding: 20px;
      margin-block: 12px 16px;
    }
    .compact-mobile .room-footer {
      margin-top: 12px;
      padding-top: 10px;
    }
  }
  @media (max-width: 767px) {
    .compact-mobile {
      margin-block: 8px 12px;
      padding: 10px;
    }
    .compact-mobile :global(.ui-page-title) {
      font-size: 23px;
      margin-block: 3px 0;
    }
    .compact-mobile :global(.ui-page-eyebrow) {
      font-size: 8px;
      letter-spacing: 0.04em;
    }
    .compact-mobile .invite {
      justify-items: flex-start;
      text-align: left;
    }
    .compact-mobile .room-code,
    .compact-mobile .expiry,
    .compact-mobile .code-label {
      display: none;
    }
    .compact-mobile .mobile-code {
      display: inline;
      font-family: var(--font-mono);
      font-weight: 800;
      letter-spacing: 0.08em;
    }
    .compact-mobile .room-footer {
      margin-top: 8px;
      padding-top: 8px;
      gap: 8px;
    }
    .compact-mobile .seats {
      flex-basis: auto;
      gap: 10px;
    }
    .compact-mobile .seat {
      gap: 4px;
      font-size: 10px;
    }
    .compact-mobile .seat small {
      display: none;
    }
    .compact-mobile .connection {
      font-size: 10px;
    }
    .compact-mobile .room-footer > a {
      min-height: 44px;
      display: inline-flex;
      align-items: center;
    }
    .room-footer :global(.ui-btn[data-size='sm']) {
      min-height: 44px;
    }
  }
</style>
