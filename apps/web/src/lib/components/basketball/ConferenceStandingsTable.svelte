<script lang="ts" generics="Row extends StandingsTableRow = StandingsTableRow">
  import Button from '#lib/components/ui/Button.svelte';
  import type { Snippet } from 'svelte';
  import { NBA_CONFERENCE_PLAYOFF_TEAMS, type HoopRushManifest } from '@hoop-rush/data-contracts';
  import { franchiseIdentityOf } from '#lib/branding.js';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import type { StandingsExtraColumn, StandingsTableRow } from './standings.ts';

  let {
    conferenceLabel,
    rows,
    caption = null,
    userTeamId = null,
    onTeamSelect = null,
    manifest = null,
    cutoffSeed = NBA_CONFERENCE_PLAYOFF_TEAMS,
    extraColumns = [],
    teamLogo = null,
    showFullTeamName = false,
    class: className = '',
    viewportClass = 'max-h-[24rem] overflow-y-auto max-sm:max-h-none max-sm:overflow-visible',
  }: {
    conferenceLabel: string;
    rows: readonly Row[];
    caption?: string | null;
    userTeamId?: string | null;
    onTeamSelect?: ((teamId: string) => void) | null;
    manifest?: HoopRushManifest | null;
    cutoffSeed?: number;
    extraColumns?: readonly StandingsExtraColumn<Row>[];
    teamLogo?: Snippet<[Row]> | null;
    showFullTeamName?: boolean;
    class?: string;
    viewportClass?: string;
  } = $props();

  function identityOf(teamId: string) {
    if (manifest === null) return null;
    return franchiseIdentityOf(manifest, teamId);
  }

  function toneClass(
    tone: 'positive' | 'negative' | 'muted' | 'accent' | 'foreground' | undefined,
  ): string {
    if (tone === 'positive') return 'text-positive';
    if (tone === 'negative') return 'text-negative/80';
    if (tone === 'accent') return 'text-accent';
    if (tone === 'foreground') return 'text-foreground';
    return 'text-muted-foreground';
  }

  function hideClass(hideBelow: 'sm' | 'md' | undefined): string {
    if (hideBelow === 'sm') return 'hidden sm:table-cell';
    if (hideBelow === 'md') return 'hidden md:table-cell';
    return '';
  }

  function alignClass(align: 'left' | 'center' | 'right' | undefined): string {
    if (align === 'left') return 'text-left';
    if (align === 'center') return 'text-center';
    return 'text-right';
  }
</script>

<div class={['min-w-0', className]}>
  {#if conferenceLabel.length > 0}
    <p class="ui-label mb-2" data-tone="muted">{conferenceLabel}</p>
  {/if}
  <div class={viewportClass}>
    <table class="w-full border-collapse text-left">
      <caption class="sr-only">{caption ?? `${conferenceLabel} standings`}</caption>
      <thead class="sticky top-0 z-10 bg-surface-2">
        <tr class="ui-micro">
          <th scope="col" class="w-9 px-1 py-2 text-center font-bold">#</th>
          <th scope="col" class="px-2 py-2 font-bold">Team</th>
          <th scope="col" class="px-2 py-2 text-right font-bold">W–L</th>
          <th scope="col" class="hidden px-2 py-2 text-right font-bold sm:table-cell">Diff</th>
          {#each extraColumns as column (column.key)}
            <th
              scope="col"
              class="{hideClass(column.hideBelow)} px-2 py-2 font-bold {alignClass(column.align)}"
            >
              {column.label}
            </th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each rows as row (row.teamId)}
          {#if row.seed === cutoffSeed + 1}
            <tr aria-hidden="true">
              <td colspan={4 + extraColumns.length} class="px-2 pt-3 pb-1">
                <span class="flex items-center gap-2">
                  <span class="h-px flex-1 bg-line-strong"></span>
                  <span class="ui-micro font-bold text-muted-foreground">Playoff cutoff</span>
                  <span class="h-px flex-1 bg-line-strong"></span>
                </span>
              </td>
            </tr>
          {/if}
          {@const identity = identityOf(row.teamId)}
          <tr
            class="border-b border-line-soft/50 last:border-0 {row.teamId === userTeamId
              ? 'bg-primary/5'
              : ''}"
          >
            <td class="px-1 py-2 text-center">
              <span
                class="font-mono text-[11px] tabular-nums {row.qualified
                  ? 'text-foreground'
                  : 'text-muted-foreground/70'}"
              >
                {row.seed}
              </span>
            </td>
            <td class="w-full max-w-0 px-2 py-2">
              <span class="flex min-w-0 items-center gap-2">
                {#if teamLogo !== null}
                  {@render teamLogo(row)}
                {:else if manifest !== null && identity}
                  <TeamLogo
                    {manifest}
                    franchiseId={identity.franchiseId}
                    teamExternalId={identity.teamExternalId}
                    alt=""
                    className="h-5 w-5"
                  />
                {/if}
                {#if row.abbreviation !== undefined && onTeamSelect}
                  <Button
                    variant="surface"
                    class="inline-flex min-h-11 shrink-0 items-center font-display text-[13px] leading-tight font-extrabold tracking-wide outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring {row.teamId ===
                    userTeamId
                      ? 'text-primary'
                      : 'text-foreground'}"
                    aria-label={row.displayName}
                    onclick={() => onTeamSelect(row.teamId)}
                  >
                    {row.abbreviation}
                  </Button>
                {:else if row.abbreviation !== undefined}
                  <span
                    class="shrink-0 font-display text-[13px] leading-tight font-extrabold tracking-wide {row.teamId ===
                    userTeamId
                      ? 'text-primary'
                      : 'text-foreground'}"
                    title={row.displayName}
                  >
                    {row.abbreviation}
                  </span>
                  {#if showFullTeamName}
                    <span
                      class="hidden min-w-0 truncate text-[12px] text-muted-foreground md:inline"
                    >
                      {row.displayName}
                    </span>
                  {/if}
                {:else if onTeamSelect}
                  <Button
                    variant="surface"
                    class="inline-flex min-h-11 min-w-0 items-center truncate text-left text-[13px] leading-tight outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring {row.teamId ===
                    userTeamId
                      ? 'font-bold text-primary'
                      : row.qualified
                        ? 'font-semibold text-foreground'
                        : 'font-medium text-muted-foreground'}"
                    onclick={() => onTeamSelect(row.teamId)}
                  >
                    {row.displayName}
                  </Button>
                {:else}
                  <span
                    class="min-w-0 truncate text-[13px] leading-tight {row.teamId === userTeamId
                      ? 'font-bold text-primary'
                      : row.qualified
                        ? 'font-semibold text-foreground'
                        : 'font-medium text-muted-foreground'}"
                    title={row.displayName}
                  >
                    {row.displayName}
                  </span>
                {/if}
                {#if row.teamId === userTeamId}
                  <span class="shrink-0 font-mono text-[11px] font-bold tracking-[0.1em] uppercase">
                    You
                  </span>
                {/if}
              </span>
            </td>
            <td class="px-2 py-2 text-right whitespace-nowrap">
              <span class="font-display text-base font-extrabold tabular-nums">
                {row.wins}
              </span><span class="mx-0.5 text-muted-foreground">–</span><span
                class="font-display text-base font-medium text-muted-foreground tabular-nums"
              >
                {row.losses}
              </span>
            </td>
            <td
              class="hidden px-2 py-2 text-right font-mono text-[11px] tabular-nums sm:table-cell {row.pointDifferential >
              0
                ? 'text-positive'
                : row.pointDifferential < 0
                  ? 'text-negative/80'
                  : 'text-muted-foreground'}"
            >
              {row.pointDifferential > 0 ? '+' : ''}{row.pointDifferential}
            </td>
            {#each extraColumns as column (column.key)}
              <td
                class="{hideClass(
                  column.hideBelow,
                )} px-2 py-2 font-mono text-[11px] whitespace-nowrap tabular-nums {alignClass(
                  column.align,
                )} {toneClass(column.tone?.(row))} {column.cellClass ?? ''}"
              >
                {column.value(row)}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</div>
