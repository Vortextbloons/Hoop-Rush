<script lang="ts">
  import { onMount } from 'svelte';
  import type { HavocDraftCard } from '@hoop-rush/data-contracts';
  import { REQUIRED_RATING_KEYS, HAVOC_TENDENCY_FIELDS } from '@hoop-rush/data-contracts';
  import { faceEntryFor, loadSharedArt, type SharedArt } from '#lib/assets/shared-art.js';
  import { initialsOf } from '#lib/branding.js';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import HavocMutationList from './HavocMutationList.svelte';
  import RarityTierBadge from '#lib/components/RarityTierBadge.svelte';
  import {
    mutationNameOf,
    mutationDescriptionOf,
    mutationDownsideOf,
    havocFieldLabel,
    HAVOC_TIER_COLORS,
  } from './havoc-presentation';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  let {
    card,
    mode,
    busy,
    franchiseName = (id: string) => id,
    onPick,
    unavailable = false,
  }: {
    card: HavocDraftCard;
    mode: 'effective' | 'original';
    busy: boolean;
    franchiseName?: (id: string) => string;
    onPick: (id: string) => void;
    unavailable?: boolean;
  } = $props();
  const physical = $derived(card.effective.physical);
  const affectedRatings = $derived(
    REQUIRED_RATING_KEYS.filter(
      (key) => card.source.profile.ratings[key] !== card.effective.ratings[key],
    ),
  );
  const affectedTendencies = $derived(
    HAVOC_TENDENCY_FIELDS.filter(
      (key) => card.source.profile.tendencies[key] !== card.effective.tendencies[key],
    ),
  );
  let sharedArt = $state.raw<SharedArt | null>(null);
  onMount(() => {
    let active = true;
    // Optional art: if shared art fails, keep the initials/no-photo
    // fallback slots below instead of blocking the card.
    void loadSharedArt()
      .then((loaded) => {
        if (active) sharedArt = loaded;
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  });
  const face = $derived(
    sharedArt === null
      ? null
      : faceEntryFor(sharedArt, {
          playerId: card.source.playerId,
          playerVersionId: card.source.playerVersionId,
          displayName: card.source.displayName,
          franchiseId: card.source.franchiseId,
          seasonKey: card.source.seasonKey,
        }),
  );
  const team = $derived(
    sharedArt === null
      ? undefined
      : sharedArt.manifest.modernFranchiseSlots.find(
          (slot) => slot.franchiseId === (card.source.franchiseId ?? face?.franchiseId),
        ),
  );
</script>

<article
  class="h-card"
  style:--card-color={HAVOC_TIER_COLORS[card.tier]}
  data-havoc-card={card.cardId}
  data-havoc-tier={card.tier}
>
  <header class="h-card-top">
    <span class="h-eyebrow">{card.slot} · {card.source.originalOverall} OVR</span><RarityTierBadge
      tier={card.tier}
    />
  </header>
  <div class="h-card-art">
    <div class="h-card-portrait">
      {#if sharedArt !== null && face !== null}
        <PlayerPortrait
          player={face}
          manifest={sharedArt.manifest}
          size="xl"
          fallbackInitials={initialsOf(card.source.displayName)}
        />
      {:else}
        <span class="h-card-initials" aria-hidden="true">
          {initialsOf(card.source.displayName)}
        </span>
      {/if}
      {#if sharedArt !== null && team !== undefined}
        <span class="h-card-crest">
          <TeamLogo
            manifest={sharedArt.manifest}
            franchiseId={team.franchiseId}
            teamExternalId={team.teamExternalId}
            alt={team.displayName}
            className="h-5 w-5"
          />
        </span>
      {/if}
    </div>
  </div>
  <div class="h-card-body">
    <div
      class="h-card-scroll"
      role="region"
      aria-label="{card.source.displayName} ratings and powers"
      tabindex="0"
    >
      <div>
        <h3 class="h-card-name">{card.source.displayName}</h3>
        <p class="h-nickname">{card.nickname}</p>
        <p class="h-copy text-xs">
          {card.source.seasonKey ?? ''} · {franchiseName(card.source.franchiseId ?? '')}
        </p>
      </div>
      <HavocMutationList mutations={card.mutations} readable />
      <section aria-label="Affected attributes" data-havoc-affected-attributes>
        <h4 class="h-eyebrow">What changes</h4>
        <p class="h-copy text-xs mb-2">Original → Havoc</p>
        <dl class="h-affected-grid">
          {#each affectedRatings as key (key)}
            <div data-havoc-changed="true" data-havoc-rating={key}>
              <dt>{havocFieldLabel(key)}</dt>
              <dd>
                <span>{card.source.profile.ratings[key]}</span><span aria-hidden="true">
                  →
                </span><strong
                  class:reduced={card.effective.ratings[key] < card.source.profile.ratings[key]}
                >
                  {card.effective.ratings[key]}
                </strong>
              </dd>
            </div>
          {/each}
          {#if physical.heightInches !== physical.baselineHeightInches}<div>
              <dt>Height{physical.baselineHeightSource === 'estimated' ? ' (est. base)' : ''}</dt>
              <dd>
                <span>{physical.baselineHeightInches}″</span><span aria-hidden="true">
                  →
                </span><strong>{physical.heightInches}″</strong>
              </dd>
            </div>{/if}
          {#if physical.wingspanDeltaInches !== 0}<div>
              <dt>Wingspan</dt>
              <dd><strong>+{physical.wingspanDeltaInches}″</strong></dd>
            </div>{/if}
        </dl>
        {#if affectedTendencies.length > 0}<h4 class="h-eyebrow mt-3">Play style changes</h4>
          <dl class="h-affected-grid mt-2">
            {#each affectedTendencies as key (key)}<div>
                <dt>{havocFieldLabel(key)}</dt>
                <dd>
                  <span>{card.source.profile.tendencies[key]}</span><span aria-hidden="true">
                    →
                  </span><strong>{card.effective.tendencies[key]}</strong>
                </dd>
              </div>{/each}
          </dl>{/if}
        {#if affectedRatings.length === 0 && affectedTendencies.length === 0 && physical.heightInches === physical.baselineHeightInches && physical.wingspanDeltaInches === 0}<p
            class="h-copy text-xs"
          >
            Base attributes stay the same. These powers change the game rules above.
          </p>{/if}
      </section>
      <Disclosure summary="Full player & power details">
        <p class="mb-3" data-havoc-effective-height>
          Height: {physical.heightInches} in · Baseline: {physical.baselineHeightInches} in {#if physical.baselineHeightSource === 'estimated'}<span
              data-havoc-estimated
            >
              (estimated)
            </span>{/if} · Wingspan: +{physical.wingspanDeltaInches} in
        </p>
        <dl class="h-rating-grid">
          {#each REQUIRED_RATING_KEYS as key (key)}<div
              data-havoc-rating={key}
              data-havoc-changed={card.source.profile.ratings[key] !== card.effective.ratings[key]
                ? 'true'
                : 'false'}
            >
              <dt>{havocFieldLabel(key)}</dt>
              <dd>
                {#if card.source.profile.ratings[key] !== card.effective.ratings[key]}{card.source
                    .profile.ratings[key]} →
                {/if}{mode === 'effective'
                  ? card.effective.ratings[key]
                  : card.source.profile.ratings[key]}
              </dd>
            </div>{/each}
        </dl>
        {#each card.mutations as entry (entry.mutationId)}
          <p class="mt-3 text-xs">
            {mutationNameOf(entry.mutationId)}: {mutationDescriptionOf(entry.mutationId)}
          </p>
          {#if mutationDownsideOf(entry.mutationId) !== ''}<p class="mt-1 text-xs text-destructive">
              Downside: {mutationDownsideOf(entry.mutationId)}
            </p>{/if}
        {/each}
      </Disclosure>
    </div>
    {#if unavailable}<p class="h-copy text-xs mt-2" data-havoc-exclusive-taken>
        One per roster. This power is already on your team.
      </p>{/if}
    <Button
      disabled={busy || unavailable}
      onclick={() => onPick(card.cardId)}
      aria-label="Draft {card.source.displayName}, {card.nickname}"
    >
      {unavailable ? 'Power already drafted' : `Draft ${card.source.displayName.split(' ').at(-1)}`}
    </Button>
  </div>
</article>

<style>
  .h-card-portrait {
    position: relative;
    display: grid;
    place-items: center;
    width: 100%;
    height: 160px;
  }
  .h-card-portrait :global(.player-face) {
    width: 100%;
    height: 100%;
    background: transparent;
    border-radius: 0;
  }
  .h-card-portrait :global(img) {
    object-fit: contain;
    transform: none;
  }
  .h-card-initials {
    font-family: var(--font-display);
    font-size: 3rem;
    font-weight: 900;
    opacity: 0.5;
  }
  .h-card-crest {
    position: absolute;
    right: 16px;
    bottom: 12px;
    padding: 3px;
    background: var(--color-foreground);
    border-radius: 7px;
  }
</style>
