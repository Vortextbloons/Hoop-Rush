<script lang="ts">
  import type { Snippet } from 'svelte';
  import { FULL_COURT_SELECT_CLASS, FULL_COURT_SELECT_SM_CLASS } from './full-court-controls.ts';
  import FullCourtField from './FullCourtField.svelte';

  let {
    label,
    value,
    disabled = false,
    compact = false,
    id = undefined,
    class: className = '',
    labelClass = 'ui-micro',
    srOnly = false,
    ariaLabel = undefined,
    onchange,
    children,
  }: {
    label: string;
    value: string;
    disabled?: boolean;
    compact?: boolean;
    id?: string;
    class?: string;
    labelClass?: string;
    srOnly?: boolean;
    ariaLabel?: string;
    onchange: (value: string) => void;
    children: Snippet;
  } = $props();
</script>

<FullCourtField {label} class={className} {labelClass} {srOnly}>
  <select
    {id}
    class={compact ? FULL_COURT_SELECT_SM_CLASS : FULL_COURT_SELECT_CLASS}
    {value}
    {disabled}
    aria-label={ariaLabel}
    onchange={(event) => onchange(event.currentTarget.value)}
  >
    {@render children()}
  </select>
</FullCourtField>
