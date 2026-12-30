import { MYNBA_SETUP_KINDS, myNbaSetupSchema } from '@hoop-rush/data-contracts';
import type { MyNbaSetup } from '@hoop-rush/data-contracts';
import type { MyNbaSaveSummary } from '@hoop-rush/application/hot-seat';
import type { MyNbaKind } from './my-nba-types.js';

export const MYNBA_KINDS: readonly MyNbaKind[] = MYNBA_SETUP_KINDS;

export const MYNBA_KIND_LABELS: Record<MyNbaKind, string> = {
  franchise: 'Franchise',
  'hot-seat': 'Hot Seat',
  historical: 'Historical',
  'fantasy-draft': 'Fantasy Draft',
};

export const MYNBA_KIND_BLURBS: Record<MyNbaKind, string> = {
  franchise:
    'Pick any season and any team. Build a dynasty on your own clock — no owner deadline, no script.',
  'hot-seat':
    'Four pressure-cooker eras on a four-season clock. Survive the owner reviews or get fired trying.',
  historical: 'One real season, compared against what actually happened. Rewrite the ending.',
  'fantasy-draft':
    'Draft any players from a season onto your chosen team and run the year with your roster.',
};

/** Parse a `?variant=` deep-link value into a franchise-universe kind (null = default). */
export function parseMyNbaVariant(value: string | null | undefined): MyNbaKind | null {
  if (value === null || value === undefined) return null;
  const normalized = value.trim().toLowerCase();
  return (MYNBA_KINDS as readonly string[]).includes(normalized) ? (normalized as MyNbaKind) : null;
}

/** A short display label for a saved slot, e.g. "Franchise · 2012-13". */
export function slotMetaLabel(slot: MyNbaSaveSummary): string {
  const parts = [MYNBA_KIND_LABELS[slot.kind], slot.seasonKey];
  return parts.filter((part) => part.length > 0).join(' · ');
}

/** Sensible default save name for a setup the player has not named yet. */
export function defaultSaveName(setup: MyNbaSetup, teamName?: string): string {
  switch (setup.kind) {
    case 'franchise':
    case 'fantasy-draft': {
      const team = teamName?.trim();
      return team !== undefined && team.length > 0
        ? `${team} ${setup.seasonKey}`
        : `${MYNBA_KIND_LABELS[setup.kind]} ${setup.seasonKey}`;
    }
    case 'hot-seat':
    case 'historical': {
      const team = teamName?.trim();
      return team !== undefined && team.length > 0
        ? `${team} — ${MYNBA_KIND_LABELS[setup.kind]}`
        : MYNBA_KIND_LABELS[setup.kind];
    }
  }
}

/** Trim and cap a player-entered save name; empty falls back to the default. */
export function resolveSaveName(
  entered: string | null | undefined,
  setup: MyNbaSetup,
  teamName?: string,
): string {
  const trimmed = (entered ?? '').trim().replace(/\s+/g, ' ').slice(0, 48);
  return trimmed.length > 0 ? trimmed : defaultSaveName(setup, teamName);
}

export type MyNbaSetupValidation =
  | { readonly ok: true; readonly setup: MyNbaSetup }
  | { readonly ok: false; readonly message: string };

/**
 * Validate a setup gathered by a setup component against the data-contracts
 * schema before dispatch. Returns the parsed (branded) setup on success.
 */
export function validateMyNbaSetup(setup: unknown): MyNbaSetupValidation {
  const parsed = myNbaSetupSchema.safeParse(setup);
  if (parsed.success) return { ok: true, setup: parsed.data };
  const issue = parsed.error.issues[0];
  return {
    ok: false,
    message: issue === undefined ? 'That setup is incomplete.' : issue.message,
  };
}

export function isValidMyNbaSetup(setup: unknown): boolean {
  return validateMyNbaSetup(setup).ok;
}
