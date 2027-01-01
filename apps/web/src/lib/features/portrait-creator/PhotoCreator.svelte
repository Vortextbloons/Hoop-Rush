<script lang="ts">
  import { appearanceCompatibilityIssues, type PlayerAppearanceConfig } from '@hoop-rush/data-contracts';
  import { Check, Copy, Dices, Download, Redo2, RotateCcw, Save, Undo2, Upload } from '@lucide/svelte';
  import GeneratedPortrait from '#lib/components/basketball/GeneratedPortrait.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import {
    CREATOR_ACCESSORY_IDS,
    CREATOR_BODY_IDS,
    CREATOR_EAR_IDS,
    CREATOR_EYE_IDS,
    CREATOR_EYE_LINE_IDS,
    CREATOR_EYEBROW_IDS,
    CREATOR_FACIAL_HAIR_IDS,
    CREATOR_GLASSES_IDS,
    CREATOR_HAIR_BG_IDS,
    CREATOR_HAIR_IDS,
    CREATOR_HEAD_IDS,
    CREATOR_JERSEY_IDS,
    CREATOR_MISC_LINE_IDS,
    CREATOR_MOUTH_IDS,
    CREATOR_NOSE_IDS,
    CREATOR_SMILE_LINE_IDS,
    CREATOR_STORAGE_KEY,
    HAIR_COLOR_SWATCHES,
    JERSEY_PRESETS,
    SKIN_TONE_SWATCHES,
    defaultAppearance,
    parseAppearanceJson,
    parseStoredCreatorLook,
    prettyFeatureId,
    randomAppearance,
    serializeCreatorLook,
    validateAppearance,
    type CreatorLook,
  } from './portrait-creator.js';

  function storedLook(): CreatorLook | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      return parseStoredCreatorLook(localStorage.getItem(CREATOR_STORAGE_KEY));
    } catch {
      return null;
    }
  }

  const initialStored = storedLook();

  let displayName = $state(initialStored?.displayName ?? 'Your Prospect');
  let appearance = $state<PlayerAppearanceConfig>(initialStored?.appearance ?? defaultAppearance());
  let message = $state<string | null>(null);
  let messageTone = $state<'success' | 'danger' | 'info'>('success');
  let copied = $state(false);
  let resetOpen = $state(false);
  let importOpen = $state(false);
  let importText = $state('');

  const issues = $derived(appearanceCompatibilityIssues(appearance));
  const validationIssues = $derived(validateAppearance(appearance));
  const jerseyPresetId = $derived(
    JERSEY_PRESETS.find((preset) => preset.colors.join(',') === appearance.teamColors.join(','))?.id ?? 'custom',
  );

  function showMessage(text: string, tone: 'success' | 'danger' | 'info' = 'success'): void {
    message = text;
    messageTone = tone;
    copied = false;
  }

  let undoStack = $state<readonly PlayerAppearanceConfig[]>([]);
  let redoStack = $state<readonly PlayerAppearanceConfig[]>([]);
  let sliderStart: PlayerAppearanceConfig | null = null;

  function snapshotAppearance(): void {
    undoStack = [...undoStack.slice(-49), appearance];
    redoStack = [];
  }

  function patch(update: Partial<PlayerAppearanceConfig>, record = true): void {
    if (record) snapshotAppearance();
    appearance = { ...appearance, ...update };
    copied = false;
  }

  function undoAppearance(): void {
    const prev = undoStack.at(-1);
    if (prev === undefined) return;
    redoStack = [...redoStack, appearance];
    undoStack = undoStack.slice(0, -1);
    appearance = prev;
    copied = false;
  }

  function redoAppearance(): void {
    const next = redoStack.at(-1);
    if (next === undefined) return;
    undoStack = [...undoStack, appearance];
    redoStack = redoStack.slice(0, -1);
    appearance = next;
    copied = false;
  }

  function pickRandom<T>(options: readonly T[]): T {
    return options[Math.floor(Math.random() * options.length)]!;
  }

  function randomizeGroup(group: 'face' | 'hair' | 'extras'): void {
    if (group === 'face') {
      patch({
        head: { ...appearance.head, id: pickRandom(CREATOR_HEAD_IDS) as PlayerAppearanceConfig['head']['id'] },
        eye: { ...appearance.eye, id: pickRandom(CREATOR_EYE_IDS) as PlayerAppearanceConfig['eye']['id'] },
        eyebrow: { ...appearance.eyebrow, id: pickRandom(CREATOR_EYEBROW_IDS) as PlayerAppearanceConfig['eyebrow']['id'] },
        nose: { ...appearance.nose, id: pickRandom(CREATOR_NOSE_IDS) as PlayerAppearanceConfig['nose']['id'] },
        mouth: { ...appearance.mouth, id: pickRandom(CREATOR_MOUTH_IDS) as PlayerAppearanceConfig['mouth']['id'] },
        ear: { ...appearance.ear, id: pickRandom(CREATOR_EAR_IDS) as PlayerAppearanceConfig['ear']['id'] },
      });
    } else if (group === 'hair') {
      patch({
        hair: { ...appearance.hair, id: pickRandom(CREATOR_HAIR_IDS) as PlayerAppearanceConfig['hair']['id'] },
        hairBg: { id: pickRandom(CREATOR_HAIR_BG_IDS) as PlayerAppearanceConfig['hairBg']['id'] },
        facialHair: { id: pickRandom(CREATOR_FACIAL_HAIR_IDS) as PlayerAppearanceConfig['facialHair']['id'] },
      });
    } else {
      patch({
        glasses: { id: pickRandom(CREATOR_GLASSES_IDS) as PlayerAppearanceConfig['glasses']['id'] },
        accessories: { id: pickRandom(CREATOR_ACCESSORY_IDS) as PlayerAppearanceConfig['accessories']['id'] },
        jersey: { id: pickRandom(CREATOR_JERSEY_IDS) as PlayerAppearanceConfig['jersey']['id'] },
      });
    }
    showMessage(`Rolled new ${group === 'face' ? 'face' : group} features.`, 'info');
  }

  function selectValue(event: Event): string {
    return (event.currentTarget as HTMLSelectElement).value;
  }

  function currentLook(): CreatorLook | null {
    const name = displayName.trim();
    if (name === '') {
      showMessage('Give your prospect a name first.', 'danger');
      return null;
    }
    if (validationIssues.length > 0) {
      showMessage(`This look does not validate yet: ${validationIssues.join('; ')}`, 'danger');
      return null;
    }
    return { displayName: name, appearance };
  }

  function saveLook(): void {
    const look = currentLook();
    if (look === null) return;
    displayName = look.displayName;
    if (typeof localStorage === 'undefined') {
      showMessage('Storage is unavailable in this browser — use Copy JSON instead.', 'danger');
      return;
    }
    try {
      localStorage.setItem(CREATOR_STORAGE_KEY, serializeCreatorLook(look));
      showMessage(`Saved ${look.displayName}. This exact face is what a created player will wear.`);
    } catch {
      showMessage('Could not save to this browser — use Copy JSON instead.', 'danger');
    }
  }

  async function copyLookJson(): Promise<void> {
    const look = currentLook();
    if (look === null) return;
    displayName = look.displayName;
    try {
      await navigator.clipboard.writeText(serializeCreatorLook(look));
      copied = true;
      showMessage('Look JSON copied — importable here or attachable to a created player later.');
    } catch {
      showMessage('Clipboard unavailable here — hit Save to keep this look in the browser.', 'danger');
    }
  }

  function importLook(): void {
    const result = parseAppearanceJson(importText);
    if ('error' in result) {
      showMessage(result.error, 'danger');
      return;
    }
    snapshotAppearance();
    appearance = result.appearance;
    importOpen = false;
    importText = '';
    showMessage('Appearance imported. Tweak it or save it as your look.');
  }

  function randomize(): void {
    snapshotAppearance();
    appearance = randomAppearance(`creator-${Math.random().toString(36).slice(2)}`);
    showMessage('Rolled a fresh face from the league generator.', 'info');
  }

  function resetAll(): void {
    snapshotAppearance();
    appearance = defaultAppearance();
    displayName = 'Your Prospect';
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(CREATOR_STORAGE_KEY);
      } catch {
        // Storage unavailable (private mode); the in-memory reset still applies.
      }
    }
    showMessage('Creator reset. Roll or sculpt a new face.');
  }
</script>

{#snippet featureSelect(label: string, value: string, options: readonly string[], onChange: (event: Event) => void)}
  <Select {label} {value} size="sm" onchange={onChange}>
    {#each options as option (option)}
      <option value={option}>{prettyFeatureId(option)}</option>
    {/each}
  </Select>
{/snippet}

<PageShell as="section" width="lg" padding="md">
  <PageHeader
    eyebrow="Locker · Character Creator"
    title="Build your face"
    description="Sculpt your prospect feature by feature, roll the dice for a fresh face, and save the look."
  />

  <div class="creator-grid">
    <div class="creator-preview-col">
      <Panel padding="md" aria-label="Character preview">
        <GeneratedPortrait {appearance} {displayName} framing="bust" />
        <div class="creator-badges">
          <Badge>{prettyFeatureId(appearance.hair.id)} hair</Badge>
          {#if appearance.facialHair.id !== 'none'}
            <Badge>{prettyFeatureId(appearance.facialHair.id)}</Badge>
          {/if}
          {#if appearance.glasses.id !== 'none'}
            <Badge tone="accent">{prettyFeatureId(appearance.glasses.id)}</Badge>
          {/if}
          {#if appearance.accessories.id !== 'none'}
            <Badge tone="accent">{prettyFeatureId(appearance.accessories.id)}</Badge>
          {/if}
          <Badge
            >{jerseyPresetId === 'custom' ? 'Custom kit' : `${JERSEY_PRESETS.find((p) => p.id === jerseyPresetId)?.label ?? ''} kit`}</Badge
          >
        </div>
        <TextField label="Prospect name" bind:value={displayName} maxlength={96} class="mt-4" hint="Saved with the look." />
        {#if message !== null}
          <Alert tone={messageTone} class="mt-4">{message}</Alert>
        {/if}
        {#if issues.length > 0}
          <Alert tone="danger" class="mt-4">
            Incompatible features: {issues.join('; ')}. Adjust hair or accessories to save this look.
          </Alert>
        {/if}
        <div class="creator-actions">
          <Button tone="primary" onclick={saveLook} disabled={validationIssues.length > 0}>
            <Save size={16} aria-hidden="true" /> Save look
          </Button>
          <Button onclick={undoAppearance} disabled={undoStack.length === 0} aria-label="Undo last change">
            <Undo2 size={16} aria-hidden="true" /> Undo
          </Button>
          <Button onclick={redoAppearance} disabled={redoStack.length === 0} aria-label="Redo last undone change">
            <Redo2 size={16} aria-hidden="true" /> Redo
          </Button>
          <Button onclick={randomize}>
            <Dices size={16} aria-hidden="true" /> Randomize
          </Button>
          <Button onclick={() => (resetOpen = true)}>
            <RotateCcw size={16} aria-hidden="true" /> Reset
          </Button>
        </div>
        <details class="creator-advanced">
          <summary>Advanced · copy / import look JSON</summary>
          <div class="mt-3 flex flex-wrap gap-2">
            <Button onclick={() => void copyLookJson()} disabled={validationIssues.length > 0}>
              <Copy size={16} aria-hidden="true" />
              {copied ? 'Copied!' : 'Copy JSON'}
            </Button>
            <Button onclick={() => (importOpen = !importOpen)}>
              <Upload size={16} aria-hidden="true" /> Import
            </Button>
          </div>
          {#if importOpen}
            <div class="creator-import">
              <TextField
                label="Appearance JSON"
                bind:value={importText}
                maxlength={4000}
                hint="Paste an exported appearance config or full look JSON."
              />
              <Button tone="primary" onclick={importLook} disabled={importText.trim() === ''}>
                <Download size={16} aria-hidden="true" /> Apply import
              </Button>
            </div>
          {/if}
        </details>
      </Panel>
    </div>

    <div class="creator-controls-col">
      <Panel padding="md" aria-label="Appearance controls">
        <p class="ui-label" data-tone="muted">Skin tone</p>
        <div class="creator-swatches">
          {#each SKIN_TONE_SWATCHES as swatch (swatch.hex)}
            <button
              type="button"
              class="creator-swatch"
              class:is-selected={appearance.body.color === swatch.hex}
              style={`background:${swatch.hex}`}
              title={`${prettyFeatureId(swatch.bucket)} · ${swatch.hex}`}
              aria-label={`Skin tone ${swatch.hex}`}
              onclick={() => patch({ body: { ...appearance.body, color: swatch.hex } })}
            >
              {#if appearance.body.color === swatch.hex}<Check size={14} aria-hidden="true" />{/if}
            </button>
          {/each}
        </div>

        <p class="ui-label mt-5" data-tone="muted">Hair color</p>
        <div class="creator-swatches">
          {#each HAIR_COLOR_SWATCHES as swatch (swatch.hex)}
            <button
              type="button"
              class="creator-swatch"
              class:is-selected={appearance.hair.color === swatch.hex}
              style={`background:${swatch.hex}`}
              title={`${swatch.label} · ${swatch.hex}`}
              aria-label={`Hair color ${swatch.label}`}
              onclick={() => patch({ hair: { ...appearance.hair, color: swatch.hex } })}
            >
              {#if appearance.hair.color === swatch.hex}<Check size={14} aria-hidden="true" />{/if}
            </button>
          {/each}
        </div>

        <div class="creator-form-grid mt-5">
          <div class="creator-group-head">
            <p class="ui-label" data-tone="muted">Hair</p>
            <Button size="sm" variant="chip" onclick={() => randomizeGroup('hair')}>
              <Dices size={13} aria-hidden="true" /> Roll hair
            </Button>
          </div>
          {@render featureSelect('Hairstyle', appearance.hair.id, CREATOR_HAIR_IDS, (e) =>
            patch({ hair: { ...appearance.hair, id: selectValue(e) as PlayerAppearanceConfig['hair']['id'] } }),
          )}
          {@render featureSelect('Background hair', appearance.hairBg.id, CREATOR_HAIR_BG_IDS, (e) =>
            patch({ hairBg: { id: selectValue(e) as PlayerAppearanceConfig['hairBg']['id'] } }),
          )}
          {@render featureSelect('Facial hair', appearance.facialHair.id, CREATOR_FACIAL_HAIR_IDS, (e) =>
            patch({ facialHair: { id: selectValue(e) as PlayerAppearanceConfig['facialHair']['id'] } }),
          )}
          <div class="creator-group-head">
            <p class="ui-label" data-tone="muted">Face</p>
            <Button size="sm" variant="chip" onclick={() => randomizeGroup('face')}>
              <Dices size={13} aria-hidden="true" /> Roll face
            </Button>
          </div>
          {@render featureSelect('Head shape', appearance.head.id, CREATOR_HEAD_IDS, (e) =>
            patch({ head: { ...appearance.head, id: selectValue(e) as PlayerAppearanceConfig['head']['id'] } }),
          )}
          {@render featureSelect('Eyes', appearance.eye.id, CREATOR_EYE_IDS, (e) =>
            patch({ eye: { ...appearance.eye, id: selectValue(e) as PlayerAppearanceConfig['eye']['id'] } }),
          )}
          {@render featureSelect('Eyebrows', appearance.eyebrow.id, CREATOR_EYEBROW_IDS, (e) =>
            patch({ eyebrow: { ...appearance.eyebrow, id: selectValue(e) as PlayerAppearanceConfig['eyebrow']['id'] } }),
          )}
          {@render featureSelect('Nose', appearance.nose.id, CREATOR_NOSE_IDS, (e) =>
            patch({ nose: { ...appearance.nose, id: selectValue(e) as PlayerAppearanceConfig['nose']['id'] } }),
          )}
          {@render featureSelect('Mouth', appearance.mouth.id, CREATOR_MOUTH_IDS, (e) =>
            patch({ mouth: { ...appearance.mouth, id: selectValue(e) as PlayerAppearanceConfig['mouth']['id'] } }),
          )}
          {@render featureSelect('Ears', appearance.ear.id, CREATOR_EAR_IDS, (e) =>
            patch({ ear: { ...appearance.ear, id: selectValue(e) as PlayerAppearanceConfig['ear']['id'] } }),
          )}
          <div class="creator-group-head">
            <p class="ui-label" data-tone="muted">Features &amp; accessories</p>
            <Button size="sm" variant="chip" onclick={() => randomizeGroup('extras')}>
              <Dices size={13} aria-hidden="true" /> Roll extras
            </Button>
          </div>
          {@render featureSelect('Body', appearance.body.id, CREATOR_BODY_IDS, (e) =>
            patch({ body: { ...appearance.body, id: selectValue(e) as PlayerAppearanceConfig['body']['id'] } }),
          )}
          {@render featureSelect('Glasses', appearance.glasses.id, CREATOR_GLASSES_IDS, (e) =>
            patch({ glasses: { id: selectValue(e) as PlayerAppearanceConfig['glasses']['id'] } }),
          )}
          {@render featureSelect('Accessory', appearance.accessories.id, CREATOR_ACCESSORY_IDS, (e) =>
            patch({ accessories: { id: selectValue(e) as PlayerAppearanceConfig['accessories']['id'] } }),
          )}
          {@render featureSelect('Eye lines', appearance.eyeLine.id, CREATOR_EYE_LINE_IDS, (e) =>
            patch({ eyeLine: { id: selectValue(e) as PlayerAppearanceConfig['eyeLine']['id'] } }),
          )}
          {@render featureSelect('Smile lines', appearance.smileLine.id, CREATOR_SMILE_LINE_IDS, (e) =>
            patch({ smileLine: { ...appearance.smileLine, id: selectValue(e) as PlayerAppearanceConfig['smileLine']['id'] } }),
          )}
          {@render featureSelect('Details', appearance.miscLine.id, CREATOR_MISC_LINE_IDS, (e) =>
            patch({ miscLine: { id: selectValue(e) as PlayerAppearanceConfig['miscLine']['id'] } }),
          )}
          {@render featureSelect('Jersey style', appearance.jersey.id, CREATOR_JERSEY_IDS, (e) =>
            patch({ jersey: { id: selectValue(e) as PlayerAppearanceConfig['jersey']['id'] } }),
          )}
        </div>

        <div class="creator-sliders">
          <label>
            <span>Face width ({Math.round(appearance.fatness * 100)})</span>
            <input
              type="range"
              min="0"
              max="100"
              value={Math.round(appearance.fatness * 100)}
              onpointerdown={() => (sliderStart = appearance)}
              onfocus={() => (sliderStart = appearance)}
              onchange={() => {
                if (sliderStart !== null && sliderStart !== appearance) {
                  undoStack = [...undoStack.slice(-49), sliderStart];
                  redoStack = [];
                }
                sliderStart = null;
              }}
              oninput={(e) => patch({ fatness: Number((e.currentTarget as HTMLInputElement).value) / 100 }, false)}
            />
          </label>
          <label>
            <span>Nose size ({appearance.nose.size.toFixed(2)})</span>
            <input
              type="range"
              min="60"
              max="150"
              value={Math.round(appearance.nose.size * 100)}
              onpointerdown={() => (sliderStart = appearance)}
              onfocus={() => (sliderStart = appearance)}
              onchange={() => {
                if (sliderStart !== null && sliderStart !== appearance) {
                  undoStack = [...undoStack.slice(-49), sliderStart];
                  redoStack = [];
                }
                sliderStart = null;
              }}
              oninput={(e) =>
                patch({ nose: { ...appearance.nose, size: Number((e.currentTarget as HTMLInputElement).value) / 100 } }, false)}
            />
          </label>
          <label>
            <span>Ear size ({appearance.ear.size.toFixed(2)})</span>
            <input
              type="range"
              min="40"
              max="140"
              value={Math.round(appearance.ear.size * 100)}
              onpointerdown={() => (sliderStart = appearance)}
              onfocus={() => (sliderStart = appearance)}
              onchange={() => {
                if (sliderStart !== null && sliderStart !== appearance) {
                  undoStack = [...undoStack.slice(-49), sliderStart];
                  redoStack = [];
                }
                sliderStart = null;
              }}
              oninput={(e) => patch({ ear: { ...appearance.ear, size: Number((e.currentTarget as HTMLInputElement).value) / 100 } }, false)}
            />
          </label>
        </div>

        <p class="ui-label mt-5" data-tone="muted">Kit colors</p>
        <div class="creator-kit-row">
          {#each JERSEY_PRESETS as preset (preset.id)}
            <button
              type="button"
              class="creator-kit"
              class:is-selected={jerseyPresetId === preset.id}
              title={preset.label}
              aria-label={`${preset.label} kit`}
              onclick={() => patch({ teamColors: [...preset.colors] as [string, string, string] })}
            >
              <span style={`background:${preset.colors[0]}`}></span>
              <span style={`background:${preset.colors[1]}`}></span>
              <span style={`background:${preset.colors[2]}`}></span>
              <em>{preset.label}</em>
            </button>
          {/each}
        </div>
      </Panel>
    </div>
  </div>
</PageShell>

<ConfirmDialog
  open={resetOpen}
  onOpenChange={(open) => (resetOpen = open)}
  title="Reset your look?"
  description="Your current face and name will reset, and the look saved in this browser will be removed. This cannot be undone."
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

  .creator-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    margin-top: 0.875rem;
  }

  .creator-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 1rem;
  }

  .creator-import {
    display: grid;
    gap: 0.75rem;
    margin-top: 1rem;
  }

  .creator-swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    margin-top: 0.5rem;
  }

  .creator-swatch {
    display: grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border-radius: 999px;
    border: 2px solid rgb(255 255 255 / 0.25);
    color: rgb(255 255 255 / 0.9);
    cursor: pointer;
  }

  .creator-swatch.is-selected {
    border-color: #d4f536;
    box-shadow: 0 0 0 2px rgb(212 245 54 / 0.25);
  }

  .creator-form-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 0.75rem;
  }

  .creator-group-head {
    display: flex;
    grid-column: 1 / -1;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    margin-top: 0.5rem;
  }

  .creator-advanced {
    margin-top: 1rem;
    border-top: 1px solid var(--color-line-soft, rgb(255 255 255 / 0.1));
    padding-top: 0.75rem;
  }
  .creator-advanced summary {
    min-height: 2.75rem;
    align-content: center;
    color: var(--color-muted-foreground);
    font-size: 0.8125rem;
    font-weight: 700;
    cursor: pointer;
  }

  .creator-sliders {
    display: grid;
    gap: 0.875rem;
    margin-top: 1.25rem;
  }

  .creator-sliders label {
    display: grid;
    gap: 0.35rem;
    font-size: 0.8125rem;
    font-weight: 600;
  }

  .creator-sliders input[type='range'] {
    width: 100%;
    accent-color: #d4f536;
  }

  .creator-kit-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }

  .creator-kit {
    display: grid;
    gap: 0.25rem;
    justify-items: center;
    padding: 0.5rem 0.625rem;
    border-radius: 0.75rem;
    border: 1.5px solid rgb(255 255 255 / 0.18);
    background: rgb(255 255 255 / 0.04);
    color: inherit;
    cursor: pointer;
    font-size: 0.6875rem;
    font-weight: 700;
  }

  .creator-kit span {
    display: block;
    width: 100%;
    height: 0.5rem;
    border-radius: 999px;
  }

  .creator-kit em {
    font-style: normal;
  }

  .creator-kit.is-selected {
    border-color: #d4f536;
  }
</style>
