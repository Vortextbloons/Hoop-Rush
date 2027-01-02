<script lang="ts">
  import type { FaceIndex, FaceIndexEntry, HoopRushManifest } from '@hoop-rush/data-contracts';
  import type { PlayerFaceSize } from '../../players/player-face.ts';
  import PlayerPortrait from './PlayerPortrait.svelte';

  let {
    displayName = '',
    faceEntry = undefined,
    playerId = undefined,
    playerVersionId = undefined,
    size = 'md',
    className = '',
    actionLabel = undefined,
    manifest = undefined,
    faceIndex = undefined,
    decorative = false,
  }: {
    displayName: string;
    faceEntry?: FaceIndexEntry | null;
    playerId?: string;
    playerVersionId?: string;
    size?: PlayerFaceSize;
    className?: string;
    actionLabel?: string;
    manifest?: HoopRushManifest | null;
    faceIndex?: FaceIndex | null;
    decorative?: boolean;
  } = $props();
</script>

<PlayerPortrait
  {displayName}
  {faceEntry}
  {playerId}
  {playerVersionId}
  {size}
  {className}
  {actionLabel}
  {manifest}
  {faceIndex}
  {decorative}
  framed
/>
