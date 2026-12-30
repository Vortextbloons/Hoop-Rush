<script lang="ts">
  import { onMount } from 'svelte';
  import { resolve } from '$app/paths';
  import {
    achievementTitleFor,
    collectionAchievementIdSchema,
    legacyAchievementIdSchema,
    profileTitles,
    type PlayerProfile,
  } from '@hoop-rush/data-contracts';
  import { Trophy } from '@lucide/svelte';
  import { achievementCatalog } from '#lib/features/profile/achievement-catalog.js';
  import {
    achievements,
    profileRepository,
    selectedProfile,
  } from '#lib/features/profile/profile.js';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';

  let profile = $state<PlayerProfile | null>(null);
  let name = $state('');
  let avatar = $state<PlayerProfile['avatar']>('initials');
  let border = $state<PlayerProfile['border']>('classic');
  let nameColor = $state<PlayerProfile['nameColor']>('white');
  let title = $state<PlayerProfile['title']>('none');
  let featured = $state<PlayerProfile['featuredAchievement']>(null);
  let error = $state('');
  let busy = $state(false);
  const achievementGroups = [
    { category: 'classic', name: 'Classic' },
    { category: 'player', name: 'Player and Sandbox' },
    { category: 'individual', name: 'Individual' },
    { category: 'cap-rush', name: 'Cap Rush' },
    { category: 'havoc', name: 'Hoop Havoc' },
    { category: 'rewrite', name: 'Rewrite' },
    { category: 'full-court-roster', name: 'Full Court · Roster Construction' },
    { category: 'full-court-coaching', name: 'Full Court · Coaching' },
    { category: 'full-court-injuries', name: 'Full Court · Injuries & Adversity' },
    { category: 'full-court-championship', name: 'Full Court · Championship Runs' },
    { category: 'full-court-front-office', name: 'Full Court · Front Office' },
    { category: 'multiplayer', name: 'Multiplayer' },
  ].map(({ category, name }) => ({
    name,
    ids: collectionAchievementIdSchema.options.filter(
      (id) => achievementCatalog[id].category === category,
    ),
  }));
  const titleOptions = Object.keys(profileTitles)
    .map((key) => key as PlayerProfile['title'])
    .map((value) => ({ value, ...profileTitles[value] }))
    .toSorted((left, right) => Number(right.value === 'none') - Number(left.value === 'none'));
  let earned = $derived(new Set(profile?.achievements));
  let evidence = $derived(
    new Map(profile?.achievementMoments?.map((moment) => [moment.id, moment.evidence])),
  );

  function show(value: PlayerProfile) {
    profile = value;
    name = value.name;
    avatar = value.avatar;
    border = value.border;
    nameColor = value.nameColor;
    title = value.title;
    featured = value.featuredAchievement;
  }
  async function action(run: () => Promise<PlayerProfile>) {
    busy = true;
    error = '';
    try {
      show(await run());
    } catch (e) {
      error = e instanceof Error ? e.message : 'Could not save profile.';
    } finally {
      busy = false;
    }
  }
  onMount(() => {
    void action(selectedProfile);
  });
</script>

<svelte:head><title>Profile | Hoop Rush</title></svelte:head>

<PageShell width="xl" padding="md" class="pb-28 md:pb-10">
  <PageHeader eyebrow="Your basketball career" title="Player profile">
    {#snippet actions()}
      <ActionLink href={resolve('/full-court/history')} tone="secondary" size="sm">
        Full Court history
      </ActionLink>
    {/snippet}
  </PageHeader>
  {#if error}<Alert class="mt-4" tone="danger">{error}</Alert>{/if}
  {#if profile}
    <Panel
      as="section"
      padding="md"
      class="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]"
      style={profile.border === 'gold'
        ? 'box-shadow: inset 0 0 0 2px var(--color-accent)'
        : undefined}
    >
      <div class="min-w-0 lg:pr-8">
        <div class="flex items-center gap-4">
          <div
            class="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-primary text-2xl font-black text-primary-foreground"
          >
            {profile.avatar === 'ball'
              ? '🏀'
              : profile.avatar === 'crown'
                ? '👑'
                : profile.name.slice(0, 2).toUpperCase()}
          </div>
          <div class="min-w-0">
            <h2
              class="font-display text-2xl font-bold {profile.nameColor === 'blue'
                ? 'text-[var(--color-chart-4)]'
                : profile.nameColor === 'orange'
                  ? 'text-primary'
                  : ''}"
            >
              {profile.name}
            </h2>
            <p class="text-muted-foreground">
              {profile.title === 'none' ? 'Player' : profileTitles[profile.title].name}
            </p>
          </div>
        </div>
        <div
          class="mt-5 grid grid-cols-3 divide-x divide-border border-y border-border text-center"
        >
          <div class="px-2 py-3">
            <strong class="text-stat text-2xl font-extrabold sm:text-3xl">{profile.wins}</strong>
            <p class="ui-micro mt-0.5">Wins</p>
          </div>
          <div class="px-2 py-3">
            <strong class="text-stat text-2xl font-extrabold sm:text-3xl">{profile.games}</strong>
            <p class="ui-micro mt-0.5">Games</p>
          </div>
          <div class="px-2 py-3">
            <strong class="text-stat text-2xl font-extrabold sm:text-3xl"
              >{profile.bestStreak}</strong
            >
            <p class="ui-micro mt-0.5">Best streak</p>
          </div>
        </div>
        {#if profile.featuredAchievement}
          {@const badge = achievements[profile.featuredAchievement]}
          {@const Icon = badge.icon ?? Trophy}
          <p class="mt-6 flex items-center gap-2 text-sm">
            <Icon class="size-4 text-primary" aria-hidden="true" />
            <span>Featured badge <strong>{badge.name}</strong></span>
          </p>
        {/if}
      </div>
      <div class="min-w-0 lg:border-l lg:border-border lg:pl-8">
        <h2 class="font-display text-2xl font-bold">Customize</h2>
        <form
          class="mt-5 grid gap-4 sm:grid-cols-2"
          onsubmit={(event) => {
            event.preventDefault();
            if (profile)
              void action(() =>
                profileRepository().dispatch({
                  kind: 'customize',
                  id: profile!.id,
                  name,
                  avatar,
                  border,
                  nameColor,
                  title,
                  featuredAchievement: featured,
                }),
              );
          }}
        >
          <TextField label="Display name" bind:value={name} minlength={3} maxlength={16} required />
          <Select
            label="Avatar"
            value={avatar}
            onchange={(event) => (avatar = event.currentTarget.value as PlayerProfile['avatar'])}
          >
            <option value="initials">Initials</option>
            <option value="ball">Basketball</option>
            <option value="crown" disabled={!profile.achievements.includes('built-different')}>
              Crown
            </option>
          </Select>
          <Select
            label="Border"
            value={border}
            onchange={(event) => (border = event.currentTarget.value as PlayerProfile['border'])}
          >
            <option value="classic">Classic</option>
            <option value="gold" disabled={!profile.achievements.includes('built-different')}>
              Gold
            </option>
          </Select>
          <Select
            label="Name color"
            value={nameColor}
            onchange={(event) =>
              (nameColor = event.currentTarget.value as PlayerProfile['nameColor'])}
          >
            <option value="white">White</option>
            <option value="orange">Orange</option>
            <option value="blue" disabled={!profile.achievements.includes('hands-off')}>
              Blue
            </option>
          </Select>
          <Select
            label="Title"
            value={title}
            onchange={(event) => (title = event.currentTarget.value as PlayerProfile['title'])}
          >
            {#each titleOptions as option (option.value)}
              <option
                value={option.value}
                disabled={option.achievementId !== null &&
                  !profile.achievements.includes(option.achievementId)}
              >
                {option.name}
              </option>
            {/each}
          </Select>
          <Select
            label="Featured achievement"
            value={featured ?? ''}
            onchange={(event) =>
              (featured =
                event.currentTarget.value === ''
                  ? null
                  : (event.currentTarget.value as PlayerProfile['featuredAchievement']))}
          >
            <option value="">None</option>
            {#each profile.achievements as id (id)}
              <option value={id}>{achievements[id].name}</option>
            {/each}
          </Select>
          <Button type="submit" tone="primary" disabled={busy} class="min-h-11 sm:col-span-2">
            Save changes
          </Button>
        </form>
      </div>
    </Panel>
    <section class="mt-10">
      <div class="flex items-end justify-between gap-4">
        <div>
          <h2 class="font-display text-3xl font-bold">My achievements</h2>
        </div>
        <strong>
          {collectionAchievementIdSchema.options.filter((id) => earned.has(id))
            .length}/{collectionAchievementIdSchema.options.length}
        </strong>
      </div>
      {#each achievementGroups as { name: groupName, ids }, groupIndex (groupName)}
        <Disclosure
          summary={groupName}
          meta={`${ids.filter((id) => earned.has(id)).length}/${ids.length} unlocked`}
          open={groupIndex === 0}
          class="mt-3"
        >
          <ul class="divide-y divide-border">
            {#each ids as id (id)}
              {@const badge = achievementCatalog[id]}
              {@const Icon = badge.icon}
              {@const rewardTitle = achievementTitleFor(id)}
              <li class="flex gap-3 py-3" class:opacity-60={!earned.has(id)}>
                <div
                  class={[
                    'flex size-9 shrink-0 items-center justify-center rounded-lg border',
                    earned.has(id)
                      ? 'border-primary/35 bg-primary/10 text-primary'
                      : 'border-border text-muted-foreground',
                  ]}
                >
                  <Icon class="size-4.5" aria-hidden="true" />
                </div>
                <div class="min-w-0">
                  <p class="text-xs text-muted-foreground capitalize">
                    {#if 'rarity' in badge}{badge.rarity} ·
                    {/if}{earned.has(id)
                      ? 'Unlocked'
                      : 'Locked'}{#if profile.featuredAchievement === id}<span
                        class="ml-1.5 rounded-full bg-primary px-1.5 py-0.5 font-bold text-primary-foreground normal-case"
                        >Featured</span
                      >{/if}
                  </p>
                  <h4 class="font-display text-base font-bold">{badge.name}</h4>
                  <p class="mt-0.5 text-sm text-muted-foreground">{badge.description}</p>
                  {#if rewardTitle}
                    <p class="mt-1.5 flex items-center gap-1.5 text-sm">
                      <Trophy class="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                      <span>
                        {earned.has(id) ? 'Title unlocked' : 'Title reward'}:
                        <strong>{profileTitles[rewardTitle].name}</strong>
                      </span>
                    </p>
                  {/if}
                  {#if evidence.has(id)}
                    <p class="mt-1.5 text-sm text-primary">{evidence.get(id)}</p>
                  {/if}
                </div>
              </li>
            {/each}
          </ul>
        </Disclosure>
      {/each}
      {#if legacyAchievementIdSchema.options.some((id) => earned.has(id))}
        <Disclosure summary="Earlier badges" class="mt-3">
          <ul class="flex flex-wrap gap-3">
            {#each legacyAchievementIdSchema.options.filter((id) => earned.has(id)) as id (id)}
              <li class="flex items-center gap-2 text-sm">
                <Trophy class="size-4 text-primary" aria-hidden="true" />
                {achievements[id].name}
              </li>
            {/each}
          </ul>
        </Disclosure>
      {/if}
    </section>
  {/if}
</PageShell>
