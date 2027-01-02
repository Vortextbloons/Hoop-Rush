/**
 * Pure view-models for Classic/Sandbox arcade modes.
 * No Svelte, persistence, worker, or engine-simulation access: every helper
 * is a deterministic function of its arguments (seed generation accepts an
 * injected crypto-like source so tests stay deterministic).
 */
import {
  LINEUP_STRUCTURE,
  UNIVERSE_EDITION_FRANCHISES,
  franchiseAbbreviation,
  type ClassicDraftState,
  type FranchiseId,
  type Position,
  type SeasonDraftCandidate,
  type SeasonDraftCatalog,
  type Seed,
  type SeasonKey,
  type UniverseEditionArcadeRunState,
  type UniverseEditionArcadeSummary,
  type UniverseEditionSandboxPlacement,
  type UniverseGameResult,
  type UniverseParticipant,
} from '@hoop-rush/data-contracts';
import type { UniverseEditionSaveSummary } from '@hoop-rush/application/universe';
import { formatCompactDate, formatPlayoffFinish, formatRecord } from '../../format.ts';
import type { HistoryListItem, SaveShelfItem } from '../../components/league/types.ts';

export const SLOT_REQUIREMENTS: readonly Position[] = LINEUP_STRUCTURE;
export const SLOT_LABELS: readonly string[] = ['Point guard', 'Shooting guard', 'Small forward', 'Power forward', 'Center'];
export const DEFAULT_SEASON_KEY = '2025-26' as SeasonKey;
export type SlotIndex = 0 | 1 | 2 | 3 | 4;

/* ---------------- slots / legality ---------------- */

export function legalSlotsForPositions(positions: readonly Position[]): SlotIndex[] {
  const out: SlotIndex[] = [];
  for (let i = 0; i < 5; i += 1) {
    if (positions.includes(SLOT_REQUIREMENTS[i]!)) out.push(i as SlotIndex);
  }
  return out;
}

export function isLegalSlot(positions: readonly Position[], slotIndex: number): boolean {
  return Number.isInteger(slotIndex) && slotIndex >= 0 && slotIndex <= 4 && positions.includes(SLOT_REQUIREMENTS[slotIndex]!);
}

/** Legal slots that are also currently empty. */
export function availableLegalSlots(positions: readonly Position[], occupied: ReadonlySet<number>): SlotIndex[] {
  return legalSlotsForPositions(positions).filter((s) => !occupied.has(s));
}

/* ---------------- identity / era labels ---------------- */

export interface FranchiseIdentityView {
  franchiseId: string;
  displayName: string;
  abbreviation: string;
  conference: string;
}

export function franchiseIdentity(franchiseId: string): FranchiseIdentityView {
  const found = UNIVERSE_EDITION_FRANCHISES.find((f) => f.franchiseId === franchiseId);
  if (found) return { franchiseId, displayName: found.displayName, abbreviation: found.abbreviation, conference: found.conference };
  let abbreviation = '';
  try {
    abbreviation = franchiseAbbreviation(franchiseId as FranchiseId);
  } catch {
    abbreviation = franchiseId.slice(0, 3).toUpperCase();
  }
  return { franchiseId, displayName: franchiseId, abbreviation, conference: '' };
}

export function eraLabelOf(eraId: string, eras?: readonly { eraId: string; label: string }[] | null): string {
  const found = eras?.find((e) => e.eraId === eraId);
  return found?.label ?? eraId;
}

/* ---------------- candidates ---------------- */

export interface CandidateRow {
  candidate: SeasonDraftCandidate;
  playerVersionId: string;
  playerId: string;
  displayName: string;
  franchiseId: string;
  eraId: string;
  seasonKey: string;
  positions: readonly Position[];
  positionsLabel: string;
  overall: number;
  legalSlots: SlotIndex[];
}

export function candidateToRow(candidate: SeasonDraftCandidate): CandidateRow {
  return {
    candidate,
    playerVersionId: candidate.playerVersionId,
    playerId: candidate.playerId,
    displayName: candidate.displayName,
    franchiseId: candidate.franchiseId,
    eraId: candidate.eraId,
    seasonKey: candidate.seasonKey,
    positions: candidate.positions.playable,
    positionsLabel: candidate.positions.playable.join('/'),
    overall: candidate.summaryRatings.overallRating,
    legalSlots: legalSlotsForPositions(candidate.positions.playable),
  };
}

export type CandidateSort = 'overall' | 'name' | 'season';

export interface CandidateFilter {
  query?: string;
  franchiseId?: string | null;
  eraId?: string | null;
  position?: Position | null;
  /** Restrict to players legal for at least one of these slots. */
  forSlot?: SlotIndex | null;
  sort?: CandidateSort;
}

export function filterCandidates(rows: readonly CandidateRow[], filter: CandidateFilter = {}): CandidateRow[] {
  const q = (filter.query ?? '').trim().toLowerCase();
  const out = rows.filter((r) => {
    if (filter.franchiseId && r.franchiseId !== filter.franchiseId) return false;
    if (filter.eraId && r.eraId !== filter.eraId) return false;
    if (filter.position && !r.positions.includes(filter.position)) return false;
    if (filter.forSlot !== null && filter.forSlot !== undefined && !r.legalSlots.includes(filter.forSlot)) return false;
    if (q && !r.displayName.toLowerCase().includes(q) && !r.playerId.toLowerCase().includes(q) && !r.seasonKey.includes(q)) return false;
    return true;
  });
  const sort = filter.sort ?? 'overall';
  return out.sort((a, b) => {
    if (sort === 'name')
      return a.displayName.localeCompare(b.displayName) || b.overall - a.overall || a.playerVersionId.localeCompare(b.playerVersionId);
    if (sort === 'season') return a.seasonKey.localeCompare(b.seasonKey) || a.displayName.localeCompare(b.displayName);
    return b.overall - a.overall || a.displayName.localeCompare(b.displayName) || a.playerVersionId.localeCompare(b.playerVersionId);
  });
}

/** All sandbox candidates (every catalog row). */
export function buildCandidateRows(catalog: SeasonDraftCatalog): CandidateRow[] {
  return catalog.candidates.map(candidateToRow);
}

/**
 * Classic pool for one roll, mirroring engine buildUniverseClassicCatalog:
 * dedupe by playerId within franchise+era, earliest seasonKey then
 * playerVersionId wins.
 */
export function classicCandidatesForRoll(catalog: SeasonDraftCatalog, franchiseId: string, eraId: string): CandidateRow[] {
  const byPlayer = new Map<string, SeasonDraftCandidate>();
  for (const c of catalog.candidates) {
    if (c.franchiseId !== franchiseId || c.eraId !== eraId) continue;
    const cur = byPlayer.get(c.playerId);
    if (
      !cur ||
      c.seasonKey.localeCompare(cur.seasonKey) < 0 ||
      (c.seasonKey === cur.seasonKey && c.playerVersionId.localeCompare(cur.playerVersionId) < 0)
    ) {
      byPlayer.set(c.playerId, c);
    }
  }
  return [...byPlayer.values()].map(candidateToRow);
}

export function classicPickKey(franchiseId: string, eraId: string, playerId: string): string {
  return `${franchiseId}|${eraId}|${playerId}`;
}

/** Candidate for a classic pick (same dedupe rule as engine). */
export function candidateForClassicPick(
  catalog: SeasonDraftCatalog,
  franchiseId: string,
  eraId: string,
  playerId: string,
): CandidateRow | null {
  const row = classicCandidatesForRoll(catalog, franchiseId, eraId).find((r) => r.playerId === playerId);
  return row ?? null;
}

export function candidatesByVersion(catalog: SeasonDraftCatalog): Map<string, CandidateRow> {
  const m = new Map<string, CandidateRow>();
  for (const c of catalog.candidates) m.set(c.playerVersionId, candidateToRow(c));
  return m;
}

export function paginate<T>(
  rows: readonly T[],
  page: number,
  pageSize: number,
): { pageRows: T[]; page: number; pageCount: number; total: number } {
  const total = rows.length;
  const size = Math.max(1, pageSize);
  const pageCount = Math.max(1, Math.ceil(total / size));
  const p = Math.min(Math.max(0, page), pageCount - 1);
  return { pageRows: rows.slice(p * size, p * size + size), page: p, pageCount, total };
}

/* ---------------- classic roll / lineup ---------------- */

export interface RollPresentation {
  round: number;
  complete: boolean;
  franchiseId: string | null;
  eraId: string | null;
  franchise: FranchiseIdentityView | null;
  eraLabel: string | null;
  headline: string;
  canRerollFranchise: boolean;
  canRerollEra: boolean;
  franchiseRerollSpent: boolean;
  eraRerollSpent: boolean;
  pickCount: number;
}

export function rollPresentation(draft: ClassicDraftState, eras?: readonly { eraId: string; label: string }[] | null): RollPresentation {
  const complete = draft.status === 'complete' || draft.roll === null;
  const fid = draft.roll?.franchiseId ?? null;
  const eid = draft.roll?.eraId ?? null;
  const franchise = fid ? franchiseIdentity(fid) : null;
  const eraLabel = eid ? eraLabelOf(eid, eras) : null;
  const headline = complete ? 'Draft complete' : franchise && eraLabel ? `${franchise.displayName} · ${eraLabel}` : 'Rolling the dice…';
  return {
    round: draft.round,
    complete,
    franchiseId: fid,
    eraId: eid,
    franchise,
    eraLabel,
    headline,
    canRerollFranchise: !complete && fid !== null && !draft.rerolls.franchiseSpent,
    canRerollEra: !complete && eid !== null && !draft.rerolls.eraSpent,
    franchiseRerollSpent: draft.rerolls.franchiseSpent,
    eraRerollSpent: draft.rerolls.eraSpent,
    pickCount: draft.picks.length,
  };
}

export interface LineupSlotView {
  slotIndex: SlotIndex;
  requirement: Position;
  label: string;
  candidate: CandidateRow | null;
  playerVersionId: string | null;
  playerId: string | null;
  displayName: string | null;
}

function emptySlots(): LineupSlotView[] {
  return SLOT_REQUIREMENTS.map((req, i) => ({
    slotIndex: i as SlotIndex,
    requirement: req,
    label: SLOT_LABELS[i]!,
    candidate: null,
    playerVersionId: null,
    playerId: null,
    displayName: null,
  }));
}

export function classicLineupSlots(draft: ClassicDraftState, catalog: SeasonDraftCatalog | null): LineupSlotView[] {
  const slots = emptySlots();
  for (const pick of draft.picks) {
    const slot = slots[pick.slotIndex]!;
    const row = catalog ? candidateForClassicPick(catalog, pick.franchiseId, pick.eraId, pick.playerId) : null;
    slot.candidate = row;
    slot.playerVersionId = row?.playerVersionId ?? null;
    slot.playerId = pick.playerId;
    slot.displayName = row?.displayName ?? pick.playerId;
  }
  return slots;
}

export function sandboxLineupSlots(
  placements: readonly UniverseEditionSandboxPlacement[],
  byVersion: ReadonlyMap<string, CandidateRow>,
): LineupSlotView[] {
  const slots = emptySlots();
  for (const p of placements) {
    const slot = slots[p.slotIndex]!;
    const row = byVersion.get(p.playerVersionId) ?? null;
    slot.candidate = row;
    slot.playerVersionId = p.playerVersionId;
    slot.playerId = row?.playerId ?? null;
    slot.displayName = row?.displayName ?? p.playerVersionId;
  }
  return slots;
}

export function occupiedSlots(slots: readonly LineupSlotView[]): Set<number> {
  return new Set(slots.filter((s) => s.candidate !== null || s.playerId !== null).map((s) => s.slotIndex));
}

/* ---------------- revealed results ---------------- */

/**
 * Only results the run has actually revealed may render. Regular-season
 * user results are chronological (index = round-1) per contract; we still
 * filter by revealedThroughRound defensively so precomputed CPU scores
 * can never leak through this map.
 */
export function revealedResultMap(
  state: Pick<UniverseEditionArcadeRunState, 'userResults' | 'revealedThroughRound' | 'playoffResults' | 'revealedThroughPlayoffRound'>,
): Map<string, UniverseGameResult> {
  const m = new Map<string, UniverseGameResult>();
  for (const r of state.userResults) if (r.round <= state.revealedThroughRound) m.set(r.gameId, r);
  for (const r of state.playoffResults) if (r.phase === 'playoff' && r.round <= state.revealedThroughPlayoffRound) m.set(r.gameId, r);
  return m;
}

export function userScheduleGames(state: UniverseEditionArcadeRunState) {
  if (!state.league) return [];
  const uid = state.userTeamId;
  return state.league.schedule.filter((g) => g.isUserGame || g.homeTeamId === uid || g.awayTeamId === uid);
}

export function teamNameMapFromState(
  state: UniverseEditionArcadeRunState | null,
  summary?: UniverseEditionArcadeSummary | null,
): Map<string, string> {
  const m = new Map<string, string>(UNIVERSE_EDITION_FRANCHISES.map((f) => [f.franchiseId, f.displayName]));
  if (state?.league) for (const t of state.league.teams) m.set(t.teamId, t.displayName);
  const proj = summary?.projection;
  if (proj) for (const row of [...proj.standings.east, ...proj.standings.west]) m.set(row.teamId, row.displayName);
  return m;
}

/* ---------------- comparison / prefill ---------------- */

export function completedUserPlacements(state: UniverseEditionArcadeRunState): UniverseEditionSandboxPlacement[] {
  if (state.league) {
    const userTeam = state.league.teams.find((t) => t.isUserTeam || t.teamId === state.userTeamId);
    if (userTeam) {
      const byParticipant = new Map<string, UniverseParticipant>(userTeam.participants.map((p) => [p.participantId, p]));
      const out: UniverseEditionSandboxPlacement[] = [];
      for (const a of [...userTeam.lineup.assignments].sort((x, y) => x.slotIndex - y.slotIndex)) {
        const participant = byParticipant.get(a.playerId);
        if (participant) out.push({ playerVersionId: participant.playerVersionId, slotIndex: a.slotIndex as SlotIndex });
      }
      if (out.length === 5) return out;
    }
  }
  // Fallbacks for draft-phase states.
  if (state.draft.kind === 'sandbox') return [...state.draft.draft.placements].sort((a, b) => a.slotIndex - b.slotIndex);
  return [];
}

export interface ComparisonSetup {
  presetId: 'classic' | 'sandbox';
  runSeed: Seed;
  seasonKey: SeasonKey;
  userTeamId: FranchiseId;
  placements: UniverseEditionSandboxPlacement[];
}

/** Same runSeed + userTeam + season => same schedule/opponents/seeds for a sandbox tune run. */
export function sandboxTuneSetupFrom(state: UniverseEditionArcadeRunState): ComparisonSetup {
  return {
    presetId: 'sandbox',
    runSeed: state.runSeed,
    seasonKey: state.seasonKey,
    userTeamId: state.userTeamId,
    placements: completedUserPlacements(state),
  };
}

export function classicRerunSetupFrom(state: UniverseEditionArcadeRunState): Omit<ComparisonSetup, 'placements'> & { placements: [] } {
  return { presetId: 'classic', runSeed: state.runSeed, seasonKey: state.seasonKey, userTeamId: state.userTeamId, placements: [] };
}

/* ---------------- seeds ---------------- */

export interface CryptoLike {
  getRandomValues?: (arr: Uint8Array) => Uint8Array;
  randomUUID?: () => string;
}

export function hexFromBytes(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 32-hex run seed from injected crypto; falls back to randomUUID, then to an injected/default random source. */
export function generateRunSeed(
  cryptoLike: CryptoLike | undefined = (globalThis as { crypto?: CryptoLike }).crypto,
  fallbackRandom: () => number = Math.random,
): Seed {
  if (cryptoLike?.getRandomValues) {
    const bytes = new Uint8Array(16);
    cryptoLike.getRandomValues(bytes);
    return hexFromBytes(bytes) as Seed;
  }
  if (cryptoLike?.randomUUID) {
    const hex = cryptoLike.randomUUID().replace(/-/g, '').slice(0, 32);
    if (/^[0-9a-f]{16,64}$/.test(hex)) return hex as Seed;
  }
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(fallbackRandom() * 256) & 0xff;
  return hexFromBytes(bytes) as Seed;
}

/* ---------------- summaries / shelf / history ---------------- */

export function phaseLabelOf(checkpoint: string, phase?: string): string {
  if (phase === 'draft') return 'Draft';
  if (phase === 'regular-season') return 'Regular season';
  if (phase === 'playoffs') return 'Playoffs';
  if (phase === 'complete') return 'Season complete';
  switch (checkpoint) {
    case 'draft':
      return 'Draft';
    case 'preseason':
      return 'Preseason';
    case 'regular-season':
      return 'Regular season';
    case 'playoffs':
      return 'Playoffs';
    case 'complete':
      return 'Season complete';
    default:
      return checkpoint;
  }
}

export type ArcadePresetId = 'classic' | 'sandbox' | 'havoc';

export function presetLabel(preset: string): string {
  if (preset === 'classic') return 'Classic';
  if (preset === 'sandbox') return 'Sandbox';
  if (preset === 'havoc') return 'Havoc';
  return preset;
}

export function saveSummaryToShelfItem(s: UniverseEditionSaveSummary, activeRunId: string | null): SaveShelfItem {
  const progress =
    s.checkpoint === 'complete'
      ? 1
      : s.checkpoint === 'playoffs'
        ? 0.9
        : s.revealedThroughRound !== undefined
          ? Math.min(0.89, s.revealedThroughRound / 82)
          : undefined;
  return {
    runId: s.runId,
    name: s.name,
    kind: presetLabel(s.kind),
    presetId: s.presetId,
    phaseLabel: phaseLabelOf(s.checkpoint),
    teamLabel: s.teamDisplayName ?? (s.userTeamId ? franchiseIdentity(s.userTeamId).displayName : null),
    seasonLabel: s.seasonKey ?? null,
    record: s.userRecord ? formatRecord(s.userRecord.wins, s.userRecord.losses) : null,
    updatedAtLabel: formatCompactDate(s.updatedAtIso),
    isActive: s.runId === activeRunId,
    checkpoint: s.checkpoint,
    progress,
  };
}

export interface ResultSummaryView {
  recordLabel: string;
  finishLabel: string;
  championLabel: string | null;
  headline: string;
  isChampion: boolean;
}

export function resultSummaryOf(
  summary: UniverseEditionArcadeSummary | null,
  state: UniverseEditionArcadeRunState | null,
): ResultSummaryView {
  const wins = summary?.userRecord.wins ?? 0;
  const losses = summary?.userRecord.losses ?? 0;
  const proj = summary?.projection;
  // 'in-progress' is stage-dependent: regular season vs. live playoffs.
  const finish = !proj
    ? '—'
    : proj.history.userPlayoffFinish === 'in-progress'
      ? proj.revealedThroughRound < 82
        ? 'Season in progress'
        : 'Playoffs in progress'
      : formatPlayoffFinish(proj.history.userPlayoffFinish);
  const championId = proj?.history.championTeamId ?? proj?.playoffs.championTeamId ?? null;
  const championLabel = championId
    ? (proj?.history.championDisplayName ?? teamNameMapFromState(state, summary).get(championId) ?? championId)
    : null;
  const userId = state?.userTeamId ?? summary?.userTeamId ?? null;
  const isChampion = championId !== null && userId !== null && championId === userId;
  const recordLabel = formatRecord(wins, losses);
  const headline = isChampion
    ? 'Champion'
    : championLabel
      ? `${finish} · Champion: ${championLabel}`
      : finish !== '—'
        ? finish
        : 'Season in progress';
  return { recordLabel, finishLabel: finish, championLabel, headline, isChampion };
}

export function historyItemFromSummary(s: UniverseEditionSaveSummary): HistoryListItem {
  const team = s.teamDisplayName ?? (s.userTeamId ? franchiseIdentity(s.userTeamId).displayName : 'Team');
  return {
    id: s.runId,
    modeLabel: presetLabel(s.kind),
    title: s.name,
    teamLabel: team,
    franchiseId: s.userTeamId ?? null,
    abbreviation: s.userTeamId ? franchiseIdentity(s.userTeamId).abbreviation : null,
    record: s.userRecord ? formatRecord(s.userRecord.wins, s.userRecord.losses) : undefined,
    resultLabel: s.headline ?? 'Complete',
    dateLabel: formatCompactDate(s.completedAtIso ?? s.updatedAtIso),
  };
}

export function defaultRunName(preset: ArcadePresetId, teamDisplayName?: string | null): string {
  const label = presetLabel(preset);
  return teamDisplayName ? `${label} · ${teamDisplayName}` : label;
}
