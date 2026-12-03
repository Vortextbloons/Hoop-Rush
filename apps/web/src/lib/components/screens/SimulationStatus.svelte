<script lang="ts">
  import PauseSimulationButton from './PauseSimulationButton.svelte';

  let {
    stopping,
    onStop,
    class: className = '',
  }: {
    stopping: boolean;
    onStop?: () => void;
    class?: string;
  } = $props();
</script>

{#if onStop}
  <div class={className}>
    <div class="flex flex-wrap items-center gap-2">
      <PauseSimulationButton {stopping} {onStop} />
    </div>
  </div>
{/if}
