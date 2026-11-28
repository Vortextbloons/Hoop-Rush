<script lang="ts">
  import type { FullCourtDraftState, FullCourtFilmExploit } from '@hoop-rush/data-contracts';
  import { Film, X } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import { FULL_COURT_FILM_EXPLOIT_PRESENTATION } from './full-court-perks.js';

  let {
    draft,
    busy,
    creditAvailable,
    untilNextCredit = null,
    selected = null,
    onSelect = () => undefined,
    ariaLabel = 'Full Court War Room film room',
  }: {
    draft: FullCourtDraftState;
    busy: boolean;
    creditAvailable: boolean;
    untilNextCredit?: number | null;
    selected?: FullCourtFilmExploit | null;
    onSelect?: (exploit: FullCourtFilmExploit | null) => void;
    ariaLabel?: string;
  } = $props();

  const owned = $derived((draft.reports ?? []).some((report) => report.kind === 'opponent-film'));
</script>

<Panel as="section" padding="md" aria-label={ariaLabel}>
  <SectionHeading level={2} size="md" eyebrow="Tactics" title="Film Room">
    {#snippet actions()}
      {#if owned}
        <Badge tone={creditAvailable ? 'positive' : 'neutral'}>
          {creditAvailable ? 'Credit ready' : 'On cooldown'}
        </Badge>
      {:else}
        <Badge tone="neutral">Not purchased</Badge>
      {/if}
    {/snippet}
  </SectionHeading>

  {#if !owned}
    <p class="mt-3 text-xs text-muted-foreground">Not purchased at run setup.</p>
  {:else if !creditAvailable}
    <p class="mt-3 text-xs text-muted-foreground">
      Next film credit
      {#if untilNextCredit !== null}
        in {untilNextCredit} {untilNextCredit === 1 ? 'game' : 'games'}
      {:else}
        next series
      {/if}.
    </p>
  {:else}
    <p class="mt-2 text-xs text-muted-foreground">
      Choose one exploit for your next game. It applies once, then the credit refreshes.
    </p>
    <div class="mt-3 grid gap-2 sm:grid-cols-3">
      {#each Object.entries(FULL_COURT_FILM_EXPLOIT_PRESENTATION) as [exploit, copy] (exploit)}
        <button
          type="button"
          aria-pressed={selected === exploit}
          disabled={busy}
          onclick={() => onSelect(selected === exploit ? null : (exploit as FullCourtFilmExploit))}
          class="rounded-xl border p-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed {selected ===
          exploit
            ? 'border-primary bg-primary/10'
            : 'border-border bg-surface-1 hover:border-line-strong'}"
        >
          <span class="font-display flex items-center gap-1.5 text-sm font-extrabold uppercase">
            <Film size={14} aria-hidden="true" />
            {copy.title}
          </span>
          <p class="mt-1 text-xs leading-snug text-muted-foreground">{copy.description}</p>
        </button>
      {/each}
    </div>
    {#if selected !== null}
      <div class="mt-3 flex items-center gap-2">
        <Badge tone="positive">Armed for next game</Badge>
        <Button size="sm" tone="secondary" disabled={busy} onclick={() => onSelect(null)}>
          <X size={14} aria-hidden="true" />
          Clear
        </Button>
      </div>
    {/if}
  {/if}
</Panel>
