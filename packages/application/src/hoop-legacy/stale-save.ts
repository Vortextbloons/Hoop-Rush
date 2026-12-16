/**
 * Persistence repositories raise stale-revision failures as `SaveStaleError`
 * across the port boundary. The application package cannot import the
 * persistence error class, so commands recognize it by name here.
 */
export function isStaleSaveError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { readonly name?: unknown }).name === 'SaveStaleError'
  );
}
