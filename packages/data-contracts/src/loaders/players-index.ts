import {
  faceIndexSchema,
  playersIndexSchema,
  type FaceIndex,
  type PlayersIndex,
} from '../player-season.ts';
export function parsePlayersIndex(value: unknown): PlayersIndex {
  return playersIndexSchema.parse(value);
}
export function parseFaceIndex(value: unknown): FaceIndex {
  return faceIndexSchema.parse(value);
}
