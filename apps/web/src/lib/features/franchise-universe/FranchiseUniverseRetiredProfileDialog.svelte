<script lang="ts">
  import type { UniverseCareerStatLine, UniverseRetiredPlayerRecord, UniverseState } from '@hoop-rush/data-contracts';
  import { Dialog } from 'bits-ui';
  import { Trophy } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import { teamColorsOf, teamIdentityOf } from './universe-presentation.js';

  /**
   * Read-only career retrospective for a retired player: identity hero,
   * career totals, best season, team history, season-by-season lines,
   * and permanent honors — everything search and the directory promised
   * when they surfaced this name. Only facts on the record are shown;
   * a "peak" rating is not stored, so the ring reads as final overall.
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
  const colors = $derived(record === null ? null : teamColorsOf(record.teamId));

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

  const careerSpan = $derived.by(() => {
    if (record === null || record.careerTotals.seasons.length === 0) return null;
    const seasons = record.careerTotals.seasons;
    const first = seasons[0]?.seasonKey;
    const last = seasons[seasons.length - 1]?.seasonKey;
    if (first === undefined) return null;
    return last === undefined || last === first ? first : `${first} – ${last}`;
  });
  const seasonCount = $derived(record?.careerTotals.seasons.length ?? 0);

  // Best scoring season among seasons with games played (real lines only).
  const bestSeason = $derived.by(() => {
    if (record === null) return null;
    let best: (typeof record.careerTotals.seasons)[number] | null = null;
    let bestPpg = -1;
    for (const season of record.careerTotals.seasons) {
      if (season.regular.gamesPlayed <= 0) continue;
      const ppg = season.regular.points / season.regular.gamesPlayed;
      if (ppg > bestPpg) {
        bestPpg = ppg;
        best = season;
      }
    }
    return best;
  });

  // Team history: each season's primary team, consecutive runs compressed.
  const teamHistory = $derived.by(() => {
    if (record === null) return [];
    const runs: { teamId: string; from: string; to: string }[] = [];
    for (const season of record.careerTotals.seasons) {
      const teamId = season.stints !== undefined && season.stints.length > 1 ? 'TOT' : season.teamId;
      const lastRun = runs[runs.length - 1];
      if (lastRun !== undefined && lastRun.teamId === teamId) {
        lastRun.to = season.seasonKey;
      } else {
        runs.push({ teamId, from: season.seasonKey, to: season.seasonKey });
      }
    }
    return runs.map((entry) => ({
      ...entry,
      label:
        entry.teamId === 'TOT'
          ? 'TOT'
          : (run.teams.find((t) => t.teamId === entry.teamId)?.abbreviation ?? entry.teamId.slice(0, 3).toUpperCase()),
    }));
  });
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
    <section
      class="hs-retired-profile grid gap-4"
      style:--ret-primary={colors?.primary ?? 'var(--hs-rim)'}
      style:--ret-secondary={colors?.secondary ?? 'transparent'}
      aria-label={`${record.displayName} career profile`}
    >
      <header class="hs-retired-hero">
        <div class="hs-retired-art" aria-hidden="true">
          <PlayerPortrait playerId={record.playerId} displayName={record.displayName} variant="cutout" frame="hero" />
        </div>
        <div class="hs-retired-id min-w-0">
          <span class="hs-retired-chip">Retired {record.retiredSeasonKey}</span>
          <h3 class="hs-retired-name m-0">{record.displayName}</h3>
          <p class="hs-retired-meta">
            {#if teamIdentity !== null}
              <TeamLogo team={teamIdentity} seasonKey={run.seasonKey} size="sm" />
            {/if}
            {team?.displayName ?? record.teamId}
            {#if record.positionLabel}
              · {record.positionLabel}{/if}
            · Final age {record.age}
          </p>
          {#if careerSpan !== null}
            <p class="hs-retired-span">{careerSpan} · {seasonCount} season{seasonCount === 1 ? '' : 's'}</p>
          {/if}
        </div>
        <div class="hs-retired-ring">
          <RatingRing overall={record.overall} size="lg" />
          <span>Final overall</span>
        </div>
      </header>

      <dl class="hs-retired-strip" aria-label="Career headline numbers">
        <div>
          <dt>Games</dt>
          <dd>{totals.regular.gamesPlayed.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Points</dt>
          <dd>{totals.regular.points.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Rebounds</dt>
          <dd>{totals.regular.rebounds.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Assists</dt>
          <dd>{totals.regular.assists.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Championships</dt>
          <dd data-gold={totals.championships > 0 ? 'true' : undefined}>{totals.championships}</dd>
        </div>
      </dl>

      <div class="hs-retired-cols">
        {#if bestSeason !== null}
          <section class="hs-retired-card" aria-label="Best scoring season">
            <h4 class="hs-retired-card-title">Best scoring season</h4>
            <p class="hs-retired-best">
              <strong>{bestSeason.seasonKey}</strong>
              <span>
                {perGame(bestSeason.regular, 'points')} PTS · {perGame(bestSeason.regular, 'rebounds')} REB · {perGame(
                  bestSeason.regular,
                  'assists',
                )} AST · {bestSeason.regular.gamesPlayed} GP
              </span>
            </p>
          </section>
        {/if}

        {#if teamHistory.length > 0}
          <section class="hs-retired-card" aria-label="Team history">
            <h4 class="hs-retired-card-title">Team history</h4>
            <ul class="hs-retired-teams">
              {#each teamHistory as stop (`${stop.teamId}-${stop.from}`)}
                <li>
                  <strong>{stop.label}</strong>
                  <span>{stop.from === stop.to ? stop.from : `${stop.from} – ${stop.to}`}</span>
                </li>
              {/each}
            </ul>
          </section>
        {/if}
      </div>

      {#if totals.honors.length > 0 || totals.championships > 0}
        <section class="hs-retired-card hs-retired-honors" aria-label="Career honors">
          <h4 class="hs-retired-card-title">
            <Trophy size={15} aria-hidden="true" /> Career honors
          </h4>
          <ul class="m-0 grid list-none gap-1.5 p-0 text-sm text-[var(--hs-muted)]">
            {#if totals.championships > 0}
              <li><strong class="hs-retired-gold">NBA champion</strong> ×{totals.championships}</li>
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
        </section>
      {/if}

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
                  <th scope="col"><span class="sr-only">Note</span></th>
                </tr>
              </thead>
              <tbody>
                {#each [...totals.seasons].reverse() as season (season.seasonKey)}
                  <tr data-champ={season.championships !== undefined && season.championships > 0 ? 'true' : undefined}>
                    <th scope="row"><strong>{season.seasonKey}</strong></th>
                    <td>{season.stints !== undefined && season.stints.length > 1 ? 'TOT' : season.teamId.slice(0, 3).toUpperCase()}</td>
                    <td>{season.regular.gamesPlayed}</td>
                    <td>{perGame(season.regular, 'points')}</td>
                    <td>{perGame(season.regular, 'rebounds')}</td>
                    <td>{perGame(season.regular, 'assists')}</td>
                    <td>{season.playoffs.gamesPlayed}</td>
                    <td>
                      {#if season.championships !== undefined && season.championships > 0}
                        <span class="hs-retired-gold" title="Won the championship">★</span>
                      {/if}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        </div>
      {/if}

      {#if totals.honors.length === 0 && totals.championships === 0}
        <p class="m-0 text-sm text-[var(--hs-muted)]">No career honors recorded.</p>
      {/if}
    </section>
  {/if}
</DialogShell>

<style>
  .hs-retired-hero {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.9rem 1.2rem;
    min-width: 0;
    padding: 1rem 1.1rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--ret-primary) 40%, var(--hs-line));
    border-radius: 0.6rem;
    background:
      radial-gradient(75% 110% at 0% 0%, color-mix(in oklab, var(--ret-primary) 20%, transparent) 0%, transparent 62%),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
  }
  .hs-retired-art {
    display: grid;
    place-items: end center;
    flex: none;
    width: 7.5rem;
    height: 8.5rem;
    overflow: hidden;
    border-radius: 0.5rem;
    background: radial-gradient(70% 90% at 50% 100%, color-mix(in oklab, var(--ret-primary) 26%, transparent) 0%, transparent 72%);
  }
  .hs-retired-art :global(.player-portrait) {
    height: 100%;
  }
  .hs-retired-id {
    flex: 1 1 14rem;
  }
  .hs-retired-chip {
    display: inline-block;
    padding: 0.18rem 0.55rem;
    border: 1px solid color-mix(in oklab, var(--hs-gold, #d8a93c) 55%, transparent);
    border-radius: 999px;
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--hs-gold-bright, #f0c75e);
  }
  .hs-retired-name {
    margin-top: 0.45rem;
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: clamp(1.9rem, 4.5vw, 2.8rem);
    font-weight: 800;
    line-height: 0.98;
    letter-spacing: 0.01em;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--hs-ink);
  }
  .hs-retired-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    margin: 0.45rem 0 0;
    font-size: 0.88rem;
    color: var(--hs-muted);
  }
  .hs-retired-span {
    margin: 0.25rem 0 0;
    font-family: var(--hs-font-mono);
    font-size: 0.78rem;
    color: var(--hs-dim);
  }
  .hs-retired-ring {
    display: grid;
    flex: none;
    justify-items: center;
    gap: 0.3rem;
  }
  .hs-retired-ring span {
    font-family: var(--hs-font-mono);
    font-size: 0.65rem;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: var(--hs-muted);
  }
  .hs-retired-strip {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 7.5rem), 1fr));
    gap: 0.7rem;
    margin: 0;
    padding: 0.85rem 1rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.6rem;
    background: rgb(8 10 14 / 0.45);
  }
  .hs-retired-strip div {
    display: grid;
    gap: 0.15rem;
  }
  .hs-retired-strip dt {
    font-family: var(--hs-font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: var(--hs-muted);
  }
  .hs-retired-strip dd {
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: 1.55rem;
    font-weight: 800;
    line-height: 1;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-retired-strip dd[data-gold='true'] {
    color: var(--hs-gold-bright, #f0c75e);
  }
  .hs-retired-cols {
    display: grid;
    gap: 0.9rem;
    grid-template-columns: minmax(0, 1fr);
  }
  @media (min-width: 720px) {
    .hs-retired-cols {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .hs-retired-card {
    display: grid;
    align-content: start;
    gap: 0.5rem;
    min-width: 0;
    padding: 0.8rem 0.95rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.6rem;
    background: rgb(8 10 14 / 0.4);
  }
  .hs-retired-card-title {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: 1rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: var(--hs-ink);
  }
  .hs-retired-best {
    display: grid;
    gap: 0.2rem;
    margin: 0;
  }
  .hs-retired-best strong {
    font-family: var(--hs-font-display);
    font-size: 1.8rem;
    font-weight: 800;
    line-height: 1;
    color: var(--hs-ink);
  }
  .hs-retired-best span {
    font-family: var(--hs-font-mono);
    font-size: 0.78rem;
    line-height: 1.5;
    color: var(--hs-muted);
  }
  .hs-retired-teams {
    display: grid;
    gap: 0.35rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .hs-retired-teams li {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.8rem;
    font-size: 0.88rem;
  }
  .hs-retired-teams strong {
    font-family: var(--hs-font-display);
    font-size: 1.1rem;
    color: var(--hs-ink);
  }
  .hs-retired-teams span {
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
    color: var(--hs-muted);
  }
  .hs-retired-gold {
    color: var(--hs-gold-bright, #f0c75e);
  }
  .hs-retired-honors {
    border-color: color-mix(in oklab, var(--hs-gold, #d8a93c) 35%, var(--hs-line-soft));
  }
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
  .hs-retired-table tbody tr[data-champ='true'] td,
  .hs-retired-table tbody tr[data-champ='true'] th {
    color: var(--hs-ink);
  }
  @media (max-width: 640px) {
    .hs-retired-totals {
      grid-template-columns: minmax(0, 1fr);
    }
    .hs-retired-art {
      width: 5.5rem;
      height: 6.5rem;
    }
  }
</style>
