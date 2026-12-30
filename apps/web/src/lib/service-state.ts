import { errorMessageOf } from './errors.js';

export type ServiceOpenResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function openService<T>(create: () => T): ServiceOpenResult<T> {
  try {
    return { ok: true, value: create() };
  } catch (error) {
    return { ok: false, error: errorMessageOf(error) };
  }
}
