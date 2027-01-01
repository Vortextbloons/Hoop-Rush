<script lang="ts">
  import type { RebuildRushScenarioId } from '@hoop-rush/data-contracts';
  import type { HotSeatScenarioRecord, UniverseSaveSummary } from '@hoop-rush/application/franchise-universe';
  import { ArrowRight, CheckCircle2, Clock3, Lock, RotateCcw, Star, Target, Trophy, Users } from '@lucide/svelte';
  import ScenarioShelf from '#lib/components/screens/ScenarioShelf.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import {
    REBUILD_RUSH_UI_LIST,
    collectionProgressFor,
    earnedStarsFor,
    rebuildRushPersonalRecordFor,
    savedRunForScenario,
    slotStatusLabel,
  } from './rebuild-rush-presentation.js';
  import RebuildRushStars from './RebuildRushStars.svelte';

  let {
    selectedId,
    records,
    slots,
    busy,
    onSelect,
    onStart,
    onResume,
  }: {
    selectedId: RebuildRushScenarioId;
    records: readonly HotSeatScenarioRecord[];
    slots: readonly UniverseSaveSummary[];
    busy: boolean;
    onSelect: (scenarioId: RebuildRushScenarioId) => void;
    onStart: (scenarioId: RebuildRushScenarioId) => void;
    onResume: (slot: UniverseSaveSummary) => void;
  } = $props();

  const scenario = $derived(REBUILD_RUSH_UI_LIST.find((item) => item.id === selectedId) ?? REBUILD_RUSH_UI_LIST[0]!);
  const collection = $derived(collectionProgressFor(records));
  const personal = $derived(rebuildRushPersonalRecordFor(records, scenario.id));
  const stars = $derived(earnedStarsFor(personal, scenario.id));
  const savedSlot = $derived(savedRunForScenario(slots, scenario.id));
  const savedStatus = $derived(slotStatusLabel(savedSlot));
  const themeStyle = $derived(
    `--rr-primary:${scenario.definition.theme.primary};--rr-secondary:${scenario.definition.theme.secondary};--rr-accent:${scenario.definition.theme.accent};--scenario-accent:${scenario.definition.theme.primary};--scenario-accent-2:${scenario.definition.theme.secondary};`,
  );
</script>

<div class="rr-entry hs-grid-safe grid min-w-0 gap-5 sm:gap-6" style={themeStyle}>
  <header class="rr-head flex flex-wrap items-end justify-between gap-4">
    <div class="grid gap-1.5">
      <div class="flex flex-wrap items-center gap-2.5">
        <p class="hs-label m-0 text-[var(--hs-rim-text)]">Franchise Universe · Rebuild Rush</p>
        <Badge tone="accent">Open-ended challenges</Badge>
      </div>
      <h1 class="rr-title m-0 text-[var(--hs-ink)] font-display font-extrabold uppercase">Rebuild Rush</h1>
      <p class="m-0 max-w-[62ch] hs-type-body text-[var(--hs-muted)]">
        Bad teams. Worse decisions. Your problem now. Take over a handcrafted franchise disaster and rebuild it on your own clock — no
        deadline, no owner patience meter, just the result you earn.
      </p>
    </div>
    <StatGrid class="rr-collection" columns={3} mobile={3} gap="sm">
      <StatTile label="Challenges cleared" value={`${collection.completed} / ${collection.totalScenarios}`} surface="tile" size="sm" />
      <StatTile label="Stars collected" value={`${collection.stars} / ${collection.totalStars}`} surface="tile" size="sm" />
      <StatTile label="Best grade" value={collection.bestGrade ?? '—'} surface="tile" size="sm" />
    </StatGrid>
  </header>

  <ScenarioShelf
    items={REBUILD_RUSH_UI_LIST}
    selectedId={scenario.id}
    getId={(item) => item.id}
    onSelect={(id) => onSelect(id as RebuildRushScenarioId)}
    class="rr-shelf"
    featuredStyle={themeStyle}
    featuredLabel={`Featured Rebuild Rush challenge: ${scenario.definition.title}`}
    featuredGhost={String(scenario.definition.season.seasonYear)}
    stripTitle="Choose your disaster"
    stripHint="Use arrow keys or select a challenge"
    stripLabel="Rebuild Rush scenarios"
    headingId="rr-scenario-strip-heading"
    itemStyle={(item) => `--scenario-accent:${item.definition.theme.primary};--scenario-accent-2:${item.definition.theme.secondary};`}
  >
    {#snippet featured(item)}
      <div
        class="rr-hero-grid relative z-[1] grid gap-7 p-[clamp(1.1rem,3vw,2.4rem)] min-[920px]:grid-cols-[minmax(0,1.25fr)_minmax(18rem,0.9fr)] min-[920px]:items-center"
      >
        <div class="grid min-w-0 content-center gap-4">
          <div class="flex flex-wrap items-center gap-2">
            <span
              class="rr-difficulty-stars inline-flex items-center gap-0.5"
              role="img"
              aria-label={`Difficulty ${String(item.difficultyStars)} out of 5 stars`}
            >
              {#each Array.from({ length: 5 }, (_, index) => index < item.difficultyStars) as lit, index (index)}
                <Star size={14} class={lit ? 'rr-difficulty-star-lit' : 'rr-difficulty-star-dim'} aria-hidden="true" />
              {/each}
            </span>
            {#if item.lengthLabel !== null}
              <Badge tone="accent">{item.lengthLabel}</Badge>
            {/if}
            {#if item.categoryLabel !== null}
              <Badge tone="neutral">{item.categoryLabel}</Badge>
            {/if}
            <Badge tone={item.difficultyTone}>{item.targetLabel}</Badge>
            <span class="rr-hero-kicker">{item.definition.season.seasonKey} · {item.definition.team.teamName}</span>
          </div>
          <div class="grid gap-1">
            <p class="rr-tagline m-0">{item.definition.tagline}</p>
            <h2 class="m-0 font-display text-[clamp(2rem,4vw,3.1rem)] leading-[0.88] font-extrabold text-white uppercase">
              {item.definition.title}
            </h2>
          </div>
          <p class="m-0 max-w-[58ch] hs-type-body leading-relaxed text-[var(--hs-ink)]/85">{item.definition.premise}</p>

          <dl class="rr-facts">
            <div>
              <dt><Clock3 size={13} aria-hidden="true" /> Target</dt>
              <dd>{item.targetLabel}</dd>
            </div>
            <div>
              <dt><Trophy size={13} aria-hidden="true" /> Elite pace</dt>
              <dd>{item.eliteLabel}</dd>
            </div>
            <div>
              <dt><Target size={13} aria-hidden="true" /> Primary goal</dt>
              <dd>{item.primaryObjective.label}</dd>
            </div>
            <div>
              <dt><Users size={13} aria-hidden="true" /> Start</dt>
              <dd>{item.rosterCount} players · {item.startingFirstRoundPicksNote}</dd>
            </div>
          </dl>

          <div class="flex flex-wrap items-center gap-2.5 pt-1">
            {#if savedSlot !== null}
              <Button tone="primary" loading={busy} onclick={() => onResume(savedSlot)}>
                {savedStatus ?? 'Resume run'}
                <ArrowRight size={16} aria-hidden="true" />
              </Button>
              <Button tone="secondary" disabled={busy} onclick={() => onStart(item.id)}>
                <RotateCcw size={15} aria-hidden="true" /> New attempt
              </Button>
            {:else}
              <Button tone="primary" loading={busy} onclick={() => onStart(item.id)}>
                Start challenge
                <ArrowRight size={16} aria-hidden="true" />
              </Button>
            {/if}
            {#if item.id === scenario.id && savedSlot !== null}
              <span class="rr-muted-note">Saves live locally and resume where you left off.</span>
            {/if}
          </div>
        </div>

        <div class="rr-hero-art relative flex min-h-[17rem] flex-col items-center justify-end gap-3">
          <div class="rr-hero-logo absolute top-0 right-0 z-[3]">
            <TeamLogo
              team={{
                teamId: item.definition.team.teamId,
                abbreviation: item.definition.team.abbreviation,
                colors: { primary: item.definition.theme.primary, secondary: item.definition.theme.secondary },
              }}
              seasonKey={item.definition.season.seasonKey}
              size="lg"
              eager
            />
          </div>
          <div class="rr-hero-portrait relative z-[1] flex h-64 w-64 items-end justify-center sm:h-72 sm:w-72">
            <PlayerPortrait
              playerId={item.hero.portraitPlayerId}
              displayName={item.hero.displayName}
              appearance={item.hero.appearance}
              seasonKey={item.hero.portraitSeasonKey}
              franchiseId={item.hero.portraitFranchiseId}
              variant="cutout"
              frame="hero"
              eager
            />
          </div>
          <div class="rr-hero-card relative z-[2] flex w-full max-w-[23rem] items-center justify-between gap-3 px-3.5 py-2.5">
            <div class="flex shrink-0 items-center -space-x-2" aria-hidden="true">
              {#each item.featuredPlayers.slice(0, 4) as player (player.id)}
                <span class="h-9 w-9 overflow-hidden rounded-full border-2 border-[#0e1118] bg-[var(--hs-surface-2)]">
                  <PlayerPortrait
                    playerId={player.portraitPlayerId}
                    displayName={player.displayName}
                    appearance={player.appearance}
                    seasonKey={player.portraitSeasonKey}
                    franchiseId={player.portraitFranchiseId}
                    variant="circle"
                    eager
                  />
                </span>
              {/each}
            </div>
            <div class="min-w-0 text-right">
              <strong class="block truncate font-display hs-type-subhead leading-none font-extrabold text-[var(--hs-ink)] uppercase">
                {item.hero.displayName}
              </strong>
              <span class="mt-0.5 block truncate hs-type-label font-medium text-[var(--rr-accent)]">
                {item.hero.overallLabel} · {item.hero.position}
              </span>
            </div>
          </div>
        </div>
      </div>
    {/snippet}

    {#snippet card(item)}
      {@const itemPersonal = rebuildRushPersonalRecordFor(records, item.id)}
      {@const itemStars = earnedStarsFor(itemPersonal, item.id)}
      {@const itemSlot = savedRunForScenario(slots, item.id)}
      <div class="rr-card-art relative flex h-28 items-end justify-between overflow-hidden px-3 pt-2.5">
        <div class="flex flex-col justify-between self-stretch py-1">
          <span class="rr-logo-plate">
            <TeamLogo
              team={{
                teamId: item.definition.team.teamId,
                abbreviation: item.definition.team.abbreviation,
                colors: { primary: item.definition.theme.primary, secondary: item.definition.theme.secondary },
              }}
              seasonKey={item.definition.season.seasonKey}
              size="sm"
              eager
            />
          </span>
          {#if itemPersonal?.bestResult}
            <Badge class={itemPersonal.bestResult.grade.startsWith('S') ? 'hs-gold-seal' : undefined} tone="neutral">
              {itemPersonal.bestResult.grade}
            </Badge>
          {/if}
        </div>
        <div class="-mr-2 flex h-28 w-32 items-end justify-end" aria-hidden="true">
          <PlayerPortrait
            playerId={item.hero.portraitPlayerId}
            displayName={item.hero.displayName}
            appearance={item.hero.appearance}
            seasonKey={item.hero.portraitSeasonKey}
            franchiseId={item.hero.portraitFranchiseId}
            variant="cutout"
            frame="thumb"
            eager
          />
        </div>
      </div>
      <div class="rr-card-body grid gap-1 px-3 py-2.5">
        <div class="flex items-center justify-between gap-2">
          <span class="hs-mono-num hs-type-label font-medium text-[var(--hs-muted)]"
            >{item.definition.team.abbreviation} · {item.definition.season.seasonKey}</span
          >
          <span class="hs-type-label font-semibold text-[var(--hs-dim)]">{item.targetLabel}</span>
        </div>
        <strong class="truncate font-display hs-type-heading leading-none font-extrabold text-[var(--hs-ink)] uppercase">
          {item.definition.title}
        </strong>
        <span class="truncate hs-type-ui text-[var(--hs-muted)]">{item.primaryObjective.label}</span>
        <div class="flex items-center justify-between gap-2 pt-0.5">
          <RebuildRushStars earned={itemStars} total={item.bonuses.length} size={12} />
          {#if itemSlot !== null}
            <span class="rr-save-chip"
              >{itemSlot.status === 'completed' ? 'Complete' : itemSlot.status === 'continued' ? 'Continued' : 'In progress'}</span
            >
          {:else if itemPersonal !== null}
            <span class="hs-type-label text-[var(--hs-dim)]">{itemPersonal.attempts} attempt{itemPersonal.attempts === 1 ? '' : 's'}</span>
          {/if}
        </div>
      </div>
    {/snippet}

    <section class="rr-briefing grid gap-4" aria-label={`${scenario.definition.title} briefing`}>
      <div class="rr-briefing-head">
        <div>
          <p class="hs-label m-0 text-[var(--hs-rim-text)]">Challenge briefing</p>
          <h2 class="m-0 font-display text-2xl font-extrabold text-[var(--hs-ink)] uppercase">{scenario.definition.title}</h2>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="rr-difficulty-stars inline-flex items-center gap-0.5"
            role="img"
            aria-label={`Difficulty ${String(scenario.difficultyStars)} out of 5 stars`}
          >
            {#each Array.from({ length: 5 }, (_, index) => index < scenario.difficultyStars) as lit, index (index)}
              <Star size={14} class={lit ? 'rr-difficulty-star-lit' : 'rr-difficulty-star-dim'} aria-hidden="true" />
            {/each}
          </span>
          {#if scenario.lengthLabel !== null}
            <Badge tone="accent">{scenario.lengthLabel} · {scenario.targetLabel}</Badge>
          {:else}
            <Badge tone={scenario.difficultyTone}>{scenario.expectedLabel} expected</Badge>
          {/if}
          <span class="hs-type-label text-[var(--hs-muted)]">{scenario.eliteLabel} elite</span>
        </div>
      </div>

      <div class="rr-briefing-grid">
        <article class="rr-panel grid gap-2">
          <h3 class="rr-panel-title"><Users size={14} aria-hidden="true" /> Starting situation</h3>
          <ul class="m-0 grid list-none gap-1.5 p-0 hs-type-ui text-[var(--hs-muted)]">
            {#each scenario.startingSituation as line (line)}
              <li class="flex items-start gap-2">
                <CheckCircle2 size={14} class="mt-0.5 shrink-0 text-[var(--hs-good)]" aria-hidden="true" />
                <span>{line}</span>
              </li>
            {/each}
          </ul>
          <StatGrid class="rr-mini-stats" columns={3} mobile={3} gap="sm">
            <StatTile label="Roster" value={`${scenario.rosterCount} players`} size="sm" variant="compact" />
            <StatTile label="Payroll" value={`$${(scenario.startingPayrollDollars / 1_000_000).toFixed(1)}M`} size="sm" variant="compact" />
            <StatTile label="Draft assets" value={scenario.startingFirstRoundPicksNote} size="sm" variant="compact" />
          </StatGrid>
        </article>

        <article class="rr-panel grid gap-2">
          <h3 class="rr-panel-title"><Target size={14} aria-hidden="true" /> Mandatory objectives</h3>
          <ul class="m-0 grid list-none gap-2 p-0">
            {#each scenario.objectives as objective (objective.id)}
              <li class="rr-objective">
                <span class="rr-objective-dot" aria-hidden="true"></span>
                <div class="min-w-0">
                  <strong>{objective.label}</strong>
                  <span>{objective.description}</span>
                </div>
              </li>
            {/each}
          </ul>
          <div class="rr-bonus-list">
            <p class="hs-label m-0">Optional bonuses · {scenario.bonusPointsTotal} pts available</p>
            {#each scenario.bonuses as bonus (bonus.id)}
              <div class="rr-bonus-row">
                <Star size={13} aria-hidden="true" />
                <div class="min-w-0">
                  <strong>{bonus.label} <span class="rr-bonus-points">+{bonus.points} pts</span></strong>
                  <span>{bonus.description}</span>
                </div>
              </div>
            {/each}
          </div>
        </article>

        <article class="rr-panel grid gap-2">
          <h3 class="rr-panel-title"><Lock size={14} aria-hidden="true" /> House rules</h3>
          {#if scenario.houseRules.length === 0}
            <p class="m-0 hs-type-label text-[var(--hs-muted)]">No extra roster restrictions. Standard league rules apply.</p>
          {:else}
            <ul class="m-0 grid list-none gap-2 p-0">
              {#each scenario.houseRules as rule (rule.id)}
                <li class="rr-objective">
                  <span class="rr-objective-dot" aria-hidden="true"></span>
                  <div class="min-w-0">
                    <strong>{rule.label}</strong>
                    {#if rule.description !== ''}<span>{rule.description}</span>{/if}
                  </div>
                </li>
              {/each}
            </ul>
          {/if}
        </article>

        <article class="rr-panel grid gap-2">
          <h3 class="rr-panel-title"><Lock size={14} aria-hidden="true" /> Locked gameplay modifiers</h3>
          <p class="m-0 hs-type-label text-[var(--hs-muted)]">
            This challenge owns its league rules. Sliders are visible but locked before and during the run.
          </p>
          <StatGrid class="rr-modifier-grid" columns={2} mobile={2} gap="sm">
            {#each scenario.lockedModifiers as modifier (modifier.key)}
              <StatTile label={modifier.label} value={modifier.value} size="sm" variant="compact" />
            {/each}
          </StatGrid>
        </article>

        <article class="rr-panel grid gap-2">
          <h3 class="rr-panel-title"><Trophy size={14} aria-hidden="true" /> Scoring out of 100</h3>
          <div class="grid gap-2">
            {#each scenario.gradingCategories as category (category.id)}
              <div class="rr-scoring-row">
                <div class="flex items-baseline justify-between gap-2">
                  <strong>{category.label}</strong>
                  <span class="hs-mono-num font-bold text-[var(--rr-accent)]">{category.maxPoints} pts</span>
                </div>
                <p class="m-0 hs-type-label text-[var(--hs-muted)]">{category.description}</p>
              </div>
            {/each}
          </div>
          <p class="m-0 hs-type-label text-[var(--hs-muted)]">
            Grades: S+ 97–100 (Basketball Genius) · S 90–96 · A 80–89 · B 70–79 · C 60–69 · D 50–59 · F below 50. Completion always counts.
          </p>
        </article>
      </div>

      <div class="rr-roster-strip">
        <div class="rr-briefing-head">
          <div>
            <p class="hs-label m-0 text-[var(--hs-rim-text)]">Featured cast</p>
            <h3 class="m-0 font-display text-xl font-extrabold text-[var(--hs-ink)] uppercase">Meet the roster</h3>
          </div>
          <span class="hs-type-label text-[var(--hs-muted)]">
            {scenario.featuredPlayers.some((player) => player.isSource)
              ? 'Imported legends, current players and handcrafted prospects'
              : 'Handcrafted fictional players'}
          </span>
        </div>
        <div class="rr-player-grid">
          {#each scenario.featuredPlayers as player (player.id)}
            <article class="rr-player-card">
              <div class="rr-player-face">
                <PlayerPortrait
                  playerId={player.portraitPlayerId}
                  displayName={player.displayName}
                  appearance={player.appearance}
                  seasonKey={player.portraitSeasonKey}
                  franchiseId={player.portraitFranchiseId}
                  variant="circle"
                  eager
                />
              </div>
              <div class="min-w-0">
                <div class="flex items-baseline justify-between gap-2">
                  <strong class="truncate font-display text-base leading-none font-extrabold uppercase">{player.displayName}</strong>
                  <span class="hs-mono-num shrink-0 hs-type-label font-bold text-[var(--rr-accent)]">{player.overallLabel}</span>
                </div>
                <p class="m-0 hs-type-label text-[var(--hs-muted)]">
                  {player.position} · {player.age !== null ? `${String(player.age)}y` : '—'} · {player.contractLabel}
                </p>
                {#if player.sourceLabel !== undefined}
                  <p class="rr-source-chip m-0">{player.sourceLabel}</p>
                {/if}
                <p class="rr-player-bio m-0">{player.bio}</p>
                <p class="rr-player-persona m-0">{player.personality}</p>
              </div>
            </article>
          {/each}
        </div>
      </div>

      {#if personal !== null}
        <article class="rr-panel rr-personal grid gap-3" aria-label="Personal records">
          <div class="rr-briefing-head">
            <div>
              <p class="hs-label m-0 text-[var(--hs-rim-text)]">Personal records</p>
              <h3 class="m-0 font-display text-xl font-extrabold text-[var(--hs-ink)] uppercase">
                {scenario.definition.team.shortName} history
              </h3>
            </div>
            <RebuildRushStars earned={stars} total={scenario.bonuses.length} size={16} />
          </div>
          <StatGrid class="rr-record-grid" columns={3} mobile={2} gap="sm">
            <StatTile
              label="Best result"
              value={personal.bestResult ? `${personal.bestResult.grade} · ${personal.bestResult.score.toFixed(1)}` : '—'}
              size="sm"
              variant="compact"
            />
            <StatTile
              label="Fastest completion"
              value={personal.fastest
                ? `${String(personal.fastest.seasonsTaken)} season${personal.fastest.seasonsTaken === 1 ? '' : 's'} (${personal.fastest.grade} · ${personal.fastest.score.toFixed(1)})`
                : '—'}
              size="sm"
              variant="compact"
            />
            <StatTile label="Attempts / completions" value={`${personal.attempts} / ${personal.completions}`} size="sm" variant="compact" />
            <StatTile
              label="Best season"
              value={personal.bestSeasonRecord
                ? `${String(personal.bestSeasonRecord.wins)}–${String(personal.bestSeasonRecord.losses)} (${personal.bestSeasonRecord.seasonKey})`
                : '—'}
              size="sm"
              variant="compact"
            />
            <StatTile label="Championships" value={personal.championships} size="sm" variant="compact" />
            <StatTile label="Stars" value={`${stars} / ${scenario.bonuses.length}`} size="sm" variant="compact" />
          </StatGrid>
          {#if personal.earnedBonusIds.length > 0}
            <p class="rr-personal-note m-0">
              Stars collected across attempts:
              {personal.earnedBonusIds.map((id) => scenario.bonuses.find((bonus) => bonus.id === id)?.label ?? id).join(' · ')}
            </p>
          {/if}
          {#if personal.bestResult}
            <p class="rr-personal-note m-0">
              Best run: {personal.bestResult.highlights[0] ?? personal.bestResult.gradeTitle} · {personal.bestResult.before.seasonKey} → {personal
                .bestResult.completedSeasonKey}
            </p>
          {/if}
        </article>
      {/if}
    </section>
  </ScenarioShelf>
</div>

<style>
  .rr-entry {
    --rr-primary: #c8102e;
    --rr-secondary: #1d42ba;
    --rr-accent: #f4c95d;
    --hs-rim: var(--rr-primary);
    --hs-rim-2: var(--rr-secondary);
    min-width: 0;
  }
  .rr-title {
    font-size: clamp(2.1rem, 4vw, 3.2rem);
    line-height: 0.86;
    letter-spacing: -0.015em;
  }
  .rr-hero-grid {
    min-width: 0;
  }
  .rr-hero-kicker {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.78rem;
    font-weight: 600;
  }
  .rr-difficulty-stars {
    flex: none;
  }
  .rr-difficulty-star-lit {
    color: var(--rr-accent);
    fill: var(--rr-accent);
  }
  .rr-difficulty-star-dim {
    color: rgb(243 241 235 / 0.24);
  }
  .rr-bonus-points {
    color: var(--rr-accent);
    font-family: var(--hs-font-mono);
    font-size: 0.64rem;
    font-weight: 700;
  }
  .rr-source-chip {
    display: inline-block;
    margin-top: 0.3rem !important;
    padding: 0.08rem 0.4rem;
    border: 1px solid color-mix(in oklab, var(--rr-accent) 42%, transparent);
    border-radius: 999px;
    color: var(--rr-accent);
    font-family: var(--hs-font-body);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }
  .rr-tagline {
    color: var(--rr-accent);
    font-family: var(--hs-font-body);
    font-size: 0.82rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .rr-facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem 1.25rem;
    margin: 0;
    padding: 0.8rem 0 0;
    border-top: 1px solid rgb(243 241 235 / 0.14);
  }
  .rr-facts dt {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    color: rgb(243 241 235 / 0.6);
    font-family: var(--hs-font-body);
    font-size: 0.68rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .rr-facts dt :global(svg) {
    color: var(--rr-accent);
  }
  .rr-facts dd {
    margin: 0.2rem 0 0;
    color: #f3f1eb;
    font-family: var(--hs-font-display);
    font-size: 0.95rem;
    font-weight: 800;
    line-height: 1.1;
    text-transform: uppercase;
  }
  .rr-hero-art {
    min-width: 0;
  }
  .rr-hero-logo {
    filter: drop-shadow(0 10px 18px rgb(0 0 0 / 0.5));
  }
  .rr-hero-portrait {
    filter: drop-shadow(0 18px 26px rgb(0 0 0 / 0.55));
  }
  .rr-hero-card {
    border: 1px solid rgb(243 241 235 / 0.16);
    border-radius: 0.4rem;
    background: rgb(10 13 19 / 0.82);
    backdrop-filter: blur(8px);
  }
  .rr-muted-note {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.72rem;
  }
  .rr-card-art {
    background: radial-gradient(95% 118% at 72% 100%, color-mix(in oklab, var(--scenario-accent, #c8102e) 48%, #141820) 0%, #0d1016 86%);
  }
  .rr-logo-plate {
    display: inline-grid;
    place-items: center;
    padding: 0.2rem;
    border-radius: 0.35rem;
    background: rgb(243 241 235 / 0.92);
  }
  .rr-card-body {
    border-top: 1px solid var(--hs-line-soft);
    background: #0e1117;
  }
  .rr-save-chip {
    padding: 0.12rem 0.42rem;
    border: 1px solid color-mix(in oklab, var(--rr-accent) 45%, transparent);
    border-radius: 999px;
    color: var(--rr-accent);
    font-family: var(--hs-font-body);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }
  .rr-briefing {
    padding-top: 0.35rem;
  }
  .rr-briefing-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.5rem 1rem;
  }
  .rr-briefing-grid {
    display: grid;
    gap: 0.85rem;
    grid-template-columns: minmax(0, 1fr);
  }
  @media (min-width: 860px) {
    .rr-briefing-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .rr-panel {
    min-width: 0;
    padding: 0.95rem 1rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-lg);
    background: linear-gradient(180deg, rgb(23 28 37 / 0.9) 0%, rgb(14 17 23 / 0.97) 100%);
  }
  .rr-panel-title {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 0.95rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }
  .rr-panel-title :global(svg) {
    color: var(--rr-accent);
  }
  .rr-objective {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    padding: 0.45rem 0.55rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.35rem;
    background: rgb(8 10 14 / 0.38);
  }
  .rr-objective-dot {
    flex: none;
    width: 0.45rem;
    height: 0.45rem;
    margin-top: 0.3rem;
    border-radius: 999px;
    background: var(--rr-accent);
  }
  .rr-objective strong,
  .rr-bonus-row strong {
    display: block;
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.78rem;
    font-weight: 700;
  }
  .rr-objective span,
  .rr-bonus-row span {
    display: block;
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.7rem;
    line-height: 1.35;
  }
  .rr-bonus-list {
    display: grid;
    gap: 0.4rem;
    margin-top: 0.15rem;
    padding-top: 0.65rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  .rr-bonus-row {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
  }
  .rr-bonus-row :global(svg) {
    flex: none;
    margin-top: 0.2rem;
    color: var(--rr-accent);
  }
  .rr-scoring-row {
    padding: 0.45rem 0.55rem;
    border-left: 2px solid var(--hs-line);
    background: rgb(8 10 14 / 0.28);
  }
  .rr-scoring-row strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.76rem;
    font-weight: 700;
  }
  .rr-roster-strip {
    display: grid;
    gap: 0.65rem;
    padding-top: 0.25rem;
  }
  .rr-player-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.6rem;
  }
  @media (min-width: 720px) {
    .rr-player-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @media (min-width: 1120px) {
    .rr-player-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
  .rr-player-card {
    display: flex;
    min-width: 0;
    align-items: flex-start;
    gap: 0.65rem;
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.45rem;
    background: rgb(8 10 14 / 0.42);
  }
  .rr-player-face {
    flex: none;
    width: 3.4rem;
    height: 3.4rem;
    overflow: hidden;
    border: 2px solid color-mix(in oklab, var(--rr-accent) 45%, var(--hs-line));
    border-radius: 999px;
    background: var(--hs-surface-2);
  }
  .rr-player-bio {
    margin-top: 0.35rem !important;
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.7rem;
    line-height: 1.42;
  }
  .rr-player-persona {
    margin-top: 0.22rem !important;
    color: color-mix(in oklab, var(--rr-accent) 72%, var(--hs-ink));
    font-family: var(--hs-font-body);
    font-size: 0.66rem;
    font-style: italic;
    line-height: 1.35;
  }
  .rr-personal {
    border-color: color-mix(in oklab, var(--rr-accent) 34%, var(--hs-line));
  }
  .rr-personal-note {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.72rem;
  }
  @media (max-width: 639px) {
    .rr-hero-logo {
      top: 0.25rem;
      right: 0.25rem;
      transform: scale(0.8);
      transform-origin: top right;
    }
    .rr-hero-portrait {
      width: 13rem !important;
      height: 12rem !important;
    }
    .rr-hero-grid {
      gap: 1.1rem;
    }
    .rr-facts {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
