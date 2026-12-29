import { z } from 'zod';
import {
  fixedFiveVersionLocksSchema,
  fixedFiveRoomModeSchema,
  fixedFiveSourceModeSchema,
} from './fixed-five-multiplayer.ts';
import { draftDuelVersionLocksSchema } from './draft-duel.ts';
import {
  havocMultiplayerVariantSchema,
  havocMultiplayerVersionLocksSchema,
} from './havoc-multiplayer.ts';
import {
  capRushMultiplayerVariantSchema,
  capRushMultiplayerVersionLocksSchema,
} from './cap-rush-multiplayer-versions.ts';

export const multiplayerRoomSyncSchema = z.object({
  room: z.record(z.string(), z.unknown()),
  members: z.array(z.record(z.string(), z.unknown())).min(1),
  commands: z.array(z.record(z.string(), z.unknown())),
});

export const multiplayerGameKindSchema = z.enum(['fixed-five', 'draft-duel', 'havoc', 'cap-rush']);
export type MultiplayerGameKind = z.infer<typeof multiplayerGameKindSchema>;
export const multiplayerMatchSettingsSchema = z.discriminatedUnion('gameKind', [
  z.object({
    gameKind: z.literal('fixed-five'),
    mode: fixedFiveRoomModeSchema,
    sourceMode: fixedFiveSourceModeSchema,
    variant: z.enum(['ratings', 'ball-knowledge']),
    versions: fixedFiveVersionLocksSchema,
  }),
  z.object({
    gameKind: z.literal('draft-duel'),
    fairness: z.enum(['fair', 'unfair']),
    variant: z.enum(['ratings', 'ball-knowledge']),
    versions: draftDuelVersionLocksSchema,
  }),
  z.object({
    gameKind: z.literal('havoc'),
    variant: havocMultiplayerVariantSchema,
    versions: havocMultiplayerVersionLocksSchema,
  }),
  z.object({
    gameKind: z.literal('cap-rush'),
    variant: capRushMultiplayerVariantSchema,
    versions: capRushMultiplayerVersionLocksSchema,
  }),
]);
export type MultiplayerMatchSettings = z.infer<typeof multiplayerMatchSettingsSchema>;
