<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  let {
    as = 'div',
    width = 'lg',
    padding = 'md',
    class: className = '',
    children,
    ...rest
  }: {
    as?: 'div' | 'section' | 'main';
    width?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
    padding?: 'none' | 'sm' | 'md' | 'lg' | 'xl';
    children?: Snippet;
  } & HTMLAttributes<HTMLElement> = $props();

  const widthClass = $derived(
    width === 'sm'
      ? 'max-w-2xl'
      : width === 'md'
        ? 'max-w-4xl'
        : width === 'xl'
          ? 'max-w-[var(--shell-max-width)]'
          : width === 'full'
            ? 'max-w-none'
            : 'max-w-6xl',
  );
  const paddingClass = $derived(
    padding === 'none'
      ? ''
      : padding === 'sm'
        ? 'px-3.5 py-4 sm:px-6'
        : padding === 'lg'
          ? 'px-3.5 py-8 sm:px-6 sm:py-10'
          : padding === 'xl'
            ? 'px-3.5 py-10 sm:px-6 sm:py-14'
            : 'px-3.5 py-6 sm:px-6',
  );
</script>

{#if as === 'section'}
  <section {...rest} class={['mx-auto w-full', widthClass, paddingClass, className]}>{@render children?.()}</section>
{:else if as === 'main'}
  <main {...rest} class={['mx-auto w-full', widthClass, paddingClass, className]}>{@render children?.()}</main>
{:else}
  <div {...rest} class={['mx-auto w-full', widthClass, paddingClass, className]}>{@render children?.()}</div>
{/if}
