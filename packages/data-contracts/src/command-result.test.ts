import { describe, expect, test } from 'bun:test';
import { capRushCommandResultSchema } from './cap-rush-commands.ts';
import { CAP_RUSH_SCHEMA_VERSION } from './cap-rush-versions.ts';
import {
  FULL_COURT_DRAFT_SCHEMA_VERSION,
  fullCourtCommandResultSchema,
} from './full-court-draft.ts';
import { havocCommandResultSchema } from './havoc-commands.ts';
import { HAVOC_SCHEMA_VERSION } from './havoc-versions.ts';

const digest = '0123456789abcdef0123456789abcdef';
const rejection = { code: 'stale-revision', message: 'stale revision' };

function commandResult(
  schemaVersion: number,
  status: 'accepted' | 'rejected',
  resultRejection: typeof rejection | null,
) {
  return {
    schemaVersion,
    commandId: 'cmd-1',
    runId: 'run-1',
    status,
    revisionBefore: 0,
    revisionAfter: status === 'accepted' ? 1 : 0,
    stateDigest: digest,
    rejection: resultRejection,
  };
}

const cases = [
  {
    name: 'havoc',
    schema: havocCommandResultSchema,
    schemaVersion: HAVOC_SCHEMA_VERSION,
  },
  {
    name: 'cap rush',
    schema: capRushCommandResultSchema,
    schemaVersion: CAP_RUSH_SCHEMA_VERSION,
  },
  {
    name: 'full court',
    schema: fullCourtCommandResultSchema,
    schemaVersion: FULL_COURT_DRAFT_SCHEMA_VERSION,
  },
] as const;

describe('command result status/rejection invariant', () => {
  for (const { name, schema, schemaVersion } of cases) {
    describe(name, () => {
      test('accepts accepted with null rejection and rejected with a rejection', () => {
        expect(schema.safeParse(commandResult(schemaVersion, 'accepted', null)).success).toBe(true);
        expect(schema.safeParse(commandResult(schemaVersion, 'rejected', rejection)).success).toBe(
          true,
        );
      });

      test('rejects accepted with a rejection', () => {
        expect(schema.safeParse(commandResult(schemaVersion, 'accepted', rejection)).success).toBe(
          false,
        );
      });

      test('rejects rejected with null rejection', () => {
        expect(schema.safeParse(commandResult(schemaVersion, 'rejected', null)).success).toBe(
          false,
        );
      });
    });
  }
});
