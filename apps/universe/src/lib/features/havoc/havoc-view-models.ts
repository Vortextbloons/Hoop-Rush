/**
 * Pure view-models for Hoop Havoc. No Svelte, persistence, worker, or
 * simulation access: every helper is a deterministic function of its
 * arguments. Mutation rule definitions are passed in by the caller (the
 * route wires the engine catalog); without them names fall back to a
 * title-cased mutation id and effects come from the card's own
 * source-vs-effective profile diff.
 */
import {
  LINEUP_STRUCTURE,
  type FranchiseId,
  type HavocDraftCard,
  type HavocDraftState,
  type HavocMutationDefinition,
  type HavocMutationEntry,
  type HavocProfileOperation,
  type HavocTier,
  type Position,
  type Seed,
  type UniverseEditionArcadeRunState,
  type UniverseEditionArcadeSummary,
  type UniverseEditionHavocComparison,
  type UniverseEditionHavocComparisonStatus,
} from '@hoop-rush/data-contracts';
import { SLOT_LABELS, eraLabelOf, franchiseIdentity } from '../arcade/arcade-view-models.ts';

export { SLOT_LABELS };
export const HAVOC_SLOT_REQUIREMENTS: readonly Position[] = LINEUP_STRUCTURE;
export const HAVOC_DRAFT_ROUNDS = 5;

export type MutationDefinitionInput = ReadonlyMap<string, HavocMutationDefinition> | readonly HavocMutationDefinition[] | null | undefined;

function definitionMap(input: MutationDefinitionInput): ReadonlyMap<string, HavocMutationDefinition> {
  if (!input) return new Map();
  if (typeof (input as ReadonlyMap<string, HavocMutationDefinition>).get === 'function') {
    return input as ReadonlyMap<string, HavocMutationDefinition>;
  }
  return new Map((input as readonly HavocMutationDefinition[]).map((d) => [d.mutationId, d]));
}

/* ---------------- labels ---------------- */

export function mutationTitle(mutationId: string): string {
  return mutationId
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function tierLabel(tier: HavocTier | number): string {
  return `Tier ${tier}`;
}

export function formatSigned(value: number): string {
  if (value > 0) return `+${value}`;
  if (value < 0) return `${value}`;
  return '0';
}

export function formatSignedPerGame(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return rounded > 0 ? `+${rounded.toFixed(1)}` : rounded.toFixed(1);
}

function fieldLabel(field: string): string {
  const spaced = field.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

/** Human-readable effect of one mutation profile operation. */
export function formatProfileOperation(op: HavocProfileOperation): string {
  switch (op.op) {
    case 'raise-rating':
      return `Raises ${fieldLabel(op.field)} to ${op.value}`;
    case 'raise-tendency':
      return `Raises ${fieldLabel(op.field)} tendency to ${op.value}`;
    case 'cap-rating':
      return `Caps ${fieldLabel(op.field)} at ${op.value}`;
    case 'cap-tendency':
      return `Caps ${fieldLabel(op.field)} tendency at ${op.value}`;
    case 'add-rating':
      return `${formatSigned(op.value)} ${fieldLabel(op.field)}`;
    case 'add-tendency':
      return `${formatSigned(op.value)} ${fieldLabel(op.field)} tendency`;
    case 'height-add':
      return `Adds ${op.minInches}–${op.maxInches} in of height`;
    case 'height-set':
      return `Sets height to ${op.inches} in`;
    case 'height-subtract':
      return `Subtracts ${op.inches} in of height`;
    case 'reach-add':
      return `Adds ${op.inches} in of effective reach`;
    case 'set-rating':
      return `Sets ${fieldLabel(op.field)} to ${op.value}`;
    case 'shift-extreme-ratings':
      return `Best ratings ${formatSigned(op.bestDelta)}, worst ${formatSigned(op.worstDelta)}`;
    case 'set-category-ratings':
      return `Sets specialist-category ratings to ${op.value}`;
    case 'add-outside-category-ratings':
      return `${formatSigned(op.value)} to ratings outside the specialist category`;
    case 'add-category-tendencies':
      return `${formatSigned(op.value)} to specialist-category tendencies`;
  }
}

/* ---------------- mutations ---------------- */

export interface MutationView {
  mutationId: string;
  name: string;
  description: string;
  downside: string;
  tier: HavocTier;
  tierLabel: string;
  /** Sampled detail baked into this card entry, when the mutation has one. */
  detail: string | null;
  effects: readonly string[];
}

export function mutationToView(entry: HavocMutationEntry, definitions?: MutationDefinitionInput): MutationView {
  const definition = definitionMap(definitions).get(entry.mutationId);
  let detail: string | null = null;
  if (entry.mutationId === 'growth-spurt' && entry.sampledHeightDelta !== undefined) {
    detail = `+${entry.sampledHeightDelta} in height on this card`;
  } else if (entry.mutationId === 'the-specialist' && entry.specialistCategory) {
    detail = `${fieldLabel(entry.specialistCategory)} specialist on this card`;
  }
  return {
    mutationId: entry.mutationId,
    name: definition?.name ?? mutationTitle(entry.mutationId),
    description: definition?.description ?? '',
    downside: definition?.downside ?? '',
    tier: definition?.tier ?? 1,
    tierLabel: tierLabel(definition?.tier ?? 1),
    detail,
    effects: definition ? definition.operations.map(formatProfileOperation) : [],
  };
}

export function mutationNames(mutationIds: readonly string[], definitions?: MutationDefinitionInput): string[] {
  const map = definitionMap(definitions);
  return mutationIds.map((id) => map.get(id)?.name ?? mutationTitle(id));
}

/** Headline effect line for a mutation entry on a specific card. */
export function mutationEffectsLabel(entry: HavocMutationEntry, definitions?: MutationDefinitionInput): string {
  const view = mutationToView(entry, definitions);
  const parts = [view.detail, ...view.effects].filter((p): p is string => Boolean(p));
  return parts.join('; ');
}

/* ---------------- cards ---------------- */

export interface StatChangeView {
  label: string;
  delta: number;
  kind: 'rating' | 'tendency' | 'height';
}

/**
 * Source-vs-effective profile diff for one card: the mutation package's
 * net effect on ratings, tendencies, and height, largest first.
 */
export function effectiveStatChanges(card: HavocDraftCard): StatChangeView[] {
  const changes: StatChangeView[] = [];
  const sourceRatings = card.source.profile.ratings as unknown as Record<string, number>;
  const effectiveRatings = card.effective.ratings as unknown as Record<string, number>;
  for (const [field, value] of Object.entries(effectiveRatings)) {
    const delta = value - (sourceRatings[field] ?? value);
    if (delta !== 0) changes.push({ label: fieldLabel(field), delta, kind: 'rating' });
  }
  const sourceTendencies = card.source.profile.tendencies as unknown as Record<string, number>;
  const effectiveTendencies = card.effective.tendencies as unknown as Record<string, number>;
  for (const [field, value] of Object.entries(effectiveTendencies)) {
    const delta = Math.round((value - (sourceTendencies[field] ?? value)) * 10) / 10;
    if (delta !== 0) changes.push({ label: `${fieldLabel(field)} tendency`, delta, kind: 'tendency' });
  }
  const heightDelta = card.effective.physical.heightInches - card.effective.physical.baselineHeightInches;
  if (heightDelta !== 0) changes.push({ label: 'Height', delta: heightDelta, kind: 'height' });
  return changes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.label.localeCompare(b.label));
}

export interface CardView {
  card: HavocDraftCard;
  cardId: string;
  offerId: string;
  displayName: string;
  nickname: string;
  playerId: string;
  playerVersionId: string | null;
  positionsLabel: string;
  seasonLabel: string | null;
  eraLabel: string | null;
  franchiseLabel: string | null;
  overall: number;
  tier: HavocTier;
  tierLabel: string;
  slot: Position;
  mutations: MutationView[];
  mutationNames: string[];
  statChanges: StatChangeView[];
  heightLabel: string;
}

export function cardToView(
  card: HavocDraftCard,
  definitions?: MutationDefinitionInput,
  eras?: readonly { eraId: string; label: string }[] | null,
): CardView {
  const source = card.source;
  return {
    card,
    cardId: card.cardId,
    offerId: card.offerId,
    displayName: source.displayName,
    nickname: card.nickname,
    playerId: source.playerId,
    playerVersionId: source.playerVersionId,
    positionsLabel: source.positions.join('/'),
    seasonLabel: source.seasonKey,
    eraLabel: source.eraId ? eraLabelOf(source.eraId, eras) : null,
    franchiseLabel: source.franchiseId ? franchiseIdentity(source.franchiseId).displayName : null,
    overall: source.originalOverall,
    tier: card.tier,
    tierLabel: tierLabel(card.tier),
    slot: card.slot,
    mutations: card.mutations.map((entry) => mutationToView(entry, definitions)),
    mutationNames: mutationNames(
      card.mutations.map((entry) => entry.mutationId),
      definitions,
    ),
    statChanges: effectiveStatChanges(card),
    heightLabel:
      card.effective.physical.heightInches !== card.effective.physical.baselineHeightInches
        ? `${card.effective.physical.baselineHeightInches}→${card.effective.physical.heightInches} in`
        : `${card.effective.physical.heightInches} in`,
  };
}

export function statChangesLabel(card: HavocDraftCard, max = 4): string {
  const changes = effectiveStatChanges(card).slice(0, max);
  if (changes.length === 0) return 'No net stat change';
  return changes.map((c) => `${c.label} ${formatSigned(c.delta)}`).join(' · ');
}

/* ---------------- draft ---------------- */

export interface DraftView {
  draft: HavocDraftState;
  round: number;
  slot: Position;
  slotLabel: string;
  roundLabel: string;
  headline: string;
  complete: boolean;
  canReroll: boolean;
  rerollUsed: boolean;
  pickCount: number;
  canLock: boolean;
  cards: CardView[];
}

export function draftToView(
  draft: HavocDraftState,
  definitions?: MutationDefinitionInput,
  eras?: readonly { eraId: string; label: string }[] | null,
): DraftView {
  const complete = draft.status === 'complete';
  const slotIndex = Math.min(HAVOC_DRAFT_ROUNDS - 1, Math.max(0, draft.picks.length));
  const slotLabel = SLOT_LABELS[slotIndex] ?? draft.slot;
  return {
    draft,
    round: draft.round,
    slot: draft.slot,
    slotLabel,
    roundLabel: `Round ${draft.round} of ${HAVOC_DRAFT_ROUNDS}`,
    headline: complete ? 'Draft complete — lock your mutants' : `Round ${draft.round} of ${HAVOC_DRAFT_ROUNDS} · pick a ${draft.slot}`,
    complete,
    canReroll: !complete && !draft.rerollUsed,
    rerollUsed: draft.rerollUsed,
    pickCount: draft.picks.length,
    canLock: complete && draft.picks.length === HAVOC_DRAFT_ROUNDS,
    cards: draft.cards.map((card) => cardToView(card, definitions, eras)),
  };
}

export interface HavocSlotView {
  slotIndex: number;
  requirement: Position;
  label: string;
  card: CardView | null;
  nickname: string | null;
  mutationNames: string[];
}

export function havocLineupSlots(
  draft: HavocDraftState,
  definitions?: MutationDefinitionInput,
  eras?: readonly { eraId: string; label: string }[] | null,
): HavocSlotView[] {
  const slots: HavocSlotView[] = HAVOC_SLOT_REQUIREMENTS.map((req, i) => ({
    slotIndex: i,
    requirement: req,
    label: SLOT_LABELS[i] ?? req,
    card: null,
    nickname: null,
    mutationNames: [],
  }));
  for (const pick of draft.picks) {
    const slot = slots[pick.pickOrdinal];
    if (!slot) continue;
    const view = cardToView(pick.card, definitions, eras);
    slot.card = view;
    slot.nickname = view.nickname;
    slot.mutationNames = view.mutationNames;
  }
  return slots;
}

/* ---------------- locked league identity ---------------- */

export interface MutatedFiveEntry {
  slotIndex: number;
  slot: Position;
  displayName: string;
  mutationIds: string[];
  mutationNames: string[];
}

export function mutatedFiveFromState(
  state: UniverseEditionArcadeRunState | null,
  definitions?: MutationDefinitionInput,
): MutatedFiveEntry[] {
  if (!state?.league) return [];
  const userTeam = state.league.teams.find((t) => t.isUserTeam || t.teamId === state.userTeamId);
  if (!userTeam) return [];
  const byId = new Map(userTeam.participants.map((p) => [p.participantId, p]));
  const out: MutatedFiveEntry[] = [];
  for (const assignment of [...userTeam.lineup.assignments].sort((a, b) => a.slotIndex - b.slotIndex)) {
    const participant = byId.get(assignment.playerId);
    if (!participant) continue;
    const ids = [...((participant as { mutationIds?: readonly string[] }).mutationIds ?? [])];
    out.push({
      slotIndex: assignment.slotIndex,
      slot: HAVOC_SLOT_REQUIREMENTS[assignment.slotIndex] ?? (assignment.playerId as Position),
      displayName: participant.displayName,
      mutationIds: ids,
      mutationNames: mutationNames(ids, definitions),
    });
  }
  return out;
}

/* ---------------- power-off comparison ---------------- */

export interface HavocComparisonSource {
  status: UniverseEditionHavocComparisonStatus;
  comparison: UniverseEditionHavocComparison | null;
}

export function havocComparisonSource(
  state: UniverseEditionArcadeRunState | null,
  summary?: UniverseEditionArcadeSummary | null,
): HavocComparisonSource | null {
  const havoc = state?.havoc ?? summary?.havoc;
  if (!havoc) return null;
  return { status: havoc.comparisonStatus, comparison: havoc.comparison };
}

export function comparisonStatusLabel(status: UniverseEditionHavocComparisonStatus): string {
  if (status === 'complete') return 'Comparison complete';
  if (status === 'unavailable') return 'Comparison unavailable for this run';
  return 'Power-off comparison not run yet';
}

/** The baseline can only run once all 82 regular-season games are revealed. */
export function canRunComparison(state: UniverseEditionArcadeRunState | null): boolean {
  return state !== null && state.revealedThroughRound >= 82 && (state.havoc?.comparisonStatus ?? 'not-started') === 'not-started';
}

export function perGame(total: number, gamesPlayed: number): string {
  if (gamesPlayed <= 0) return '—';
  return (total / gamesPlayed).toFixed(1);
}

export interface ParticipantComparisonView {
  slotIndex: number;
  slot: string;
  displayName: string;
  mutationNames: string[];
  gamesPlayed: number;
  ppgMutated: string;
  ppgBaseline: string;
  deltaPpg: string;
  rpgMutated: string;
  rpgBaseline: string;
  deltaRpg: string;
  apgMutated: string;
  apgBaseline: string;
  deltaApg: string;
  pointsDelta: number;
}

export interface ComparisonView {
  status: UniverseEditionHavocComparisonStatus;
  statusLabel: string;
  canRun: boolean;
  isComplete: boolean;
  gamesCount: number;
  mutatedRecord: string;
  baselineRecord: string;
  mutatedDifferential: number;
  baselineDifferential: number;
  winsDelta: number;
  winsDeltaLabel: string;
  differentialDelta: number;
  differentialDeltaLabel: string;
  mutatedWinBaselineLoss: number;
  baselineWinMutatedLoss: number;
  participants: ParticipantComparisonView[];
}

function participantToView(
  entry: UniverseEditionHavocComparison['participants'][number],
  definitions?: MutationDefinitionInput,
): ParticipantComparisonView {
  const gp = entry.mutated.gamesPlayed;
  return {
    slotIndex: entry.slotIndex,
    slot: entry.slot,
    displayName: entry.displayName,
    mutationNames: mutationNames(entry.mutationIds, definitions),
    gamesPlayed: gp,
    ppgMutated: perGame(entry.mutated.points, gp),
    ppgBaseline: perGame(entry.baseline.points, entry.baseline.gamesPlayed),
    deltaPpg: formatSignedPerGame(entry.deltas.points / Math.max(1, gp)),
    rpgMutated: perGame(entry.mutated.rebounds.total, gp),
    rpgBaseline: perGame(entry.baseline.rebounds.total, entry.baseline.gamesPlayed),
    deltaRpg: formatSignedPerGame(entry.deltas.rebounds.total / Math.max(1, gp)),
    apgMutated: perGame(entry.mutated.assists, gp),
    apgBaseline: perGame(entry.baseline.assists, entry.baseline.gamesPlayed),
    deltaApg: formatSignedPerGame(entry.deltas.assists / Math.max(1, gp)),
    pointsDelta: entry.deltas.points,
  };
}

export function comparisonToView(
  source: HavocComparisonSource | null,
  state: UniverseEditionArcadeRunState | null,
  definitions?: MutationDefinitionInput,
): ComparisonView {
  const status: UniverseEditionHavocComparisonStatus = source?.status ?? 'not-started';
  const comparison = source?.comparison ?? null;
  const participants = comparison
    ? [...comparison.participants].sort((a, b) => a.slotIndex - b.slotIndex).map((entry) => participantToView(entry, definitions))
    : [];
  return {
    status,
    statusLabel: comparisonStatusLabel(status),
    canRun: canRunComparison(state),
    isComplete: status === 'complete' && comparison !== null,
    gamesCount: comparison?.games.length ?? 0,
    mutatedRecord: comparison ? `${comparison.mutated.wins}-${comparison.mutated.losses}` : '—',
    baselineRecord: comparison ? `${comparison.baseline.wins}-${comparison.baseline.losses}` : '—',
    mutatedDifferential: comparison?.mutated.differential ?? 0,
    baselineDifferential: comparison?.baseline.differential ?? 0,
    winsDelta: comparison?.winsDelta ?? 0,
    winsDeltaLabel: comparison ? formatSigned(comparison.winsDelta) : '—',
    differentialDelta: comparison?.differentialDelta ?? 0,
    differentialDeltaLabel: comparison ? formatSigned(comparison.differentialDelta) : '—',
    mutatedWinBaselineLoss: comparison?.games.filter((g) => g.flips.mutatedWinBaselineLoss).length ?? 0,
    baselineWinMutatedLoss: comparison?.games.filter((g) => g.flips.baselineWinMutatedLoss).length ?? 0,
    participants,
  };
}

/* ---------------- preset / path / seed helpers ---------------- */

export function isHavocState(state: UniverseEditionArcadeRunState | null | undefined): boolean {
  return state?.presetId === 'havoc' && state.draft.kind === 'havoc';
}

export function havocDraftOf(state: UniverseEditionArcadeRunState | null | undefined): HavocDraftState | null {
  return isHavocState(state) && state ? (state.draft as { draft: HavocDraftState }).draft : null;
}

export function havocRunPath(runId: string): string {
  return `/havoc?runId=${encodeURIComponent(runId)}`;
}

const SEED_PATTERN = /^[0-9a-f]{16,64}$/i;

/** Trim user seed input; empty means "roll a fresh seed". */
export function normalizeSeedInput(raw: string): Seed | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.toLowerCase() as Seed;
}

export function seedInputError(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return SEED_PATTERN.test(trimmed) ? null : 'Seeds are 16–64 hex characters (0–9, a–f), or leave blank to roll one.';
}

export function franchiseLabelOf(userTeamId: string | null | undefined): string {
  return userTeamId ? franchiseIdentity(userTeamId as FranchiseId).displayName : 'Seeded franchise';
}
