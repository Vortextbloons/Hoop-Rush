import type {
  FranchiseId,
  UniverseDraftBoardEntry,
  UniverseDraftBoardView,
  UniverseDraftPickResult,
  UniverseScoutReport,
  UniverseState,
  Position,
} from '@hoop-rush/data-contracts';
import { ownerAbbrOf } from './universe-presentation-teams.ts';

export type PositionFilter = 'ALL' | Position;

type TeamIdentityLike = Parameters<typeof ownerAbbrOf>[1];

export function filterDraftProspects(
  entries: readonly UniverseDraftBoardEntry[],
  search: string,
  position: PositionFilter,
): UniverseDraftBoardEntry[] {
  const query = search.trim().toLowerCase();
  return entries.filter((entry) => {
    if (entry.drafted) return false;
    if (position !== 'ALL' && entry.scouted.primaryPosition !== position) return false;
    if (query !== '' && !entry.scouted.displayName.toLowerCase().includes(query)) return false;
    return true;
  });
}

export function selectDraftProspect(
  entries: readonly UniverseDraftBoardEntry[],
  selectedProspectId: string | null,
  filteredProspects: readonly UniverseDraftBoardEntry[],
): UniverseDraftBoardEntry | null {
  if (selectedProspectId !== null) {
    const chosen = entries.find((entry) => entry.scouted.prospectId === selectedProspectId && !entry.drafted);
    if (chosen !== undefined) return chosen;
  }
  return filteredProspects[0] ?? null;
}

export function draftSlotForPick(draftBoard: Pick<UniverseDraftBoardView, 'order'>, pickNumber: number | null) {
  if (pickNumber === null) return null;
  return draftBoard.order.find((slot) => slot.pickNumber === pickNumber) ?? null;
}

export function userPickCountOf(draftBoard: Pick<UniverseDraftBoardView, 'picks'>, userTeamId: string): number {
  return draftBoard.picks.filter((pick) => pick.teamId === userTeamId).length;
}

export function scoutingLabel(scoutingLevel: string, workedOut: boolean): string {
  if (workedOut || scoutingLevel === 'full-workout') return 'Full workout';
  if (scoutingLevel === 'unscouted') return 'Unscouted';
  return 'Basic scouting';
}

const SCOUT_STRENGTH_LINES: Readonly<Record<string, readonly string[]>> = {
  'Finishing at the rim': ['Comfortable finishing through contact in traffic', 'Finishes plays he has no business finishing'],
  'Speed in transition': ['Gets downhill in a hurry', 'Pushes the pace before defenses set'],
  'Three-point range': ['Defenses respect the shot from the moment he crosses half court', 'Gravity from deep'],
  'Passing vision': ['Sees openings before defenders do', 'Manipulates help with his eyes'],
  'Ball pressure': ['Picks ball-handlers up and makes them hurry', 'Turns defense into offense with deflections'],
  'Shot blocking': ['Protects the rim without fouling everything in sight'],
  'Defensive rebounding': ['Ends possessions and starts breaks'],
  'Physical strength': ['Battles for position and holds it'],
  Explosiveness: ['Above-the-rim athlete in the open floor'],
  'Ball handling': ['Gets to his spots without screen help'],
  'Midrange pull-up': ['The pull-up game is already real'],
  'Court vision': ['Reads rotations a beat early from the weak side'],
};

const SCOUT_WEAKNESS_LINES: Readonly<Record<string, readonly string[]>> = {
  'Finishing at the rim': ['Struggles to complete plays at the rim', 'Finishing through contact is the swing area'],
  'Three-point range': ['Defenders will feel comfortable going under screens', 'The jumper still has to travel'],
  'Ball handling': ['The handle gets loose against pressure', 'Creates separation only one way'],
  'Passing vision': ['Rarely creates his own look when the first read is gone'],
  'Speed in transition': ['Vulnerable in space on defense'],
  'Physical strength': ['Can get moved underneath by bigger bodies'],
  'Defensive rebounding': ['Gives up second chances against bigger wings'],
  'Offensive rebounding': ['Does not crash the offensive glass'],
  'Perimeter defense': ['Point-of-attack defense needs work'],
  'Team defense': ['Rotations arrive a beat late'],
  'Free-throw touch': ['Free throws are not a weapon yet'],
};

function scoutHash(seed: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export interface ContextualScoutLines {
  readonly strengths: readonly string[];
  readonly weaknesses: readonly string[];
  readonly comboLine: string | null;
  readonly swingLine: string;
}

/**
 * Report language that combines the prospect's own top strength and weakness
 * into basketball sentences, varied deterministically per prospect. Deeper
 * scouting writes more specifically; an unscouted report stays broad and
 * never reveals hidden detail through prettier wording.
 */
export function contextualScoutLinesOf(report: UniverseScoutReport): ContextualScoutLines {
  if (report.scoutingLevel === 'unscouted') {
    return { strengths: report.strengths, weaknesses: report.weaknesses, comboLine: null, swingLine: `Swing skill: ${report.swingSkill}.` };
  }
  const pick = (label: string, lines: readonly string[]): string =>
    lines.length === 0 ? label : (lines[scoutHash(`${report.prospectId}:${label}`) % lines.length] ?? label);
  const strengths = report.strengths.map((label) => pick(label, SCOUT_STRENGTH_LINES[label] ?? []));
  const weaknesses = report.weaknesses.map((label) => pick(label, SCOUT_WEAKNESS_LINES[label] ?? []));
  const top = report.strengths[0] ?? '';
  const bottom = report.weaknesses[0] ?? '';
  let comboLine: string | null = null;
  if (top === 'Speed in transition' && bottom === 'Finishing at the rim') {
    comboLine = 'Gets downhill easily, struggles to complete the play.';
  } else if (top === 'Three-point range' && bottom === 'Ball handling') {
    comboLine = 'Dangerous away from the ball; still earning on-ball trust.';
  } else if (top === 'Passing vision' && (bottom === 'Interior scoring' || bottom === 'Midrange pull-up')) {
    comboLine = 'Sees openings before defenders do, rarely creates his own.';
  } else if ((top === 'Explosiveness' || top === 'Speed in transition') && bottom === 'Team defense') {
    comboLine = 'Physical tools are ahead of his reads.';
  } else if ((top === 'Defensive rebounding' || top === 'Offensive rebounding') && bottom === 'Physical strength') {
    comboLine = 'Tracks misses well, can get moved underneath.';
  } else if (top === 'Physical strength' && bottom === 'Speed in transition') {
    comboLine = 'Built to defend the paint, vulnerable in space.';
  }
  const swing = report.swingSkill;
  const shootingSwing = /three|midrange|shot|perimeter shot/i.test(swing);
  const swingLine = shootingSwing
    ? pick(swing, ['The jumper may determine whether he closes games.', 'His path to starter minutes depends on the three-ball.'])
    : pick(swing, [
        `His path to real minutes runs through the ${swing.toLowerCase()}.`,
        `Coaches will watch the ${swing.toLowerCase()} first.`,
      ]);
  return { strengths, weaknesses, comboLine, swingLine };
}

export function portraitIdForEntry(entry: UniverseDraftBoardEntry): string {
  return entry.historicalPlayerId ?? entry.scouted.prospectId;
}

export function portraitIdForPick(pick: UniverseDraftPickResult): string {
  return pick.historicalPlayerId ?? pick.prospectId;
}

export function appearanceForPick(entries: readonly UniverseDraftBoardEntry[], pick: UniverseDraftPickResult) {
  return entries.find((entry) => entry.scouted.prospectId === pick.prospectId)?.appearance;
}

export function teamAbbrOf(teamById: ReadonlyMap<string, TeamIdentityLike>, teamId: FranchiseId): string {
  return ownerAbbrOf(teamId, teamById.get(teamId));
}

export function formatCombineValue(value: number | null | undefined, suffix = ''): string {
  if (value === null || value === undefined) return '—';
  return `${value}${suffix}`;
}

/** 77 → 6'5"; null/undefined → em dash for unknown physicals. */
export function formatHeightInches(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `${String(Math.floor(value / 12))}'${String(value % 12)}"`;
}

export function formatWeightLbs(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${String(value)} lbs`;
}

export function scoreLabel(score: number | null | undefined): string {
  if (score === null || score === undefined) return 'Needs workout';
  return String(score);
}

export function summerInviteCountOf(draftBoard: Pick<UniverseDraftBoardView, 'summerLeagueInviteIds'>) {
  return draftBoard.summerLeagueInviteIds?.length ?? 0;
}

export function summerInvitesRemainingOf(draftBoard: Pick<UniverseDraftBoardView, 'summerLeagueInviteIds'>): number {
  return Math.max(0, 10 - summerInviteCountOf(draftBoard));
}

export function udfaSignedCountOf(draftBoard: Pick<UniverseDraftBoardView, 'udfaSignedProspectIds'>) {
  return draftBoard.udfaSignedProspectIds?.length ?? 0;
}

export function undraftedEntriesOf(entries: readonly UniverseDraftBoardEntry[]): UniverseDraftBoardEntry[] {
  return entries.filter((entry) => entry.undrafted);
}

export function summerLineByProspectIdOf(draftBoard: Pick<UniverseDraftBoardView, 'summerLeagueLines'>) {
  return new Map((draftBoard.summerLeagueLines ?? []).map((line) => [line.prospectId, line]));
}

export function userTwoWayCountOf(run: Pick<UniverseState, 'players' | 'userTeamId'>): number {
  return run.players.filter((player) => player.teamId === run.userTeamId && player.rosterSlot === 'two-way').length;
}
