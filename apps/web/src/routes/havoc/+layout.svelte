<script lang="ts">
  import type { Snippet } from 'svelte';
  import '#lib/features/havoc/havoc.css';
  let { children }: { children: Snippet } = $props();
</script>

<div class="havoc-world havoc-page">{@render children()}</div>
