import { UNIVERSE_SETUP_KINDS, universeSetupSchema } from '@hoop-rush/data-contracts';
import type { UniverseSetup } from '@hoop-rush/data-contracts';
import type { UniverseSaveSummary } from '@hoop-rush/application/franchise-universe';
import type { UniverseKind } from './universe-types.js';

export const UNIVERSE_KINDS: readonly UniverseKind[] = UNIVERSE_SETUP_KINDS;

export const UNIVERSE_KIND_LABELS: Record<UniverseKind, string> = {
  franchise: 'Franchise',
  'hot-seat': 'Hot Seat',
  'fantasy-draft': 'Fantasy Draft',
};

export const UNIVERSE_KIND_BLURBS: Record<UniverseKind, string> = {
  franchise:
    'Pick any season and any team. Build a dynasty on your own clock — no owner deadline, no script.',
  'hot-seat':
    'Four pressure-cooker eras on a four-season clock. Survive the owner reviews or get fired trying.',
  'fantasy-draft':
    'Draft any players from a season onto your chosen team and run the year with your roster.',
};

/** Parse a `?variant=` deep-link value into a franchise-universe kind (null = default). */
export function parseUniverseVariant(value: string | null | undefined): UniverseKind | null {
  if (value === null || value === undefined) return null;
  const normalized = value.trim().toLowerCase();
  return (UNIVERSE_KINDS as readonly string[]).includes(normalized)
    ? (normalized as UniverseKind)
    : null;
}

/** A short display label for a saved slot, e.g. "Franchise · 2012-13". */
export function slotMetaLabel(slot: UniverseSaveSummary): string {
  const parts = [UNIVERSE_KIND_LABELS[slot.kind], slot.seasonKey];
  return parts.filter((part) => part.length > 0).join(' · ');
}

/** Sensible default save name for a setup the player has not named yet. */
export function defaultSaveName(setup: UniverseSetup, teamName?: string): string {
  switch (setup.kind) {
    case 'franchise':
    case 'fantasy-draft': {
      const team = teamName?.trim();
      return team !== undefined && team.length > 0
        ? `${team} ${setup.seasonKey}`
        : `${UNIVERSE_KIND_LABELS[setup.kind]} ${setup.seasonKey}`;
    }
    case 'hot-seat': {
      const team = teamName?.trim();
      return team !== undefined && team.length > 0
        ? `${team} — ${UNIVERSE_KIND_LABELS[setup.kind]}`
        : UNIVERSE_KIND_LABELS[setup.kind];
    }
  }
}

/** Trim and cap a player-entered save name; empty falls back to the default. */
export function resolveSaveName(
  entered: string | null | undefined,
  setup: UniverseSetup,
  teamName?: string,
): string {
  const trimmed = (entered ?? '').trim().replace(/\s+/g, ' ').slice(0, 48);
  return trimmed.length > 0 ? trimmed : defaultSaveName(setup, teamName);
}

export type UniverseSetupValidation =
  | { readonly ok: true; readonly setup: UniverseSetup }
  | { readonly ok: false; readonly message: string };

/**
 * Validate a setup gathered by a setup component against the data-contracts
 * schema before dispatch. Returns the parsed (branded) setup on success.
 */
export function validateUniverseSetup(setup: unknown): UniverseSetupValidation {
  const parsed = universeSetupSchema.safeParse(setup);
  if (parsed.success) return { ok: true, setup: parsed.data };
  const issue = parsed.error.issues[0];
  return {
    ok: false,
    message: issue === undefined ? 'That setup is incomplete.' : issue.message,
  };
}

export function isValidUniverseSetup(setup: unknown): boolean {
  return validateUniverseSetup(setup).ok;
}
