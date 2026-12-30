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
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    capTierLabel,
    formatMoneyForScenario,
    isGoldGrade,
    playoffFinishLabel,
    scenarioMetaOf,
    seatStatusLabel,
    seatStatusTone,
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
  const badges = $derived(
    run.header.stretchBadges.length > 0
      ? run.header.stretchBadges
      : run.header.stretchBadge !== null
        ? [run.header.stretchBadge]
        : [],
  );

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

<div class="hs-grid-safe grid min-w-0 gap-5">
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

  <header class="rounded-[0.45rem] border border-[rgb(240_236_225/0.22)] bg-[#14151a] p-5 sm:p-6">
    <div
      class="flex flex-wrap items-center justify-between gap-2 border-y border-[rgb(240_236_225/0.2)] py-2 font-mono text-[0.6875rem] tracking-[0.12em] text-[#cfc9ba] uppercase"
    >
      <span>The Hoop Rush Chronicle · Final Edition</span>
      <span>
        {run.header.startedSeasonYear}–{frozen?.seasonYear ?? run.seasonYear}
        · {run.frozenOutcome ? 'Frozen grade' : 'Live edition'}
      </span>
    </div>

    <div
      class="mt-5 grid gap-5 min-[860px]:grid-cols-[minmax(0,1fr)_auto] min-[860px]:items-center"
    >
      <div class="grid gap-3">
        <div class="flex flex-wrap items-center gap-3.5">
          <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="lg" eager />
          <div class="min-w-0">
            <p class="hs-kicker text-[#cfc9ba]">
              {isFired
                ? 'Ownership decision · Relieved of duties'
                : `${team.displayName} · Window closed`}
            </p>
            <h1
              class="m-0 font-display text-[clamp(2rem,5vw,3.5rem)] leading-[0.92] font-extrabold text-[#f5f2ea] uppercase"
            >
              {report?.headline ?? (isFired ? `Fired by ${meta.shortName}` : 'Final Edition')}
            </h1>
          </div>
        </div>
        <p class="m-0 max-w-168 text-sm leading-relaxed text-[#d6d1c6]">
          {report?.summary ?? 'Review your four-year window below.'}
        </p>
        {#if report?.mandateEvidence}
          <p class="m-0 font-mono text-xs text-[#cfc9ba]">{report.mandateEvidence}</p>
        {/if}
        {#if report?.gradeNote}
          <p class="m-0 text-xs text-[var(--hs-muted)]">{report.gradeNote}</p>
        {/if}
      </div>

      {#if grade !== null}
        <div
          class={[
            'grid min-w-36 justify-items-center gap-0.5 -rotate-[1.5deg] rounded-[0.3rem] border-2 px-5 py-3.5 text-center',
            isFired
              ? 'border-[var(--hs-bad)] bg-[rgb(239_68_68/0.12)] text-[#fca5a5]'
              : goldStamp
                ? 'hs-gold-seal border-[var(--hs-gold)]'
                : 'border-[rgb(240_236_225/0.35)] bg-[rgb(255_255_255/0.05)] text-[#f5f2ea]',
          ]}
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

    <div
      class="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[rgb(240_236_225/0.14)] pt-4"
    >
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
    <section
      class="grid gap-0 overflow-hidden rounded-[0.45rem] border border-[rgb(240_236_225/0.16)] bg-[#111318] md:grid-cols-3"
      aria-label="Front-page receipts"
    >
      {#each report.receipts as receipt, index (receipt.id)}
        <article
          class={[
            'grid gap-1.5 p-4',
            index > 0 ? 'border-t border-[var(--hs-line)] md:border-t-0 md:border-l' : '',
          ]}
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

  {#if badges.length > 0}
    <section class="grid gap-2" aria-label="Earned badges">
      <p class="hs-kicker">Earned honors</p>
      <div class="flex flex-wrap gap-2">
        {#each badges as badge (`${badge.id}-${badge.earnedSeasonKey}`)}
          <div
            class="inline-flex items-center gap-2 rounded-[0.3rem] border border-[var(--hs-line)] bg-[rgb(255_255_255/0.05)] px-3 py-2"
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
    <Panel as="section" padding="md" class="hs-glass grid gap-3">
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
    <Disclosure summary="Score breakdown" meta={`${report.score.toFixed(1)} total points`}>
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

  <section class="grid gap-2.5" aria-label="Season by season archive">
    <p class="hs-kicker">Season ledger</p>
    <div class="grid gap-2.5">
      {#each run.history as archive (archive.seasonKey)}
        <Disclosure
          summary={`${archive.seasonKey} · ${archive.userRegularWins}–${archive.userRegularLosses} · ${playoffFinishLabel(archive.userPlayoffFinish)}`}
          meta={archive.championTeamName ? `Champion: ${archive.championTeamName}` : 'No champion'}
        >
          <div class="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {#each archive.awards as award, idx (award.awardId)}
              <AwardCard
                title={award.title}
                subtitle={award.teamName}
                sealLabel={archive.seasonKey}
                decided={true}
                userHighlight={award.teamId === run.userTeamId}
                animated={false}
                index={idx}
              >
                <p class="mt-2 mb-0 font-display text-lg font-extrabold uppercase">
                  {award.displayName ?? '—'}
                </p>
                <p class="m-0 font-mono text-[0.6875rem] text-[var(--hs-muted)]">
                  {award.statLine}
                </p>
              </AwardCard>
            {/each}
          </div>
        </Disclosure>
      {/each}
    </div>
  </section>

  {#if run.gmLedger.length > 0}
    <Disclosure summary="Permanent GM ledger" meta={`${run.gmLedger.length} moves`}>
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
