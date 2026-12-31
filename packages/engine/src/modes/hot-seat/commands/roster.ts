import type { HotSeatCommand, HotSeatState } from '@hoop-rush/data-contracts';
import { scheduleForState } from '../phases/game-sim.ts';
import { emptyHotSeatPlayerHealth, hotSeatHealthSettingsOf } from '../health.ts';
import {
  convertRosterSlot,
  rosterMovePhaseError,
  signFreeAgentToTeam,
  waivePlayerFromTeam,
} from '../roster.ts';
import { syncHotSeatCoaching } from '../state.ts';
import { prepLabel } from '../../../franchise/coaching.ts';
import { SCHEME_DEFINITIONS } from '../../../franchise/schemes.ts';
import {
  counted,
  guard,
  moneyLabel,
  ok,
  reject,
  type CommandContext,
  type CommandHandlerResult,
} from './command-support.ts';

function nextUserGameDayOffset(state: HotSeatState): number | null {
  if (state.phase === 'regular-season') {
    const next = scheduleForState(state).find(
      (game) =>
        game.slot > state.season.completedRegularSlots &&
        (game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId),
    );
    return next?.dayOffset ?? null;
  }
  if (state.phase === 'playoffs') {
    const last = state.season.games.findLast(
      (game) => game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId,
    );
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

export function handleSetRotation(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'set-hot-seat-rotation' }>>,
): CommandHandlerResult {
  const { next, command } = ctx;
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
  syncHotSeatCoaching(next);
  const total = Object.values(next.coaching.minuteTargets ?? {}).reduce(
    (sum, minutes) => sum + minutes,
    0,
  );
  return ok(
    command.minuteTargets === undefined
      ? command.startingFive === undefined
        ? 'Rotation updated.'
        : 'Starting five updated.'
      : `Rotation updated (${String(total)} targeted minutes).`,
  );
}

export function handleSetCoaching(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'set-hot-seat-coaching' }>>,
): CommandHandlerResult {
  const { next, command } = ctx;
  if (command.developmentPlayerId !== undefined) {
    if (command.developmentPlayerId !== null) {
      const onRoster = next.players.some(
        (player) =>
          player.playerId === command.developmentPlayerId && player.teamId === next.userTeamId,
      );
      if (!onRoster) {
        return reject('coaching-invalid', `${command.developmentPlayerId} is not on your roster.`);
      }
      next.coaching.developmentPlayerId = command.developmentPlayerId;
    } else {
      delete next.coaching.developmentPlayerId;
    }
  }
  if (command.trainingIntensity !== undefined)
    next.coaching.trainingIntensity = command.trainingIntensity;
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
      : [
          command.schemeId === null
            ? 'Scheme cleared.'
            : `System: ${SCHEME_DEFINITIONS[command.schemeId].label}.`,
        ];
  const prepNote =
    command.prepId === undefined
      ? []
      : [command.prepId === null ? 'Prep set to auto.' : `Prep: ${prepLabel(command.prepId)}.`];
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

export function handleSetHealthSettings(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'set-hot-seat-health-settings' }>>,
): CommandHandlerResult {
  const { next, command } = ctx;
  const current = hotSeatHealthSettingsOf(next);
  const staffControlled = next.franchiseSystems?.staff !== undefined;
  const updated = {
    injuryFrequency: command.injuryFrequency ?? current.injuryFrequency,
    trainingStaffQuality: staffControlled
      ? current.trainingStaffQuality
      : (command.trainingStaffQuality ?? current.trainingStaffQuality),
  };
  next.healthSettings = updated;
  return ok(
    `Health settings updated (injury frequency ${String(updated.injuryFrequency)}%, ${staffQualityLabel(updated.trainingStaffQuality)} staff).`,
    [
      `Injury frequency ${String(updated.injuryFrequency)}% (55% is the arcade-friendly default).`,
      staffControlled
        ? `Training staff quality is set by your hired performance staff (${staffQualityLabel(updated.trainingStaffQuality)}).`
        : `Training staff quality: ${staffQualityLabel(updated.trainingStaffQuality)}.`,
    ],
  );
}

export function handleSetRest(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'set-hot-seat-rest' }>>,
): CommandHandlerResult {
  const { next, command } = ctx;
  const player = next.players.find(
    (entry) => entry.playerId === command.playerId && entry.teamId === next.userTeamId,
  );
  if (player === undefined) {
    return reject('rest-invalid', `${command.playerId} is not on your roster.`);
  }
  let teamHealth = next.season.health[next.userTeamId];
  if (teamHealth === undefined) {
    teamHealth = { teamId: next.userTeamId, players: {}, trainingLoad: 20 };
    next.season.health[next.userTeamId] = teamHealth;
  }
  const entry = teamHealth.players[player.playerId] ?? emptyHotSeatPlayerHealth(player.playerId);
  teamHealth.players[player.playerId] = entry;
  if (command.restDays <= 0) {
    entry.restUntilDay = null;
    return ok(`Cleared rest days for ${player.displayName}.`);
  }
  const nextDay = nextUserGameDayOffset(next);
  if (nextDay === null) {
    return reject(
      'rest-unavailable',
      'Rest days can only be set during the regular season or playoffs.',
    );
  }
  entry.restUntilDay = nextDay + command.restDays - 1;
  return ok(
    `${player.displayName} set to rest ${counted(command.restDays, 'day')} (starting game day ${String(nextDay)}).`,
    [`Rest runs through day ${String(entry.restUntilDay)}.`],
  );
}

export function handleWaivePlayer(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'waive-hot-seat-player' }>>,
): CommandHandlerResult {
  const { next, command } = ctx;
  const phaseMessage = rosterMovePhaseError(next);
  if (phaseMessage !== null) return reject('roster-move-locked', phaseMessage);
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
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'sign-hot-seat-free-agent' }>>,
): CommandHandlerResult {
  const { next, command } = ctx;
  const phaseMessage = rosterMovePhaseError(next);
  if (phaseMessage !== null) return reject('roster-move-locked', phaseMessage);
  if (
    next.offseason !== null &&
    next.offseason.freeAgents.some(
      (fa) =>
        fa.player.playerId === command.playerId &&
        !next.offseason?.signings.some((signing) => signing.playerId === command.playerId),
    )
  ) {
    return reject(
      'roster-move-invalid',
      'That player is on the offseason free-agent board; sign him through Free Agency.',
    );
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
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'convert-hot-seat-roster-slot' }>>,
): CommandHandlerResult {
  const { next, command } = ctx;
  const phaseMessage = rosterMovePhaseError(next);
  if (phaseMessage !== null) return reject('roster-move-locked', phaseMessage);
  return guard('roster-move-invalid', 'Conversion failed.', () => {
    const outcome = convertRosterSlot({
      state: next,
      teamId: next.userTeamId,
      playerId: command.playerId,
      toSlot: command.toSlot,
    });
    return ok(
      command.toSlot === 'two-way'
        ? `Converted ${outcome.playerName} to a two-way slot.`
        : `Converted ${outcome.playerName} to a standard veteran-minimum deal.`,
    );
  });
}

export function nextUserGameDayOffsetFor(state: HotSeatState): number | null {
  return nextUserGameDayOffset(state);
}
