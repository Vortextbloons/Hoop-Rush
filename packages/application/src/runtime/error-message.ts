/** Best-effort message for an unknown thrown value, with a caller fallback. */
export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
