<script lang="ts">
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import {
    ArrowLeft,
    Award,
    CheckCircle2,
    CircleSlash,
    History,
    RotateCcw,
    Sparkles,
    Trophy,
    XCircle,
  } from '@lucide/svelte';
  import BroadcastStatTile from '#lib/components/screens/BroadcastStatTile.svelte';
  import ChampionshipClothBanner from '#lib/components/screens/ChampionshipClothBanner.svelte';
  import ComparisonTable from '#lib/components/screens/ComparisonTable.svelte';
  import StoryMomentsList from '#lib/components/screens/StoryMomentsList.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import RewriteAwardsCeremony from './RewriteAwardsCeremony.svelte';
  import RewriteBracket from './RewriteBracket.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import {
    REWRITE_FIDELITY_COPY,
    playoffFinishLabel,
    rewriteFidelity,
    rewriteRealVsSim,
    rewriteStoryMoments,
    systemName,
    themeVars,
    userTeamOf,
  } from './rewrite-presentation.js';

  let {
    scenario,
    run,
    backLabel = 'Back to scenario shelf',
    onBack,
    onReplay = undefined,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
    backLabel?: string;
    onBack: () => void;
    onReplay?: () => void;
  } = $props();

  const team = $derived(userTeamOf(scenario));
  const fidelity = $derived(rewriteFidelity(run, scenario));
  const comparison = $derived(rewriteRealVsSim(run, scenario));
  const moments = $derived([...rewriteStoryMoments(run, scenario)].reverse());
  const gradeCopy = $derived(REWRITE_FIDELITY_COPY[fidelity.grade]);
  const stampState = $derived(
    fidelity.grade === 'rewrote'
      ? 'rewrote'
      : fidelity.grade === 'matched'
        ? 'matched'
        : 'fell-short',
  );
</script>

<div class="grid gap-4.5 text-[#f8f9fb]" style={themeVars(scenario)}>
  <header
    class="grid gap-5 rounded-[0.35rem] border border-[color-mix(in_oklab,var(--rw-accent)_32%,rgb(255_255_255/0.11))] bg-[radial-gradient(80%_120%_at_100%_0%,color-mix(in_oklab,var(--rw-accent)_20%,transparent)_0%,transparent_52%),linear-gradient(160deg,#191b23_0%,#111218_100%)] p-5 min-[900px]:grid-cols-[minmax(0,1.45fr)_minmax(16rem,0.75fr)] min-[900px]:items-center"
  >
    <div class="rw-report-hero-main">
      <p class="bcast-kicker">Rewrite season report · {scenario.seasonKey}</p>
      <div class="mt-2.5 flex flex-wrap items-center gap-3.5">
        <TeamLogo {team} seasonKey={scenario.seasonKey} size="hero" eager className="rw-logo" />
        <div class="min-w-0">
          <h1
            class="m-0 font-display text-[clamp(2rem,4.5vw,3.3rem)] leading-[0.92] font-extrabold tracking-[0.008em] uppercase"
          >
            {team.displayName}
          </h1>
          <p
            class="mt-1.5 mb-0 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[0.8rem] text-[#b2b8c4]"
          >
            {scenario.coachName} · {systemName(run.coaching.systemId)}
            {#if run.coaching.systemId !== scenario.nativeSystem}
              <Badge
                class="rounded-full border-[color-mix(in_oklab,var(--rw-accent)_60%,rgb(255_255_255/0.15))] bg-[color-mix(in_oklab,var(--rw-accent)_24%,#1d1f28)] text-[0.6875rem] text-white"
              >
                non-native system
              </Badge>
            {/if}
          </p>
        </div>
      </div>
      <p class="mt-3 mb-0 max-w-168 text-[0.84rem] leading-[1.55] text-[#c4c9d4]">
        {fidelity.explanation}
      </p>
    </div>
    <div class="grid gap-3">
      <div
        class="group grid -rotate-[1.2deg] gap-0.5 rounded-[0.2rem] border-2 border-white/25 bg-[rgb(10_11_15/0.65)] px-3.5 py-3 data-[grade=fell-short]:border-[#596877] data-[grade=matched]:border-[#f5b82e] data-[grade=rewrote]:border-[#d4f536] data-[grade=rewrote]:shadow-[0_0_0_3px_#16171d,0_0_0_4px_#d4f536]"
        data-grade={fidelity.grade}
      >
        <span
          class="font-mono text-[0.6875rem] font-bold tracking-[0.1em] text-[#959ca9] uppercase"
        >
          Fidelity grade
        </span>
        <strong
          class="font-display text-[clamp(1.65rem,3vw,2.15rem)] leading-[0.98] font-extrabold tracking-[0.015em] text-[#f8f9fb] uppercase group-data-[grade=matched]:text-[#fde047]"
        >
          {gradeCopy.label}
        </strong>
        <span class="text-[0.73rem] leading-[1.4] text-[#9ca3b0]">{gradeCopy.blurb}</span>
      </div>
      <div class="flex flex-wrap gap-1.5">
        <Button tone="secondary" onclick={onBack}>
          <ArrowLeft size={15} aria-hidden="true" />
          {backLabel}
        </Button>
        {#if onReplay}
          <Button tone="primary" onclick={onReplay}>
            <RotateCcw size={15} aria-hidden="true" /> Replay scenario
          </Button>
        {/if}
      </div>
    </div>
  </header>

  <section class="min-w-0" aria-label="Championship banner">
    <ChampionshipClothBanner
      raised={fidelity.banner}
      year={scenario.seasonKey}
      teamName={team.displayName}
      recordLine={`${fidelity.wins}–${fidelity.losses} · ${fidelity.playoffWins}–${fidelity.playoffLosses} playoffs`}
      emptyTitle="No banner raised this season"
      emptyCopy={scenario.realChampion
        ? `The real ${scenario.seasonKey} ${team.displayName} raised the banner. This run finished ${playoffFinishLabel(fidelity.playoffFinish).toLowerCase()} at ${fidelity.wins}–${fidelity.losses}.`
        : `The real ${scenario.seasonKey} ${team.displayName} did not win the title. ${fidelity.directiveMet ? 'The directive was met.' : 'The directive remains open.'} Replay the scenario to chase a different ending.`}
    >
      {#snippet logo()}
        <TeamLogo {team} seasonKey={scenario.seasonKey} size="lg" eager className="rw-logo" />
      {/snippet}
      {#snippet note()}
        {#if fidelity.banner && fidelity.revisionist}
          <div
            class="flex flex-[1_1_16rem] items-start gap-2 rounded-[0.2rem] border border-[rgb(245_184_46/0.4)] bg-[rgb(245_184_46/0.08)] px-3.5 py-3 text-[#fde047] [&>svg]:mt-0.5 [&>svg]:flex-none"
          >
            <Sparkles size={18} aria-hidden="true" />
            <div>
              <p
                class="m-0 font-display text-[1.15rem] leading-none font-extrabold tracking-[0.025em] uppercase"
              >
                Revisionist championship
              </p>
              <p class="mt-1 mb-0 text-[0.76rem] leading-[1.5] text-[#d5c7ad]">
                Won it running {systemName(run.coaching.systemId)} instead of {scenario.coachName}'s
                native {systemName(scenario.nativeSystem)}. A different system, a different ending.
              </p>
            </div>
          </div>
        {/if}
      {/snippet}
      {#snippet emptyIcon()}
        <CircleSlash size={20} aria-hidden="true" />
      {/snippet}
    </ChampionshipClothBanner>
  </section>

  <section class="grid grid-cols-2 gap-2.5 min-[900px]:grid-cols-4" aria-label="Season outcome">
    <BroadcastStatTile label="Your record" value={`${fidelity.wins}–${fidelity.losses}`}>
      {#snippet note()}
        Real: <b class="bcast-real">{fidelity.realWins}–{fidelity.realLosses}</b>
      {/snippet}
    </BroadcastStatTile>
    <BroadcastStatTile label="Playoff finish" value={playoffFinishLabel(fidelity.playoffFinish)}>
      {#snippet note()}
        <span class="bcast-sim">{fidelity.playoffWins}–{fidelity.playoffLosses}</span>
        · Real: <b class="bcast-real">{playoffFinishLabel(scenario.realPlayoffFinish)}</b>
      {/snippet}
    </BroadcastStatTile>
    <BroadcastStatTile label="Directive" valueTone={fidelity.directiveMet ? 'met' : 'open'}>
      {#if fidelity.directiveMet}
        <CheckCircle2 size={20} aria-hidden="true" /> Met
      {:else}
        <XCircle size={20} aria-hidden="true" /> Open
      {/if}
      {#snippet note()}
        {scenario.directiveTitle}
      {/snippet}
    </BroadcastStatTile>
    <BroadcastStatTile label="Scenario stamp">
      <span
        class="inline-flex min-h-7.5 items-center justify-center justify-self-start -rotate-[1.5deg] rounded-[0.28rem] border-2 border-[#596877] px-2 py-1 font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[#a9b4bf] uppercase data-[stamp=matched]:border-[#f8f9fb] data-[stamp=matched]:bg-[rgb(212_245_54/0.1)] data-[stamp=matched]:text-[#f8f9fb] data-[stamp=rewrote]:border-[#f8f9fb] data-[stamp=rewrote]:bg-[rgb(212_245_54/0.1)] data-[stamp=rewrote]:text-[#f8f9fb] data-[stamp=rewrote]:shadow-[0_0_0_2px_#16171d,0_0_0_3px_#f8f9fb]"
        data-stamp={stampState}
      >
        {fidelity.stamp === 'rewrote'
          ? 'Rewrote history'
          : fidelity.stamp === 'matched'
            ? 'Matched history'
            : 'No stamp'}
      </span>
      {#snippet note()}
        {#if fidelity.revisionist}
          <b class="bcast-revisionist">Revisionist badge earned</b>
        {:else if fidelity.stamp === null}
          Fell short. Replay to stamp the card
        {:else}
          Saved to the scenario shelf
        {/if}
      {/snippet}
    </BroadcastStatTile>
  </section>

  <Panel as="section" padding="md" aria-labelledby="rw-comparison-title">
    <div class="bcast-panel-head">
      <div>
        <p class="bcast-kicker">Real vs Sim</p>
        <h2 id="rw-comparison-title" class="bcast-panel-title">
          What happened vs what you made happen
        </h2>
      </div>
      <div
        class="flex flex-wrap gap-x-3.5 gap-y-1.5 font-mono text-[0.6875rem] font-bold tracking-[0.06em] uppercase [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1.5 [&_i]:h-[0.18rem] [&_i]:w-4 [&_i]:rounded-full [&_i]:bg-current"
      >
        <span class="text-[#f5b82e]"><i></i>Real history</span>
        <span class="text-[#f8f9fb]"><i></i>Your simulation</span>
      </div>
    </div>
    <p class="mt-0 mb-3 text-[0.78rem] leading-[1.5] text-[#959ca9]">
      Gold is what actually happened in {scenario.seasonKey}. White is your simulated season. Rows
      that differ are marked.
    </p>
    <div class="bcast-comparison-wrap">
      <ComparisonTable
        leftLabel={`Real ${scenario.seasonKey}`}
        rightLabel="Your season"
        rows={comparison.rows.map((row) => ({
          label: row.label,
          left: row.real,
          right: row.sim,
          note: row.highlight ? 'diff' : null,
        }))}
      />
    </div>
    <div class="mt-3 grid gap-2">
      <p
        class="m-0 flex items-start gap-2 text-[0.78rem] leading-[1.5] text-[#b2b8c4] [&>svg]:mt-0.5 [&>svg]:flex-none [&>svg]:text-[#f5b82e] [&_strong]:text-[#f8f9fb]"
      >
        <Award size={15} aria-hidden="true" />
        <span><strong>{gradeCopy.label}:</strong> {fidelity.explanation}</span>
      </p>
      {#if fidelity.dominantPostseason}
        <p
          class="m-0 flex items-start gap-2 text-[0.78rem] leading-[1.5] text-[#b2b8c4] [&>svg]:mt-0.5 [&>svg]:flex-none [&>svg]:text-[#f5b82e] [&_strong]:text-[#f8f9fb]"
          data-postseason="true"
        >
          <Trophy size={15} aria-hidden="true" />
          <span>
            Dominant postseason: {fidelity.playoffWins} playoff wins and a {fidelity.playoffPointDifferential >
            0
              ? '+'
              : ''}{fidelity.playoffPointDifferential} point differential.
          </span>
        </p>
      {/if}
    </div>
  </Panel>

  <Panel as="section" padding="md" aria-label="Awards ceremony">
    <RewriteAwardsCeremony {scenario} {run} />
  </Panel>

  <div
    class="grid gap-4 min-[1100px]:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] min-[1100px]:items-start"
  >
    <Panel as="section" padding="md" aria-labelledby="rw-report-bracket-title">
      <div class="bcast-panel-head">
        <div>
          <p class="bcast-kicker">Postseason</p>
          <h2 id="rw-report-bracket-title" class="bcast-panel-title">The bracket</h2>
        </div>
        <span
          class="grid h-8 w-8 flex-none place-items-center rounded-[0.18rem] border border-white/15 bg-[#111218] text-[#9ca3b0]"
          aria-hidden="true"
        >
          <Trophy size={16} />
        </span>
      </div>
      {#if run.playoffs.series.length === 0}
        <p class="bcast-empty">The playoffs were not reached in this season.</p>
      {:else}
        <RewriteBracket
          {scenario}
          series={run.playoffs.series}
          championTeamId={run.playoffs.championTeamId}
        />
      {/if}
    </Panel>

    <Panel as="section" padding="md" aria-labelledby="rw-report-story-title">
      <div class="bcast-panel-head">
        <div>
          <p class="bcast-kicker">Season story</p>
          <h2 id="rw-report-story-title" class="bcast-panel-title">Moments that made it</h2>
        </div>
        <span
          class="grid h-8 w-8 flex-none place-items-center rounded-[0.18rem] border border-white/15 bg-[#111218] text-[#9ca3b0]"
          aria-hidden="true"
        >
          <History size={16} />
        </span>
      </div>
      <StoryMomentsList
        moments={moments.slice(0, 8).map((moment) => ({
          when: moment.gameLabel,
          title: moment.title,
          detail: moment.detail,
        }))}
      />
    </Panel>
  </div>

  <footer class="flex flex-wrap justify-between gap-2 pt-1.5">
    <Button tone="secondary" onclick={onBack}>
      <ArrowLeft size={15} aria-hidden="true" />
      {backLabel}
    </Button>
    {#if onReplay}
      <Button tone="primary" onclick={onReplay}>
        <RotateCcw size={15} aria-hidden="true" /> Replay {team.displayName}
        {scenario.seasonKey}
      </Button>
    {/if}
  </footer>
</div>
