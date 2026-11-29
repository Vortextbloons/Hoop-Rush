import { z } from 'zod';
import {
  contentHashSchema,
  eraIdSchema,
  franchiseIdSchema,
  playerExternalIdSchema,
  playerIdSchema,
  seasonKeySchema,
  teamExternalIdSchema,
} from './ids.ts';
import {
  positionNormalizationVersionSchema,
  positionSchema,
  positionUnionSchema,
} from './positions.ts';
import { provenanceKindSchema, provenanceMapSchema } from './provenance.ts';
import { simulationRatingsSchema, simulationTendenciesSchema } from './simulation.ts';
import {
  MODERN_ROSTER_CONTRACT_METHOD_VERSION,
  MODERN_ROSTER_VERSION,
} from './modern-roster-versions.ts';

export { MODERN_ROSTER_CONTRACT_METHOD_VERSION, MODERN_ROSTER_VERSION };

export const modernRosterContractValueSchema = z
  .object({
    salaryByYear: z.array(z.number().int().nonnegative()).min(1).max(10),
    yearsRemaining: z.number().int().min(1).max(10),
    option: z.enum(['player', 'none']),
    optionYear: z.number().int().min(0).max(9).nullable(),
    noTradeClause: z.boolean(),
    signingBonusByYear: z.array(z.number().int().nonnegative()).min(1).max(10),
    likelyBonusesByYear: z.array(z.number().int().nonnegative()).min(1).max(10),
    unlikelyBonusesByYear: z.array(z.number().int().nonnegative()).min(1).max(10),
    guaranteed: z.boolean(),
    guaranteedByYear: z.array(z.boolean()).min(1).max(10),
    tradeKickers: z.array(z.unknown()),
    poisonPill: z.boolean(),
    birdRights: z.boolean(),
    earlyBird: z.boolean(),
    baseYearCompensation: z.boolean(),
    deferredMoney: z.array(z.unknown()),
  })
  .superRefine((contract, ctx) => {
    for (const field of [
      'salaryByYear',
      'signingBonusByYear',
      'likelyBonusesByYear',
      'unlikelyBonusesByYear',
      'guaranteedByYear',
    ] as const) {
      if (contract[field].length !== contract.yearsRemaining) {
        ctx.addIssue({
          code: 'custom',
          path: [field],
          message: 'must contain one value per remaining contract year',
        });
      }
    }
    if (
      (contract.option === 'none' && contract.optionYear !== null) ||
      (contract.option === 'player' &&
        (contract.optionYear === null || contract.optionYear >= contract.yearsRemaining))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['optionYear'],
        message: 'must match the declared contract option',
      });
    }
  });

export const modernRosterContractSchema = z.object({
  status: z.enum(['estimated', 'unavailable']),
  value: modernRosterContractValueSchema.nullable(),
  methodVersion: z.literal(MODERN_ROSTER_CONTRACT_METHOD_VERSION),
  sourceFields: z.array(z.string().min(1).max(64)).min(1),
});

const fieldProvenanceSchema = z.object({
  status: z.enum(['available', 'unavailable']),
  kind: provenanceKindSchema,
  sourceFields: z.array(z.string().min(1).max(64)),
});

const modernRosterPlayerSchema = z
  .object({
    playerId: playerIdSchema,
    playerExternalId: playerExternalIdSchema,
    franchiseId: franchiseIdSchema,
    firstName: z.string().min(1).max(64),
    lastName: z.string().min(1).max(64),
    displayName: z.string().min(1).max(96),
    positions: z.object({
      primary: positionSchema,
      secondary: z.array(positionSchema).max(4),
      playable: positionUnionSchema,
      sourceLabels: z.array(z.string().min(1).max(16)).min(1),
      normalizationVersion: positionNormalizationVersionSchema,
    }),
    ratings: simulationRatingsSchema,
    tendencies: simulationTendenciesSchema,
    heightInches: z.number().int().min(60).max(96).nullable(),
    weightLbs: z.number().int().min(120).max(400).nullable(),
    age: z.number().int().min(18).max(60),
    birthDate: z.iso.date().nullable(),
    contract: modernRosterContractSchema,
    provenance: z.object({
      rosterAssignment: z.object({
        kind: z.enum(['observed', 'supplemental']),
        sourceFields: z.array(z.string().min(1).max(64)).min(1),
        sourceTeamExternalId: teamExternalIdSchema.optional(),
      }),
      positions: fieldProvenanceSchema,
      ratings: provenanceMapSchema,
      tendencies: z.record(z.string().min(1).max(64), provenanceKindSchema),
      heightInches: fieldProvenanceSchema,
      weightLbs: fieldProvenanceSchema,
      age: fieldProvenanceSchema,
      birthDate: fieldProvenanceSchema,
      contract: z.object({
        status: z.enum(['estimated', 'unavailable']),
        kind: provenanceKindSchema,
        sourceFields: z.array(z.string().min(1).max(64)).min(1),
      }),
    }),
  })
  .strict()
  .superRefine((player, ctx) => {
    if (player.playerId !== `p-${player.playerExternalId}`) {
      ctx.addIssue({
        code: 'custom',
        path: ['playerId'],
        message: 'must derive from playerExternalId',
      });
    }
    if (player.birthDate === null && player.provenance.birthDate.status !== 'unavailable') {
      ctx.addIssue({
        code: 'custom',
        path: ['provenance', 'birthDate', 'status'],
        message: 'missing birth dates must be marked unavailable',
      });
    }
    if (player.birthDate !== null && player.provenance.birthDate.status !== 'available') {
      ctx.addIssue({
        code: 'custom',
        path: ['provenance', 'birthDate', 'status'],
        message: 'present birth dates must be marked available',
      });
    }
    for (const [field, value] of [
      ['heightInches', player.heightInches],
      ['weightLbs', player.weightLbs],
    ] as const) {
      if (player.provenance[field].status !== (value === null ? 'unavailable' : 'available')) {
        ctx.addIssue({
          code: 'custom',
          path: ['provenance', field, 'status'],
          message: 'physical value and provenance status must agree',
        });
      }
    }
    if (
      player.provenance.age.status !== 'available' ||
      player.provenance.positions.status !== 'available'
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['provenance'],
        message: 'age and positions must have available source provenance',
      });
    }
    for (const key of Object.keys(simulationRatingsSchema.shape)) {
      if (player.provenance.ratings[key] === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['provenance', 'ratings', key],
          message: 'rating provenance is required for every rating',
        });
      }
    }
    for (const key of Object.keys(simulationTendenciesSchema.shape)) {
      if (player.provenance.tendencies[key] === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['provenance', 'tendencies', key],
          message: 'tendency provenance is required for every tendency',
        });
      }
    }
    if (
      (player.contract.value === null) !== (player.contract.status === 'unavailable') ||
      player.provenance.contract.status !== player.contract.status
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['contract'],
        message: 'contract value and provenance status must agree',
      });
    }
    if (player.contract.status === 'estimated' && player.provenance.contract.kind !== 'estimated') {
      ctx.addIssue({
        code: 'custom',
        path: ['provenance', 'contract', 'kind'],
        message: 'estimated contracts must be marked estimated',
      });
    }
  });

export type ModernRosterPlayer = z.infer<typeof modernRosterPlayerSchema>;

export const modernRosterFranchiseProvenanceSchema = z
  .object({
    kind: z.enum(['observed', 'supplemental']),
    note: z.string().min(1).max(512).optional(),
    sourceFields: z.array(z.string().min(1).max(64)).min(1),
  })
  .strict();
export type ModernRosterFranchiseProvenance = z.infer<typeof modernRosterFranchiseProvenanceSchema>;

export const modernRosterFranchiseSchema = z.object({
  franchiseId: franchiseIdSchema,
  displayName: z.string().min(1).max(64),
  teamExternalId: teamExternalIdSchema,
  provenance: modernRosterFranchiseProvenanceSchema.optional(),
  players: z.array(modernRosterPlayerSchema).min(5),
});

export const modernRosterSchema = z
  .object({
    schemaVersion: z.literal(1),
    rosterVersion: z.literal(MODERN_ROSTER_VERSION),
    dataVersion: z.string().min(1).max(64),
    ratingsVersion: z.string().min(1).max(64),
    positionNormalizationVersion: positionNormalizationVersionSchema,
    source: z.object({
      provider: z.enum(['nba_api', 'stints-derived']),
      seasonKey: seasonKeySchema,
      snapshotAt: z.iso.datetime(),
      rawRosterHash: contentHashSchema,
      startingEraId: eraIdSchema.optional(),
    }),
    franchises: z.array(modernRosterFranchiseSchema).length(30),
  })
  .strict()
  .superRefine((roster, ctx) => {
    const franchiseIds = new Set<string>();
    const teamExternalIds = new Set<string>();
    const playerIds = new Set<string>();
    const externalIds = new Set<string>();

    for (const [franchiseIndex, franchise] of roster.franchises.entries()) {
      if (franchiseIds.has(franchise.franchiseId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['franchises', franchiseIndex, 'franchiseId'],
          message: `duplicate franchise ${franchise.franchiseId}`,
        });
      }
      franchiseIds.add(franchise.franchiseId);
      if (teamExternalIds.has(franchise.teamExternalId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['franchises', franchiseIndex, 'teamExternalId'],
          message: `duplicate team external ID ${franchise.teamExternalId}`,
        });
      }
      teamExternalIds.add(franchise.teamExternalId);
      if (
        franchise.provenance?.kind === 'supplemental' &&
        franchise.provenance.note === undefined
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['franchises', franchiseIndex, 'provenance', 'note'],
          message: 'a supplemental franchise must explain its provenance',
        });
      }

      for (const [playerIndex, player] of franchise.players.entries()) {
        const playerPath = ['franchises', franchiseIndex, 'players', playerIndex];
        if (player.positions.normalizationVersion !== roster.positionNormalizationVersion) {
          ctx.addIssue({
            code: 'custom',
            path: [...playerPath, 'positions', 'normalizationVersion'],
            message: 'does not match the roster normalization version',
          });
        }
        if (player.franchiseId !== franchise.franchiseId) {
          ctx.addIssue({
            code: 'custom',
            path: [...playerPath, 'franchiseId'],
            message: 'player franchise assignment does not match its roster',
          });
        }
        const assignmentKind = player.provenance.rosterAssignment.kind;
        const franchiseKind = franchise.provenance?.kind ?? 'observed';
        if (assignmentKind !== franchiseKind) {
          ctx.addIssue({
            code: 'custom',
            path: [...playerPath, 'provenance', 'rosterAssignment', 'kind'],
            message: 'player assignment provenance must match its franchise provenance',
          });
        }
        if (playerIds.has(player.playerId) || externalIds.has(player.playerExternalId)) {
          ctx.addIssue({
            code: 'custom',
            path: [...playerPath, 'playerId'],
            message: `player ${player.playerId} has more than one active assignment`,
          });
        }
        playerIds.add(player.playerId);
        externalIds.add(player.playerExternalId);
      }

      if (!hasLegalRotation(franchise.players)) {
        ctx.addIssue({
          code: 'custom',
          path: ['franchises', franchiseIndex, 'players'],
          message: `franchise ${franchise.franchiseId} cannot fill a five-position rotation`,
        });
      }
    }
  });

function hasLegalRotation(players: readonly ModernRosterPlayer[]): boolean {
  const required = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
  const ordered = [...players].sort(
    (a, b) => a.positions.playable.length - b.positions.playable.length,
  );
  const assign = (index: number, used: Set<number>): boolean => {
    if (index === required.length) return true;
    const position = required[index];
    if (position === undefined) return false;
    for (const [playerIndex, player] of ordered.entries()) {
      if (used.has(playerIndex) || !player.positions.playable.includes(position)) continue;
      used.add(playerIndex);
      if (assign(index + 1, used)) return true;
      used.delete(playerIndex);
    }
    return false;
  };
  return assign(0, new Set());
}

export type ModernRosterFranchise = z.infer<typeof modernRosterFranchiseSchema>;
export type ModernRoster = z.infer<typeof modernRosterSchema>;
