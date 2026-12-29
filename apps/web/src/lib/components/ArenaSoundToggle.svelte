<script lang="ts">
  import { onMount } from 'svelte';
  import { Volume2, VolumeX } from '@lucide/svelte';
  import {
    ARENA_MUTED_EVENT,
    arenaConfirm,
    isArenaMuted,
    toggleArenaMuted,
  } from '#lib/arena-sound.js';
  import { LITE_TOGGLE_EVENT } from '#lib/device-capabilities.js';
  import TogglePill from '#lib/components/ui/TogglePill.svelte';

  let { className = '' }: { className?: string } = $props();
  let muted = $state(false);

  function sync() {
    try {
      muted = isArenaMuted();
    } catch {
      muted = false;
    }
  }

  onMount(() => {
    sync();
    const onChange = () => sync();
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'hoop-rush:arena-muted') sync();
    };
    window.addEventListener(ARENA_MUTED_EVENT, onChange);
    window.addEventListener(LITE_TOGGLE_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(ARENA_MUTED_EVENT, onChange);
      window.removeEventListener(LITE_TOGGLE_EVENT, onChange);
      window.removeEventListener('storage', onStorage);
    };
  });

  function toggle() {
    const next = toggleArenaMuted();
    muted = next;
    if (!next) {
      try {
        arenaConfirm();
      } catch {}
    }
  }
</script>

<TogglePill
  active={!muted}
  aria-pressed={!muted}
  onclick={toggle}
  title={muted ? 'Unmute arena sound' : 'Mute arena sound'}
  class="sr-hide-lite min-w-10 sm:min-w-[7.5rem] {className}"
>
  {#if muted}
    <VolumeX class="h-3.5 w-3.5" aria-hidden="true" />
    <span class="hidden sm:inline">Muted</span>
  {:else}
    <Volume2 class="h-3.5 w-3.5" aria-hidden="true" />
    <span class="hidden sm:inline">Sound on</span>
  {/if}
</TogglePill>
