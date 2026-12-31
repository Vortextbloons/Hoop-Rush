<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { onMount } from 'svelte';

  // Retired route id: Franchise Universe now lives at /franchise-universe.
  // Keep this as a plain redirect (preserving the query, e.g. ?variant=)
  // so old links land in the setup flow instead of a dead screen.
  const target = resolve('/franchise-universe');

  onMount(() => {
    let mounted = true;
    const dest = `${target}${window.location.search}`;
    void goto(dest, { replaceState: true }).catch(() => {
      if (mounted) window.location.assign(dest);
    });
    return () => {
      mounted = false;
    };
  });
</script>

<p>Has moved <a href={target}>Continue to Franchise Universe</a></p>
