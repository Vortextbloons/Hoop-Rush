<script lang="ts">
  import { page } from '$app/state';
  import { FRANCHISE_UNIVERSE_NAME } from '#lib/branding.js';
  import FranchiseUniverseMode from '#lib/features/franchise-universe/FranchiseUniverseMode.svelte';
  import { parseUniverseVariant } from '#lib/features/franchise-universe/entry/universe-setup.js';

  const initialVariant = $derived(parseUniverseVariant(page.url.searchParams.get('variant')));
</script>

<svelte:head>
  <title>{FRANCHISE_UNIVERSE_NAME} · Hoop Rush</title>
  <meta
    name="description"
    content="Your franchise universe: Franchise, Hot Seat, and Fantasy Draft saves — each in its own slot."
  />
</svelte:head>

<FranchiseUniverseMode {initialVariant} />
