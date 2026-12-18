import type { z } from 'zod';
import { addIssue } from './validation-issue.ts';

export interface HoopCommandIdentityLike {
  readonly universeId: string;
  readonly expectedRevision: number;
  readonly commandId: string;
}

export interface HoopUniverseLike {
  readonly universeId: string;
  readonly revision: number;
}

export interface HoopReceiptIdentityLike {
  readonly commandId: string;
  readonly universeId: string;
  readonly revisionBefore: number;
  readonly revisionAfter: number;
}

export function checkHoopCommandUniverseMatches<T>(
  context: z.core.$RefinementCtx<T>,
  command: { readonly universeId: string },
  universe: { readonly universeId: string },
): void {
  if (command.universeId !== universe.universeId) {
    addIssue(
      context,
      ['universe', 'universeId'],
      'the command and universe must name the same universe',
    );
  }
}

export function checkHoopUniverseRevisionAdvance<T>(
  context: z.core.$RefinementCtx<T>,
  command: { readonly expectedRevision: number },
  universe: { readonly revision: number },
  message: string,
  advance: number = 1,
): void {
  if (universe.revision !== command.expectedRevision + advance) {
    addIssue(context, ['universe', 'revision'], message);
  }
}

export function checkHoopReceiptDescribesCommand<T>(
  context: z.core.$RefinementCtx<T>,
  command: HoopCommandIdentityLike,
  universe: HoopUniverseLike,
  receipt: HoopReceiptIdentityLike,
  message: string,
  extraMismatch: boolean = false,
): void {
  if (
    receipt.commandId !== command.commandId ||
    receipt.universeId !== command.universeId ||
    receipt.revisionBefore !== command.expectedRevision ||
    receipt.revisionAfter !== universe.revision ||
    extraMismatch
  ) {
    addIssue(context, ['receipt'], message);
  }
}

export function checkHoopReceiptControlledPlayer<T>(
  context: z.core.$RefinementCtx<T>,
  career: { readonly controlledPlayerId: string } | null | undefined,
  receipt: { readonly controlledPlayerId: string },
): void {
  if (
    career !== null &&
    career !== undefined &&
    career.controlledPlayerId !== receipt.controlledPlayerId
  ) {
    addIssue(
      context,
      ['receipt', 'controlledPlayerId'],
      'the receipt must describe the controlled athlete',
    );
  }
}
