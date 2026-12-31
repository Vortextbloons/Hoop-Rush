// TEMPORARY probe (delete after use)
import { createPackagedData, resolveEraProfile } from './src/commands/data-loader.ts';
import { eraPossEstimatePerTrip } from '../../packages/engine/src/sim/security.ts';

const data = createPackagedData();
const profile = resolveEraProfile(data, undefined, '2020s');
console.log('pace param:', profile.parameters.pace);
console.log('targets.possessionsPerGame:', profile.targets.possessionsPerGame.value);
console.log('targets.pointsPerGame:', profile.targets.pointsPerGame.value);
console.log('eraPossEstimatePerTrip:', eraPossEstimatePerTrip(profile));
