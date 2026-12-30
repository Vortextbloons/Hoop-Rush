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
  import HotSeatPortrait from './HotSeatPortrait.svelte';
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
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    capTierLabel,
    formatMoneyForScenario,
    isGoldGrade,
    playoffFinishLabel,
    scenarioMetaOf,
    seatStatusLabel,
    seatStatusTone,
    teamColorsOf,
    teamIdentityOf,
    titlesWonByUser,
    userTeamOf,
  } from './hot-seat-presentation.js';

  let {
    controller,
    run,
    onBackToShelf,
    onReplay,
    onReturnToHub,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
    onBackToShelf: () => void;
    onReplay: () => void;
    onReturnToHub: () => void;
  } = $props();

  const team = $derived(userTeamOf(run));
  const scenarioId = $derived(run.header.scenarioId ?? 'okc-2012');
  const meta = $derived(scenarioMetaOf(scenarioId));
  const teamPalette = $derived(teamColorsOf(team.teamId));
  const reportStyle = $derived(
    `--hs-report-accent:${teamPalette.primary};--hs-report-accent-2:${teamPalette.secondary};`,
  );
  const outcome = $derived(controller.outcomeView);
  const loading = $derived(controller.queryLoading['outcome'] === true);
  const queryError = $derived(controller.queryErrors['outcome'] ?? null);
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
                  {report?.headline ?? (isFired ? `Fired by ${meta.shortName}` : 'Final Edition')}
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
          <RotateCcw size={15} aria-hidden="true" /> Replay {meta.shortName}
          {meta.startYear}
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
      ? `Ownership ended the ${meta.shortName} run early before a banner could hang in the rafters.`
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
                            >{chip.value}</strong
                          >
                          {#if chip.label}
                            <em
                              class="text-[0.6875rem] font-semibold text-[var(--hs-muted)] not-italic"
                              >{chip.label}</em
                            >
                          {/if}
                        </span>
                      {/each}
                    </div>
                  {:else}
                    <p class="m-0 text-xs text-[var(--hs-muted)]">{fmvp.statLine}</p>
                  {/if}
                </div>
                <div class="hs-report-fmvp-cutout" aria-hidden="true">
                  <HotSeatPortrait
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
                        <HotSeatPortrait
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
        <RotateCcw size={15} aria-hidden="true" /> Replay {meta.shortName}
        {meta.startYear}
      </Button>
    {/snippet}
  </ActionRow>
</div>

<style>
  .hs-report {
    --report-accent: var(--hs-report-accent, var(--hs-rim));
    --report-accent-2: var(--hs-report-accent-2, var(--hs-rim-2));
  }

  .hs-report-masthead {
    position: relative;
    display: grid;
    gap: 1.1rem;
    padding: 1.15rem 1.15rem 1.05rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--report-accent) 30%, rgb(240 236 225 / 0.2));
    border-radius: 0.5rem;
    background:
      radial-gradient(
        58% 130% at 0% 0%,
        color-mix(in oklab, var(--report-accent) 24%, transparent) 0%,
        transparent 68%
      ),
      radial-gradient(
        44% 110% at 100% 0%,
        color-mix(in oklab, var(--report-accent-2) 13%, transparent) 0%,
        transparent 66%
      ),
      linear-gradient(152deg, #181c24 0%, #111419 56%, #0b0d11 100%);
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.08),
      var(--hs-shadow-panel);
    animation: hs-report-rise 420ms var(--hs-ease-out) backwards;
  }

  .hs-report-masthead::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    height: 3px;
    background: linear-gradient(
      90deg,
      var(--report-accent) 0%,
      color-mix(in oklab, var(--report-accent) 55%, #f3f1eb) 36%,
      var(--report-accent-2) 68%,
      var(--report-accent) 100%
    );
    background-size: 180% 100%;
    animation: hs-report-stripe 9s ease-in-out infinite alternate;
  }

  .hs-report-masthead::after {
    content: '';
    position: absolute;
    inset: 3px 0 auto;
    height: 100%;
    pointer-events: none;
    background-image: repeating-linear-gradient(
      -32deg,
      rgb(243 241 235 / 0.026) 0 1px,
      transparent 1px 18px
    );
    mask-image: linear-gradient(180deg, black 0%, transparent 70%);
    -webkit-mask-image: linear-gradient(180deg, black 0%, transparent 70%);
  }

  .hs-report-meta {
    position: relative;
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.3rem 1rem;
    padding: 0.55rem 0;
    border-top: 1px solid rgb(240 236 225 / 0.18);
    border-bottom: 1px solid rgb(240 236 225 / 0.18);
    color: #cfc9ba;
    font-family: var(--hs-font-mono);
    font-size: 0.6875rem;
    letter-spacing: 0.11em;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .hs-report-hero {
    position: relative;
    z-index: 1;
    display: grid;
    gap: 1.15rem;
    align-items: center;
  }

  .hs-report-crest {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 4.1rem;
    height: 4.1rem;
    padding: 0.45rem;
    border: 1px solid color-mix(in oklab, var(--report-accent) 55%, rgb(243 241 235 / 0.18));
    border-radius: 999px;
    background: radial-gradient(
      circle at 34% 28%,
      color-mix(in oklab, var(--report-accent) 38%, #2b323d) 0%,
      #151a22 64%,
      #0b0e13 100%
    );
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.18),
      0 16px 30px -18px rgb(0 0 0 / 0.95);
  }

  .hs-report-headline {
    margin: 0;
    color: #f7f4ec;
    font-family: var(--hs-font-display);
    font-size: clamp(2.05rem, 5vw, 3.6rem);
    font-weight: 800;
    line-height: 0.9;
    letter-spacing: 0.005em;
    text-transform: uppercase;
    text-wrap: balance;
    text-shadow: 0 2px 0 rgb(0 0 0 / 0.26);
  }

  .hs-report-evidence {
    margin: 0;
    color: #d4cec0;
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
    line-height: 1.55;
  }

  .hs-report-stamp {
    --report-stamp-rot: -1.5deg;
    position: relative;
    overflow: hidden;
    border-width: 2px;
    border-style: solid;
    border-radius: 0.32rem;
    padding: 0.85rem 1.25rem;
    transform: rotate(var(--report-stamp-rot));
    animation: hs-report-stamp-in 560ms cubic-bezier(0.34, 1.56, 0.64, 1) 140ms backwards;
    transition:
      transform var(--hs-dur-panel) var(--hs-ease-out),
      box-shadow var(--hs-dur-panel) ease;
  }

  .hs-report-stamp:hover {
    transform: rotate(0deg) translateY(-2px);
  }

  .hs-report-stamp[data-tone='gold'] {
    box-shadow:
      inset 0 1px 0 rgb(247 217 137 / 0.24),
      0 16px 32px -18px rgb(230 179 75 / 0.48);
  }

  .hs-report-stamp[data-tone='fired'] {
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.12);
  }

  .hs-report-stamp[data-tone='plain'] {
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.1);
  }

  .hs-report-stamp[data-tone='gold']::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(
      115deg,
      transparent 32%,
      rgb(255 255 255 / 0.26) 48%,
      transparent 62%
    );
    transform: translateX(-120%);
    animation: hs-report-stamp-sheen 1s ease-out 720ms both;
    pointer-events: none;
  }

  .hs-report-actions {
    position: relative;
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding-top: 0.95rem;
    border-top: 1px solid rgb(240 236 225 / 0.14);
  }

  .hs-report-receipts {
    display: grid;
    gap: 0;
    overflow: hidden;
    border: 1px solid rgb(240 236 225 / 0.16);
    border-radius: 0.45rem;
    background: #111318;
  }

  .hs-report-receipt {
    position: relative;
    animation: hs-report-rise 380ms var(--hs-ease-out) calc(120ms + var(--i, 0) * 70ms) backwards;
    transition: background-color var(--hs-dur-fast) ease;
  }

  .hs-report-receipt:hover {
    background: rgb(243 241 235 / 0.035);
  }

  :global(.hs-report-section) {
    animation: hs-report-rise 380ms var(--hs-ease-out) 80ms backwards;
  }

  .hs-report-section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem 0.9rem;
  }

  .hs-report-section-head::after {
    content: '';
    order: 2;
    flex: 1 1 4rem;
    height: 1px;
    min-width: 2rem;
    background: linear-gradient(90deg, var(--hs-line-strong), transparent);
  }

  .hs-report-section-head > span {
    order: 3;
  }

  .hs-report-badge {
    animation: hs-report-rise 320ms var(--hs-ease-out) calc(90ms + var(--i, 0) * 45ms) backwards;
    transition:
      border-color var(--hs-dur-fast) ease,
      background-color var(--hs-dur-fast) ease;
  }

  .hs-report-badge:hover {
    border-color: color-mix(in oklab, var(--hs-gold) 45%, var(--hs-line));
    background: color-mix(in oklab, var(--hs-gold) 8%, transparent);
  }

  :global(.hs-report-disclosure) {
    transition:
      border-color var(--hs-dur-fast) ease,
      background-color var(--hs-dur-fast) ease;
  }

  :global(.hs-report-disclosure:hover) {
    border-color: var(--hs-line-strong);
  }

  :global(.hs-report-archive) {
    animation: hs-report-rise 360ms var(--hs-ease-out) calc(60ms + var(--i, 0) * 55ms) backwards;
  }

  .hs-report-fmvp {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 7.5rem;
    align-items: end;
    gap: 0.75rem;
    min-height: 9.25rem;
    padding: 0.95rem 0.9rem 0.85rem 1.05rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--hs-gold) 58%, var(--hs-line));
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        64% 96% at 88% 82%,
        color-mix(in oklab, var(--aw-color, #e6b34b) 38%, transparent) 0%,
        transparent 72%
      ),
      radial-gradient(48% 90% at 10% 0%, rgb(230 179 75 / 0.14) 0%, transparent 65%),
      linear-gradient(130deg, #1b1812 0%, #101218 75%);
    box-shadow: inset 0 1px 0 rgb(247 217 137 / 0.16);
    animation: hs-report-rise 420ms var(--hs-ease-out) calc(120ms + var(--i, 0) * 80ms) backwards;
    transition:
      transform var(--hs-dur-base) var(--hs-ease-out),
      border-color var(--hs-dur-base) ease,
      box-shadow var(--hs-dur-base) ease;
  }

  .hs-report-fmvp:hover {
    transform: translateY(-2px);
    border-color: color-mix(in oklab, var(--hs-gold) 82%, var(--hs-line));
    box-shadow:
      inset 0 1px 0 rgb(247 217 137 / 0.2),
      0 18px 38px -24px rgb(0 0 0 / 0.9);
  }

  .hs-report-fmvp[data-user='true'] {
    box-shadow:
      inset 0 1px 0 rgb(247 217 137 / 0.2),
      0 0 0 1px color-mix(in oklab, var(--hs-rim) 52%, transparent);
  }

  .hs-report-fmvp-cutout {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    height: 8.2rem;
    margin-bottom: -0.85rem;
    mask-image: linear-gradient(to top, transparent 0%, #000 18%, #000 100%);
    -webkit-mask-image: linear-gradient(to top, transparent 0%, #000 18%, #000 100%);
    transition: transform var(--hs-dur-panel) var(--hs-ease-out);
  }

  .hs-report-fmvp:hover .hs-report-fmvp-cutout {
    transform: translateY(-3px) scale(1.03);
  }

  @keyframes hs-report-rise {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes hs-report-stripe {
    from {
      background-position: 0% 50%;
    }
    to {
      background-position: 100% 50%;
    }
  }

  @keyframes hs-report-stamp-in {
    from {
      opacity: 0;
      transform: rotate(-9deg) scale(1.35);
    }
    to {
      opacity: 1;
      transform: rotate(var(--report-stamp-rot)) scale(1);
    }
  }

  @keyframes hs-report-stamp-sheen {
    from {
      transform: translateX(-120%);
    }
    to {
      transform: translateX(120%);
    }
  }

  @media (min-width: 640px) {
    .hs-report-masthead {
      padding: 1.45rem 1.55rem 1.3rem;
    }

    .hs-report-meta {
      font-size: 0.72rem;
    }
  }

  @media (min-width: 860px) {
    .hs-report-hero {
      grid-template-columns: minmax(0, 1fr) auto;
    }

    .hs-report-receipts {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (max-width: 440px) {
    .hs-report-masthead {
      padding: 0.95rem 0.85rem 0.85rem;
    }

    .hs-report-meta {
      font-size: 0.6rem;
      letter-spacing: 0.08em;
    }

    .hs-report-crest {
      width: 3.3rem;
      height: 3.3rem;
      padding: 0.35rem;
    }

    .hs-report-fmvp {
      grid-template-columns: minmax(0, 1fr) 5.5rem;
      min-height: 8.4rem;
      padding: 0.85rem 0.7rem 0.75rem 0.85rem;
    }

    .hs-report-fmvp-cutout {
      height: 7rem;
      margin-bottom: -0.75rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-report-masthead,
    .hs-report-masthead::before,
    .hs-report-stamp,
    .hs-report-stamp[data-tone='gold']::after,
    .hs-report-receipt,
    :global(.hs-report-section),
    .hs-report-badge,
    :global(.hs-report-archive),
    .hs-report-fmvp {
      animation: none !important;
    }

    .hs-report-stamp,
    .hs-report-receipt,
    .hs-report-badge,
    :global(.hs-report-disclosure),
    .hs-report-fmvp,
    .hs-report-fmvp-cutout {
      transition: none !important;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-report-fmvp {
      gap: 0.915rem;
      padding: 1.159rem 1.098rem 1.037rem 1.281rem;
    }
  }
</style>
