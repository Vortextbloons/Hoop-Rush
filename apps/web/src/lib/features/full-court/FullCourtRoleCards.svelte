<script lang="ts" generics="Key extends string">
  import type { SimulationPlayer } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, Plus, X } from '@lucide/svelte';
  import type { LucideIcon } from '@lucide/svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import type { FullCourtArt } from './full-court-art.ts';
  import FullCourtPlayerPicker from './FullCourtPlayerPicker.svelte';
  import FullCourtPortrait from './FullCourtPortrait.svelte';

  type RoleDefinition<Key extends string> = {
    readonly key: Key;
    readonly label: string;
    readonly hint: string;
    readonly icon: LucideIcon;
    readonly emptyText?: string;
    readonly disabledHint?: string;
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
    {@const roleBlocked = disabledKeys.includes(role.key)}
    {@const disabled = isDisabled(role.key)}
    {@const isActive = activeRole === role.key}
    <section
      class="flex min-w-0 flex-col gap-2.5 rounded-xl border p-3 transition-colors {isActive
        ? 'border-primary/65 bg-primary/[0.06]'
        : player !== null
          ? 'border-line-soft bg-surface-2/65'
          : 'border-line-soft bg-surface-2/35'} {roleBlocked ? 'opacity-60' : ''}"
      aria-label={role.label}
    >
      <header class="flex items-start gap-2.5">
        <span
          class="grid size-8 shrink-0 place-items-center rounded-lg border {isActive ||
          player !== null
            ? 'border-primary/35 bg-primary/12 text-primary'
            : 'border-line-soft bg-surface-3/70 text-muted-foreground'}"
          aria-hidden="true"
        >
          <role.icon size={15} strokeWidth={1.9} />
        </span>
        <div class="min-w-0 flex-1">
          <span class="ui-label block text-foreground">{role.label}</span>
          <span class="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
            {roleBlocked && role.disabledHint ? role.disabledHint : role.hint}
          </span>
        </div>
      </header>

      <div class="mt-auto">
        {#if player !== null}
          <div
            class="flex items-center gap-2 rounded-lg border border-line-soft bg-surface-1 p-1.5 transition-colors hover:border-line-strong"
          >
            <button
              type="button"
              class="group flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
              {disabled}
              aria-label={`Change ${role.label.toLowerCase()}`}
              onclick={() => (activeRole = isActive ? null : role.key)}
            >
              <span
                class="size-10 shrink-0 overflow-hidden rounded-full bg-surface-3 ring-1 ring-line-soft"
              >
                <FullCourtPortrait {player} {art} size="fill" />
              </span>
              <span class="grid min-w-0 flex-1 gap-0.5">
                <span class="font-display truncate text-base leading-tight font-extrabold">
                  {player.displayName}
                </span>
                <span class="ui-micro truncate">
                  {formatPositions(player.positions)}{#if player.overall !== undefined}
                    · {player.overall} OVR{/if}
                </span>
              </span>
              {#if !disabled}
                <ArrowLeftRight
                  size={14}
                  class="mr-1 shrink-0 text-muted-foreground transition-colors group-hover:text-primary"
                  aria-hidden="true"
                />
              {/if}
            </button>
            {#if !disabled}
              <button
                type="button"
                class="grid size-8 shrink-0 place-items-center rounded-md border border-transparent text-muted-foreground outline-none transition-colors hover:border-line-soft hover:bg-surface-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={`Clear ${role.label.toLowerCase()}`}
                title="Clear"
                onclick={() => {
                  onChange(role.key, null);
                  if (isActive) activeRole = null;
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            {/if}
          </div>
        {:else}
          <button
            type="button"
            class="flex min-h-[3.75rem] w-full items-center justify-center gap-1.5 rounded-lg border border-dashed px-3 text-xs font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed {isActive
              ? 'border-primary/65 bg-primary/10 text-primary'
              : 'border-line-strong bg-surface-1/70 text-muted-foreground hover:border-primary/60 hover:text-foreground'}"
            {disabled}
            aria-label={`Choose ${role.label.toLowerCase()}`}
            onclick={() => (activeRole = isActive ? null : role.key)}
          >
            <Plus size={14} strokeWidth={2.25} aria-hidden="true" />
            {role.emptyText ?? 'Choose a player'}
          </button>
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
