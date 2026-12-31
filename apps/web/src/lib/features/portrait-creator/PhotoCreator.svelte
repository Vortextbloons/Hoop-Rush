<script lang="ts">
  import {
    PORTRAIT_BUILD_VIBES,
    PORTRAIT_COLLAR_VIBES,
    PORTRAIT_CROP_VARIANTS,
    PORTRAIT_ERA_FILTERS,
    PORTRAIT_HAIR_COLORS,
    PORTRAIT_LIGHTING_MOODS,
    PORTRAIT_NOSE_SHAPES,
    PORTRAIT_REGION_BUCKETS,
    PORTRAIT_SKIN_TONES,
    PORTRAIT_STYLE_TAGS,
    PORTRAIT_TIERS,
    type PortraitAppearance,
    type PortraitDeckSlot,
    type PortraitFaceGear,
    type PortraitHairColor,
    type PortraitNoseShape,
    type PortraitRecipe,
    type PortraitSkinTone,
  } from '@hoop-rush/data-contracts';
  import { Copy, Dices, RotateCcw, Save } from '@lucide/svelte';
  import DeckPortrait from '#lib/components/basketball/DeckPortrait.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import {
    CREATOR_STORAGE_KEY,
    EMPTY_CREATOR_FILTERS,
    appearanceForSlot,
    creatorDeckManifest,
    filterDeckSlots,
    findDeckSlot,
    findSlotForAppearance,
    hasFictionalFace,
    parseStoredCreatorLook,
    prettyPortraitTag,
    randomCreatorLook,
    serializeCreatorLook,
    slotPreviewDescriptor,
    slotToDescriptor,
    withRecipePatch,
    type CreatorFilters,
    type CreatorLook,
  } from './portrait-creator.js';

  const manifest = creatorDeckManifest();

  function storedLook(): CreatorLook | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      return parseStoredCreatorLook(localStorage.getItem(CREATOR_STORAGE_KEY));
    } catch {
      return null;
    }
  }

  const initialStored = storedLook();
  const initialSlot =
    (initialStored === null ? null : findDeckSlot(manifest, initialStored.descriptor.portraitId)) ??
    manifest.slots[0]!;

  let displayName = $state(initialStored?.displayName ?? 'Your Prospect');
  let descriptor = $state(initialStored?.descriptor ?? slotToDescriptor(initialSlot));
  let filters = $state<CreatorFilters>({ ...EMPTY_CREATOR_FILTERS });
  let message = $state<string | null>(null);
  let messageTone = $state<'success' | 'danger'>('success');
  let copied = $state(false);
  let resetOpen = $state(false);

  const currentSlot = $derived(findDeckSlot(manifest, descriptor.portraitId) ?? initialSlot);
  const filteredSlots = $derived(filterDeckSlots(manifest, filters));
  const recipe = $derived(descriptor.recipe);
  const appearance = $derived(descriptor.appearance ?? appearanceForSlot(descriptor.portraitId));
  const hasPhotoSource = $derived(hasFictionalFace(descriptor.portraitId));

  function showMessage(text: string, tone: 'success' | 'danger' = 'success'): void {
    message = text;
    messageTone = tone;
    copied = false;
  }

  function pickSlot(slot: PortraitDeckSlot): void {
    descriptor = slotToDescriptor(slot, descriptor.recipe);
    copied = false;
  }

  function patchRecipe(patch: Partial<PortraitRecipe>): void {
    descriptor = withRecipePatch(currentSlot, descriptor, patch);
    copied = false;
  }

  function patchAppearance(patch: Partial<PortraitAppearance>): void {
    const current = descriptor.appearance ?? appearanceForSlot(descriptor.portraitId);
    if (current === undefined) return;
    const desired = { ...current, ...patch };
    const target = findSlotForAppearance(manifest, currentSlot, desired);
    if (target === null) {
      showMessage(
        'No face in the deck matches that combination — try loosening another trait.',
        'danger',
      );
      return;
    }
    descriptor = slotToDescriptor(target, descriptor.recipe, desired);
    copied = false;
  }

  function randomize(): void {
    const next = randomCreatorLook(manifest, Math.random);
    descriptor = next.descriptor;
    copied = false;
  }

  function resetAll(): void {
    descriptor = slotToDescriptor(initialSlot);
    displayName = 'Your Prospect';
    filters = { ...EMPTY_CREATOR_FILTERS };
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(CREATOR_STORAGE_KEY);
      } catch {
        // Storage unavailable (private mode); the in-memory reset still applies.
      }
    }
    showMessage('Creator reset. Pick a face to start over.');
  }

  function currentLook(): CreatorLook | null {
    const name = displayName.trim();
    if (name === '') {
      showMessage('Give your prospect a name first.', 'danger');
      return null;
    }
    try {
      return {
        displayName: name,
        descriptor: slotToDescriptor(currentSlot, descriptor.recipe, descriptor.appearance),
      };
    } catch {
      showMessage('This look does not pass validation — try a different face or gear.', 'danger');
      return null;
    }
  }

  function saveLook(): void {
    const look = currentLook();
    if (look === null) return;
    descriptor = look.descriptor;
    displayName = look.displayName;
    if (typeof localStorage === 'undefined') {
      showMessage('Storage is unavailable in this browser — use Copy JSON instead.', 'danger');
      return;
    }
    try {
      localStorage.setItem(CREATOR_STORAGE_KEY, serializeCreatorLook(look));
      showMessage(`Saved ${look.displayName} (${look.descriptor.portraitId}).`);
    } catch {
      showMessage('Could not save to this browser — use Copy JSON instead.', 'danger');
    }
  }

  async function copyLookJson(): Promise<void> {
    const look = currentLook();
    if (look === null) return;
    descriptor = look.descriptor;
    displayName = look.displayName;
    try {
      await navigator.clipboard.writeText(serializeCreatorLook(look));
      copied = true;
      showMessage('Look JSON copied — it drops straight onto a created player later.');
    } catch {
      showMessage(
        'Clipboard unavailable here — hit Save to keep this look in the browser.',
        'danger',
      );
    }
  }

  const faceGearOptions = $derived([
    { value: 'none' as PortraitFaceGear, label: 'None' },
    ...currentSlot.compatibleFaceGear.map((gear) => ({
      value: gear as PortraitFaceGear,
      label: prettyPortraitTag(gear),
    })),
  ]);
</script>

<PageShell as="section" width="lg" padding="md">
  <PageHeader
    eyebrow="Locker · Photo Creator"
    title="Build your face"
    description="Pick a base face from the portrait deck, tune the recipe, and save the look. It stamps onto a created player exactly like a generated rookie's portrait."
  />

  <div class="creator-grid">
    <div class="creator-preview-col">
      <Panel padding="md" aria-label="Portrait preview">
        <DeckPortrait
          {descriptor}
          {displayName}
          eager={true}
          showPlaceholderMeta={!hasPhotoSource}
        />
        <div class="creator-badges">
          <Badge tone={descriptor.tier === 'hero' ? 'accent' : 'neutral'}>
            {descriptor.tier === 'hero' ? 'Hero face' : 'Standard face'}
          </Badge>
          <Badge>{prettyPortraitTag(descriptor.buildVibe)}</Badge>
          <Badge>{prettyPortraitTag(descriptor.regionBucket)}</Badge>
          {#if descriptor.styleTag !== null}
            <Badge>{prettyPortraitTag(descriptor.styleTag)}</Badge>
          {/if}
          {#if appearance !== undefined}
            <Badge>{prettyPortraitTag(appearance.skinTone)} skin</Badge>
            <Badge>
              {appearance.hairColor === null
                ? 'No hair'
                : `${prettyPortraitTag(appearance.hairColor)} hair`}
            </Badge>
            <Badge>{prettyPortraitTag(appearance.noseShape)} nose</Badge>
          {/if}
          {#if recipe.faceGear !== 'none'}
            <Badge tone="accent">{prettyPortraitTag(recipe.faceGear)}</Badge>
          {/if}
        </div>
        <TextField
          label="Prospect name"
          bind:value={displayName}
          maxlength={96}
          class="mt-4"
          hint="Shown on the well until the face photo loads."
        />
        {#if message !== null}
          <Alert tone={messageTone} class="mt-4">{message}</Alert>
        {:else if !hasPhotoSource}
          <Alert tone="info" class="mt-4">
            No fictional face imported for this slot yet — it renders as a deck placeholder. Run
            <code>bun scripts/import-fictional-faces.py</code> to rebuild the face pack.
          </Alert>
        {/if}
        <div class="creator-actions">
          <Button tone="primary" onclick={saveLook}>
            <Save size={16} aria-hidden="true" /> Save look
          </Button>
          <Button onclick={() => void copyLookJson()}>
            <Copy size={16} aria-hidden="true" />
            {copied ? 'Copied!' : 'Copy JSON'}
          </Button>
          <Button onclick={randomize}>
            <Dices size={16} aria-hidden="true" /> Randomize
          </Button>
          <Button onclick={() => (resetOpen = true)}>
            <RotateCcw size={16} aria-hidden="true" /> Reset
          </Button>
        </div>
      </Panel>
    </div>

    <div class="creator-controls-col">
      <Panel padding="md" aria-label="Face picker">
        <p class="ui-label" data-tone="muted">Base face</p>
        <div class="creator-filters">
          <Select label="Tier" bind:value={filters.tier} size="sm">
            <option value="all">All tiers</option>
            {#each PORTRAIT_TIERS as tier (tier)}
              <option value={tier}>{prettyPortraitTag(tier)}</option>
            {/each}
          </Select>
          <Select label="Build" bind:value={filters.buildVibe} size="sm">
            <option value="any">Any build</option>
            {#each PORTRAIT_BUILD_VIBES as build (build)}
              <option value={build}>{prettyPortraitTag(build)}</option>
            {/each}
          </Select>
          <Select label="Region" bind:value={filters.regionBucket} size="sm">
            <option value="any">Any region</option>
            {#each PORTRAIT_REGION_BUCKETS as region (region)}
              <option value={region}>{prettyPortraitTag(region)}</option>
            {/each}
          </Select>
          <Select label="Hair" bind:value={filters.styleTag} size="sm">
            <option value="any">Any hair</option>
            {#each PORTRAIT_STYLE_TAGS as style (style)}
              <option value={style}>{prettyPortraitTag(style)}</option>
            {/each}
          </Select>
          <Select label="Skin tone" bind:value={filters.skinTone} size="sm">
            <option value="any">Any tone</option>
            {#each PORTRAIT_SKIN_TONES as tone (tone)}
              <option value={tone}>{prettyPortraitTag(tone)}</option>
            {/each}
          </Select>
          <Select label="Hair color" bind:value={filters.hairColor} size="sm">
            <option value="any">Any color</option>
            <option value="none">No hair</option>
            {#each PORTRAIT_HAIR_COLORS as color (color)}
              <option value={color}>{prettyPortraitTag(color)}</option>
            {/each}
          </Select>
          <Select label="Nose shape" bind:value={filters.noseShape} size="sm">
            <option value="any">Any nose</option>
            {#each PORTRAIT_NOSE_SHAPES as nose (nose)}
              <option value={nose}>{prettyPortraitTag(nose)}</option>
            {/each}
          </Select>
        </div>
        <label class="creator-gear-filter">
          <input type="checkbox" bind:checked={filters.faceGearReady} />
          <span>Face-gear ready only (hero faces)</span>
        </label>

        {#if filteredSlots.length === 0}
          <EmptyState
            title="No faces match those filters"
            message="Loosen the region, build, or hair filter to see more of the deck."
            surface="none"
          >
            {#snippet actions()}
              <Button size="sm" onclick={() => (filters = { ...EMPTY_CREATOR_FILTERS })}>
                Clear filters
              </Button>
            {/snippet}
          </EmptyState>
        {:else}
          <p class="creator-count ui-micro" aria-live="polite">
            {filteredSlots.length} face{filteredSlots.length === 1 ? '' : 's'}
          </p>
          <div class="creator-slot-grid" role="listbox" aria-label="Portrait deck faces">
            {#each filteredSlots as slot (slot.portraitId)}
              <Button
                variant="surface"
                role="option"
                aria-selected={slot.portraitId === descriptor.portraitId}
                class="creator-tile"
                data-selected={slot.portraitId === descriptor.portraitId ? 'true' : undefined}
                onclick={() => pickSlot(slot)}
              >
                <DeckPortrait descriptor={slotPreviewDescriptor(slot)} />
                <span class="creator-tile-id">{slot.portraitId}</span>
                <span class="creator-tile-meta">
                  {prettyPortraitTag(slot.buildVibe)} · {slot.styleTag === null
                    ? 'natural'
                    : prettyPortraitTag(slot.styleTag)}
                </span>
              </Button>
            {/each}
          </div>
        {/if}
      </Panel>

      <Panel padding="md" aria-label="Face traits">
        <p class="ui-label" data-tone="muted">Face traits</p>
        <p class="ui-micro creator-trait-hint">
          Basic traits — changing one jumps to the closest matching face in the deck, keeping your
          build, region, and recipe.
        </p>
        <div class="creator-recipe">
          <Select
            label="Skin tone"
            value={appearance?.skinTone}
            size="sm"
            disabled={appearance === undefined}
            onchange={(event) => {
              const target = event.currentTarget;
              if (target instanceof HTMLSelectElement) {
                patchAppearance({ skinTone: target.value as PortraitSkinTone });
              }
            }}
          >
            {#each PORTRAIT_SKIN_TONES as tone (tone)}
              <option value={tone} selected={appearance?.skinTone === tone}>
                {prettyPortraitTag(tone)}
              </option>
            {/each}
          </Select>
          <Select
            label="Hair color"
            value={appearance?.hairColor ?? 'none'}
            size="sm"
            disabled={appearance === undefined}
            onchange={(event) => {
              const target = event.currentTarget;
              if (target instanceof HTMLSelectElement) {
                patchAppearance({
                  hairColor: target.value === 'none' ? null : (target.value as PortraitHairColor),
                });
              }
            }}
          >
            <option value="none" selected={appearance?.hairColor == null}>No hair / bald</option>
            {#each PORTRAIT_HAIR_COLORS as color (color)}
              <option value={color} selected={appearance?.hairColor === color}>
                {prettyPortraitTag(color)}
              </option>
            {/each}
          </Select>
          <Select
            label="Nose shape"
            value={appearance?.noseShape}
            size="sm"
            disabled={appearance === undefined}
            onchange={(event) => {
              const target = event.currentTarget;
              if (target instanceof HTMLSelectElement) {
                patchAppearance({ noseShape: target.value as PortraitNoseShape });
              }
            }}
          >
            {#each PORTRAIT_NOSE_SHAPES as nose (nose)}
              <option value={nose} selected={appearance?.noseShape === nose}>
                {prettyPortraitTag(nose)}
              </option>
            {/each}
          </Select>
        </div>
      </Panel>

      <Panel padding="md" aria-label="Portrait recipe">
        <p class="ui-label" data-tone="muted">Recipe</p>
        <div class="creator-recipe">
          <SegmentedControl
            label="Crop"
            value={recipe.cropVariant}
            onchange={(value) => patchRecipe({ cropVariant: value })}
            options={PORTRAIT_CROP_VARIANTS.map((option) => ({
              value: option,
              label: prettyPortraitTag(option),
            }))}
          />
          <SegmentedControl
            label="Collar"
            value={recipe.collarVibe}
            onchange={(value) => patchRecipe({ collarVibe: value })}
            options={PORTRAIT_COLLAR_VIBES.map((option) => ({
              value: option,
              label: prettyPortraitTag(option),
            }))}
          />
          <SegmentedControl
            label="Lighting"
            value={recipe.lightingMood}
            onchange={(value) => patchRecipe({ lightingMood: value })}
            options={PORTRAIT_LIGHTING_MOODS.map((option) => ({
              value: option,
              label: prettyPortraitTag(option),
            }))}
          />
          <SegmentedControl
            label="Era filter"
            value={recipe.eraFilter}
            onchange={(value) => patchRecipe({ eraFilter: value })}
            options={PORTRAIT_ERA_FILTERS.map((option) => ({
              value: option,
              label: option,
            }))}
          />
          <SegmentedControl
            label="Mirror"
            value={recipe.mirror ? 'on' : 'off'}
            onchange={(value) => patchRecipe({ mirror: value === 'on' })}
            options={[
              { value: 'off', label: 'Normal' },
              {
                value: 'on',
                label: 'Mirrored',
                disabled: !currentSlot.symmetrical,
              },
            ]}
          />
          {#if !currentSlot.symmetrical}
            <p class="ui-micro creator-hint">
              This face is not symmetrical enough to mirror safely.
            </p>
          {/if}
          <Select
            label="Face gear"
            value={recipe.faceGear}
            size="sm"
            disabled={!currentSlot.supportsFaceGear}
            hint={currentSlot.supportsFaceGear
              ? 'Overlays align to hero eye-lines; art drops in at /portraits/gear/.'
              : 'Face gear unlocks on hero faces only.'}
            onchange={(event) => {
              const target = event.currentTarget;
              if (target instanceof HTMLSelectElement) {
                patchRecipe({ faceGear: target.value as PortraitFaceGear });
              }
            }}
          >
            {#each faceGearOptions as option (option.value)}
              <option value={option.value} selected={option.value === recipe.faceGear}>
                {option.label}
              </option>
            {/each}
          </Select>
        </div>
      </Panel>
    </div>
  </div>
</PageShell>

<ConfirmDialog
  open={resetOpen}
  onOpenChange={(open) => (resetOpen = open)}
  title="Reset your look?"
  description="Your current face, recipe, and name will reset, and the look saved in this browser will be removed. This cannot be undone."
  confirmLabel="Reset look"
  cancelLabel="Keep look"
  onConfirm={() => {
    resetOpen = false;
    resetAll();
  }}
/>

<style>
  .creator-grid {
    display: grid;
    gap: 1rem;
    align-items: start;
  }

  @media (min-width: 1024px) {
    .creator-grid {
      grid-template-columns: minmax(280px, 360px) 1fr;
    }
  }

  .creator-preview-col {
    position: sticky;
    top: calc(var(--ui-header-height, 3.5rem) + 1rem);
  }

  @media (max-width: 1023px) {
    .creator-preview-col {
      position: static;
    }
  }

  .creator-controls-col {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    min-width: 0;
  }

  .creator-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    margin-top: 0.75rem;
  }

  .creator-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 1rem;
  }

  .creator-filters {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.625rem;
    margin-top: 0.625rem;
  }

  @media (min-width: 640px) {
    .creator-filters {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  .creator-gear-filter {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-top: 0.75rem;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--color-foreground);
    cursor: pointer;
  }

  .creator-count {
    margin-top: 0.75rem;
  }

  .creator-slot-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
    gap: 0.625rem;
    max-height: 26rem;
    overflow-y: auto;
    margin-top: 0.5rem;
    padding-right: 0.25rem;
  }

  :global(.creator-tile) {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.375rem;
    border: 1.5px solid var(--ui-line, rgb(243 241 235 / 0.16));
    border-radius: 0.75rem;
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  :global(.creator-tile:hover) {
    border-color: rgb(243 241 235 / 0.4);
  }

  :global(.creator-tile:focus-visible) {
    outline: 2px solid var(--ui-accent, #f2762e);
    outline-offset: 2px;
  }

  :global(.creator-tile[data-selected='true']) {
    border-color: var(--ui-accent, #f2762e);
    background: rgb(242 118 46 / 0.1);
  }

  .creator-tile-id {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.02em;
  }

  .creator-tile-meta {
    font-size: 0.6875rem;
    color: var(--ui-muted, #a8b0be);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .creator-recipe {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
    margin-top: 0.75rem;
  }

  .creator-hint {
    margin-top: -0.375rem;
  }

  .creator-trait-hint {
    margin-top: 0.375rem;
  }

  .creator-trait-hint {
    margin-top: 0.375rem;
  }
</style>
