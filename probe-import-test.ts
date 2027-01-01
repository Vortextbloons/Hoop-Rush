import { createEngineContext } from './packages/engine/src/sim/kernel.ts';
import { prepareTeam } from './packages/engine/src/sim/prepare.ts';
import { shotVolumePenalty, finishingDemand } from './packages/engine/src/sim/offense.ts';
import { simulateLeagueGame } from './packages/engine/src/league/season.ts';
import { simulatePlayerProgression } from './packages/engine/src/progression/index.ts';
import { createPackagedData, resolveEraProfile } from './tools/cli/src/commands/data-loader.ts';
console.log(
  'imports ok',
  typeof createEngineContext,
  typeof prepareTeam,
  typeof shotVolumePenalty,
  typeof finishingDemand,
  typeof simulateLeagueGame,
  typeof simulatePlayerProgression,
  typeof createPackagedData,
  typeof resolveEraProfile,
);
const data = createPackagedData();
const catalog = data.draftCatalog();
console.log('catalog candidates', catalog.candidates.length);
const profile = resolveEraProfile(data, undefined, '2020s');
console.log(
  'profile',
  profile.eraId,
  profile.profileVersion,
  JSON.stringify(profile.targets?.fieldGoalPct),
  JSON.stringify(profile.parameters?.leagueTsPct),
);
