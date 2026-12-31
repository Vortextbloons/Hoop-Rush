import { archiveHotSeatSeason } from '../history.ts';
import { isHistoricalMyNbaRun, isUngradedMyNbaRun } from '../run-variant.ts';
import { applyHotSeatPostseasonAssessment, freezeCompletedHotSeatOutcome } from '../seat.ts';
import { ensureHotSeatDraftStarted } from '../phases/draft.ts';
import { advanceHotSeatPlayoffs } from '../phases/playoffs.ts';
import { advanceHotSeatRegular } from '../phases/regular-season.ts';
import { advanceHotSeatProgression } from '../phases/progression.ts';
import { advanceHotSeatNextSeason, continueHotSeatRunState } from '../phases/next-season.ts';
import {
  counted,
  ok,
  reject,
  requirePhase,
  type CommandContext,
  type CommandHandlerResult,
} from './command-support.ts';

export function handleAdvanceRegular(
  ctx: CommandContext<
    Extract<
      import('@hoop-rush/data-contracts').HotSeatCommand,
      { type: 'advance-hot-seat-regular' }
    >
  >,
): CommandHandlerResult {
  const blocked = requirePhase(ctx, 'regular-season');
  if (blocked !== null) return blocked;
  const { next, command, env } = ctx;
  const simulated = advanceHotSeatRegular(next, command.slots, env.profile, env.context, {
    record: command.record === true,
    pauseForNewOffers: command.pauseForNewOffers === true,
    ...(env.experiment === undefined ? {} : { experiment: env.experiment }),
  });
  return ok(
    `Your team played ${counted(simulated.userGamesSimulated, 'game')}.`,
    [`Phase is now ${next.phase}.`],
    simulated.playback,
  );
}

export function handleAdvancePlayoffs(
  ctx: CommandContext<
    Extract<
      import('@hoop-rush/data-contracts').HotSeatCommand,
      { type: 'advance-hot-seat-playoffs' }
    >
  >,
): CommandHandlerResult {
  const blocked = requirePhase(ctx, 'playoffs');
  if (blocked !== null) return blocked;
  const { next, command, env } = ctx;
  const advanced = advanceHotSeatPlayoffs(next, env.profile, env.context, {
    ...(command.maxGames === undefined ? {} : { maxGames: command.maxGames }),
    ...(command.finish === undefined ? {} : { finish: command.finish }),
    record: command.record === true,
    ...(env.experiment === undefined ? {} : { experiment: env.experiment }),
  });
  const playback = advanced.playback;
  const playoffNote =
    advanced.userGamesSimulated > 0
      ? `Your team played ${counted(advanced.userGamesSimulated, 'playoff game', 'playoff games')}.`
      : `Simulated ${counted(advanced.gamesSimulated, 'playoff game', 'playoff games')}.`;
  if (!advanced.championReached) {
    return ok(
      advanced.userGamesSimulated > 0
        ? `Advanced the playoffs — your team played ${counted(advanced.userGamesSimulated, 'game')}.`
        : `Advanced the playoffs (${counted(advanced.gamesSimulated, 'game')}).`,
      [],
      playback,
    );
  }
  next.phase = 'lottery-and-draft';
  // Start the draft now so the persisted state carries the resolved lottery
  // from the first moment the phase begins; lottery/draft queries and the
  // reveal controls assume the draft exists in this phase.
  ensureHotSeatDraftStarted(next);
  const champion = next.playoffs?.championTeamId ?? 'unknown';
  if (isUngradedMyNbaRun(next)) {
    return ok(`Playoffs complete; champion ${champion}.`, [playoffNote], playback);
  }
  if (next.status === 'continued') {
    return ok(
      `Playoffs complete; champion ${champion} (ungraded).`,
      [playoffNote, 'Scored outcome remains frozen; no owner review in continued play.'],
      playback,
    );
  }
  const assessed = applyHotSeatPostseasonAssessment(next);
  const reviewNote = `Seat review: ${assessed.assessment.expectationLabel} — ${assessed.assessment.summary}`;
  if (assessed.fired) {
    return ok(
      `Playoffs complete; champion ${champion}. Owner review: ${assessed.assessment.headline} — fired.`,
      [
        playoffNote,
        reviewNote,
        'Scored outcome frozen; continue ungraded from this offseason if desired.',
      ],
      playback,
    );
  }
  if (
    (next.header.scenarioId !== undefined || isHistoricalMyNbaRun(next)) &&
    assessed.assessment.seasonIndex >= next.header.clockYears
  ) {
    if (!next.history.some((entry) => entry.seasonKey === next.seasonKey)) {
      archiveHotSeatSeason(next);
    }
    freezeCompletedHotSeatOutcome(next, assessed.assessment);
    return ok(
      `Playoffs complete; champion ${champion}. Owner review: ${assessed.assessment.grade} (${assessed.assessment.seatStatus}). Final season archived; scored outcome frozen.`,
      [
        playoffNote,
        reviewNote,
        `Final ${next.seasonKey} roster, mandate, financials, and grade frozen before the offseason.`,
      ],
      playback,
    );
  }
  return ok(
    `Playoffs complete; champion ${champion}. Owner review: ${assessed.assessment.grade} (${assessed.assessment.seatStatus}).`,
    [playoffNote, reviewNote],
    playback,
  );
}

export function handleAdvanceProgression(
  ctx: CommandContext<
    Extract<
      import('@hoop-rush/data-contracts').HotSeatCommand,
      { type: 'advance-hot-seat-progression' }
    >
  >,
): CommandHandlerResult {
  const blocked = requirePhase(ctx, 'progression-and-retirements');
  if (blocked !== null) return blocked;
  const { next, env } = ctx;
  const result = advanceHotSeatProgression(next, {
    ...(env.experiment === undefined ? {} : { experiment: env.experiment }),
  });
  next.phase = 'next-season-setup';
  return ok(
    `Progressed ${counted(result.progressed, 'player')}; ${counted(result.retirements.length, 'retirement')}.`,
    ['Phase is now next-season-setup.'],
  );
}

export function handleAdvanceNextSeason(
  ctx: CommandContext<
    Extract<
      import('@hoop-rush/data-contracts').HotSeatCommand,
      { type: 'advance-hot-seat-next-season' }
    >
  >,
): CommandHandlerResult {
  const blocked = requirePhase(ctx, 'next-season-setup');
  if (blocked !== null) return blocked;
  const { next } = ctx;
  const result = advanceHotSeatNextSeason(next);
  const roll = result.roll;
  const nameList = (names: readonly string[]): string =>
    names.length <= 5
      ? `: ${names.join(', ')}`
      : `: ${names.slice(0, 5).join(', ')}, and ${String(names.length - 5)} more`;
  const rollNotes =
    roll === undefined
      ? []
      : [
          ...(roll.expiredContractCount > 0
            ? [
                `${String(roll.expiredContractCount)} expired contract(s) moved to the free-agent pool${nameList(roll.expiredContractNames)}.`,
              ]
            : []),
          ...(roll.unsignedFreeAgentCount > 0
            ? [
                `${String(roll.unsignedFreeAgentCount)} unsigned free agent(s) carried into the pool for ${next.seasonKey}.`,
              ]
            : []),
          ...(roll.cutCount > 0
            ? [
                `${String(roll.cutCount)} player(s) cut to meet roster bounds${nameList(roll.cutNames)} — now free agents.`,
              ]
            : []),
          ...(roll.replacementCount > 0
            ? [
                `${String(roll.replacementCount)} replacement player(s) signed to fill league rosters.`,
              ]
            : []),
        ];
  return ok(
    result.completed
      ? `Clock expired after ${result.archive.seasonKey}; scored outcome frozen.`
      : `Rolled into ${next.seasonKey}.${rollNotes.length > 0 ? ` ${rollNotes.join(' ')}` : ''}`,
    [
      result.archive.championTeamId === null
        ? `${result.archive.seasonKey}: champion none`
        : `${result.archive.seasonKey}: champion ${result.archive.championTeamName ?? result.archive.championTeamId}`,
      ...rollNotes,
      ...(result.completed ? ['Continue ungraded with continue-hot-seat-run if desired.'] : []),
    ],
  );
}

export function handleContinueRun(
  ctx: CommandContext<
    Extract<import('@hoop-rush/data-contracts').HotSeatCommand, { type: 'continue-hot-seat-run' }>
  >,
): CommandHandlerResult {
  const { next } = ctx;
  if (next.status === 'active' || next.status === 'continued') {
    return reject(
      'run-not-finished',
      'Continue is only available after a run is completed or fired.',
    );
  }
  const continued = continueHotSeatRunState(next);
  return ok(
    continued.rolledSeason
      ? `Continuing ungraded in ${next.seasonKey}.`
      : `Continuing ungraded from the ${next.seasonKey} offseason.`,
    ['The scored outcome stays frozen; continued seasons are ungraded.'],
  );
}
