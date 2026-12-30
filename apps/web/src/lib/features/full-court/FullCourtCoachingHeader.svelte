<script lang="ts">
  import { Check, SlidersHorizontal, Users } from '@lucide/svelte';
  import type { LucideIcon } from '@lucide/svelte';
  import ActionRow from '#lib/components/ui/ActionRow.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';

  let {
    readOnly,
    dirty,
    savedMessage,
    saveLabel,
    saving,
    validationValid,
    locked,
    onDiscard,
    onReset,
    saveError,
    opponent,
    planPulse,
    planCheckHeadline,
    issuesLength,
    hierarchyRolesSet,
    displayedMinutes,
    activeWorkspace,
    onWorkspaceChange,
  }: {
    readOnly: boolean;
    dirty: boolean;
    savedMessage: string | null;
    saveLabel: string;
    saving: boolean;
    validationValid: boolean;
    locked: boolean;
    onDiscard: () => void;
    onReset: () => void;
    saveError: string | null;
    opponent: { displayName: string } | null;
    planPulse: readonly { label: string; tone: 'positive' | 'negative' | 'accent' | 'neutral' }[];
    planCheckHeadline: string;
    issuesLength: number;
    hierarchyRolesSet: number;
    displayedMinutes: number;
    activeWorkspace: 'plan' | 'rotation';
    onWorkspaceChange: (value: 'plan' | 'rotation') => void;
  } = $props();
</script>

{#snippet tabIcon(Icon: LucideIcon)}
  <Icon size={14} strokeWidth={2} aria-hidden="true" />
{/snippet}

{#if !readOnly}
  <div
    class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border px-3.5 py-2 transition-colors {dirty
      ? 'sticky top-[calc(var(--ui-header-height,3.5rem)+0.5rem)] z-20 border-primary/45 bg-surface-1'
      : 'border-line-soft bg-surface-1 lg:sticky lg:top-[calc(var(--ui-header-height,3.5rem)+0.5rem)] lg:z-20'}"
  >
    <p
      class="mr-auto flex min-w-0 flex-1 items-center gap-2 text-xs font-medium {dirty
        ? 'text-foreground'
        : savedMessage !== null
          ? 'text-positive'
          : 'text-muted-foreground'}"
      role="status"
      aria-live="polite"
    >
      {#if dirty}
        <span
          class="inline-block h-2 w-2 shrink-0 rounded-full bg-primary animate-pulse motion-reduce:animate-none"
          aria-hidden="true"
        ></span>
        <span class="truncate">
          <span class="hidden sm:inline">Unsaved changes. Save to apply next game.</span>
          <span class="sm:hidden">Unsaved</span>
        </span>
      {:else if savedMessage !== null}
        <Check size={14} class="shrink-0" aria-hidden="true" />
        <span class="truncate">{savedMessage}</span>
      {:else}
        <span class="ui-micro truncate">Saved plan is active from your next game.</span>
      {/if}
    </p>
    <ActionRow class="hidden shrink-0 sm:flex">
      {#snippet primary()}
        <Button
          type="submit"
          size="sm"
          tone={dirty ? 'primary' : 'secondary'}
          loading={saving}
          disabled={!validationValid || locked || !dirty}
        >
          {saveLabel}
        </Button>
      {/snippet}
      {#snippet secondary()}
        <Button size="sm" tone="secondary" disabled={locked || !dirty} onclick={onDiscard}>
          Discard
        </Button>
      {/snippet}
      {#snippet tertiary()}
        <Button size="sm" tone="ghost" disabled={locked} onclick={onReset}>
          Reset to staff plan
        </Button>
      {/snippet}
    </ActionRow>
    <div class="flex shrink-0 items-center gap-1.5 sm:hidden">
      <Button
        type="submit"
        size="sm"
        tone={dirty ? 'primary' : 'secondary'}
        loading={saving}
        disabled={!validationValid || locked || !dirty}
      >
        {saveLabel}
      </Button>
      <details class="relative">
        <summary
          class="ui-btn inline-flex min-h-11 cursor-pointer list-none items-center px-3 text-xs [&::-webkit-details-marker]:hidden"
          aria-label="More save actions"
        >
          More
        </summary>
        <div
          class="absolute top-full right-0 z-30 mt-1 grid w-52 gap-1.5 rounded-lg border border-border bg-card p-2 shadow-xl shadow-black/35"
        >
          <Button size="sm" tone="secondary" disabled={locked || !dirty} onclick={onDiscard}>
            Discard
          </Button>
          <Button size="sm" tone="ghost" disabled={locked} onclick={onReset}>
            Reset to staff plan
          </Button>
        </div>
      </details>
    </div>
  </div>
{/if}
{#if saveError !== null}
  <Alert tone="danger" class="mb-3">{saveError}</Alert>
{/if}

<header
  class="overflow-hidden rounded-lg border border-line-soft border-l-[3px] border-l-primary bg-surface-1"
>
  <div class="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
    <div class="min-w-0">
      <h3
        class="font-display text-[clamp(1.6rem,4vw,2.25rem)] leading-none font-extrabold tracking-tight"
      >
        Coaching Board
      </h3>
      <p class="mt-1.5 text-sm text-muted-foreground">
        {readOnly
          ? 'The plan used for this run.'
          : opponent === null
            ? 'Season game plan'
            : `Next game vs. ${opponent.displayName}`}
      </p>
    </div>
    <div
      class="flex max-w-[30rem] flex-wrap items-center justify-end gap-1.5"
      aria-label="Plan summary"
    >
      {#if !readOnly}
        {#each planPulse as pulse (pulse.label)}
          <Badge tone={pulse.tone}>{pulse.label}</Badge>
        {/each}
      {/if}
      <Badge tone={issuesLength > 0 ? 'negative' : validationValid ? 'positive' : 'accent'}>
        {planCheckHeadline}
      </Badge>
    </div>
  </div>

  <div class="border-t border-line-soft bg-surface-2/40 px-2 sm:px-3 [&_.ui-tabs]:border-b-0">
    {#snippet planIcon()}{@render tabIcon(SlidersHorizontal)}{/snippet}
    {#snippet rotationIcon()}{@render tabIcon(Users)}{/snippet}
    <Tabs
      label="Coaching workspace"
      value={activeWorkspace}
      idPrefix="coaching"
      variant="underline"
      fullWidth
      onchange={onWorkspaceChange}
      options={[
        {
          value: 'plan',
          label: 'Game Plan',
          icon: planIcon,
          badge: !readOnly && hierarchyRolesSet > 0 ? hierarchyRolesSet : null,
        },
        {
          value: 'rotation',
          label: 'Rotation',
          icon: rotationIcon,
          badge: !readOnly ? `${displayedMinutes}'` : null,
        },
      ]}
    />
  </div>
</header>
