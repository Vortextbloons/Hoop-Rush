<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { onMount } from 'svelte';

  // Rebuild Rush keeps the legacy /hot-seat route as a redirect deep link.
  const target = resolve('/franchise-universe?variant=hot-seat');

  onMount(() => {
    let mounted = true;
    void goto(target, { replaceState: true }).catch(() => {
      if (mounted) window.location.assign(target);
    });
    return () => {
      mounted = false;
    };
  });
</script>

<p>
  Rebuild Rush lives inside <a href={resolve('/franchise-universe')}>Franchise Universe</a> now.
  <a href={target}>Continue to Rebuild Rush</a>
</p>
