<script lang="ts" generics="Value extends string | number">
  import { nextOption } from './roving.js';
  let {
    options,
    value,
    onchange,
    label,
    size = 'sm',
    class: className = '',
  }: {
    options: readonly { value: Value; label: string; disabled?: boolean }[];
    value: Value;
    onchange: (value: Value) => void;
    label: string;
    size?: 'sm' | 'md';
    class?: string;
  } = $props();
  let tabRefs = $state<(HTMLButtonElement | null)[]>([]);
  const active = $derived(
    options.find((o) => !o.disabled && o.value === value) ?? options.find((o) => !o.disabled),
  );
  function handleKeydown(event: KeyboardEvent, index: number) {
    const target = nextOption(event, options, index);
    if (target === undefined) return;
    tabRefs[target]?.focus();
    onchange(options[target]!.value);
  }
</script>

<div class={['ui-segmented', className]} data-size={size} role="group" aria-label={label}>
  {#each options as option, index (option.value)}
    <button
      bind:this={tabRefs[index]}
      tabindex={option === active ? 0 : -1}
      onkeydown={(event) => handleKeydown(event, index)}
      type="button"
      aria-pressed={value === option.value}
      disabled={option.disabled}
      onclick={() => onchange(option.value)}
    >
      {option.label}
    </button>
  {/each}
</div>
