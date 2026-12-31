<script lang="ts">
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import {
    ArrowLeft,
    ArrowRight,
    CheckCircle2,
    CircleSlash,
    RotateCcw,
    ShieldAlert,
    Trophy,
    XCircle,
  } from '@lucide/svelte';
  import AwardCard from '#lib/components/screens/AwardCard.svelte';
  import ChampionshipClothBanner from '#lib/components/screens/ChampionshipClothBanner.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import ActionRow from '#lib/components/ui/ActionRow.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HotSeatAwardTeams from './HotSeatAwardTeams.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import {
    archiveHonorTeamsOf,
    collectPostseasonHonors,
    isAllLeagueTeam,
    isAllStarTeam,
    isFinalsMvpAward,
    parseStatChips,
    splitAllStarTeams,
    teamLookupOf,
  } from './hot-seat-awards.js';
  import { useHotSeatController } from './hot-seat-context.js';
  import {
    capTierLabel,
    formatMoneyForScenario,
    isGoldGrade,
    playoffFinishLabel,
    scenarioMetaForId,
    seatStatusLabel,
    seatStatusTone,
    teamColorsOf,
    teamIdentityOf,
    titlesWonByUser,
    userTeamOf,
  } from './hot-seat-presentation.js';

  let {
    run,
    onBackToShelf,
    onReplay,
    onReturnToHub,
  }: {
    run: HotSeatState;
    onBackToShelf: () => void;
    onReplay: () => void;
    onReturnToHub: () => void;
  } = $props();

  const controller = useHotSeatController();

  const team = $derived(userTeamOf(run));
  const scenarioId = $derived(run.header.scenarioId);
  const meta = $derived(scenarioMetaForId(scenarioId));
  const shortName = $derived(meta?.shortName ?? team.abbreviation);
  const startYear = $derived(meta?.startYear ?? run.header.startedSeasonYear);
  const teamPalette = $derived(teamColorsOf(team.teamId));
  const reportStyle = $derived(
    `--hs-report-accent:${teamPalette.primary};--hs-report-accent-2:${teamPalette.secondary};`,
  );
  const outcome = $derived(controller.outcomeView);
  const loading = $derived(controller.queryLoading['outcomeView'] === true);
  const queryError = $derived(controller.queryErrors['outcomeView'] ?? null);
  const report = $derived(outcome?.reportCard ?? run.frozenOutcome?.reportCard ?? null);
  const frozen = $derived(outcome?.frozenOutcome ?? run.frozenOutcome);
  const finalAssessment = $derived(
    outcome?.finalAssessment ?? run.frozenOutcome?.finalAssessment ?? null,
  );
  const isFired = $derived(frozen?.fired === true || run.status === 'fired');
  const grade = $derived(frozen?.finalGrade ?? report?.grade ?? null);
  const titles = $derived(titlesWonByUser(run));
  const goldStamp = $derived(!isFired && isGoldGrade(grade));
  const canContinue = $derived(outcome?.canContinue === true && run.status !== 'continued');
  const isContinued = $derived(run.status === 'continued');
  const finalFinancials = $derived(outcome?.finalFinancials ?? frozen?.finalFinancials ?? null);
  const finalRoster = $derived(outcome?.finalRoster ?? frozen?.finalRoster ?? []);
  const teamById = $derived(teamLookupOf(run));
  const postseasonHonors = $derived(collectPostseasonHonors(run));
  const finalsMvpRows = $derived(postseasonHonors.filter((row) => row.finalsMvp !== null));
  const badges = $derived(
    run.header.stretchBadges.length > 0
      ? run.header.stretchBadges
      : run.header.stretchBadge !== null
        ? [run.header.stretchBadge]
        : [],
  );

  function awardTeamMeta(teamId: string, fallbackName: string) {
    const found = teamById.get(teamId);
    if (found) {
      return {
        identity: teamIdentityOf(found),
        colors: teamColorsOf(found.teamId),
        name: found.displayName,
      };
    }
    return {
      identity: {
        teamId: teamId as typeof team.teamId,
        abbreviation: teamId.slice(0, 3).toUpperCase(),
        colors: teamColorsOf(teamId),
      },
      colors: teamColorsOf(teamId),
      name: fallbackName || teamId,
    };
  }

  async function continuePlay(): Promise<void> {
    const ok = await controller.dispatch(
      { type: 'continue-hot-seat-run' },
      { busyLabel: 'Unlocking continued play…' },
    );
    if (ok) {
      onReturnToHub();
    }
  }
</script>

<div class="hs-grid-safe hs-report grid min-w-0 gap-5" style={reportStyle}>
  {#if loading && outcome === null}
    <LoadingState variant="skeleton" lines={5} title="Printing final edition" />
  {/if}

  {#if queryError !== null}
    <Alert tone="danger" title="Report query failed">
      {queryError}
      {#snippet actions()}
        <Button size="sm" tone="secondary" onclick={() => void controller.ensureOutcome(true)}>
          Retry
        </Button>
      {/snippet}
    </Alert>
  {/if}

  <header class="hs-report-masthead">
    <div class="hs-report-meta">
      <span>The Hoop Rush Chronicle · Final Edition</span>
      <span>
        {run.header.startedSeasonYear}–{frozen?.seasonYear ?? run.seasonYear}
        · {run.frozenOutcome ? 'Frozen grade' : 'Live edition'}
      </span>
    </div>

    <div class="hs-report-hero">
      <div class="grid min-w-0 gap-3">
        {#key report?.headline ?? 'pending'}
          <div class="hs-enter-fast grid gap-3">
            <div class="flex flex-wrap items-center gap-3.5">
              <span class="hs-report-crest">
                <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="lg" eager />
              </span>
              <div class="min-w-0">
                <p class="hs-kicker text-[#d8d2c4]">
                  {isFired
                    ? 'Ownership decision · Relieved of duties'
                    : `${team.displayName} · Window closed`}
                </p>
                <h1 class="hs-report-headline">
                  {report?.headline ?? (isFired ? `Fired by ${shortName}` : 'Final Edition')}
                </h1>
              </div>
            </div>
            <p class="m-0 max-w-168 text-sm leading-relaxed text-[#d6d1c6]">
              {report?.summary ?? 'Review your four-year window below.'}
            </p>
            {#if report?.mandateEvidence}
              <p class="hs-report-evidence">{report.mandateEvidence}</p>
            {/if}
            {#if report?.gradeNote}
              <p class="m-0 text-xs text-[var(--hs-muted)]">{report.gradeNote}</p>
            {/if}
          </div>
        {/key}
      </div>

      {#if grade !== null}
        <div
          class={[
            'hs-report-stamp grid min-w-36 justify-items-center gap-0.5 text-center',
            isFired
              ? 'border-[var(--hs-bad)] bg-[rgb(239_68_68/0.12)] text-[#fca5a5]'
              : goldStamp
                ? 'hs-gold-seal border-[var(--hs-gold)]'
                : 'border-[rgb(240_236_225/0.35)] bg-[rgb(255_255_255/0.05)] text-[#f5f2ea]',
          ]}
          data-tone={isFired ? 'fired' : goldStamp ? 'gold' : 'plain'}
        >
          <span class="font-mono text-[0.6875rem] tracking-[0.12em] uppercase opacity-80">
            {isFired ? 'Terminated' : 'Final grade'}
          </span>
          <strong class="hs-num text-6xl leading-none font-extrabold">{grade}</strong>
          {#if report !== null}
            <span class="font-mono text-xs tabular-nums opacity-85">
              {report.score.toFixed(1)} / 100
            </span>
          {/if}
        </div>
      {/if}
    </div>

    <div class="hs-report-actions">
      <div class="flex flex-wrap gap-2">
        {#if isContinued}
          <Button tone="primary" onclick={onReturnToHub}>
            Back to continued run
            <ArrowRight size={15} aria-hidden="true" />
          </Button>
        {:else if canContinue}
          <Button tone="primary" loading={controller.busy} onclick={() => void continuePlay()}>
            Continue ungraded
            <ArrowRight size={15} aria-hidden="true" />
          </Button>
        {/if}
        <Button tone={canContinue || isContinued ? 'secondary' : 'primary'} onclick={onBackToShelf}>
          <ArrowLeft size={15} aria-hidden="true" /> Pressure wall
        </Button>
        <Button tone="secondary" onclick={onReplay}>
          <RotateCcw size={15} aria-hidden="true" /> Replay {shortName}
          {startYear}
        </Button>
      </div>
      {#if canContinue}
        <span class="text-xs text-[var(--hs-muted)]">
          Continued seasons never alter your frozen grade or best record.
        </span>
      {/if}
    </div>
  </header>

  {#if report !== null && report.receipts.length > 0}
    <section class="hs-report-receipts" aria-label="Front-page receipts">
      {#each report.receipts as receipt, index (receipt.id)}
        <article
          class={[
            'hs-report-receipt grid gap-1.5 p-4',
            index > 0 ? 'border-t border-[var(--hs-line)] md:border-t-0 md:border-l' : '',
          ]}
          style={`--i:${String(index)};`}
        >
          <span class="hs-kicker">{receipt.label}</span>
          <strong class="hs-num text-3xl leading-none font-extrabold text-[var(--hs-ink)]">
            {receipt.stat}
          </strong>
          <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">{receipt.detail}</p>
        </article>
      {/each}
    </section>
  {/if}

  <ChampionshipClothBanner
    raised={titles > 0}
    year={run.history
      .filter((entry) => entry.championTeamId === run.userTeamId)
      .map((entry) => entry.seasonKey)
      .join(' · ')}
    eyebrow={titles === 1 ? 'Championship Raised' : `${titles} Championships Raised`}
    teamName={team.displayName}
    recordLine={`${run.history.reduce((s, h) => s + h.userRegularWins, 0)}–${run.history.reduce((s, h) => s + h.userRegularLosses, 0)} over ${run.history.length} season(s)`}
    emptyTitle="No banner raised inside the scored window"
    emptyCopy={isFired
      ? `Ownership ended the ${shortName} run early before a banner could hang in the rafters.`
      : `The four-year clock closed without a championship in ${team.displayName}.`}
  >
    {#snippet logo()}
      <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="lg" eager />
    {/snippet}
    {#snippet emptyIcon()}
      <CircleSlash size={20} aria-hidden="true" />
    {/snippet}
  </ChampionshipClothBanner>

  {#if postseasonHonors.length > 0}
    <section class="hs-report-section grid gap-3" aria-label="Postseason honors">
      <div class="hs-report-section-head">
        <div class="flex items-center gap-2">
          <Trophy size={16} class="hs-gold-text" aria-hidden="true" />
          <h2 class="hs-heading text-[var(--hs-ink)]">Postseason honors</h2>
        </div>
        <span class="text-xs text-[var(--hs-muted)]">
          {finalsMvpRows.length} Finals MVP{finalsMvpRows.length === 1 ? '' : 's'} crowned
        </span>
      </div>

      {#if finalsMvpRows.length > 0}
        <div class="grid gap-3 min-[860px]:grid-cols-2">
          {#each finalsMvpRows as row, index (row.seasonKey)}
            {#if row.finalsMvp !== null}
              {@const fmvp = row.finalsMvp}
              {@const fMeta = awardTeamMeta(fmvp.teamId, fmvp.teamName)}
              {@const chips = parseStatChips(fmvp.statLine, 4)}
              {@const isUserMvp = fmvp.teamId === run.userTeamId}
              <article
                class="hs-report-fmvp"
                data-user={isUserMvp ? 'true' : undefined}
                style={`--aw-color:${fMeta.colors.primary};--i:${String(index)};`}
              >
                <div class="min-w-0 grid gap-1.5 content-center">
                  <div class="flex flex-wrap items-center gap-2">
                    <span
                      class="hs-gold-seal inline-flex items-center gap-1 rounded-[0.2rem] px-2 py-0.5 text-[0.6875rem] font-bold"
                    >
                      <Trophy size={11} aria-hidden="true" />
                      {row.seasonKey} Finals MVP
                    </span>
                    {#if isUserMvp}
                      <Badge tone="primary">Your franchise</Badge>
                    {/if}
                  </div>
                  <div class="flex items-center gap-1.5 text-xs font-semibold text-[#dfdace]">
                    <TeamLogo team={fMeta.identity} seasonKey={row.seasonKey} size="xs" />
                    <span class="truncate">{row.championTeamName ?? fMeta.name}</span>
                  </div>
                  <strong
                    class="font-display text-[clamp(1.65rem,3vw,2.2rem)] leading-[0.9] font-extrabold text-[#fff8e7] uppercase"
                  >
                    {fmvp.displayName ?? '—'}
                  </strong>
                  {#if chips.length > 0}
                    <div class="mt-0.5 flex flex-wrap gap-1.5">
                      {#each chips as chip, ci (ci)}
                        <span
                          class="inline-flex items-baseline gap-1 rounded-[0.18rem] border border-[rgb(247_217_137/0.26)] bg-[rgb(9_11_15/0.72)] px-1.5 py-0.5 leading-none"
                        >
                          <strong
                            class="font-display text-base font-extrabold text-[var(--hs-gold-bright)] tabular-nums"
                          >
                            {chip.value}
                          </strong>
                          {#if chip.label}
                            <em
                              class="text-[0.6875rem] font-semibold text-[var(--hs-muted)] not-italic"
                            >
                              {chip.label}
                            </em>
                          {/if}
                        </span>
                      {/each}
                    </div>
                  {:else}
                    <p class="m-0 text-xs text-[var(--hs-muted)]">{fmvp.statLine}</p>
                  {/if}
                </div>
                <div class="hs-report-fmvp-cutout" aria-hidden="true">
                  <PlayerPortrait
                    playerId={fmvp.playerId ?? ''}
                    displayName={fmvp.displayName ?? 'Finals MVP'}
                    variant="cutout"
                  />
                </div>
              </article>
            {/if}
          {/each}
        </div>
      {:else}
        <Panel as="div" padding="sm" class="hs-glass">
          <p class="m-0 text-xs text-[var(--hs-muted)]">
            No Finals MVP winners were recorded in this run's saved archives.
          </p>
        </Panel>
      {/if}
    </section>
  {/if}

  {#if badges.length > 0}
    <section class="hs-report-section grid gap-2" aria-label="Earned badges">
      <p class="hs-kicker">Earned honors</p>
      <div class="flex flex-wrap gap-2">
        {#each badges as badge, index (`${badge.id}-${badge.earnedSeasonKey}`)}
          <div
            class="hs-report-badge inline-flex items-center gap-2 rounded-[0.3rem] border border-[var(--hs-line)] bg-[rgb(255_255_255/0.05)] px-3 py-2"
            style={`--i:${String(index)};`}
          >
            <Trophy size={14} class="hs-gold-text" aria-hidden="true" />
            <div class="leading-tight">
              <strong class="block font-display text-sm font-extrabold uppercase">
                {badge.label}
              </strong>
              <span class="text-[0.6875rem] text-[var(--hs-muted)]">{badge.detail}</span>
            </div>
          </div>
        {/each}
      </div>
    </section>
  {/if}

  {#if finalAssessment !== null}
    <Panel as="section" padding="md" class="hs-report-section hs-glass grid gap-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="hs-kicker">Ownership verdict · {finalAssessment.seasonKey}</p>
          <h2 class="m-0 font-display text-2xl font-extrabold uppercase">
            {finalAssessment.expectationLabel}
          </h2>
        </div>
        <Badge tone={seatStatusTone(finalAssessment.seatStatus)}>
          {seatStatusLabel(finalAssessment.seatStatus)}
        </Badge>
      </div>
      <p class="m-0 text-sm text-[var(--hs-muted)]">{finalAssessment.expectationDetail}</p>
      <ul class="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
        {#each finalAssessment.requirements as req (req.id)}
          <li
            class="flex items-start gap-2 rounded-[0.3rem] border border-[var(--hs-line)] bg-[rgb(10_12_16/0.5)] px-3 py-2"
          >
            {#if req.met}
              <CheckCircle2
                size={16}
                class="mt-0.5 shrink-0 text-[var(--hs-good)]"
                aria-hidden="true"
              />
            {:else}
              <XCircle size={16} class="mt-0.5 shrink-0 text-[var(--hs-bad)]" aria-hidden="true" />
            {/if}
            <div class="min-w-0">
              <strong class="block text-xs font-bold text-[var(--hs-ink)]">{req.label}</strong>
              <span class="block text-xs text-[var(--hs-muted)]">{req.detail}</span>
            </div>
          </li>
        {/each}
      </ul>
    </Panel>
  {/if}

  {#if report?.scoreBreakdown && report.scoreBreakdown.length > 0}
    <Disclosure
      summary="Score breakdown"
      meta={`${report.score.toFixed(1)} total points`}
      class="hs-report-disclosure"
    >
      <div class="grid gap-1.5">
        {#each report.scoreBreakdown as comp (comp.id)}
          <div
            class="flex items-baseline justify-between gap-3 border-b border-[var(--hs-line-soft)] py-1.5 last:border-0"
          >
            <div>
              <strong class="text-xs font-semibold">{comp.label}</strong>
              <p class="m-0 text-xs text-[var(--hs-muted)]">{comp.detail}</p>
            </div>
            <span
              class={[
                'hs-mono-num shrink-0 text-sm font-bold',
                comp.points >= 0 ? 'text-[var(--hs-good)]' : 'text-[var(--hs-bad)]',
              ]}
            >
              {comp.points >= 0 ? '+' : ''}{comp.points.toFixed(1)}
            </span>
          </div>
        {/each}
      </div>
    </Disclosure>
  {/if}

  {#if finalFinancials !== null || finalRoster.length > 0}
    <Disclosure
      summary="Frozen roster & payroll snapshot"
      meta={finalFinancials
        ? `${formatMoneyForScenario(finalFinancials.payrollDollars, scenarioId)} · ${capTierLabel(finalFinancials.tier)}`
        : `${finalRoster.length} players`}
      class="hs-report-disclosure"
    >
      <div class="grid gap-2">
        {#if finalFinancials !== null}
          <p class="hs-mono-num m-0 text-xs text-[var(--hs-muted)]">
            Payroll {formatMoneyForScenario(finalFinancials.payrollDollars, scenarioId)} · Cap space
            {formatMoneyForScenario(finalFinancials.capSpaceDollars, scenarioId)} ·
            {capTierLabel(finalFinancials.tier)}
          </p>
        {/if}
        <div class="grid gap-1.5 sm:grid-cols-2">
          {#each finalRoster as player (player.playerId)}
            <div
              class="flex items-center justify-between gap-2 rounded border border-[var(--hs-line-soft)] bg-[rgb(10_12_16/0.5)] px-2.5 py-2 text-xs"
            >
              <span class="font-semibold">{player.displayName}</span>
              <span class="hs-mono-num text-[var(--hs-muted)]">
                {player.overall} OVR · {formatMoneyForScenario(player.salaryDollars, scenarioId)} ·
                {player.yearsRemaining}y
              </span>
            </div>
          {/each}
        </div>
      </div>
    </Disclosure>
  {/if}

  <section class="hs-report-section grid gap-2.5" aria-label="Season by season archive">
    <p class="hs-kicker">Season ledger</p>
    <div class="grid gap-2.5">
      {#each run.history as archive, index (archive.seasonKey)}
        {@const archiveTeams = archiveHonorTeamsOf(archive)}
        {@const archiveAllStars = splitAllStarTeams(archiveTeams)}
        {@const archiveLeagueTeams = archiveTeams.filter(isAllLeagueTeam)}
        <Disclosure
          summary={`${archive.seasonKey} · ${archive.userRegularWins}–${archive.userRegularLosses} · ${playoffFinishLabel(archive.userPlayoffFinish)}`}
          meta={archive.championTeamName ? `Champion: ${archive.championTeamName}` : 'No champion'}
          class="hs-report-disclosure hs-report-archive"
          style={`--i:${String(index)};`}
        >
          <div class="grid gap-4">
            {#if archive.awards.length === 0}
              <p class="m-0 text-xs text-[var(--hs-muted)]">
                No individual awards were recorded for {archive.seasonKey}.
              </p>
            {:else}
              <div class="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {#each archive.awards as award, idx (award.awardId)}
                  {@const aMeta = awardTeamMeta(award.teamId, award.teamName)}
                  {@const isFmvp = isFinalsMvpAward(award.awardId)}
                  <AwardCard
                    title={award.title}
                    subtitle={award.teamName}
                    sealLabel={isFmvp ? 'Finals' : archive.seasonKey}
                    decided={true}
                    userHighlight={award.teamId === run.userTeamId}
                    animated={false}
                    index={idx}
                  >
                    <div class="mt-2.5 flex items-center gap-2.5">
                      <div class="h-10 w-10 shrink-0">
                        <PlayerPortrait
                          playerId={award.playerId ?? ''}
                          displayName={award.displayName ?? 'Player'}
                          variant="circle"
                        />
                      </div>
                      <div class="min-w-0">
                        <p
                          class="m-0 truncate font-display text-lg leading-none font-extrabold uppercase text-[var(--hs-ink)]"
                        >
                          {award.displayName ?? '—'}
                        </p>
                        <div class="mt-1 flex items-center gap-1.5">
                          <TeamLogo team={aMeta.identity} seasonKey={archive.seasonKey} size="xs" />
                          <p class="m-0 truncate font-mono text-[0.6875rem] text-[var(--hs-muted)]">
                            {award.statLine}
                          </p>
                        </div>
                      </div>
                    </div>
                  </AwardCard>
                {/each}
              </div>
            {/if}

            {#if archiveTeams.length > 0}
              <HotSeatAwardTeams
                allStars={archiveAllStars}
                allLeagueTeams={[
                  ...archiveLeagueTeams,
                  ...archiveTeams.filter((t) => !isAllStarTeam(t) && !isAllLeagueTeam(t)),
                ]}
                showAllStars={archiveAllStars.length > 0}
                showAllLeague={archiveLeagueTeams.length > 0}
                {teamById}
                userTeamId={run.userTeamId}
                seasonKey={archive.seasonKey}
                regularFinal={true}
                allStarsFinal={archiveAllStars.length > 0}
                compact
              />
            {:else}
              <p class="m-0 text-xs text-[var(--hs-dim)]">
                Lineup honors were not stored in this earlier season archive.
              </p>
            {/if}
          </div>
        </Disclosure>
      {/each}
    </div>
  </section>

  {#if run.gmLedger.length > 0}
    <Disclosure
      summary="Permanent GM ledger"
      meta={`${run.gmLedger.length} moves`}
      class="hs-report-disclosure"
    >
      <div class="grid gap-1.5">
        {#each [...run.gmLedger].reverse() as entry (entry.entryId)}
          <p
            class="m-0 border-b border-[var(--hs-line-soft)] py-1.5 text-xs text-[var(--hs-muted)] last:border-0"
          >
            <strong class="font-mono text-[var(--hs-ink)]">{entry.seasonKey}</strong> — {entry.note}
          </p>
        {/each}
      </div>
    </Disclosure>
  {/if}

  {#if isFired}
    <Alert tone="danger" title="Firing locked the final edition">
      {#snippet icon()}<ShieldAlert size={18} aria-hidden="true" />{/snippet}
      Start a new run from the Pressure Wall to take another shot at the mandate.
    </Alert>
  {/if}

  <ActionRow>
    {#snippet primary()}
      <Button tone="primary" onclick={onBackToShelf}>
        <ArrowLeft size={15} aria-hidden="true" /> Pressure wall
      </Button>
    {/snippet}
    {#snippet secondary()}
      <Button tone="secondary" onclick={onReplay}>
        <RotateCcw size={15} aria-hidden="true" /> Replay {shortName}
        {startYear}
      </Button>
    {/snippet}
  </ActionRow>
</div>

<style>
  .hs-report {
    display: grid;
    gap: 0.85rem;
    min-width: 0;
    color: var(--hs-ink);
  }
  .hs-report-masthead {
    position: relative;
    display: grid;
    gap: 0.65rem;
    overflow: hidden;
    padding: 1rem 1.1rem 0.9rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        60% 120% at 88% 0%,
        color-mix(in oklab, var(--hs-rim) 28%, transparent),
        transparent 65%
      ),
      linear-gradient(155deg, #171d28, #0a0d13);
  }
  .hs-report-masthead::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    height: 3px;
    background: linear-gradient(90deg, var(--hs-rim), var(--hs-gold));
  }
  .hs-report-masthead::after {
    content: '';
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgb(243 241 235 / 0.025) 1px, transparent 1px),
      linear-gradient(90deg, rgb(243 241 235 / 0.025) 1px, transparent 1px);
    background-size: 1.4rem 1.4rem;
    pointer-events: none;
  }
  .hs-report-meta {
    position: relative;
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.6rem;
  }
  .hs-report-hero {
    position: relative;
    z-index: 1;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.8rem;
  }
  .hs-report-crest {
    display: inline-grid;
    place-items: center;
    width: 4rem;
    height: 4rem;
  }

  .hs-report-crest :global(.team-logo) {
    width: 100%;
    height: 100%;
  }
  .hs-report-headline {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.7rem, 3.4vw, 2.5rem);
    font-weight: 800;
    line-height: 0.9;
    text-transform: uppercase;
  }
  .hs-report-evidence {
    margin: 0.25rem 0 0;
    color: var(--hs-muted);
    font-size: 0.68rem;
    line-height: 1.4;
  }
  .hs-report-stamp {
    position: relative;
    display: grid;
    justify-items: center;
    gap: 0.08rem;
    min-width: 5rem;
    padding: 0.5rem 0.65rem;
    border: 2px solid var(--hs-line);
    border-radius: 0.3rem;
    background: rgb(9 11 15 / 0.55);
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-weight: 800;
    text-align: center;
    transform: rotate(-2deg);
  }
  .hs-report-stamp:hover {
    transform: rotate(0);
  }
  .hs-report-stamp[data-tone='gold'] {
    border-color: var(--hs-gold);
    background: color-mix(in oklab, var(--hs-gold) 16%, transparent);
    color: var(--hs-gold-bright);
  }
  .hs-report-stamp[data-tone='fired'] {
    border-color: var(--hs-bad);
    background: rgb(239 77 77 / 0.12);
    color: #fca5a5;
  }
  .hs-report-stamp[data-tone='plain'] {
    color: var(--hs-muted);
  }
  .hs-report-actions {
    position: relative;
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .hs-report-receipts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  .hs-report-receipt {
    display: inline-flex;
    align-items: baseline;
    gap: 0.3rem;
    padding: 0.25rem 0.45rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(243 241 235 / 0.03);
    color: var(--hs-muted);
    font-size: 0.6rem;
  }
  .hs-report-receipt:hover {
    border-color: var(--hs-line);
    color: var(--hs-ink);
  }
  :global(.hs-report-section) {
    display: grid;
    gap: 0.5rem;
    min-width: 0;
    padding: 0.75rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background: var(--hs-surface-1);
  }
  .hs-report-section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    padding-bottom: 0.4rem;
    border-bottom: 1px solid var(--hs-line-soft);
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    text-transform: uppercase;
  }
  .hs-report-section-head::after {
    content: '';
    flex: 1;
    height: 1px;
    background: linear-gradient(90deg, var(--hs-line), transparent);
  }
  .hs-report-section-head > span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.58rem;
    font-weight: 600;
  }
  .hs-report-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.22rem 0.45rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    color: var(--hs-muted);
    font-size: 0.6rem;
  }
  .hs-report-badge:hover {
    border-color: var(--hs-line-strong);
    color: var(--hs-ink);
  }
  :global(.hs-report-disclosure) {
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }
  :global(.hs-report-disclosure:hover) {
    border-color: var(--hs-line);
  }
  :global(.hs-report-archive) {
    min-width: 0;
  }
  .hs-report-fmvp {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    padding: 0.45rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }
  .hs-report-fmvp:hover {
    border-color: var(--hs-line);
  }
  .hs-report-fmvp[data-user='true'] {
    border-color: color-mix(in oklab, var(--hs-select) 45%, var(--hs-line));
  }
  .hs-report-fmvp-cutout {
    width: 3rem;
    height: 3rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(18 21 30 / 0.9);
  }
  .hs-report-fmvp:hover .hs-report-fmvp-cutout {
    transform: scale(1.04);
  }
  @media (max-width: 440px) {
    .hs-report-hero {
      grid-template-columns: auto minmax(0, 1fr);
    }
    .hs-report-stamp {
      grid-column: 1 / -1;
      justify-self: start;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hs-report-stamp,
    .hs-report-fmvp-cutout {
      transition: none;
    }
  }
</style>
