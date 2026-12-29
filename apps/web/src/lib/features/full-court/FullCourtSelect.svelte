<script lang="ts">
  import type { Snippet } from 'svelte';
  import { FULL_COURT_SELECT_CLASS } from './full-court-controls.ts';

  let {
    label,
    value,
    disabled = false,
    onchange,
    children,
  }: {
    label: string;
    value: string;
    disabled?: boolean;
    onchange: (value: string) => void;
    children: Snippet;
  } = $props();
</script>

<label class="grid min-w-0 gap-1">
  <span class="ui-micro">{label}</span>
  <select
    class={FULL_COURT_SELECT_CLASS}
    {value}
    {disabled}
    onchange={(event) => onchange(event.currentTarget.value)}
  >
    {@render children()}
  </select>
</label>
