<script module lang="ts">
  const rememberedSettings = new Map<string, Record<string, string>>();
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { staticAsset } from '#lib/asset-url.js';
  import { LogIn, ArrowRight, Users, CalendarDays, Clock, LockKeyhole } from '@lucide/svelte';
  import type { MultiplayerFormatId, MultiplayerSetup } from '@hoop-rush/data-contracts';
  import { isMultiplayerConfigured } from '#lib/supabase-runtime.js';
  import {
    initialLobbyView,
    joinMultiplayerRoom,
    multiplayerGameKindLabels,
    previewMultiplayerRoom,
    type LobbyView,
  } from '#lib/features/multiplayer/multiplayer-lobby.js';
  import { friendlyMultiplayerError } from '#lib/features/multiplayer/errors.js';
  import { multiplayerFormats } from '#lib/modes/catalog.js';
  import SettingsChoices from '#lib/modes/SettingsChoices.svelte';
  import type { MultiplayerModeAdapter } from '#lib/modes/types.js';
  import Alert from '#lib/components/ui/Alert.svelte';
  import ModeCard from '#lib/components/ui/ModeCard.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  let {
    initialFormat,
    showChooser = true,
  }: { initialFormat?: MultiplayerFormatId; showChooser?: boolean } = $props();
  let loadingSettings = $state(false);
  let working = $state(false);
  let localError = $state<string | null>(null);
  let preview = $state<string | null>(null);
  let view = $state<LobbyView>('choose');
  let lastRoomId = $state<string | null>(null);
  let matchFormat = $state<MultiplayerFormatId>('season');
  let settings = $state<MultiplayerSetup>({});
  let adapter = $state.raw<MultiplayerModeAdapter | null>(null);
  let code = $state('');
  const formats = multiplayerFormats();
  const selectedFormat = $derived(formats.find((item) => item.id === matchFormat)!);
  const busy = $derived(loadingSettings || working);
  let selectionGeneration = 0;
  let mounted = false;
  async function selectFormat(nextFormat: MultiplayerFormatId) {
    const generation = ++selectionGeneration;
    matchFormat = nextFormat;
    view = 'create';
    localError = null;
    preview = null;
    loadingSettings = true;
    try {
      const format = formats.find((item) => item.id === nextFormat)!;
      const nextAdapter = await format.mode.multiplayer!.load();
      if (generation !== selectionGeneration) return;
      adapter = nextAdapter;
      const kind = format.mode.multiplayer!.gameKind;
      const saved = rememberedSettings.get(kind);
      settings = { ...nextAdapter.defaults, ...(saved ?? {}) };
      lastRoomId = nextAdapter.loadLastRoomId();
    } catch (cause) {
      if (generation === selectionGeneration)
        localError = cause instanceof Error ? cause.message : 'Could not load match settings.';
    } finally {
      if (generation === selectionGeneration) loadingSettings = false;
    }
  }
  function switchView(nextView: LobbyView) {
    view = nextView;
    localError = null;
    preview = null;
  }
  function openCreate() {
    if (busy) return;
    switchView('create');
  }
  function updateSettings(value: MultiplayerSetup) {
    settings = value;
    rememberedSettings.set(selectedFormat.mode.multiplayer!.gameKind, { ...value });
  }
  onMount(() => {
    mounted = true;
    const params = new URLSearchParams(window.location.search);
    const formatParam = formats.find((item) => item.id === params.get('format'));
    const initialView = initialLobbyView({
      hasCode: params.has('code'),
      hasFormat: formatParam !== undefined,
      showChooser,
    });
    void selectFormat(formatParam?.id ?? initialFormat ?? 'season');
    view = initialView;
    const codeParam = params.get('code');
    if (codeParam && /^[0-9]{4}$/.test(codeParam)) {
      code = codeParam;
      view = 'join';
    }
    return () => {
      mounted = false;
      selectionGeneration++;
    };
  });
  async function startCreate() {
    if (!adapter || busy) return;
    localError = null;
    const selectedAdapter = adapter;
    const format = selectedFormat;
    const selectedSettings = { ...settings };
    const generation = selectionGeneration;
    const current = () => mounted && generation === selectionGeneration;
    working = true;
    try {
      const nextSettings = await selectedAdapter.startSettings(format.id, selectedSettings);
      if (!current()) return;
      const created = await selectedAdapter.createRoom(nextSettings);
      if (!current()) return;
      await goto(resolve(format.mode.multiplayer!.routeId, { roomId: created.roomId }));
    } catch (cause) {
      if (current()) localError = friendlyMultiplayerError(cause);
    } finally {
      if (current()) working = false;
    }
  }
  function cleanCode() {
    code = code.replace(/\D/g, '').slice(0, 4);
    localError = null;
    preview = null;
  }
  function handleCodePaste(event: ClipboardEvent & { currentTarget: HTMLInputElement }) {
    const text = event.clipboardData?.getData('text') ?? '';
    if (!text) return;
    event.preventDefault();
    const start = event.currentTarget.selectionStart ?? code.length;
    const end = event.currentTarget.selectionEnd ?? start;
    code = (code.slice(0, start) + text + code.slice(end)).replace(/\D/g, '').slice(0, 4);
    localError = null;
    preview = null;
  }
  async function doPreview() {
    cleanCode();
    if (code.length === 4 && !working) {
      localError = null;
      preview = null;
      working = true;
      try {
        const result = await previewMultiplayerRoom(code);
        if (mounted) preview = `${multiplayerGameKindLabels[result.gameKind]} room`;
      } catch (cause) {
        if (mounted) localError = friendlyMultiplayerError(cause);
      } finally {
        if (mounted) working = false;
      }
    }
  }
  async function doJoin() {
    cleanCode();
    if (code.length === 4 && !working) {
      localError = null;
      working = true;
      const submitted = code;
      try {
        const joined = await joinMultiplayerRoom(submitted);
        if (!mounted) return;
        const routeId = formats.find((item) => item.mode.multiplayer?.gameKind === joined.gameKind)!
          .mode.multiplayer!.routeId;
        await goto(resolve(routeId, { roomId: joined.roomId }));
      } catch (cause) {
        if (mounted) localError = friendlyMultiplayerError(cause);
      } finally {
        if (mounted) working = false;
      }
    }
  }
  async function resumeLast() {
    if (!adapter || !lastRoomId || busy) return;
    localError = null;
    const selectedAdapter = adapter;
    const format = selectedFormat;
    const roomId = lastRoomId;
    const generation = selectionGeneration;
    const current = () => mounted && generation === selectionGeneration;
    working = true;
    try {
      await selectedAdapter.resume(roomId);
      if (!current()) return;
      await goto(resolve(format.mode.multiplayer!.routeId, { roomId }));
    } catch (cause) {
      if (current()) localError = friendlyMultiplayerError(cause);
    } finally {
      if (current()) working = false;
    }
  }
</script>

<svelte:head>
  <title>Multiplayer — Hoop Rush</title>
</svelte:head>

{#snippet usersFactIcon()}<Users size={14} aria-hidden="true" />{/snippet}
{#snippet calendarFactIcon()}<CalendarDays size={14} aria-hidden="true" />{/snippet}

<section
  class="mx-auto max-w-[1480px] px-8 pt-12 pb-20 max-[760px]:px-4.5 max-[760px]:pt-7 max-[760px]:pb-22"
>
  <PageHeader
    class="mb-7 md:mb-10"
    eyebrow="Multiplayer · Live rooms"
    title={view === 'choose'
      ? 'Play together'
      : view === 'join'
        ? 'Join a room'
        : 'Choose your match'}
    description="One room. Every mode. Play again with the same opponent."
  >
    {#snippet actions()}
      {#if lastRoomId}
        <div
          class="flex items-center gap-4 rounded-xl border border-line-soft bg-card p-4.5 max-[760px]:p-3.5"
        >
          <Users size={24} aria-hidden="true" class="shrink-0 text-muted-foreground" />
          <div>
            <p class="ui-label">Your last room</p>
            <p
              class="mt-0.5 text-sm font-semibold whitespace-nowrap max-[1199px]:whitespace-normal"
            >
              Get back in the game
            </p>
          </div>
          <Button size="sm" disabled={busy} onclick={resumeLast}>
            Resume <ArrowRight size={16} aria-hidden="true" />
          </Button>
        </div>
      {/if}
    {/snippet}
  </PageHeader>

  <div
    class={view !== 'create' ? 'match-layout entry-layout mx-auto max-w-[520px]' : 'match-layout'}
  >
    {#if view === 'create'}
      <div>
        <div class="mb-4.5 flex items-center justify-between gap-3">
          <h2 class="font-display text-[17px] font-extrabold tracking-wide uppercase">
            Match format
          </h2>
          <span
            class="flex items-center gap-1.5 text-[11px] text-muted-foreground max-[760px]:text-[10px]"
          >
            <Users size={14} aria-hidden="true" /> 2 players · head to head
          </span>
        </div>
        <div class="grid grid-cols-1 gap-4 min-[1200px]:grid-cols-2">
          {#each formats as item (item.id)}
            <ModeCard
              imageSrc={staticAsset(
                typeof item.image === 'function' ? item.image(settings) : item.image,
              )}
              title={item.name}
              description={item.description}
              facts={[
                { label: '1v1', icon: usersFactIcon },
                { label: item.format, icon: calendarFactIcon },
              ]}
              cta={matchFormat === item.id ? 'Selected' : 'Choose format'}
              selected={matchFormat === item.id}
              disabled={busy}
              onclick={() => selectFormat(item.id)}
            />
          {/each}
        </div>
        <div class="flex items-center gap-2.5 py-5 text-xs leading-relaxed text-muted-foreground">
          <LockKeyhole size={17} aria-hidden="true" class="shrink-0" />
          <p>Just you and your opponent. Every room uses a private 4-digit invite code.</p>
        </div>
      </div>
    {/if}
    <aside
      class="overflow-hidden rounded-xl border border-line-strong border-t-2 border-t-primary bg-card min-[1200px]:sticky min-[1200px]:top-6"
      aria-label="Match setup"
    >
      {#if view !== 'choose'}
        <div class="grid grid-cols-2 border-b border-line-soft" aria-label="Room action">
          <button
            type="button"
            aria-pressed={view === 'create'}
            class={`flex items-center justify-center gap-1.5 border-b-2 px-2.5 py-4 text-xs font-semibold ${view === 'create' ? 'border-primary bg-surface-2 text-foreground' : 'border-transparent text-muted-foreground'}`}
            disabled={busy}
            onclick={openCreate}
          >
            Create a room
          </button>
          <button
            type="button"
            aria-pressed={view === 'join'}
            class={`flex items-center justify-center gap-1.5 border-b-2 px-2.5 py-4 text-xs font-semibold ${view === 'join' ? 'border-primary bg-surface-2 text-foreground' : 'border-transparent text-muted-foreground'}`}
            disabled={busy}
            onclick={() => switchView('join')}
          >
            <LogIn size={15} aria-hidden="true" /> Join a room
          </button>
        </div>
      {/if}
      <div class="p-5.5 max-[1199px]:p-4.5 max-[760px]:p-5.5">
        {#if view === 'choose'}
          <p class="ui-label">Multiplayer</p>
          <h2 class="font-display text-2xl font-extrabold">Pick your matchup</h2>
          <p class="mt-2 mb-6 text-[13px] leading-[1.7] text-muted-foreground">
            Create a room to choose a game, or join any mode with your opponent’s code.
          </p>
          <div class="mt-6 grid gap-3">
            <Button class="w-full" disabled={busy} onclick={openCreate}>
              Create a room <ArrowRight size={18} aria-hidden="true" />
            </Button>
            <Button tone="secondary" class="w-full" onclick={() => switchView('join')}>
              Join a room <LogIn size={18} aria-hidden="true" />
            </Button>
          </div>
        {:else if view === 'create'}
          <p class="ui-label">Configure your match</p>
          <div class="mt-4.5 mb-5.5 flex items-center gap-3.5">
            <span class="grid h-12 w-12 place-items-center rounded-md bg-surface-2 text-primary">
              <selectedFormat.icon size={25} aria-hidden="true" />
            </span>
            <div>
              <h2 class="font-display text-[27px] leading-[1.1] font-extrabold">
                {selectedFormat.name}
              </h2>
              <p class="mt-1 text-xs text-muted-foreground">{selectedFormat.format} · 2 players</p>
            </div>
          </div>
          {#if adapter}
            <SettingsChoices
              fields={adapter.settingsFields}
              value={settings}
              onchange={updateSettings}
              disabled={busy}
            />
          {/if}
          {@const matchRules = [
            { icon: CalendarDays, label: 'Match format', value: selectedFormat.format },
            {
              icon: Clock,
              label: 'Pick timer',
              value: adapter?.pickTimer(settings, matchFormat) ?? 'Loading…',
            },
            { icon: LockKeyhole, label: 'Room access', value: 'Invite only' },
          ]}
          <dl class="mt-5.5 mb-5.5 border-t border-line-soft pt-4">
            {#each matchRules as rule (rule.label)}
              <div class="mb-3 flex items-center justify-between gap-2.5 text-[11px]">
                <dt class="flex items-center gap-2 text-muted-foreground">
                  <rule.icon size={15} aria-hidden="true" />
                  {rule.label}
                </dt>
                <dd class="font-semibold">{rule.value}</dd>
              </div>
            {/each}
          </dl>
          <Button class="w-full" onclick={startCreate} disabled={busy || !adapter}>
            {busy ? 'Please wait…' : 'Create room'}<ArrowRight size={18} aria-hidden="true" />
          </Button>
          <p class="mt-3 text-center text-[10px] leading-[1.5] text-muted-foreground">
            You’ll land in the room lobby with a 4-digit code to share. Start once your opponent
            joins.
          </p>
        {:else}
          <p class="ui-label">Meet on the court</p>
          <h2 class="mt-4.5 font-display text-[32px] font-extrabold">Join your opponent</h2>
          <p class="mt-2 mb-6 text-[13px] leading-[1.7] text-muted-foreground">
            Enter your host’s 4-digit code. The game mode is picked automatically.
          </p>
          <form
            onsubmit={(event) => {
              event.preventDefault();
              void doJoin();
            }}
          >
            <label
              for="join-code"
              class="mb-2.5 block font-display text-sm font-bold tracking-wide uppercase"
            >
              Room code
            </label>
            <input
              id="join-code"
              type="text"
              inputmode="numeric"
              autocomplete="one-time-code"
              placeholder="0000"
              bind:value={code}
              oninput={cleanCode}
              onpaste={handleCodePaste}
              disabled={busy}
              class="w-full rounded-lg border border-line-strong bg-surface-2 p-4 text-center font-mono text-[28px] tracking-[0.4em]"
            />
            <div class="mt-3.5 flex gap-2.5">
              <Button
                tone="secondary"
                class="flex-1"
                onclick={doPreview}
                disabled={busy || code.length !== 4}
              >
                Preview room
              </Button>
              <Button type="submit" class="flex-1" disabled={busy || code.length !== 4}>
                {busy ? 'Please wait…' : 'Join room'}<ArrowRight size={16} aria-hidden="true" />
              </Button>
            </div>
          </form>
          {#if preview}
            <p
              class="mt-4 rounded-lg border border-positive bg-positive/10 p-3 text-xs leading-[1.7]"
              role="status"
            >
              {preview}
            </p>
          {/if}
        {/if}
        {#if localError}<Alert tone="danger">{localError}</Alert>{/if}
        {#if !isMultiplayerConfigured()}
          <p class="mt-4 border-t border-line-soft pt-3.5 text-[11px] text-muted-foreground">
            Online rooms are unavailable in this setup. Solo Classic and Sandbox are ready to play.
          </p>
        {/if}
      </div>
    </aside>
  </div>
</section>

<style>
  .match-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 370px;
    gap: 24px;
    align-items: start;
  }
  .match-layout.entry-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  @media (max-width: 1199px) and (min-width: 761px) {
    .match-layout {
      grid-template-columns: minmax(0, 1fr) 330px;
      gap: 18px;
    }
  }
  @media (max-width: 760px) {
    .match-layout {
      grid-template-columns: minmax(0, 1fr);
      gap: 8px;
    }
  }
</style>
