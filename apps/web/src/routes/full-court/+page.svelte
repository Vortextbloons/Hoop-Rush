<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { onMount } from 'svelte';

  // Standalone Full Court is retired: its draft-a-team experience lives on
  // as the Franchise Universe Fantasy Draft variant. Dev saves for the old
  // mode are not migrated. Keep this route as a plain redirect so old links
  // land in the setup flow instead of a dead screen.
  const target = resolve('/franchise-universe?variant=fantasy-draft');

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

<p class="hs-body">
  Full Court has moved into Franchise Universe Fantasy Draft.
  <a href={target}>Continue to Fantasy Draft setup</a>
</p>
