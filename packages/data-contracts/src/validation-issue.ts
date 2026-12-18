import { z } from 'zod';

export function addIssue<T>(context: z.core.$RefinementCtx<T>, message: string): void;
export function addIssue<T>(
  context: z.core.$RefinementCtx<T>,
  path: PropertyKey[],
  message: string,
): void;
export function addIssue<T>(
  context: z.core.$RefinementCtx<T>,
  pathOrMessage: string | PropertyKey[],
  message?: string,
): void {
  if (typeof pathOrMessage === 'string') {
    context.addIssue({ code: 'custom', message: pathOrMessage });
  } else if (message !== undefined) {
    context.addIssue({ code: 'custom', path: pathOrMessage, message });
  }
}
