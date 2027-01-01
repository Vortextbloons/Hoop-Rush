<script lang="ts">
  import type { UniverseCareerStatLine, UniverseRetiredPlayerRecord, UniverseState } from '@hoop-rush/data-contracts';
  import { Dialog } from 'bits-ui';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import { teamColorsOf, teamIdentityOf } from './universe-presentation.js';

  /**
   * Read-only career profile for a retired player: exact folded totals,
   * season-by-season lines (regular and playoffs), permanent honors, and
   * the retirement context — everything search and the directory promised
   * when they surfaced this name.
   */
  let { run, record, onClose }: { run: UniverseState; record: UniverseRetiredPlayerRecord | null; onClose: () => void } = $props();

  const team = $derived(record === null ? null : (run.teams.find((entry) => entry.teamId === record.teamId) ?? null));
  const teamIdentity = $derived(
    team !== null
      ? teamIdentityOf(team)
      : record === null
        ? null
        : { teamId: record.teamId, abbreviation: record.teamId.slice(0, 3).toUpperCase(), colors: teamColorsOf(record.teamId) },
  );

  function perGame(line: UniverseCareerStatLine, field: keyof UniverseCareerStatLine): string {
    return line.gamesPlayed > 0 ? (line[field] / line.gamesPlayed).toFixed(1) : '—';
  }
  function pct(made: number, attempted: number): string {
    return attempted > 0 ? `${Math.round((made / attempted) * 100)}%` : '—';
  }
  const totalsRow = (label: string, line: UniverseCareerStatLine) => [
    { label: 'Games', value: line.gamesPlayed.toLocaleString() },
    { label: 'Minutes', value: Math.round(line.seconds / 60).toLocaleString() },
    { label: 'Points', value: `${line.points.toLocaleString()} · ${perGame(line, 'points')}/g` },
    { label: 'Rebounds', value: `${line.rebounds.toLocaleString()} · ${perGame(line, 'rebounds')}/g` },
    { label: 'Assists', value: `${line.assists.toLocaleString()} · ${perGame(line, 'assists')}/g` },
    { label: 'Steals', value: line.steals.toLocaleString() },
    { label: 'Blocks', value: line.blocks.toLocaleString() },
    { label: '3-pointers', value: `${line.tpm.toLocaleString()} · ${pct(line.tpm, line.tpa)} 3P%` },
    { label: 'Free throws', value: `${line.ftm.toLocaleString()} · ${pct(line.ftm, line.fta)} FT%` },
  ];
</script>

<DialogShell
  open={record !== null}
  onOpenChange={(open) => {
    if (!open) onClose();
  }}
  layout="sheet"
  size="lg"
  grabHandle
  contentClass="hs-dialog hs-theme hs-retired-profile"
  overlayClass="hs-dialog-overlay"
  closeLabel={record !== null ? `Close ${record.displayName} career profile` : 'Close retired player profile'}
>
  {#snippet header()}
    <Dialog.Title class="sr-only">{record?.displayName ?? 'Retired player'} career profile</Dialog.Title>
    <Dialog.Description class="sr-only">
      Career totals, season-by-season lines, honors, and retirement context for a retired player.
    </Dialog.Description>
  {/snippet}

  {#if record !== null}
    {@const totals = record.careerTotals}
    <section class="hs-retired-profile grid gap-4" aria-label={`${record.displayName} career profile`}>
      <header class="flex flex-wrap items-center gap-3">
        {#if teamIdentity !== null}
          <TeamLogo team={teamIdentity} seasonKey={run.seasonKey} size="lg" />
        {/if}
        <div class="min-w-0 flex-1">
          <p class="m-0 font-mono hs-type-label font-bold uppercase text-[var(--hs-muted)]">
            Retired {record.retiredSeasonKey} · {team?.displayName ?? record.teamId}
            {#if record.positionLabel}
              · {record.positionLabel}{/if}
          </p>
          <h3 class="m-0 font-display text-2xl leading-tight font-extrabold uppercase">{record.displayName}</h3>
          <p class="m-0 text-xs text-[var(--hs-muted)]">
            Final age {record.age} · {totals.championships} championship{totals.championships === 1 ? '' : 's'} ·
            {totals.honors.length} recorded honor{totals.honors.length === 1 ? '' : 's'}
          </p>
        </div>
        <RatingRing overall={record.overall} size="lg" />
      </header>

      <div class="hs-retired-totals">
        {#each [{ label: 'Regular season', line: totals.regular }, { label: 'Playoffs', line: totals.playoffs }] as split (split.label)}
          <div class="hs-retired-split">
            <h4 class="m-0 font-display text-base font-extrabold uppercase">{split.label} career</h4>
            <dl class="hs-retired-stats">
              {#each totalsRow(split.label, split.line) as row (row.label)}
                <div>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              {/each}
            </dl>
          </div>
        {/each}
      </div>

      {#if totals.seasons.length > 0}
        <div>
          <h4 class="m-0 mb-2 font-display text-base font-extrabold uppercase">Season by season</h4>
          <div class="hs-retired-wrap">
            <table class="hs-retired-table">
              <thead>
                <tr>
                  <th scope="col">Season</th>
                  <th scope="col">Team</th>
                  <th scope="col">GP</th>
                  <th scope="col">PTS/g</th>
                  <th scope="col">REB/g</th>
                  <th scope="col">AST/g</th>
                  <th scope="col">Playoff GP</th>
                </tr>
              </thead>
              <tbody>
                {#each [...totals.seasons].reverse() as season (season.seasonKey)}
                  <tr>
                    <th scope="row"><strong>{season.seasonKey}</strong></th>
                    <td>{season.stints !== undefined && season.stints.length > 1 ? 'TOT' : season.teamId.slice(0, 3).toUpperCase()}</td>
                    <td>{season.regular.gamesPlayed}</td>
                    <td>{perGame(season.regular, 'points')}</td>
                    <td>{perGame(season.regular, 'rebounds')}</td>
                    <td>{perGame(season.regular, 'assists')}</td>
                    <td>{season.playoffs.gamesPlayed}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        </div>
      {/if}

      {#if totals.honors.length > 0 || totals.championships > 0}
        <div>
          <h4 class="m-0 mb-2 font-display text-base font-extrabold uppercase">Career honors</h4>
          <ul class="m-0 grid list-none gap-1 p-0 text-sm text-[var(--hs-muted)]">
            {#if totals.championships > 0}
              <li><strong class="text-[var(--hs-ink)]">NBA champion</strong> ×{totals.championships}</li>
            {/if}
            {#each totals.honors as honor (`${honor.seasonKey}-${honor.awardId}`)}
              <li><strong class="text-[var(--hs-ink)]">{honor.title}</strong> ({honor.seasonKey})</li>
            {/each}
            {#if totals.honorCounts !== undefined}
              {#each Object.entries(totals.honorCounts) as [awardId, count] (awardId)}
                {#if count > totals.honors.filter((honor) => honor.awardId === awardId).length}
                  <li class="hs-type-label">
                    plus {count - totals.honors.filter((honor) => honor.awardId === awardId).length} more {awardId} honor(s) from earlier seasons
                  </li>
                {/if}
              {/each}
            {/if}
          </ul>
        </div>
      {:else}
        <p class="m-0 text-sm text-[var(--hs-muted)]">No career honors recorded.</p>
      {/if}
    </section>
  {/if}
</DialogShell>

<style>
  .hs-retired-totals {
    display: grid;
    gap: 0.9rem;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .hs-retired-split {
    display: grid;
    gap: 0.5rem;
    align-content: start;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.6rem;
    padding: 0.75rem 0.85rem;
    background: rgb(8 10 14 / 0.4);
  }
  .hs-retired-stats {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem 0.9rem;
    margin: 0;
  }
  .hs-retired-stats dt {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .hs-retired-stats dd {
    margin: 0.1rem 0 0;
    color: var(--hs-ink);
    font-size: 0.88rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .hs-retired-wrap {
    overflow-x: auto;
    min-width: 0;
  }
  .hs-retired-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .hs-retired-table th,
  .hs-retired-table td {
    padding: 0.4rem 0.5rem;
    border-bottom: 1px solid var(--hs-line-soft);
    text-align: right;
    color: var(--hs-muted);
  }
  .hs-retired-table thead th {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .hs-retired-table tbody th {
    text-align: left;
    color: var(--hs-ink);
  }
  @media (max-width: 640px) {
    .hs-retired-totals {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
