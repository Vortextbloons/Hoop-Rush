<script lang="ts">
  import FilterBar from '#lib/components/ui/FilterBar.svelte';
  import { SLOT_LABELS } from '#lib/player-positions.js';

  let {
    search,
    position,
    onsearch,
    onposition,
  }: {
    search: string;
    position: number | null;
    onsearch: (value: string) => void;
    onposition: (value: number | null) => void;
  } = $props();

  const POSITION_OPTIONS = [
    { value: 'all', label: 'All' },
    ...SLOT_LABELS.map((label, index) => ({ value: String(index), label })),
  ];
  const positionValue = $derived(position === null ? 'all' : String(position));
  let query = $state('');
  let lastSynced = '';
  $effect(() => {
    if (search !== lastSynced) {
      lastSynced = search;
      query = search;
    }
  });
  $effect(() => {
    if (query !== lastSynced) {
      lastSynced = query;
      onsearch(query);
    }
  });

  function selectPosition(value: string): void {
    if (value === 'all') {
      onposition(null);
      return;
    }
    const next = Number(value);
    onposition(position === next ? null : next);
  }
</script>

<FilterBar
  bind:search={query}
  searchLabel="Search players by name"
  searchPlaceholder="Search players…"
  options={POSITION_OPTIONS}
  value={positionValue}
  onchange={selectPosition}
  optionsLabel="Filter by position"
/>
