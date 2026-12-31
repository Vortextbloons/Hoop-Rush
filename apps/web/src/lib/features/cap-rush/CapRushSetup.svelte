<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import { resolve } from '$app/paths';
  import type { CapRushDraftController } from './cap-rush-draft-state.svelte.js';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import ActionRow from '#lib/components/ui/ActionRow.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import ModeCard from '#lib/components/ui/ModeCard.svelte';
  import { Dices, Trophy } from '@lucide/svelte';

  let { controller }: { controller: CapRushDraftController } = $props();

  let discardOpen = $state(false);

  const variants = [
    {
      id: 'clash' as const,
      name: 'Cap Clash',
      description: 'Draft your five and manage the cap.',
      icon: Trophy,
    },
    {
      id: 'roulette' as const,
      name: 'Cap Roulette',
      description: 'Draft your five and buy mutation spins.',
      icon: Dices,
    },
  ];
</script>

<PageShell
  as="section"
  width="lg"
  padding="none"
  class="px-3.5 pt-6 pb-[calc(var(--bottom-chrome-height,0px)+1rem)] sm:px-6 md:pt-10 md:pb-12"
>
  <PageHeader eyebrow="Cap Rush">
    {#snippet title()}Build a contender.<br /><span class="text-primary">
        Mind the apron.
      </span>{/snippet}
    {#snippet actions()}
      <ActionRow>
        {#snippet secondary()}
          <ActionLink href={resolve('cap-rush/history/')} tone="secondary">Run history</ActionLink>
          <ActionLink href={resolve('/multiplayer?format=cap-rush')} tone="secondary">
            Play multiplayer
          </ActionLink>
        {/snippet}
      </ActionRow>
    {/snippet}
  </PageHeader>

  <div class="mt-8 grid gap-4 md:grid-cols-2">
    {#each variants as variant (variant.id)}
      {@const Icon = variant.icon}
      <ModeCard
        title={variant.name}
        description={variant.description}
        cta={controller.busy ? 'Opening draft…' : `Start with ${variant.name}`}
        disabled={controller.busy}
        onclick={() => void controller.createDraft(variant.id)}
      >
        {#snippet icon()}<Icon size={22} aria-hidden="true" />{/snippet}
      </ModeCard>
    {/each}
  </div>

  {#if controller.error !== null}
    <Alert class="mt-5" tone="danger">
      {controller.error}
      {#if controller.error !== null}
        <Button
          tone="danger"
          size="sm"
          class="mt-3 min-h-10"
          disabled={controller.busy}
          onclick={() => (discardOpen = true)}
        >
          Discard draft and start fresh
        </Button>
      {/if}
    </Alert>
  {/if}
</PageShell>

<ConfirmDialog
  open={discardOpen}
  onOpenChange={(open) => (discardOpen = open)}
  title="Discard this draft?"
  description="The broken draft will be cleared so you can start fresh. This cannot be undone."
  confirmLabel="Discard draft"
  cancelLabel="Keep draft"
  busy={controller.busy}
  onConfirm={() => {
    discardOpen = false;
    void controller.discard();
  }}
/>
