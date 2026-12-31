<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { onMount } from 'svelte';

  // Retired route id: Franchise Universe now lives at /franchise-universe.
  // Keep this as a plain redirect (preserving ?variant=) so old links land
  // in the setup flow instead of a dead screen.
  const variant = page.url.searchParams.get('variant');
  const target = variant
    ? resolve(`/franchise-universe?variant=${variant}`)
    : resolve('/franchise-universe');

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

<p>Has moved <a href={resolve('/franchise-universe')}>Continue to Franchise Universe</a></p>
