<script lang="ts">
  let {
    label,
    value,
    options,
    onchange,
    class: className = '',
  }: {
    label: string;
    value: string;
    options: readonly { value: string; label: string }[];
    onchange: (value: string) => void;
    class?: string;
  } = $props();

  let group = $state<HTMLDivElement | undefined>(undefined);

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'Home' && event.key !== 'End') return;
    const index = options.findIndex((option) => option.value === value);
    if (index < 0 || options.length === 0) return;
    event.preventDefault();
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % options.length;
    if (event.key === 'ArrowLeft') next = (index - 1 + options.length) % options.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = options.length - 1;
    const option = options[next];
    if (!option) return;
    onchange(option.value);
    group?.querySelector<HTMLElement>(`[data-segment-value="${CSS.escape(option.value)}"]`)?.focus();
  }
</script>

<div bind:this={group} class={['ui-segmented', className]} role="group" aria-label={label} onkeydown={onKeydown}>
  {#each options as option (option.value)}
    <button type="button" data-segment-value={option.value} aria-pressed={option.value === value} onclick={() => onchange(option.value)}>
      {option.label}
    </button>
  {/each}
</div>
