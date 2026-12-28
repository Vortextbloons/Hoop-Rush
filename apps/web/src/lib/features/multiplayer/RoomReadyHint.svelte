<script lang="ts">
  let {
    localReady,
    opponentReady,
    bothReady,
    opponentReadyText,
    localReadyText,
    neitherText,
    class: className = '',
  }: {
    localReady: boolean;
    opponentReady: boolean;
    bothReady: string;
    opponentReadyText: string;
    localReadyText: string;
    neitherText: string;
    class?: string;
  } = $props();

  const text = $derived(
    localReady && opponentReady
      ? bothReady
      : opponentReady
        ? opponentReadyText
        : localReady
          ? localReadyText
          : neitherText,
  );
</script>

<p class={['text-sm leading-relaxed text-muted-foreground', className]} role="status">{text}</p>
