import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { threePointReconstructionArtifactSchema } from '@hoop-rush/data-contracts';
import type { ThreePointReconstructionArtifact } from '@hoop-rush/data-contracts';

import { PUBLIC_DATA } from '../config.ts';
import { fileExists } from '../json.ts';

function reconstructionArtifactPath(): string {
  return join(PUBLIC_DATA, 'three-point-reconstruction-v1.json');
}

const threePointArtifactByPath = new Map<string, ThreePointReconstructionArtifact>();

export function loadThreePointReconstructionArtifact(
  path: string = reconstructionArtifactPath(),
): ThreePointReconstructionArtifact {
  const memo = threePointArtifactByPath.get(path);
  if (memo !== undefined) return memo;
  const artifact = loadThreePointReconstructionArtifactUncached(path);
  threePointArtifactByPath.set(path, artifact);
  return artifact;
}

function loadThreePointReconstructionArtifactUncached(
  path: string,
): ThreePointReconstructionArtifact {
  if (!fileExists(path)) {
    throw new Error(`three-point reconstruction artifact missing at ${path}`);
  }
  const parsed = threePointReconstructionArtifactSchema.safeParse(
    JSON.parse(readFileSync(path, 'utf8')) as unknown,
  );
  if (!parsed.success) {
    throw new Error(
      `three-point reconstruction artifact ${path} fails validation: ${parsed.error.issues[0]?.message ?? 'unknown'}`,
    );
  }
  return parsed.data;
}
