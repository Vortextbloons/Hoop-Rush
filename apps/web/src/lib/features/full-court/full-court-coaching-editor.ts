import type { FullCourtCoachingPlan, FullCourtTactics } from '@hoop-rush/data-contracts';
import {
  FULL_COURT_MAX_UNITS,
  FULL_COURT_STARTER_SLOTS,
  clampFullCourtPlayerMinutes,
  clampFullCourtUnitMinutes,
  cloneFullCourtCoachingDraft,
  defaultFullCourtCoachingDraft,
  firstFullCourtReadHandler,
  fullCourtCoachingDraft,
  fullCourtCoachingSignature,
  fullCourtUnitRolesForLineup,
  newFullCourtClosingRule,
  newFullCourtFoulTroubleRule,
  nextFullCourtRuleId,
  rebalanceFullCourtMinuteTargets,
  replaceFullCourtLineupSlot,
  type FullCourtCoachingDraft,
  type FullCourtOffensiveHierarchyDraft,
  type FullCourtRotationMode,
  type FullCourtUnitRole,
} from './full-court-coaching-presenter.ts';

type CoachingRotation = NonNullable<FullCourtCoachingPlan['rotation']>;
type UnitRoleKey = 'primaryPlayerId' | 'floorGeneralPlayerId';

export type FullCourtShotEmphasis = Exclude<FullCourtTactics['offense'], 'ball-movement'>;
export type FullCourtPlaymakingRole = 'handler' | 'target0' | 'target1';

/**
 * The saved-plan baseline an editor reloads from. Kept beside the operations so
 * cancel, reset, and roster swaps share the same seeding semantics.
 */
export interface FullCourtCoachingEditorSnapshot {
  readonly draft: FullCourtCoachingDraft;
  readonly savedSignature: string;
  readonly readHandler: string;
}

export function fullCourtCoachingEditorSnapshot(
  plan: FullCourtCoachingPlan,
  defaultRotation: CoachingRotation,
  rosterIds: readonly string[],
): FullCourtCoachingEditorSnapshot {
  const draft = fullCourtCoachingDraft(plan, defaultRotation, rosterIds);
  return {
    draft,
    savedSignature: fullCourtCoachingSignature(plan),
    readHandler: firstFullCourtReadHandler(draft.passingReads, rosterIds),
  };
}

export function defaultFullCourtCoachingEditorSnapshot(
  plan: FullCourtCoachingPlan,
  defaultRotation: CoachingRotation,
  rosterIds: readonly string[],
  interfaceLevel: FullCourtCoachingDraft['interfaceLevel'],
): FullCourtCoachingEditorSnapshot {
  const draft = defaultFullCourtCoachingDraft(defaultRotation, rosterIds);
  draft.interfaceLevel = interfaceLevel;
  return {
    draft,
    savedSignature: fullCourtCoachingSignature(plan),
    readHandler: '',
  };
}

export function updateFullCourtTactics(
  draft: FullCourtCoachingDraft,
  patch: Partial<FullCourtTactics>,
): FullCourtCoachingDraft {
  const next = cloneFullCourtCoachingDraft(draft);
  next.tactics = { ...next.tactics, ...patch };
  return next;
}

/** Applying a saved blueprint or preset replaces the whole tactics object. */
export function replaceFullCourtTactics(
  draft: FullCourtCoachingDraft,
  tactics: FullCourtTactics,
): FullCourtCoachingDraft {
  const next = cloneFullCourtCoachingDraft(draft);
  next.tactics = { ...tactics };
  return next;
}

/** Selecting a shot emphasis leaves the separate ball-movement toggle on. */
export function setFullCourtShotEmphasis(
  draft: FullCourtCoachingDraft,
  offense: FullCourtShotEmphasis,
): FullCourtCoachingDraft {
  const next = cloneFullCourtCoachingDraft(draft);
  if (next.tactics.offense === 'ball-movement') next.tactics.ballMovement = true;
  next.tactics.offense = offense;
  return next;
}

export function setFullCourtBallMovement(
  draft: FullCourtCoachingDraft,
  enabled: boolean,
): FullCourtCoachingDraft {
  const next = cloneFullCourtCoachingDraft(draft);
  if (next.tactics.offense === 'ball-movement') next.tactics.offense = 'balanced';
  if (enabled) next.tactics.ballMovement = true;
  else delete next.tactics.ballMovement;
  return next;
}

export function setFullCourtRotationMode(
  draft: FullCourtCoachingDraft,
  mode: FullCourtRotationMode,
): FullCourtCoachingDraft {
  const next = cloneFullCourtCoachingDraft(draft);
  next.rotationMode = mode;
  return next;
}

export function setFullCourtStarter(
  draft: FullCourtCoachingDraft,
  slot: number,
  playerId: string,
): FullCourtCoachingDraft {
  const next = cloneFullCourtCoachingDraft(draft);
  next.startingFive = replaceFullCourtLineupSlot(next.startingFive, slot, playerId);
  return next;
}

export function setFullCourtClosingFive(
  draft: FullCourtCoachingDraft,
  playerIds: readonly string[],
): FullCourtCoachingDraft {
  if (draft.closingFive === null) return draft;
  const next = cloneFullCourtCoachingDraft(draft);
  next.closingFive = [...playerIds];
  return next;
}

export function toggleFullCourtClosingFive(
  draft: FullCourtCoachingDraft,
  enabled: boolean,
): FullCourtCoachingDraft {
  const next = cloneFullCourtCoachingDraft(draft);
  next.closingFive = enabled ? [...next.startingFive] : null;
  return next;
}

export function setFullCourtMinutes(
  draft: FullCourtCoachingDraft,
  playerId: string,
  minutes: number,
): FullCourtCoachingDraft {
  const next = cloneFullCourtCoachingDraft(draft);
  next.minuteTargets[playerId] = clampFullCourtPlayerMinutes(minutes);
  return next;
}

export function toggleFullCourtMinuteLock(
  lockedMinutes: readonly string[],
  playerId: string,
): string[] {
  return lockedMinutes.includes(playerId)
    ? lockedMinutes.filter((id) => id !== playerId)
    : [...lockedMinutes, playerId];
}

export function copyFullCourtStaffMinutes(
  draft: FullCourtCoachingDraft,
  staffTargets: Readonly<Record<string, number>>,
): FullCourtCoachingDraft {
  const next = cloneFullCourtCoachingDraft(draft);
  next.minuteTargets = { ...staffTargets };
  return next;
}

export function rebalanceFullCourtDraftMinutes(
  draft: FullCourtCoachingDraft,
  rosterIds: readonly string[],
  staffTargets: Readonly<Record<string, number>>,
  lastMinutesEdit: string | null,
  lockedIds: ReadonlySet<string> = new Set(),
): FullCourtCoachingDraft {
  const next = cloneFullCourtCoachingDraft(draft);
  next.minuteTargets = rebalanceFullCourtMinuteTargets(
    next,
    rosterIds,
    staffTargets,
    lastMinutesEdit,
    lockedIds,
  );
  return next;
}

export function setFullCourtHierarchyRole(
  draft: FullCourtCoachingDraft,
  role: keyof FullCourtOffensiveHierarchyDraft,
  playerId: string | null,
): FullCourtCoachingDraft {
  const next = cloneFullCourtCoachingDraft(draft);
  next.hierarchy[role] = playerId === null || playerId === '' ? null : playerId;
  return next;
}

export interface FullCourtPlaymakingSelection {
  readonly draft: FullCourtCoachingDraft;
  readonly readHandler: string;
}

/** Handler selection is view-only; target selection edits the saved reads. */
export function setFullCourtPlaymakingRole(
  draft: FullCourtCoachingDraft,
  readHandler: string,
  role: FullCourtPlaymakingRole,
  playerId: string | null,
): FullCourtPlaymakingSelection {
  if (role === 'handler') {
    return { draft, readHandler: playerId ?? '' };
  }
  if (readHandler === '') return { draft, readHandler };
  return {
    draft: setFullCourtPassingRead(draft, readHandler, role === 'target0' ? 0 : 1, playerId ?? ''),
    readHandler,
  };
}

export function setFullCourtPassingRead(
  draft: FullCourtCoachingDraft,
  readHandler: string,
  slot: number,
  target: string,
): FullCourtCoachingDraft {
  if (readHandler === '') return draft;
  const next = cloneFullCourtCoachingDraft(draft);
  const reads = [...(next.passingReads?.[readHandler] ?? [])];
  if (target === '') reads.splice(slot, 1);
  else reads[slot] = target;
  next.passingReads ??= {};
  if (reads.length === 0) {
    next.passingReads = Object.fromEntries(
      Object.entries(next.passingReads).filter(([handler]) => handler !== readHandler),
    );
  } else {
    next.passingReads[readHandler] = reads;
  }
  return next;
}

export function setFullCourtUnitMinutes(
  draft: FullCourtCoachingDraft,
  index: number,
  minutes: number,
): FullCourtCoachingDraft {
  const unit = draft.units[index];
  if (unit === undefined) return draft;
  const next = cloneFullCourtCoachingDraft(draft);
  const target = next.units[index];
  if (target === undefined) return draft;
  const value = clampFullCourtUnitMinutes(minutes);
  if (value === 0) delete target.plannedMinutes;
  else target.plannedMinutes = value;
  return next;
}

export function fullCourtNextUnitName(draft: FullCourtCoachingDraft): string {
  const taken = new Set(draft.units.map((unit) => unit.name.trim().toLowerCase()));
  for (let index = 1; ; index += 1) {
    const candidate = `Unit ${String(index)}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

export function addFullCourtUnit(
  draft: FullCourtCoachingDraft,
  rosterIds: readonly string[],
): FullCourtCoachingDraft {
  if (draft.units.length >= FULL_COURT_MAX_UNITS) return draft;
  const next = cloneFullCourtCoachingDraft(draft);
  const playerIds =
    next.startingFive.length === FULL_COURT_STARTER_SLOTS
      ? [...next.startingFive]
      : rosterIds.slice(0, FULL_COURT_STARTER_SLOTS);
  next.units = [...next.units, { name: fullCourtNextUnitName(next), playerIds }];
  return next;
}

export function renameFullCourtUnit(
  draft: FullCourtCoachingDraft,
  index: number,
  name: string,
): FullCourtCoachingDraft {
  if (draft.units[index] === undefined) return draft;
  const next = cloneFullCourtCoachingDraft(draft);
  const unit = next.units[index];
  if (unit === undefined) return draft;
  unit.name = name;
  return next;
}

/**
 * Changing a unit's five keeps any role that still belongs to the new five and
 * drops the rest, so the saved hierarchy never points outside the lineup.
 */
export function setFullCourtUnitLineup(
  draft: FullCourtCoachingDraft,
  index: number,
  playerIds: readonly string[],
): FullCourtCoachingDraft {
  const unit = draft.units[index];
  if (unit === undefined) return draft;
  const next = cloneFullCourtCoachingDraft(draft);
  const target = next.units[index];
  if (target === undefined) return draft;
  const previousPlayerIds = [...target.playerIds];
  const roles = fullCourtUnitRolesForLineup(next.unitRoles, previousPlayerIds);
  target.playerIds = [...playerIds];
  if (roles !== undefined && !playerIds.every((id) => previousPlayerIds.includes(id))) {
    next.unitRoles = (next.unitRoles ?? []).filter((entry) => entry !== roles);
    if (fullCourtUnitRolesForLineup(next.unitRoles, playerIds) === undefined) {
      const primary = roles.primaryPlayerId;
      const initiator = roles.floorGeneralPlayerId;
      const replacement: FullCourtUnitRole = {
        playerIds: [...playerIds],
        ...(primary !== undefined && playerIds.includes(primary)
          ? { primaryPlayerId: primary }
          : {}),
        ...(initiator !== undefined && playerIds.includes(initiator)
          ? { floorGeneralPlayerId: initiator }
          : {}),
      };
      if (
        replacement.primaryPlayerId !== undefined ||
        replacement.floorGeneralPlayerId !== undefined
      ) {
        next.unitRoles.push(replacement);
      }
    }
  }
  return next;
}

export function setFullCourtUnitRole(
  draft: FullCourtCoachingDraft,
  index: number,
  role: UnitRoleKey,
  playerId: string,
): FullCourtCoachingDraft {
  const unit = draft.units[index];
  if (unit === undefined) return draft;
  const next = cloneFullCourtCoachingDraft(draft);
  const current = fullCourtUnitRolesForLineup(next.unitRoles, unit.playerIds);
  const replacement: FullCourtUnitRole = { ...current, playerIds: [...unit.playerIds] };
  if (playerId === '') {
    if (role === 'primaryPlayerId') delete replacement.primaryPlayerId;
    else delete replacement.floorGeneralPlayerId;
  } else {
    replacement[role] = playerId;
  }
  next.unitRoles = (next.unitRoles ?? []).filter(
    (entry) => current === undefined || entry !== current,
  );
  if (replacement.primaryPlayerId !== undefined || replacement.floorGeneralPlayerId !== undefined) {
    next.unitRoles.push(replacement);
  }
  return next;
}

export function removeFullCourtUnit(
  draft: FullCourtCoachingDraft,
  index: number,
): FullCourtCoachingDraft {
  if (draft.units[index] === undefined) return draft;
  const next = cloneFullCourtCoachingDraft(draft);
  next.units = next.units.filter((_unit, position) => position !== index);
  return next;
}

export function useFullCourtUnitAsClosingFive(
  draft: FullCourtCoachingDraft,
  index: number,
): FullCourtCoachingDraft {
  const unit = draft.units[index];
  if (unit === undefined) return draft;
  const next = cloneFullCourtCoachingDraft(draft);
  next.rotationMode = 'custom';
  next.closingFive = [...unit.playerIds];
  return next;
}

export function addFullCourtRule(
  draft: FullCourtCoachingDraft,
  kind: 'closing-lineup' | 'foul-trouble',
  rosterIds: readonly string[],
): FullCourtCoachingDraft {
  const next = cloneFullCourtCoachingDraft(draft);
  const ruleId = nextFullCourtRuleId(next.rules);
  next.rules = [
    ...next.rules,
    kind === 'closing-lineup'
      ? newFullCourtClosingRule(ruleId, rosterIds)
      : newFullCourtFoulTroubleRule(ruleId, rosterIds),
  ];
  return next;
}

export function updateFullCourtRule(
  draft: FullCourtCoachingDraft,
  index: number,
  rule: FullCourtCoachingDraft['rules'][number],
): FullCourtCoachingDraft {
  if (draft.rules[index] === undefined) return draft;
  const next = cloneFullCourtCoachingDraft(draft);
  next.rules = next.rules.map((current, position) => (position === index ? rule : current));
  return next;
}

export function removeFullCourtRule(
  draft: FullCourtCoachingDraft,
  index: number,
): FullCourtCoachingDraft {
  if (draft.rules[index] === undefined) return draft;
  const next = cloneFullCourtCoachingDraft(draft);
  next.rules = next.rules.filter((_rule, position) => position !== index);
  return next;
}

export function moveFullCourtRule(
  draft: FullCourtCoachingDraft,
  index: number,
  delta: number,
): FullCourtCoachingDraft {
  const target = index + delta;
  if (target < 0 || target >= draft.rules.length || draft.rules[index] === undefined) return draft;
  const next = cloneFullCourtCoachingDraft(draft);
  const [moved] = next.rules.splice(index, 1);
  if (moved === undefined) return draft;
  next.rules.splice(target, 0, moved);
  return next;
}
