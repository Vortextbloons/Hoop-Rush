<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { AlertOctagon, AlertTriangle, CheckCircle2, Info } from '@lucide/svelte';
  import type { AlertTone } from './types.ts';

  let {
    tone = 'info',
    title = null,
    icon = null,
    actions = null,
    class: className = '',
    children,
    ...rest
  }: { tone?: AlertTone; title?: string | null; icon?: Snippet | null; actions?: Snippet | null; children?: Snippet } & Omit<
    HTMLAttributes<HTMLDivElement>,
    'children' | 'title'
  > = $props();

  const role = $derived(tone === 'danger' ? 'alert' : tone === 'success' ? 'status' : 'note');
</script>

<div {...rest} data-tone={tone} {role} class={['ui-alert', className]}>
  <span class="ui-alert-icon" aria-hidden="true">
    {#if icon !== null}
      {@render icon()}
    {:else if tone === 'danger'}
      <AlertOctagon size={18} />
    {:else if tone === 'warning'}
      <AlertTriangle size={18} />
    {:else if tone === 'success'}
      <CheckCircle2 size={18} />
    {:else}
      <Info size={18} />
    {/if}
  </span>
  <div class="min-w-0">
    {#if title !== null}<p class="ui-alert-title">{title}</p>{/if}
    <div class="text-muted-foreground">{@render children?.()}</div>
    {#if actions !== null}
      <div class="ui-alert-actions">{@render actions()}</div>
    {/if}
  </div>
</div>
