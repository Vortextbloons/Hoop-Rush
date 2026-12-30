import { canonicalJson } from '@hoop-rush/data-contracts';

export interface SafeParsedSchema<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

export type CommandAdmissionReason =
  | 'invalid-command-id'
  | 'payload-too-large'
  | 'actor-mismatch'
  | 'payload-mismatch'
  | 'stale-revision'
  | 'illegal-payload';

export interface CommandRejectionCodes<RejectionCode extends string = string> {
  'invalid-command-id': RejectionCode;
  'actor-mismatch': RejectionCode;
  'payload-mismatch': RejectionCode;
  'stale-revision': RejectionCode;
  'illegal-payload': RejectionCode;
  'payload-too-large'?: RejectionCode;
}

export type CommandAdmission<
  Payload,
  CommandId extends string = string,
  RejectionCode extends string = string,
> =
  | { kind: 'rejected'; reason: CommandAdmissionReason; code: RejectionCode }
  | { kind: 'replayed'; commandId: CommandId; ordinal: number | null }
  | { kind: 'accepted'; commandId: CommandId; payload: Payload; payloadHash: string };

export interface AcceptedCommandIdentity {
  commandId: string;
  actor: string;
  ordinal: number | null;
}

export interface CommandAdmissionInput<
  Payload,
  CommandId extends string = string,
  RejectionCode extends string = string,
> {
  commandId: unknown;
  actor: string;
  payload: unknown;
  expectedRevision: number | undefined;
  revision: number;
  ordinal: number | undefined;
  accepted: readonly AcceptedCommandIdentity[];
  payloadHashOf(commandId: string): string | undefined;
  payloadSchema: SafeParsedSchema<Payload>;
  commandIdSchema: SafeParsedSchema<CommandId>;
  codes: CommandRejectionCodes<RejectionCode>;
  maxPayloadBytes?: number;
}

export function decideCommandAdmission<
  Payload,
  CommandId extends string = string,
  RejectionCode extends string = string,
>(
  input: CommandAdmissionInput<Payload, CommandId, RejectionCode>,
): CommandAdmission<Payload, CommandId, RejectionCode> {
  const reject = (
    reason: CommandAdmissionReason,
    code: RejectionCode,
  ): CommandAdmission<Payload, CommandId, RejectionCode> => ({
    kind: 'rejected',
    reason,
    code,
  });

  const parsedId = input.commandIdSchema.safeParse(input.commandId);
  if (!parsedId.success) return reject('invalid-command-id', input.codes['invalid-command-id']);
  const commandId = parsedId.data;

  const payloadHash = canonicalJson(input.payload);
  if (input.maxPayloadBytes !== undefined) {
    if (new TextEncoder().encode(payloadHash).length > input.maxPayloadBytes) {
      const code = input.codes['payload-too-large'];
      if (code === undefined) {
        throw new Error(
          'command admission: maxPayloadBytes is set but no payload-too-large code was provided',
        );
      }
      return reject('payload-too-large', code);
    }
  }

  const existing = input.accepted.find((entry) => entry.commandId === commandId);
  if (existing !== undefined) {
    if (existing.actor !== input.actor) {
      return reject('actor-mismatch', input.codes['actor-mismatch']);
    }
    if (input.payloadHashOf(commandId) !== payloadHash) {
      return reject('payload-mismatch', input.codes['payload-mismatch']);
    }
    return { kind: 'replayed', commandId, ordinal: existing.ordinal };
  }

  if (input.expectedRevision !== undefined && input.expectedRevision !== input.revision) {
    return reject('stale-revision', input.codes['stale-revision']);
  }

  if (input.ordinal !== undefined && input.ordinal !== input.accepted.length) {
    return reject('stale-revision', input.codes['stale-revision']);
  }

  const parsed = input.payloadSchema.safeParse(input.payload);
  if (!parsed.success) return reject('illegal-payload', input.codes['illegal-payload']);

  return { kind: 'accepted', commandId, payload: parsed.data, payloadHash };
}

export function rememberAcceptedCommand(
  record: { commandIds: Set<string>; payloadHashes: Map<string, string> },
  commandId: string,
  payloadHash: string,
): void {
  record.commandIds.add(commandId);
  record.payloadHashes.set(commandId, payloadHash);
}
