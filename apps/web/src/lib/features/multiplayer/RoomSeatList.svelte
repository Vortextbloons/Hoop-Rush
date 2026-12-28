<script lang="ts">
  interface SeatMember {
    participantId: string;
    displayName?: string;
    online: boolean;
    ready?: boolean;
  }

  let {
    members,
    localParticipantId = null,
    showReady = false,
    nameOf = undefined,
    class: className = '',
  }: {
    members: readonly SeatMember[];
    localParticipantId?: string | null;
    showReady?: boolean;
    nameOf?: (member: SeatMember) => string;
    class?: string;
  } = $props();
</script>

<ul class={['room-seat-list', className]}>
  {#each members as member (member.participantId)}
    {@const seatName = nameOf
      ? nameOf(member)
      : (member.displayName ?? member.participantId.toUpperCase())}
    <li class:local={member.participantId === localParticipantId}>
      <strong class="seat-name" title={seatName}>{seatName}</strong>
      <span class="seat-meta">
        <span class="dot" class:online={member.online}></span>
        {member.online ? 'Online' : 'Away'}{#if showReady}
          · {member.ready ? 'Ready' : 'Not ready'}{/if}
      </span>
    </li>
  {/each}
</ul>

<style>
  .room-seat-list {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .room-seat-list li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-width: 0;
    gap: 10px;
    padding: 12px 14px;
    border: 1px solid var(--color-line-soft);
    border-radius: 12px;
    background: var(--color-surface-1);
  }
  .room-seat-list li.local {
    border-color: var(--color-primary);
  }
  .room-seat-list .seat-name {
    min-width: 0;
    overflow: hidden;
    font-family: var(--font-display);
    font-size: 16px;
    letter-spacing: 0.03em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .seat-meta {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    white-space: nowrap;
    color: var(--color-muted-foreground);
  }
  .dot {
    flex-shrink: 0;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--color-muted-foreground);
  }
  .dot.online {
    background: var(--color-positive);
  }
</style>
