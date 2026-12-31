<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { onMount } from 'svelte';

  // Hot Seat is now a variant inside Franchise Universe; its old entry
  // route stays as a deep link that redirects to variant setup.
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
  Hot Seat lives inside <a href={resolve('/franchise-universe')}>Franchise Universe</a> now.
  <a href={target}>Continue to Hot Seat setup</a>
</p>
