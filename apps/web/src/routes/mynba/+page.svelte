<script lang="ts">
  import { page } from '$app/state';
  import { FRANCHISE_UNIVERSE_NAME } from '#lib/branding.js';
  import HotSeatMode from '#lib/features/hot-seat/HotSeatMode.svelte';
  import { parseMyNbaVariant } from '#lib/features/mynba/my-nba-setup.js';

  const initialVariant = $derived(parseMyNbaVariant(page.url.searchParams.get('variant')));
</script>

<svelte:head>
  <title>{FRANCHISE_UNIVERSE_NAME} · Hoop Rush</title>
  <meta
    name="description"
    content="Your franchise universe: Franchise, Hot Seat, Historical, and Fantasy Draft saves — each in its own slot."
  />
</svelte:head>

<HotSeatMode surface="mynba" {initialVariant} />
