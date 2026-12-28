<script lang="ts" generics="Key extends string">
  import type { SimulationPlayer } from '@hoop-rush/data-contracts';
  import type { LucideIcon } from '@lucide/svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import Button from '#lib/components/ui/Button.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import FullCourtPlayerPicker from './FullCourtPlayerPicker.svelte';
  import FullCourtPortrait from './FullCourtPortrait.svelte';

  type RoleDefinition<Key extends string> = {
    readonly key: Key;
    readonly label: string;
    readonly hint: string;
    readonly icon: LucideIcon;
    readonly emptyText?: string;
  };

  let {
    roles,
    values,
    roster,
    art = null,
    locked = false,
    disabledKeys = [],
    excludedIds = () => [],
    onChange,
  }: {
    roles: readonly RoleDefinition<Key>[];
    values: Partial<Record<Key, string | null>>;
    roster: readonly SimulationPlayer[];
    art?: FullCourtArt | null;
    locked?: boolean;
    disabledKeys?: readonly Key[];
    excludedIds?: (key: Key) => readonly string[];
    onChange: (key: Key, playerId: string | null) => void;
  } = $props();

  const playerById = $derived(
    new Map<string, SimulationPlayer>(roster.map((player) => [player.playerId, player])),
  );
  let activeRole = $state<Key | null>(null);

  const activeRoleMeta = $derived(roles.find((role) => role.key === activeRole) ?? null);

  function isDisabled(key: Key): boolean {
    return locked || disabledKeys.includes(key);
  }
</script>

<div class="mt-3 grid gap-2.5 md:grid-cols-3">
  {#each roles as role (role.key)}
    {@const player = playerById.get(values[role.key] ?? '') ?? null}
    {@const disabled = isDisabled(role.key)}
    <section
      class="flex min-w-0 flex-col gap-2.5 rounded-xl border border-line-soft bg-surface-1 p-3 {activeRole ===
      role.key
        ? 'border-primary/55'
        : ''} {player !== null
        ? 'bg-[radial-gradient(110%_90%_at_0%_0%,color-mix(in_srgb,var(--color-primary)_10%,transparent),transparent_62%)]'
        : ''} {disabledKeys.includes(role.key) ? 'opacity-60' : ''}"
      aria-label={role.label}
    >
      <header class="flex items-start gap-2">
        <span
          class="grid size-8 shrink-0 place-items-center rounded-full border border-primary/40 bg-primary/10 text-primary"
          aria-hidden="true"
        >
          <role.icon size={16} strokeWidth={1.9} />
        </span>
        <span class="min-w-0">
          <span class="ui-label block">{role.label}</span>
          <span class="mt-0.5 block text-[10px] leading-snug text-muted-foreground"
            >{role.hint}</span
          >
        </span>
      </header>

      {#if player !== null}
        <button
          type="button"
          class="flex min-h-14 items-center gap-2.5 rounded-lg border border-line-soft bg-surface-2 p-1.5 text-left outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
          {disabled}
          aria-label={`Change ${role.label.toLowerCase()}`}
          onclick={() => (activeRole = role.key)}
        >
          <FullCourtPortrait {player} {art} size="md" />
          <span class="grid min-w-0 gap-0.5">
            <span class="truncate font-display text-base leading-tight font-extrabold"
              >{player.displayName}</span
            >
            <span class="ui-micro">
              {formatPositions(player.positions)}{#if player.overall !== undefined}
                · {player.overall} OVR{/if}
            </span>
          </span>
        </button>
      {:else}
        <button
          type="button"
          class="flex min-h-14 items-center justify-center gap-2 rounded-lg border border-dashed border-line-soft bg-surface-2 text-xs font-semibold text-muted-foreground outline-none hover:border-primary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
          {disabled}
          aria-label={`Choose ${role.label.toLowerCase()}`}
          onclick={() => (activeRole = role.key)}
        >
          <span class="font-display text-lg font-extrabold" aria-hidden="true">+</span>
          {role.emptyText ?? 'Choose a player'}
        </button>
      {/if}

      <div class="mt-auto flex flex-wrap gap-1.5">
        <Button
          tone="secondary"
          size="sm"
          type="button"
          {disabled}
          onclick={() => (activeRole = role.key)}
        >
          {player === null ? 'Choose' : 'Change'}
        </Button>
        {#if player !== null}
          <Button
            tone="ghost"
            size="sm"
            type="button"
            {disabled}
            onclick={() => onChange(role.key, null)}
          >
            Clear
          </Button>
        {/if}
      </div>
    </section>
  {/each}
</div>

{#if activeRole !== null && activeRoleMeta !== null}
  <FullCourtPlayerPicker
    players={roster}
    {art}
    locked={isDisabled(activeRole)}
    label={`Choose ${activeRoleMeta.label.toLowerCase()}`}
    selectedId={values[activeRole] ?? null}
    excludedIds={excludedIds(activeRole)}
    onSelect={(playerId) => {
      if (activeRole === null) return;
      onChange(activeRole, playerId);
      activeRole = null;
    }}
    onClose={() => (activeRole = null)}
  />
{/if}
