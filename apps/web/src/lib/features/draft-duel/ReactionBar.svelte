<script lang="ts">
  import SharedReactionBar from '#lib/features/multiplayer/ReactionBar.svelte';

  type DraftDuelReaction = 'hype' | 'clap' | 'cold' | 'wow';

  let {
    disabled = false,
    muted = false,
    onreact,
    onmute,
  }: {
    disabled?: boolean;
    muted?: boolean;
    onreact?: (reaction: DraftDuelReaction) => void;
    onmute?: (muted: boolean) => void;
  } = $props();
</script>

<SharedReactionBar {disabled} {muted} {onreact} {onmute} />
