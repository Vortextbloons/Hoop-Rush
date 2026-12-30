<script lang="ts">
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import GamecastBroadcast from './GamecastBroadcast.svelte';
  import GamecastLocalReplayShell from './GamecastLocalReplayShell.svelte';
  import { gamecastFeedLines } from './gamecast-broadcast-view';
  import { gamecastVisibleState } from './gamecast-playback';
  import type { LocalGamecastPlayback } from './local-gamecast-playback.svelte.js';
  import type {
    GamecastParticipantId,
    GamecastPlayer,
    GamecastRecordedGame,
  } from './gamecast-types';

  let {
    output,
    localParticipantId,
    players = {},
    manifest = null,
    playback,
    onfinished = null,
  }: {
    output: GamecastRecordedGame;
    localParticipantId: GamecastParticipantId;
    players?: Record<string, GamecastPlayer>;
    manifest?: HoopRushManifest | null;
    /** Local-only player owned by the room; never writes to the room timeline. */
    playback: LocalGamecastPlayback;
    /** Fired once when this screen reaches the final frame (play or skip). */
    onfinished?: (() => void) | null;
  } = $props();

  const replayKey = $derived(`game-${String(output.gameNumber)}`);
  const total = $derived(output.tape.length);
  const visibleCount = $derived(playback.cursor);
  const visible = $derived(gamecastVisibleState(output, visibleCount));
  const feed = $derived(gamecastFeedLines(output, visibleCount));
</script>

<GamecastLocalReplayShell
  label={`Game ${String(output.gameNumber)} replay`}
  {replayKey}
  {total}
  {playback}
  {onfinished}
>
  {#snippet children(actions)}
    <GamecastBroadcast
      {output}
      {visible}
      progress={playback.progress}
      {localParticipantId}
      {feed}
      {players}
      {manifest}
      {actions}
    />
  {/snippet}
</GamecastLocalReplayShell>
