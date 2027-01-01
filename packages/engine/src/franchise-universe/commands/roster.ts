import {
  UNIVERSE_SETTING_DEFINITIONS,
  universeSettingDefinitionFor,
  type UniverseCommand,
  type UniverseSettingKey,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { scheduleForState } from '../phases/game-sim.ts';
import { emptyUniversePlayerHealth, universeHealthSettingsOf } from '../health.ts';
import { convertRosterSlot, rosterMovePhaseError, signFreeAgentToTeam, waivePlayerFromTeam } from '../roster.ts';
import { syncUniverseCoaching } from '../state.ts';
import { prepLabel } from '../systems/coaching.ts';
import { SCHEME_DEFINITIONS } from '../systems/schemes.ts';
import { resolveUniverseSettings, toPersistedUniverseSettings } from '../universe-settings.ts';
import { counted, guard, moneyLabel, ok, reject, type CommandContext, type CommandHandlerResult } from './command-support.ts';
import { rebuildRushDefinitionForState } from '../variants/rebuild-rush/catalog.ts';
import { rebuildRushProtectedPlayerRejection } from '../variants/rebuild-rush/protection.ts';
import {
  rebuildRushRestRestrictionRejection,
  rebuildRushRotationRestrictionRejection,
  rebuildRushSigningRestrictionRejection,
  rebuildRushWaiverRestrictionRejection,
} from '../variants/rebuild-rush/restrictions.ts';

export function nextUserGameDayOffset(state: UniverseState): number | null {
  if (state.phase === 'regular-season') {
    const next = scheduleForState(state).find(
      (game) =>
        game.slot > state.season.completedRegularSlots && (game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId),
    );
    return next?.dayOffset ?? null;
  }
  if (state.phase === 'playoffs') {
    const last = state.season.games.findLast((game) => game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId);
    return last === undefined ? 249 : last.dayOffset + 3;
  }
  return null;
}

function staffQualityLabel(quality: string): string {
  switch (quality) {
    case 'basic':
      return 'Basic';
    case 'advanced':
      return 'Advanced';
    case 'elite':
      return 'Elite';
    default:
      return 'Standard';
  }
}

export function handleSetRotation(ctx: CommandContext<Extract<UniverseCommand, { type: 'set-hot-seat-rotation' }>>): CommandHandlerResult {
  const { next, command } = ctx;
  const rotationRejection = rebuildRushRotationRestrictionRejection(next, {
    ...(command.startingFive === undefined ? {} : { startingFive: command.startingFive }),
    ...(command.minuteTargets === undefined ? {} : { minuteTargets: command.minuteTargets }),
  });
  if (rotationRejection !== null) return reject(rotationRejection.code, rotationRejection.message);
  const roster = next.players.filter((player) => player.teamId === next.userTeamId);
  const rosterIds = new Set(roster.map((player) => player.playerId as string));
  if (command.startingFive === null) {
    delete next.coaching.startingFive;
  } else if (command.startingFive !== undefined) {
    for (const playerId of command.startingFive) {
      if (!rosterIds.has(playerId)) {
        return reject('rotation-invalid', `${playerId} is not on your roster.`);
      }
    }
    if (new Set(command.startingFive).size !== command.startingFive.length) {
      return reject('rotation-invalid', 'Starting five cannot repeat a player.');
    }
    next.coaching.startingFive = [...command.startingFive];
  }
  if (command.minuteTargets === null) {
    delete next.coaching.minuteTargets;
  } else if (command.minuteTargets !== undefined) {
    for (const playerId of Object.keys(command.minuteTargets)) {
      if (!rosterIds.has(playerId)) {
        return reject('rotation-invalid', `${playerId} is not on your roster.`);
      }
    }
    next.coaching.minuteTargets = { ...command.minuteTargets };
  }
  syncUniverseCoaching(next);
  const total = Object.values(next.coaching.minuteTargets ?? {}).reduce((sum, minutes) => sum + minutes, 0);
  return ok(
    command.minuteTargets === undefined
      ? command.startingFive === undefined
        ? 'Rotation updated.'
        : 'Starting five updated.'
      : `Rotation updated (${String(total)} targeted minutes).`,
  );
}

export function handleSetCoaching(ctx: CommandContext<Extract<UniverseCommand, { type: 'set-hot-seat-coaching' }>>): CommandHandlerResult {
  const { next, command } = ctx;
  if (command.developmentPlayerId !== undefined) {
    if (command.developmentPlayerId !== null) {
      const onRoster = next.players.some((player) => player.playerId === command.developmentPlayerId && player.teamId === next.userTeamId);
      if (!onRoster) {
        return reject('coaching-invalid', `${command.developmentPlayerId} is not on your roster.`);
      }
      next.coaching.developmentPlayerId = command.developmentPlayerId;
    } else {
      delete next.coaching.developmentPlayerId;
    }
  }
  if (command.trainingIntensity !== undefined) next.coaching.trainingIntensity = command.trainingIntensity;
  if (command.trainingFocus !== undefined) {
    if (command.trainingFocus === null) delete next.coaching.trainingFocus;
    else next.coaching.trainingFocus = command.trainingFocus;
  }
  if (command.offseasonProgram !== undefined) {
    if (command.offseasonProgram === null) delete next.coaching.offseasonProgram;
    else next.coaching.offseasonProgram = command.offseasonProgram;
  }
  if (command.schemeId !== undefined) {
    if (command.schemeId === null) delete next.coaching.schemeId;
    else next.coaching.schemeId = command.schemeId;
  }
  if (command.prepId !== undefined) {
    if (command.prepId === null) delete next.coaching.prepId;
    else next.coaching.prepId = command.prepId;
  }
  const schemeNote =
    command.schemeId === undefined
      ? []
      : [command.schemeId === null ? 'Scheme cleared.' : `System: ${SCHEME_DEFINITIONS[command.schemeId].label}.`];
  const prepNote =
    command.prepId === undefined ? [] : [command.prepId === null ? 'Prep set to auto.' : `Prep: ${prepLabel(command.prepId)}.`];
  const headline =
    command.schemeId !== undefined || command.prepId !== undefined
      ? `Coaching updated${command.schemeId && command.schemeId !== null ? ` (${SCHEME_DEFINITIONS[command.schemeId].label})` : command.prepId && command.prepId !== null ? ` (${prepLabel(command.prepId)})` : ''}.`
      : `Coaching updated${command.trainingIntensity === undefined ? '' : ` (${command.trainingIntensity} training)`}.`;
  return ok(headline, [
    ...schemeNote,
    ...prepNote,
    ...(command.trainingFocus ? [`Training focus: ${command.trainingFocus}.`] : []),
    ...(command.offseasonProgram ? [`Offseason program: ${command.offseasonProgram}.`] : []),
  ]);
}

const SETTINGS_TIMING_NOTES: Readonly<Record<string, string>> = {
  'next-game': 'applies from your next game',
  'next-new-injury': 'applies to the next new injury',
  'next-market-check': 'applies at the next eligible market check',
  'creation-only': 'set at creation',
};

export function handleSetUniverseSettings(
  ctx: CommandContext<Extract<UniverseCommand, { type: 'set-hot-seat-universe-settings' }>>,
): CommandHandlerResult {
  const { next, command } = ctx;
  if (next.challenge !== undefined) {
    const definition = rebuildRushDefinitionForState(next);
    return reject(
      'settings-locked',
      `${definition?.title ?? 'Rebuild Rush'} locks its gameplay modifiers: they cannot be changed before or during the challenge.`,
    );
  }
  const lockedKeys = UNIVERSE_SETTING_DEFINITIONS.filter(
    (definition) => definition.editPolicy === 'creation-only' && command.settings[definition.key] !== undefined,
  ).map((definition) => definition.key);
  if (lockedKeys.length > 0) {
    const labels = lockedKeys.map((key) => universeSettingDefinitionFor(key).label).join(', ');
    return reject(
      'settings-locked',
      `${labels} ${lockedKeys.length === 1 ? 'is' : 'are'} set at creation and cannot be changed in this save.`,
    );
  }
  const resolved = resolveUniverseSettings(next);
  const current = resolved.values;
  const changedKeys = UNIVERSE_SETTING_DEFINITIONS.map((definition) => definition.key).filter(
    (key: UniverseSettingKey) => command.settings[key] !== undefined && command.settings[key] !== current[key],
  );
  const updated = { ...current };
  for (const key of changedKeys) {
    const value = command.settings[key];
    if (value !== undefined) updated[key] = value;
  }
  // Persist through the storage shape so an unknown legacy history stays
  // absent instead of being materialized as a fictional recorded drift.
  next.universeSettings = toPersistedUniverseSettings({ values: updated, historyDriftKnown: resolved.historyDriftKnown });
  // healthSettings.injuryFrequency is a legacy mirror only — keep it in sync
  // with the owning run settings so no second independent value exists.
  next.healthSettings = { ...universeHealthSettingsOf(next), injuryFrequency: updated.injuryFrequency };
  const labelList = changedKeys.map((key) => universeSettingDefinitionFor(key).label).join(', ');
  const timingNotes = changedKeys.map(
    (key) =>
      `${universeSettingDefinitionFor(key).label} ${SETTINGS_TIMING_NOTES[universeSettingDefinitionFor(key).effectiveTiming] ?? ''}.`,
  );
  return ok(
    changedKeys.length === 0 ? 'Universe settings unchanged.' : `Universe settings updated (${labelList}).`,
    timingNotes.length > 0 ? timingNotes : ['No values changed — the save already holds these rules.'],
  );
}

export function handleSetHealthSettings(
  ctx: CommandContext<Extract<UniverseCommand, { type: 'set-hot-seat-health-settings' }>>,
): CommandHandlerResult {
  const { next, command } = ctx;
  if (next.challenge !== undefined) {
    const definition = rebuildRushDefinitionForState(next);
    const lockedFrequency = definition?.lockedSettings.injuryFrequency ?? universeHealthSettingsOf(next).injuryFrequency;
    if (command.injuryFrequency !== undefined && command.injuryFrequency !== lockedFrequency) {
      return reject(
        'settings-locked',
        `${definition?.title ?? 'Rebuild Rush'} locks injury frequency at ${String(lockedFrequency)}%; it cannot be changed during the challenge.`,
      );
    }
  }
  const current = universeHealthSettingsOf(next);
  const staffControlled = next.franchiseSystems?.staff !== undefined;
  const updated = {
    injuryFrequency: command.injuryFrequency ?? current.injuryFrequency,
    trainingStaffQuality: staffControlled ? current.trainingStaffQuality : (command.trainingStaffQuality ?? current.trainingStaffQuality),
  };
  next.healthSettings = updated;
  if (command.injuryFrequency !== undefined) {
    // Retained legacy command: frequency follows the same single owner,
    // preserving unknown-history status on legacy saves.
    const resolved = resolveUniverseSettings(next);
    next.universeSettings = toPersistedUniverseSettings({
      values: { ...resolved.values, injuryFrequency: updated.injuryFrequency },
      historyDriftKnown: resolved.historyDriftKnown,
    });
  }
  return ok(
    `Health settings updated (injury frequency ${String(updated.injuryFrequency)}%, ${staffQualityLabel(updated.trainingStaffQuality)} staff).`,
    [
      `Injury frequency ${String(updated.injuryFrequency)}% (100% is the realistic league default).`,
      staffControlled
        ? `Training staff quality is set by your hired performance staff (${staffQualityLabel(updated.trainingStaffQuality)}).`
        : `Training staff quality: ${staffQualityLabel(updated.trainingStaffQuality)}.`,
    ],
  );
}

export function handleSetRest(ctx: CommandContext<Extract<UniverseCommand, { type: 'set-hot-seat-rest' }>>): CommandHandlerResult {
  const { next, command } = ctx;
  const player = next.players.find((entry) => entry.playerId === command.playerId && entry.teamId === next.userTeamId);
  if (player === undefined) {
    return reject('rest-invalid', `${command.playerId} is not on your roster.`);
  }
  if (command.restDays > 0) {
    const restRejection = rebuildRushRestRestrictionRejection(next, command.playerId);
    if (restRejection !== null) return reject(restRejection.code, restRejection.message);
  }
  let teamHealth = next.season.health[next.userTeamId];
  if (teamHealth === undefined) {
    teamHealth = { teamId: next.userTeamId, players: {}, trainingLoad: 20 };
    next.season.health[next.userTeamId] = teamHealth;
  }
  const entry = teamHealth.players[player.playerId] ?? emptyUniversePlayerHealth(player.playerId);
  teamHealth.players[player.playerId] = entry;
  if (command.restDays <= 0) {
    entry.restUntilDay = null;
    return ok(`Cleared rest days for ${player.displayName}.`);
  }
  const nextDay = nextUserGameDayOffset(next);
  if (nextDay === null) {
    return reject('rest-unavailable', 'Rest days can only be set during the regular season or playoffs.');
  }
  entry.restUntilDay = nextDay + command.restDays - 1;
  return ok(`${player.displayName} set to rest ${counted(command.restDays, 'day')} (starting game day ${String(nextDay)}).`, [
    `Rest runs through day ${String(entry.restUntilDay)}.`,
  ]);
}

export function handleWaivePlayer(ctx: CommandContext<Extract<UniverseCommand, { type: 'waive-hot-seat-player' }>>): CommandHandlerResult {
  const { next, command } = ctx;
  const phaseMessage = rosterMovePhaseError(next);
  if (phaseMessage !== null) return reject('roster-move-locked', phaseMessage);
  const protectedMessage = rebuildRushProtectedPlayerRejection(next, command.playerId, 'waive');
  if (protectedMessage !== null) return reject('challenge-player-protected', protectedMessage);
  const waiverRejection = rebuildRushWaiverRestrictionRejection(next, command.playerId);
  if (waiverRejection !== null) return reject(waiverRejection.code, waiverRejection.message);
  return guard('roster-move-invalid', 'Waive failed.', () => {
    const outcome = waivePlayerFromTeam({
      state: next,
      teamId: next.userTeamId,
      playerId: command.playerId,
      negotiated: command.negotiated,
    });
    return ok(
      `${command.negotiated ? 'Bought out' : 'Waived'} ${outcome.playerName}: ${moneyLabel(outcome.buyout.buyoutDollars)} dead money (${moneyLabel(outcome.buyout.dueThisSeasonDollars)} due this season).`,
      [`${outcome.playerName} is now an unsigned free agent and can be signed by any team.`],
    );
  });
}

export function handleSignFreeAgent(
  ctx: CommandContext<Extract<UniverseCommand, { type: 'sign-hot-seat-free-agent' }>>,
): CommandHandlerResult {
  const { next, command } = ctx;
  const phaseMessage = rosterMovePhaseError(next);
  if (phaseMessage !== null) return reject('roster-move-locked', phaseMessage);
  if (
    next.offseason !== null &&
    next.offseason.freeAgents.some(
      (fa) => fa.player.playerId === command.playerId && !next.offseason?.signings.some((signing) => signing.playerId === command.playerId),
    )
  ) {
    return reject('roster-move-invalid', 'That player is on the offseason free-agent board; sign him through Free Agency.');
  }
  const freeAgent = next.freeAgentPlayers.find((entry) => entry.playerId === command.playerId);
  if (freeAgent !== undefined) {
    const signingRejection = rebuildRushSigningRestrictionRejection(next, freeAgent, { isExternal: true });
    if (signingRejection !== null) return reject(signingRejection.code, signingRejection.message);
  }
  return guard('roster-move-invalid', 'Signing failed.', () => {
    const outcome = signFreeAgentToTeam({
      state: next,
      teamId: next.userTeamId,
      playerId: command.playerId,
      contractKind: command.contractKind,
      years: command.years,
    });
    const summary =
      command.contractKind === 'ten-day'
        ? `Signed ${outcome.playerName} to a 10-day contract (${moneyLabel(outcome.salaryDollars)}; expires after slot ${String(outcome.expiresAtSlot)}).`
        : command.contractKind === 'two-way'
          ? `Signed ${outcome.playerName} to a two-way contract (${moneyLabel(outcome.salaryDollars)}).`
          : `Signed ${outcome.playerName} to a ${counted(outcome.yearsRemaining, 'year')} veteran-minimum deal (${moneyLabel(outcome.salaryDollars)}/yr).`;
    return ok(summary);
  });
}

export function handleConvertRosterSlot(
  ctx: CommandContext<Extract<UniverseCommand, { type: 'convert-hot-seat-roster-slot' }>>,
): CommandHandlerResult {
  const { next, command } = ctx;
  const phaseMessage = rosterMovePhaseError(next);
  if (phaseMessage !== null) return reject('roster-move-locked', phaseMessage);
  return guard('roster-move-invalid', 'Conversion failed.', () => {
    const outcome = convertRosterSlot({ state: next, teamId: next.userTeamId, playerId: command.playerId, toSlot: command.toSlot });
    return ok(
      command.toSlot === 'two-way'
        ? `Converted ${outcome.playerName} to a two-way slot.`
        : `Converted ${outcome.playerName} to a standard veteran-minimum deal.`,
    );
  });
}
